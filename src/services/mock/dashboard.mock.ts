/**
 * Executive dashboard for demonstration mode. Every figure comes from the
 * compliance engine and the shared dataset: statuses from evaluations, the
 * trend from record history, and expenditure from recorded payments, per
 * currency.
 */
import type { ComplianceCategory, OperationalStatus, Priority } from '@/types/compliance';
import type {
  ActivityItem,
  DashboardFilters,
  DashboardPeriod,
  DashboardSummary,
  DepartmentCompliance,
  ExpenditureByCurrency,
  Insight,
  PriorityAction,
  RenewalItem,
  TrendPoint,
} from '@/types/dashboard';
import type { Vehicle } from '@/types/fleet';
import type { AuditEvent, ComplianceRecordView } from '@/types/records';
import { ROUTES } from '@/constants/routes';
import { COMPLIANCE_CATEGORY_LABEL } from '@/constants/labels';
import { emptyCounts, type Evaluation } from '@/domain/compliance';
import { itemComplianceRate } from '@/domain/intelligence';
import { formatMoney } from '@/domain/money';
import { summariseSpend } from '@/domain/finance';
import { addDays, toIsoDate } from '@/utils/dates';
import { auditTarget, evaluateVehicle, getDataset } from './db';
import { analyticsOptions, filterVehicles, scoreTrend, spendEntries } from './analytics.mock';

const PERIOD_MONTHS: Record<DashboardPeriod, number> = { '30d': 1, '90d': 3, '6m': 6, '12m': 12 };
const PERIOD_DAYS: Record<DashboardPeriod, number> = { '30d': 30, '90d': 90, '6m': 182, '12m': 365 };

const CATEGORY_ACTION: Record<ComplianceCategory, string> = {
  vehicle_licence: 'Record renewal',
  road_user_charge: 'Record payment',
  toll_card: 'Record renewal',
  insurance: 'Update policy',
  roadworthiness: 'Record inspection',
  permit: 'Record renewal',
  driver_licence: 'Update licence',
  defensive_driving: 'Update certificate',
  medical_certificate: 'Update certificate',
  documentation: 'Upload document',
};

/** Opens the record's update form on the vehicle's compliance profile. */
const recordActionPath = (vehicleId: string, recordId: string) => `${ROUTES.complianceProfiles}/${vehicleId}?record=${recordId}`;

function priorityFor(category: ComplianceCategory, daysRemaining: number): Priority {
  if (daysRemaining < 0) return category === 'vehicle_licence' || category === 'insurance' ? 'critical' : 'high';
  if (daysRemaining <= 7) return 'high';
  if (daysRemaining <= 14) return 'medium';
  return 'low';
}

const MONTH_FMT = new Intl.DateTimeFormat('en-GB', { month: 'short', timeZone: 'UTC' });
const compact = (amount: number, currency: ExpenditureByCurrency['currency']) => {
  const n = new Intl.NumberFormat('en-GB', { notation: 'compact', maximumFractionDigits: 1 }).format(amount);
  return currency === 'USD' ? `US$${n}` : `ZWG ${n}`;
};

interface Scored {
  vehicle: Vehicle;
  evaluation: Evaluation<ComplianceRecordView>;
}

