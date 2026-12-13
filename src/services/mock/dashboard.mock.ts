import type { ComplianceCategory, ComplianceStatus, OperationalStatus, Priority } from '@/types/compliance';
import type {
  ActivityItem,
  DashboardPeriod,
  DashboardSummary,
  DepartmentCompliance,
  ExpenditureByCategory,
  Insight,
  PriorityAction,
  RenewalItem,
  TrendPoint,
} from '@/types/dashboard';
import { ROUTES } from '@/constants/routes';
import { COMPLIANCE_CATEGORY_LABEL } from '@/constants/labels';
import { deriveItemStatus, worstStatus } from '@/utils/compliance';
import { addDays, daysBetween } from '@/utils/dates';
import { formatCurrencyCompact } from '@/utils/format';
import { getMockFleet, type MockComplianceItem, type MockVehicle } from './data/fleet';
import { COMPLIANCE_OFFICERS } from './data/people';
import { createRandom } from './random';

const PERIOD_MONTHS: Record<DashboardPeriod, number> = { '30d': 1, '90d': 3, '6m': 6, '12m': 12 };
const PERIOD_DAYS: Record<DashboardPeriod, number> = { '30d': 30, '90d': 90, '6m': 182, '12m': 365 };

const CATEGORY_ACTION: Record<ComplianceCategory, { label: string; path: string }> = {
  vehicle_licence: { label: 'Record renewal', path: ROUTES.zinara },
  road_user_charge: { label: 'Record payment', path: ROUTES.zinara },
  insurance: { label: 'Update policy', path: ROUTES.insurance },
  roadworthiness: { label: 'Book inspection', path: ROUTES.inspections },
  permit: { label: 'Start renewal', path: ROUTES.permits },
  driver_licence: { label: 'Update licence', path: ROUTES.drivers },
  documentation: { label: 'Upload document', path: ROUTES.documents },
};

interface EnrichedItem extends MockComplianceItem {
  vehicle: MockVehicle;
  daysRemaining: number;
  status: ComplianceStatus;
}

function priorityFor(item: EnrichedItem): Priority {
  if (item.daysRemaining < 0) {
    return item.category === 'vehicle_licence' || item.category === 'insurance' ? 'critical' : 'high';
  }
  if (item.daysRemaining <= 7) return 'high';
  if (item.daysRemaining <= 14) return 'medium';
  return 'low';
}

const MONTH_FMT = new Intl.DateTimeFormat('en-GB', { month: 'short' });