export function buildMockDashboard(organisationId: string, period: DashboardPeriod, filters: DashboardFilters = {}, now: Date = new Date()): DashboardSummary {
  const ds = getDataset(organisationId);
  const vehicles = filterVehicles(ds, filters);
  const scored: Scored[] = vehicles.map((vehicle) => ({ vehicle, evaluation: evaluateVehicle(ds, vehicle, now) }));
  const items = scored.flatMap((s) => s.evaluation.items.filter((i) => i.scored).map((i) => ({ ...i, vehicle: s.vehicle })));
  const records = items.flatMap((i) => i.records.map((r) => ({ ...r, vehicle: i.vehicle })));

  // ---- Statuses ----
  const counts = emptyCounts();
  items.forEach((i) => counts[i.status]++);
  const compliantVehicles = scored.filter((s) => s.evaluation.status === 'compliant').length;
  const attentionVehicles = scored.filter((s) => s.evaluation.status !== 'compliant').length;
  const distribution = (['compliant', 'expiring', 'pending', 'rejected', 'overdue', 'missing'] as const).map((status) => ({ status, count: counts[status] }));
  const readinessRaw = itemComplianceRate(scored.map((s) => s.evaluation));
  const rate = readinessRaw.rate;

  // ---- Trend from record history ----
  const months = Math.max(PERIOD_MONTHS[period], 6);
  const history = scoreTrend(ds, filters, months, now);
  const ids = new Set(vehicles.map((v) => v.id));
  const vehicleRecords = ds.records.filter((r) => r.vehicleId && ids.has(r.vehicleId));
  const trend: TrendPoint[] = history.map((p) => {
    const month = p.date.slice(0, 7);
    const due = vehicleRecords.filter((r) => r.expiryDate.slice(0, 7) === month);
    return {
      month: MONTH_FMT.format(new Date(`${p.date}T12:00:00Z`)),
      date: p.date,
      complianceRate: p.itemRate,
      renewalsDue: due.length,
      renewalsCompleted: due.filter((r) => !!r.supersededById).length,
    };
  });
  const periodTrend = trend.slice(-Math.max(PERIOD_MONTHS[period] + 1, 2));
  const rateStart = periodTrend[0]?.complianceRate ?? rate;
  const rateChange = Math.round((rate - rateStart) * 10) / 10;
  const prevMonth = trend[trend.length - 2];

  // ---- Fleet growth within the period ----
  const periodStart = addDays(now, -PERIOD_DAYS[period]);
  const addedInPeriod = vehicles.filter((v) => new Date(v.createdAt) >= periodStart).length;
  const fleetChange = Math.round((addedInPeriod / Math.max(vehicles.length - addedInPeriod, 1)) * 1000) / 10;

  // ---- Priority actions: expired, missing, rejected and soon-due requirements ----
  const missingDocs = records.filter((r) => r.documentCount === 0);
  const priorityActions: PriorityAction[] = [];
  for (const i of items) {
    if (i.status === 'missing') {
      priorityActions.push({
        id: `pa-missing-${i.vehicle.id}-${i.category}`,
        vehicleId: i.vehicle.id,
        registration: i.vehicle.registration,
        fleetNumber: i.vehicle.fleetNumber,
        category: i.category,
        issue: `${COMPLIANCE_CATEGORY_LABEL[i.category]} not on record`,
        dueDate: toIsoDate(now),
        daysRemaining: 0,
        priority: i.category === 'vehicle_licence' || i.category === 'insurance' ? 'critical' : 'high',
        status: 'missing',
        actionLabel: 'Add record',
        actionPath: `${ROUTES.complianceProfiles}/${i.vehicle.id}`,
      });
      continue;
    }
    for (const r of i.records) {
      if (r.status === 'rejected') {
        priorityActions.push({ id: `pa-rej-${r.id}`, vehicleId: i.vehicle.id, registration: i.vehicle.registration, fleetNumber: i.vehicle.fleetNumber, category: r.category, issue: `${COMPLIANCE_CATEGORY_LABEL[r.category]} document rejected`, dueDate: r.expiryDate, daysRemaining: r.daysRemaining, priority: 'high', status: 'rejected', actionLabel: 'Correct record', actionPath: recordActionPath(i.vehicle.id, r.id) });
      } else if (r.daysRemaining <= 14) {
        priorityActions.push({
          id: `pa-${r.id}`,
          vehicleId: i.vehicle.id,
          registration: i.vehicle.registration,
          fleetNumber: i.vehicle.fleetNumber,
          category: r.category,
          issue: r.daysRemaining < 0 ? `${COMPLIANCE_CATEGORY_LABEL[r.category]} expired` : `${COMPLIANCE_CATEGORY_LABEL[r.category]} expires soon`,
          dueDate: r.expiryDate,
          daysRemaining: r.daysRemaining,
          priority: priorityFor(r.category, r.daysRemaining),
          status: r.status,
          actionLabel: CATEGORY_ACTION[r.category],
          actionPath: recordActionPath(i.vehicle.id, r.id),
        });
      }
    }
  }
  const RANK: Record<Priority, number> = { critical: 0, high: 1, medium: 2, low: 3 };
  priorityActions.sort((a, b) => RANK[a.priority] - RANK[b.priority] || a.daysRemaining - b.daysRemaining);
  for (const r of missingDocs.slice(0, 4)) {
    priorityActions.push({
      id: `pa-doc-${r.id}`,
      vehicleId: r.vehicle.id,
      registration: r.vehicle.registration,
      fleetNumber: r.vehicle.fleetNumber,
      category: 'documentation',
      issue: `Missing ${COMPLIANCE_CATEGORY_LABEL[r.category].toLowerCase()} document`,
      dueDate: r.expiryDate,
      daysRemaining: r.daysRemaining,
      priority: 'medium',
      status: r.status,
      actionLabel: 'Upload document',
      actionPath: recordActionPath(r.vehicle.id, r.id),
    });
  }

  // ---- Renewals within 90 days (including overdue) ----
  const renewals: RenewalItem[] = records
    .filter((r) => r.daysRemaining <= 90)
    .sort((a, b) => a.daysRemaining - b.daysRemaining)
    .map((r) => ({
      id: `rn-${r.id}`,
      recordId: r.id,
      vehicleId: r.vehicle.id,
      vehicleLabel: `${r.vehicle.make} ${r.vehicle.model}`,
      registration: r.vehicle.registration,
      fleetNumber: r.vehicle.fleetNumber,
      department: r.vehicle.department,
      category: r.category,
      expiryDate: r.expiryDate,
      daysRemaining: r.daysRemaining,
      status: r.status,
      assignedOfficer: r.officer,
    }));

  // ---- Expenditure: recorded payments in the period, per currency ----
  const from = toIsoDate(periodStart);
  const to = toIsoDate(now);
  const spend = spendEntries(ds).entries.filter((e) => e.date >= from && e.date <= to && e.vehicleId && ids.has(e.vehicleId));
  const expenditure: ExpenditureByCurrency[] = summariseSpend(spend).map((s) => ({ currency: s.currency, total: s.total, outstanding: s.outstanding, byCategory: s.byCategory.map(({ key, label, amount }) => ({ key, label, amount })) }));

  // ---- Operational status ----
  const opOrder: OperationalStatus[] = ['in_operation', 'in_transit', 'standby', 'workshop', 'off_road'];
  const operational = opOrder.map((status) => ({ status, count: vehicles.filter((v) => v.operationalStatus === status).length }));

  // ---- Departments ----
  const deptNames = [...new Set(vehicles.map((v) => v.department))];
  const departments: DepartmentCompliance[] = deptNames
    .map((department) => {
      const dv = scored.filter((s) => s.vehicle.department === department);
      const compliant = dv.filter((s) => s.evaluation.status === 'compliant').length;
      return {
        department,
        vehicles: dv.length,
        compliant,
        rate: Math.round((compliant / dv.length) * 100),
        outstandingDocuments: missingDocs.filter((r) => r.vehicle.department === department).length,
      };
    })
    .sort((a, b) => a.rate - b.rate);

  // ---- Activity (latest audit events for the filtered vehicles) ----
  const ACTIVITY_TYPE: Partial<Record<AuditEvent['action'], ActivityItem['type']>> = {
    created: 'vehicle_created',
    renewed: 'renewal_completed',
    document_uploaded: 'document_uploaded',
    updated: 'record_updated',
    verified: 'record_updated',
    assigned: 'record_updated',
    unassigned: 'record_updated',
    status_changed: 'record_updated',
  };
  const filtered = !!(filters.department || filters.vehicleType);
  const activity: ActivityItem[] = ds.audit
    .filter((e) => !filtered || (e.vehicleId != null && ids.has(e.vehicleId)))
    .slice(0, 9)
    .map((e) => ({
      id: e.id,
      type: e.action === 'created' && e.entity === 'driver' ? 'user_invited' : (ACTIVITY_TYPE[e.action] ?? 'record_updated'),
      actor: e.actor,
      actorRole: e.actorRole,
      description: e.summary,
      target: auditTarget(ds, e),
      occurredAt: e.at,
    }));

  // ---- Insights: derived from the figures above ----
  const insights: Insight[] = [];
  if (Math.abs(rateChange) >= 0.5) {
    insights.push({
      id: 'in-trend',
      tone: rateChange > 0 ? 'positive' : 'attention',
      title: `Compliance rate ${rateChange > 0 ? 'up' : 'down'} ${Math.abs(rateChange).toFixed(1)} pts`,
      detail: `Item-level compliance moved from ${rateStart.toFixed(1)}% to ${rate.toFixed(1)}% over the selected period, calculated from record history.`,
      linkLabel: 'Open intelligence',
      linkPath: ROUTES.intelligence,
    });
  }
  const nonCompliantVehicles = scored.filter((s) => s.evaluation.status === 'overdue' || s.evaluation.status === 'missing').length;
  if (nonCompliantVehicles > 0) {
    const critical = priorityActions.filter((p) => p.priority === 'critical').length;
    insights.push({
      id: 'in-overdue',
      tone: 'critical',
      title: `${nonCompliantVehicles} vehicle${nonCompliantVehicles === 1 ? ' has' : 's have'} expired or missing items`,
      detail: `${critical} ${critical === 1 ? 'is an' : 'are'} expired or missing licence or insurance record${critical === 1 ? '' : 's'}. Resolve these before the vehicles are dispatched.`,
      linkLabel: 'Review alerts',
      linkPath: ROUTES.renewals,
    });
  }
  const next14 = records.filter((r) => r.daysRemaining >= 0 && r.daysRemaining <= 14).length;
  if (next14 > 0) {
    insights.push({ id: 'in-upcoming', tone: 'attention', title: `${next14} renewal${next14 === 1 ? '' : 's'} fall due in the next 14 days`, detail: 'Starting these renewals now avoids items lapsing into expired status.', linkLabel: 'Open renewals', linkPath: ROUTES.renewals });
  }
  if (counts.pending > 0) {
    insights.push({ id: 'in-pending', tone: 'info', title: `${counts.pending} item${counts.pending === 1 ? '' : 's'} awaiting verification`, detail: 'Uploaded records count as compliant only after they are verified against the original.', linkLabel: 'Open Document Centre', linkPath: ROUTES.documents });
  }
  const worstDocs = [...departments].sort((a, b) => b.outstandingDocuments - a.outstandingDocuments)[0];
  if (worstDocs && worstDocs.outstandingDocuments > 0) {
    insights.push({ id: 'in-docs', tone: 'info', title: `${worstDocs.department} has ${worstDocs.outstandingDocuments} missing documents`, detail: 'The most compliance records without supporting documents of any department.', linkLabel: 'Open Document Centre', linkPath: ROUTES.documents });
  }
  for (const e of expenditure) {
    const top = e.byCategory[0];
    if (!top || !e.total) continue;
    insights.push({
      id: `in-spend-${e.currency}`,
      tone: 'info',
      title: `${top.label} is the largest ${e.currency} cost`,
      detail: `${formatMoney({ amount: top.amount, currency: e.currency })} of ${formatMoney({ amount: e.total, currency: e.currency })} recorded in ${e.currency} in the period (${Math.round((top.amount / e.total) * 100)}%).`,
      linkLabel: 'Open Finance',
      linkPath: ROUTES.finance,
    });
  }

  const lastMonth = trend[trend.length - 1];
  const renewalCompletion = lastMonth && lastMonth.renewalsDue ? Math.round((lastMonth.renewalsCompleted / lastMonth.renewalsDue) * 100) : null;
  const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);

  return {
    organisationId,
    period,
    generatedAt: now.toISOString(),
    filters,
    options: analyticsOptions(ds),
    kpis: [
      { id: 'fleet', label: 'Total fleet assets', value: vehicles.length, change: fleetChange, changeIsGood: true, description: `${addedInPeriod} added` },
      { id: 'compliant', label: 'Compliant vehicles', value: compliantVehicles, description: `${pct(compliantVehicles, vehicles.length)}% of fleet` },
      { id: 'expiring', label: 'Expiring items', value: counts.expiring, description: `Due within ${ds.settings.policy.expiringWindowDays} days` },
      { id: 'overdue', label: 'Expired or missing', value: counts.overdue + counts.missing, description: `${counts.overdue} expired · ${counts.missing} missing` },
      {
        id: 'rate',
        label: 'Compliance rate',
        value: rate,
        unit: '%',
        change: prevMonth ? Math.round((rate - prevMonth.complianceRate) * 10) / 10 : undefined,
        changeIsGood: true,
        description: 'pts vs prior month end',
      },
    ],
    distribution,
    readiness: { rate, compliantItems: readinessRaw.compliant, totalItems: readinessRaw.total },
    priorityActions,
    renewals,
    indicators: [
      { id: 'rate', label: 'Fleet compliance rate', value: `${Math.round(rate)}%`, caption: 'of required items', tone: 'brand', ratio: rate },
      { id: 'attention', label: 'Vehicles requiring attention', value: String(attentionVehicles), caption: `of ${vehicles.length}`, tone: 'warning', ratio: pct(attentionVehicles, vehicles.length) },
      { id: 'upcoming', label: 'Upcoming renewals', value: String(counts.expiring), caption: `next ${ds.settings.policy.expiringWindowDays} days`, tone: 'brand' },
      { id: 'documents', label: 'Outstanding documentation', value: String(missingDocs.length), caption: 'records', tone: 'danger' },
      {
        id: 'spend',
        label: 'Compliance expenditure',
        value: expenditure.length ? expenditure.map((e) => compact(e.total, e.currency)).join(' · ') : 'None recorded',
        caption: 'in period, per currency',
        tone: 'neutral',
      },
      renewalCompletion == null
        ? { id: 'completion', label: 'Renewals completed this month', value: '—', caption: 'nothing due this month', tone: 'success' }
        : { id: 'completion', label: 'Renewals completed this month', value: `${renewalCompletion}%`, caption: `${lastMonth!.renewalsCompleted} of ${lastMonth!.renewalsDue}`, tone: 'success', ratio: renewalCompletion },
    ],
    trend: periodTrend.length >= 6 ? periodTrend : trend.slice(-6),
    expenditure,
    operational,
    departments,
    activity,
    insights,
  };
}