export function buildMockDashboard(organisationId: string, period: DashboardPeriod, now: Date = new Date()): DashboardSummary {
  const { vehicles, items } = getMockFleet(organisationId, now);
  const byId = new Map(vehicles.map((v) => [v.id, v]));

  const enriched: EnrichedItem[] = items.map((it) => {
    const vehicle = byId.get(it.vehicleId)!;
    const daysRemaining = daysBetween(now, new Date(it.expiryDate));
    return { ...it, vehicle, daysRemaining, status: deriveItemStatus(daysRemaining, it.verified) };
  });

  // ---- Vehicle-level status ----
  const vehicleStatus = new Map<string, ComplianceStatus>();
  for (const v of vehicles) {
    vehicleStatus.set(v.id, worstStatus(enriched.filter((e) => e.vehicleId === v.id).map((e) => e.status)));
  }
  const compliantVehicles = [...vehicleStatus.values()].filter((s) => s === 'compliant').length;
  const attentionVehicles = [...vehicleStatus.values()].filter((s) => s === 'overdue' || s === 'expiring').length;

  // ---- Item distribution ----
  const count = (s: ComplianceStatus) => enriched.filter((e) => e.status === s).length;
  const distribution = (['compliant', 'expiring', 'overdue', 'pending'] as ComplianceStatus[]).map((status) => ({
    status,
    count: count(status),
  }));
  const compliantItems = count('compliant');
  const rate = Math.round((compliantItems / enriched.length) * 1000) / 10;

  // ---- Trend (history is synthetic, anchored to the current rate) ----
  const months = Math.max(PERIOD_MONTHS[period], 6);
  const r = createRandom(organisationId.length * 97 + months);
  const trend: TrendPoint[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const drift = i * (0.9 + r.next() * 0.5);
    const due = Math.round(vehicles.length * (0.28 + r.next() * 0.12));
    trend.push({
      month: MONTH_FMT.format(d),
      complianceRate: i === 0 ? rate : Math.round((rate - drift + (r.next() - 0.5) * 2) * 10) / 10,
      renewalsDue: due,
      renewalsCompleted: i === 0 ? Math.round(due * 0.62) : Math.round(due * (0.82 + r.next() * 0.16)),
    });
  }
  const periodTrend = trend.slice(-Math.max(PERIOD_MONTHS[period] + 1, 2));
  const rateStart = periodTrend[0]?.complianceRate ?? rate;
  const rateChange = Math.round((rate - rateStart) * 10) / 10;
  const prevMonth = trend[trend.length - 2];

  // ---- Fleet growth within the period ----
  const periodStart = addDays(now, -PERIOD_DAYS[period]);
  const addedInPeriod = vehicles.filter((v) => new Date(v.createdAt) >= periodStart).length;
  const fleetChange = Math.round((addedInPeriod / Math.max(vehicles.length - addedInPeriod, 1)) * 1000) / 10;

  const expiringCount = count('expiring');
  const overdueCount = count('overdue');

  // ---- Priority actions ----
  const missingDocs = enriched.filter((e) => !e.hasDocument);
  const urgent = enriched
    .filter((e) => e.daysRemaining < 0 || e.daysRemaining <= 14)
    .sort((a, b) => a.daysRemaining - b.daysRemaining);
  const priorityActions: PriorityAction[] = urgent.map((e) => {
    const action = CATEGORY_ACTION[e.category];
    const overdue = e.daysRemaining < 0;
    return {
      id: `pa-${e.id}`,
      vehicleId: e.vehicleId,
      registration: e.vehicle.registration,
      fleetNumber: e.vehicle.fleetNumber,
      category: e.category,
      issue: overdue
        ? `${COMPLIANCE_CATEGORY_LABEL[e.category]} expired`
        : `${COMPLIANCE_CATEGORY_LABEL[e.category]} expires soon`,
      dueDate: e.expiryDate,
      daysRemaining: e.daysRemaining,
      priority: priorityFor(e),
      status: e.status,
      actionLabel: action.label,
      actionPath: `${action.path}?vehicle=${e.vehicleId}`,
    };
  });
  for (const e of missingDocs.slice(0, 4)) {
    priorityActions.push({
      id: `pa-doc-${e.id}`,
      vehicleId: e.vehicleId,
      registration: e.vehicle.registration,
      fleetNumber: e.vehicle.fleetNumber,
      category: 'documentation',
      issue: `Missing ${COMPLIANCE_CATEGORY_LABEL[e.category].toLowerCase()} document`,
      dueDate: e.expiryDate,
      daysRemaining: e.daysRemaining,
      priority: 'medium',
      status: 'pending',
      actionLabel: 'Upload document',
      actionPath: `${ROUTES.documents}?vehicle=${e.vehicleId}`,
    });
  }

  // ---- Renewals within 90 days (including overdue) ----
  const renewals: RenewalItem[] = enriched
    .filter((e) => e.daysRemaining <= 90)
    .sort((a, b) => a.daysRemaining - b.daysRemaining)
    .map((e) => ({
      id: `rn-${e.id}`,
      vehicleId: e.vehicleId,
      vehicleLabel: `${e.vehicle.make} ${e.vehicle.model}`,
      registration: e.vehicle.registration,
      fleetNumber: e.vehicle.fleetNumber,
      department: e.vehicle.department,
      category: e.category,
      expiryDate: e.expiryDate,
      daysRemaining: e.daysRemaining,
      status: e.status,
      assignedOfficer: e.officer,
    }));

  // ---- Expenditure (synthetic, scales with fleet and period) ----
  const er = createRandom(vehicles.length * 13 + PERIOD_DAYS[period]);
  const monthsInPeriod = PERIOD_DAYS[period] / 30.4;
  const perVehicleMonthly: Partial<Record<ComplianceCategory, number>> = {
    insurance: 118,
    vehicle_licence: 22,
    road_user_charge: 31,
    roadworthiness: 9,
    permit: 14,
  };
  const expenditure: ExpenditureByCategory[] = Object.entries(perVehicleMonthly)
    .map(([category, base]) => ({
      category: category as ComplianceCategory,
      amount: Math.round(base * vehicles.length * monthsInPeriod * (0.85 + er.next() * 0.3)),
    }))
    .sort((a, b) => b.amount - a.amount);
  const expenditureTotal = expenditure.reduce((s, e) => s + e.amount, 0);

  // ---- Operational status ----
  const opOrder: OperationalStatus[] = ['in_operation', 'in_transit', 'standby', 'workshop', 'off_road'];
  const operational = opOrder.map((status) => ({
    status,
    count: vehicles.filter((v) => v.operationalStatus === status).length,
  }));

  // ---- Departments ----
  const deptNames = [...new Set(vehicles.map((v) => v.department))];
  const departments: DepartmentCompliance[] = deptNames
    .map((department) => {
      const dv = vehicles.filter((v) => v.department === department);
      const compliant = dv.filter((v) => vehicleStatus.get(v.id) === 'compliant').length;
      const outstandingDocuments = enriched.filter((e) => e.vehicle.department === department && !e.hasDocument).length;
      return {
        department,
        vehicles: dv.length,
        compliant,
        rate: Math.round((compliant / dv.length) * 100),
        outstandingDocuments,
      };
    })
    .sort((a, b) => a.rate - b.rate);

  // ---- Activity (synthetic audit feed) ----
  const ar = createRandom(vehicles.length * 31);
  const activityTemplates: { type: ActivityItem['type']; describe: (v: MockVehicle) => [string, string] }[] = [
    { type: 'document_uploaded', describe: (v) => ['uploaded an insurance cover note for', `${v.fleetNumber} · ${v.registration}`] },
    { type: 'renewal_completed', describe: (v) => ['recorded a vehicle licence renewal for', `${v.fleetNumber} · ${v.registration}`] },
    { type: 'record_updated', describe: (v) => ['updated the roadworthiness record for', `${v.fleetNumber} · ${v.registration}`] },
    { type: 'insurance_updated', describe: (v) => ['updated the insurance policy for', `${v.fleetNumber} · ${v.registration}`] },
    { type: 'vehicle_created', describe: (v) => ['added a vehicle to the register:', `${v.fleetNumber} · ${v.make} ${v.model}`] },
    { type: 'document_uploaded', describe: (v) => ['uploaded a permit document for', `${v.fleetNumber} · ${v.registration}`] },
  ];
  const roles = ['Compliance Manager', 'Fleet Manager', 'Compliance Manager', 'Finance Officer', 'Operations Manager'];
  const activity: ActivityItem[] = Array.from({ length: 9 }, (_, i) => {
    const tpl = ar.pick(activityTemplates);
    const v = ar.pick(vehicles);
    const [description, target] = tpl.describe(v);
    const officerIdx = ar.int(0, COMPLIANCE_OFFICERS.length - 1);
    return {
      id: `act-${i}`,
      type: tpl.type,
      actor: COMPLIANCE_OFFICERS[officerIdx]!,
      actorRole: roles[officerIdx]!,
      description,
      target,
      occurredAt: new Date(now.getTime() - (i * 97 + ar.int(5, 80)) * 60000).toISOString(),
    };
  });

  // ---- Insights: derived from the figures above ----
  const insights: Insight[] = [];
  if (rateChange >= 0.5) {
    insights.push({
      id: 'in-trend',
      tone: 'positive',
      title: `Compliance rate up ${rateChange.toFixed(1)} pts`,
      detail: `Item-level compliance moved from ${rateStart.toFixed(1)}% to ${rate.toFixed(1)}% over the selected period.`,
      linkLabel: 'View trend',
      linkPath: ROUTES.reports,
    });
  } else if (rateChange <= -0.5) {
    insights.push({
      id: 'in-trend',
      tone: 'attention',
      title: `Compliance rate down ${Math.abs(rateChange).toFixed(1)} pts`,
      detail: `Item-level compliance moved from ${rateStart.toFixed(1)}% to ${rate.toFixed(1)}% over the selected period.`,
      linkLabel: 'View trend',
      linkPath: ROUTES.reports,
    });
  }
  const criticalOverdue = priorityActions.filter((p) => p.priority === 'critical');
  const overdueVehicles = new Set(enriched.filter((e) => e.status === 'overdue').map((e) => e.vehicleId)).size;
  if (overdueVehicles > 0) {
    insights.push({
      id: 'in-overdue',
      tone: 'critical',
      title: `${overdueVehicles} vehicles have overdue items`,
      detail: `${criticalOverdue.length} are expired licences or insurance policies and should be resolved before these vehicles are dispatched.`,
      linkLabel: 'Review overdue',
      linkPath: ROUTES.renewals,
    });
  }
  const next14 = enriched.filter((e) => e.daysRemaining >= 0 && e.daysRemaining <= 14).length;
  if (next14 > 0) {
    insights.push({
      id: 'in-upcoming',
      tone: 'attention',
      title: `${next14} renewals fall due in the next 14 days`,
      detail: 'Starting these renewals now avoids items lapsing into overdue status.',
      linkLabel: 'Open renewals',
      linkPath: ROUTES.renewals,
    });
  }
  const worstDocs = [...departments].sort((a, b) => b.outstandingDocuments - a.outstandingDocuments)[0];
  if (worstDocs && worstDocs.outstandingDocuments > 0) {
    insights.push({
      id: 'in-docs',
      tone: 'info',
      title: `${worstDocs.department} has ${worstDocs.outstandingDocuments} missing documents`,
      detail: 'The highest number of compliance records without supporting documents of any department.',
      linkLabel: 'Open Document Centre',
      linkPath: ROUTES.documents,
    });
  }
  const largestSpend = expenditure[0];
  if (largestSpend) {
    insights.push({
      id: 'in-spend',
      tone: 'info',
      title: `${COMPLIANCE_CATEGORY_LABEL[largestSpend.category]} is the largest cost`,
      detail: `${formatCurrencyCompact(largestSpend.amount)} of ${formatCurrencyCompact(expenditureTotal)} recorded compliance expenditure in the period (${Math.round((largestSpend.amount / expenditureTotal) * 100)}%).`,
      linkLabel: 'Open Finance',
      linkPath: ROUTES.finance,
    });
  }

  const lastMonth = trend[trend.length - 1]!;
  const renewalCompletion = Math.round((lastMonth.renewalsCompleted / lastMonth.renewalsDue) * 100);

  return {
    organisationId,
    period,
    generatedAt: now.toISOString(),
    kpis: [
      {
        id: 'fleet',
        label: 'Total fleet assets',
        value: vehicles.length,
        change: fleetChange,
        changeIsGood: true,
        description: `${addedInPeriod} added`,
      },
      {
        id: 'compliant',
        label: 'Compliant vehicles',
        value: compliantVehicles,
        description: `${Math.round((compliantVehicles / vehicles.length) * 100)}% of fleet`,
      },
      {
        id: 'expiring',
        label: 'Expiring items',
        value: expiringCount,
        description: 'Due within 30 days',
      },
      {
        id: 'overdue',
        label: 'Overdue items',
        value: overdueCount,
        description: `Across ${overdueVehicles} vehicles`,
      },
      {
        id: 'rate',
        label: 'Compliance rate',
        value: rate,
        unit: '%',
        change: prevMonth ? Math.round((rate - prevMonth.complianceRate) * 10) / 10 : undefined,
        changeIsGood: true,
        description: 'pts vs prior month',
      },
    ],
    distribution,
    readiness: { rate, compliantItems, totalItems: enriched.length },
    priorityActions,
    renewals,
    indicators: [
      { id: 'rate', label: 'Fleet compliance rate', value: `${Math.round(rate)}%`, caption: 'of all items', tone: 'brand', ratio: rate },
      {
        id: 'attention',
        label: 'Vehicles requiring attention',
        value: String(attentionVehicles),
        caption: `of ${vehicles.length}`,
        tone: 'warning',
        ratio: (attentionVehicles / vehicles.length) * 100,
      },
      {
        id: 'upcoming',
        label: 'Upcoming renewals',
        value: String(expiringCount),
        caption: 'next 30 days',
        tone: 'brand',
      },
      {
        id: 'documents',
        label: 'Outstanding documentation',
        value: String(missingDocs.length),
        caption: 'records',
        tone: 'danger',
      },
      {
        id: 'spend',
        label: 'Compliance expenditure',
        value: formatCurrencyCompact(expenditureTotal),
        caption: 'in period',
        tone: 'neutral',
      },
      {
        id: 'completion',
        label: 'Renewals completed this month',
        value: `${renewalCompletion}%`,
        caption: `${lastMonth.renewalsCompleted} of ${lastMonth.renewalsDue}`,
        tone: 'success',
        ratio: renewalCompletion,
      },
    ],
    trend: periodTrend.length >= 6 ? periodTrend : trend.slice(-6),
    expenditure,
    expenditureTotal,
    operational,
    departments,
    activity,
    insights,
  };
}
