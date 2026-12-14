/**
 * Report generation for demonstration mode. Uses the same engine, dataset
 * and helpers as every page, so a report always agrees with the screens.
 * Money is reported in its own currency; totals are per currency.
 */
import type { ReportCell, ReportColumn, ReportId, ReportParams, ReportResult } from '@/types/reports';
import { REPORTS } from '@/types/reports';
import { CURRENCIES } from '@/types/compliance';
import { COMPLIANCE_CATEGORY_LABEL, COMPLIANCE_STATUS_LABEL, ROLE_LABEL } from '@/constants/labels';
import { CLAIM_STATUS_LABEL, CLAIM_TYPE_LABEL, INSPECTION_RESULT_LABEL, INSPECTION_STATUS_LABEL, RECONCILIATION_LABEL } from '@/constants/operationsLabels';
import { RISK_LABEL } from '@/constants/statusStyles';
import { formatMoney, totalsByCurrency, type Money } from '@/domain/money';
import { groupScores } from '@/domain/intelligence';
import { summariseSpend } from '@/domain/finance';
import { aggregateScore } from '@/domain/compliance/evaluate';
import { ApiError } from '@/services/api/errors';
import { toIsoDate } from '@/utils/dates';
import { roleHas } from '@/domain/permissions';
import { mockDelay } from './delay';
import { auditTarget, currentActor, currentRole, evaluateDriver, evaluateVehicle, getDataset, newId, recordAudit, requirePermission } from './db';
import { MOCK_ORGANISATIONS } from './data/organisations';
import { currentSubjects, driverLabelOf, filterDrivers, filterVehicles, spendEntries } from './analytics.mock';
import type { MockDataset } from './data/generate';
import { assertModule } from './platformStore';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const day = (iso: string) => iso.slice(0, 10);
const col = (key: string, label: string, align: ReportColumn['align'] = 'left'): ReportColumn => ({ key, label, align });
const moneyTotals = (items: Money[]) => {
  const t = totalsByCurrency(items);
  const parts = CURRENCIES.filter((c) => items.some((m) => m.currency === c)).map((c) => formatMoney({ amount: t[c], currency: c }));
  return parts.length ? parts.join(' · ') : 'None';
};

type Built = Pick<ReportResult, 'summary' | 'columns' | 'rows' | 'notes'>;

function describe(def: (typeof REPORTS)[number], p: ReportParams): string {
  const parts: string[] = [];
  if (def.uses.scope) parts.push(p.department ? `Department: ${p.department}` : 'All departments', p.vehicleType ? `Vehicle type: ${p.vehicleType}` : 'All vehicle types');
  if (def.uses.dateRange) parts.push(`Period: ${p.from} to ${p.to}`);
  if (def.uses.horizon) parts.push(`Horizon: next ${p.horizon} days and overdue`);
  return parts.join(' · ');
}

const builders: Record<ReportId, (ds: MockDataset, p: ReportParams, now: Date) => Built> = {
  fleet_compliance(ds, p, now) {
    const rows = filterVehicles(ds, p).map((v) => {
      const e = evaluateVehicle(ds, v, now);
      return { v, e };
    });
    rows.sort((a, b) => a.e.score - b.e.score);
    return {
      summary: [
        { label: 'Vehicles', value: String(rows.length) },
        { label: 'Fleet score', value: aggregateScore(rows.map((r) => r.e.score)).toFixed(1) },
        { label: 'Fully compliant', value: String(rows.filter((r) => r.e.status === 'compliant').length) },
        { label: 'Critical risk', value: String(rows.filter((r) => r.e.risk === 'critical').length) },
      ],
      columns: [col('reg', 'Registration'), col('fleet', 'Fleet no.'), col('type', 'Type'), col('dept', 'Department'), col('score', 'Score', 'right'), col('status', 'Status'), col('risk', 'Risk'), col('expired', 'Expired', 'right'), col('missing', 'Missing', 'right'), col('expiring', 'Expiring', 'right'), col('pending', 'Unverified', 'right')],
      rows: rows.map(({ v, e }) => [v.registration, v.fleetNumber, v.type, v.department, e.score, COMPLIANCE_STATUS_LABEL[e.status], RISK_LABEL[e.risk], e.counts.overdue, e.counts.missing, e.counts.expiring, e.counts.pending]),
      notes: ['Scores use the organisation’s compliance rules. Uploaded records count as compliant only after verification.'],
    };
  },
  department_compliance(ds, p, now) {
    const subjects = currentSubjects(ds, p, now);
    const groups = groupScores(subjects, (s) => s.department);
    return {
      summary: [
        { label: 'Departments', value: String(groups.length) },
        { label: 'Organisation score', value: aggregateScore(subjects.map((s) => s.evaluation.score)).toFixed(1) },
        { label: 'Vehicles and drivers', value: String(subjects.length) },
      ],
      columns: [col('dept', 'Department'), col('score', 'Score', 'right'), col('subjects', 'Vehicles and drivers', 'right'), col('full', 'Fully compliant', 'right'), col('critical', 'Critical', 'right'), col('high', 'High', 'right'), col('medium', 'Medium', 'right'), col('actions', 'Items to act on', 'right')],
      rows: groups.map((g) => [g.key, g.score, g.subjects, g.fullyCompliant, g.risk.critical, g.risk.high, g.risk.medium, g.actionItems]),
      notes: ['Department scores are the plain average of the vehicle and driver scores in the department.'],
    };
  },
  renewals_due(ds, p, now) {
    const horizon = p.horizon ?? 30;
    const rows: { cells: ReportCell[]; days: number }[] = [];
    const add = (subject: string, dept: string, items: ReturnType<typeof evaluateVehicle>['items']) => {
      for (const i of items) {
        if (!i.scored) continue;
        for (const r of i.records) {
          if (r.daysRemaining > horizon) continue;
          rows.push({ days: r.daysRemaining, cells: [subject, dept, COMPLIANCE_CATEGORY_LABEL[r.category], r.reference, r.issuer, r.expiryDate, r.daysRemaining, COMPLIANCE_STATUS_LABEL[r.status], r.officer] });
        }
      }
    };
    for (const v of filterVehicles(ds, p)) add(`${v.registration} (${v.fleetNumber})`, v.department, evaluateVehicle(ds, v, now).items);
    for (const d of filterDrivers(ds, p)) add(driverLabelOf(d), d.department, evaluateDriver(ds, d, now).items);
    rows.sort((a, b) => a.days - b.days);
    return {
      summary: [
        { label: 'Overdue', value: String(rows.filter((r) => r.days < 0).length) },
        { label: 'Due within 14 days', value: String(rows.filter((r) => r.days >= 0 && r.days <= 14).length) },
        { label: `Due within ${horizon} days`, value: String(rows.filter((r) => r.days >= 0).length) },
      ],
      columns: [col('subject', 'Vehicle or driver'), col('dept', 'Department'), col('cat', 'Requirement'), col('ref', 'Reference'), col('issuer', 'Issuer'), col('expiry', 'Expiry'), col('days', 'Days left', 'right'), col('status', 'Status'), col('officer', 'Officer')],
      rows: rows.map((r) => r.cells),
      notes: ['Negative days are days since expiry.'],
    };
  },
  outstanding_documents(ds, p, now) {
    const rows: ReportCell[][] = [];
    const add = (subject: string, dept: string, items: ReturnType<typeof evaluateVehicle>['items']) => {
      for (const i of items) {
        if (!i.scored) continue;
        if (i.status === 'missing') rows.push([subject, dept, COMPLIANCE_CATEGORY_LABEL[i.category], 'Missing', 'Required and not on record', '']);
        for (const r of i.records) {
          if (r.status === 'rejected') rows.push([subject, dept, COMPLIANCE_CATEGORY_LABEL[r.category], 'Rejected', r.rejectionReason ?? 'Rejected at verification', r.reference]);
          else if (r.status === 'pending') rows.push([subject, dept, COMPLIANCE_CATEGORY_LABEL[r.category], 'Awaiting verification', 'On file, not yet verified', r.reference]);
          if (r.documentCount === 0) rows.push([subject, dept, COMPLIANCE_CATEGORY_LABEL[r.category], 'No document', 'Record has no supporting document', r.reference]);
        }
      }
    };
    for (const v of filterVehicles(ds, p)) add(`${v.registration} (${v.fleetNumber})`, v.department, evaluateVehicle(ds, v, now).items);
    for (const d of filterDrivers(ds, p)) add(driverLabelOf(d), d.department, evaluateDriver(ds, d, now).items);
    const count = (s: string) => String(rows.filter((r) => r[3] === s).length);
    return {
      summary: [
        { label: 'Missing', value: count('Missing') },
        { label: 'Rejected', value: count('Rejected') },
        { label: 'Awaiting verification', value: count('Awaiting verification') },
        { label: 'No document', value: count('No document') },
      ],
      columns: [col('subject', 'Vehicle or driver'), col('dept', 'Department'), col('cat', 'Requirement'), col('issue', 'Issue'), col('detail', 'Detail'), col('ref', 'Reference')],
      rows,
      notes: [],
    };
  },
  driver_compliance(ds, p, now) {
    const list = filterDrivers(ds, p).map((d) => ({ d, e: evaluateDriver(ds, d, now) }));
    list.sort((a, b) => a.e.score - b.e.score);
    const statusOf = (e: (typeof list)[number]['e'], c: 'driver_licence' | 'defensive_driving' | 'medical_certificate') => {
      const i = e.items.find((x) => x.category === c);
      if (!i) return 'Not applicable';
      if (!i.scored && i.status === 'missing') return 'Not held (optional)';
      return COMPLIANCE_STATUS_LABEL[i.status];
    };
    return {
      summary: [
        { label: 'Active drivers', value: String(list.length) },
        { label: 'Driver score', value: list.length ? aggregateScore(list.map((x) => x.e.score)).toFixed(1) : '—' },
        { label: 'Fully compliant', value: String(list.filter((x) => x.e.status === 'compliant').length) },
      ],
      columns: [col('name', 'Driver'), col('emp', 'Employee no.'), col('dept', 'Department'), col('classes', 'Licence classes'), col('score', 'Score', 'right'), col('status', 'Status'), col('licence', 'Licence'), col('defensive', 'Defensive driving'), col('medical', 'Medical')],
      rows: list.map(({ d, e }) => [driverLabelOf(d), d.employeeNumber, d.department, d.licenceClasses.join(', '), e.score, COMPLIANCE_STATUS_LABEL[e.status], statusOf(e, 'driver_licence'), statusOf(e, 'defensive_driving'), statusOf(e, 'medical_certificate')]),
      notes: p.vehicleType ? ['Drivers are not filtered by vehicle type, so none are listed for a vehicle-type filter.'] : [],
    };
  },
  insurance_register(ds, p, now) {
    const rows: ReportCell[][] = [];
    const premiums: Money[] = [];
    for (const v of filterVehicles(ds, p)) {
      for (const i of evaluateVehicle(ds, v, now).items.filter((x) => x.category === 'insurance')) {
        if (i.records.length === 0 && i.scored) rows.push([v.registration, v.department, '—', '—', '—', '', '', '', 'Missing', 0]);
        for (const r of i.records) {
          const premium = r.details.premium != null ? { amount: r.details.premium, currency: r.details.currency ?? 'USD' } : null;
          if (premium) premiums.push(premium);
          const claims = ds.claims.filter((c) => c.policyRecordId === r.id).length;
          rows.push([v.registration, v.department, r.details.insurer ?? r.issuer, r.details.policyNumber ?? r.reference, r.details.coverType ?? '', premium?.currency ?? '', premium?.amount ?? '', r.expiryDate, COMPLIANCE_STATUS_LABEL[r.status], claims]);
        }
      }
    }
    return {
      summary: [
        { label: 'Policies', value: String(rows.filter((r) => r[8] !== 'Missing').length) },
        { label: 'Vehicles without cover', value: String(rows.filter((r) => r[8] === 'Missing').length) },
        { label: 'Premiums', value: moneyTotals(premiums) },
      ],
      columns: [col('reg', 'Registration'), col('dept', 'Department'), col('insurer', 'Insurer'), col('policy', 'Policy number'), col('cover', 'Cover'), col('cur', 'Currency'), col('premium', 'Premium', 'right'), col('expiry', 'Expiry'), col('status', 'Status'), col('claims', 'Claims', 'right')],
      rows,
      notes: ['CHENGETA records policies held with insurers. It does not provide insurance cover.'],
    };
  },
  claims_register(ds, p) {
    const ids = new Set(filterVehicles(ds, p).map((v) => v.id));
    const list = ds.claims.filter((c) => ids.has(c.vehicleId) && c.reportedDate >= p.from! && c.reportedDate <= p.to!).sort((a, b) => b.reportedDate.localeCompare(a.reportedDate));
    const vehicles = new Map(ds.vehicles.map((v) => [v.id, v]));
    return {
      summary: [
        { label: 'Claims', value: String(list.length) },
        { label: 'Claimed', value: moneyTotals(list.map((c) => c.amountClaimed)) },
        { label: 'Settled', value: moneyTotals(list.flatMap((c) => (c.amountSettled ? [c.amountSettled] : []))) },
      ],
      columns: [col('no', 'Claim no.'), col('reg', 'Vehicle'), col('type', 'Type'), col('incident', 'Incident'), col('reported', 'Reported'), col('status', 'Status'), col('cur', 'Currency'), col('claimed', 'Claimed', 'right'), col('settled', 'Settled', 'right')],
      rows: list.map((c) => [c.claimNumber, vehicles.get(c.vehicleId)?.registration ?? '—', CLAIM_TYPE_LABEL[c.type], c.incidentDate, c.reportedDate, CLAIM_STATUS_LABEL[c.status], c.amountClaimed.currency, c.amountClaimed.amount, c.amountSettled?.amount ?? '']),
      notes: ['Settled amounts are recorded as reported by the insurer.'],
    };
  },
  toll_expenditure(ds, p) {
    const vehicles = filterVehicles(ds, p);
    const ids = new Set(vehicles.map((v) => v.id));
    const scoped = !!(p.department || p.vehicleType);
    const tx = ds.transactions.filter((t) => t.category !== 'card_top_up' && day(t.date) >= p.from! && day(t.date) <= p.to! && (!scoped || (t.vehicleId && ids.has(t.vehicleId))));
    const rows: ReportCell[][] = [];
    const byKey = new Map<string, typeof tx>();
    for (const t of tx) {
      const k = `${t.vehicleId ?? 'unmatched'}|${t.amount.currency}`;
      byKey.set(k, [...(byKey.get(k) ?? []), t]);
    }
    const vmap = new Map(ds.vehicles.map((v) => [v.id, v]));
    for (const [k, list] of byKey) {
      const [vid, cur] = k.split('|') as [string, string];
      const v = vmap.get(vid);
      const counted = list.filter((t) => t.reconciliation !== 'disputed' && t.reconciliation !== 'excluded');
      rows.push([v ? v.registration : 'Not matched to a vehicle', v?.department ?? '—', cur, list.length, Math.round(counted.reduce((s, t) => s + t.amount.amount, 0) * 100) / 100, list.filter((t) => t.reconciliation === 'unmatched').length, list.filter((t) => t.reconciliation === 'disputed').length, list.filter((t) => t.reconciliation === 'excluded').length]);
    }
    rows.sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    const counted = tx.filter((t) => t.reconciliation !== 'disputed' && t.reconciliation !== 'excluded');
    return {
      summary: [
        { label: 'Transactions', value: String(tx.length) },
        { label: 'Expenditure', value: moneyTotals(counted.map((t) => t.amount)) },
        { label: RECONCILIATION_LABEL.unmatched, value: String(tx.filter((t) => t.reconciliation === 'unmatched').length) },
        { label: RECONCILIATION_LABEL.disputed, value: String(tx.filter((t) => t.reconciliation === 'disputed').length) },
      ],
      columns: [col('reg', 'Vehicle'), col('dept', 'Department'), col('cur', 'Currency'), col('n', 'Transactions', 'right'), col('amount', 'Expenditure', 'right'), col('unmatched', 'Unmatched', 'right'), col('disputed', 'Disputed', 'right'), col('excluded', 'Excluded', 'right')],
      rows,
      notes: ['Disputed and excluded transactions are not counted as expenditure. Card top-ups are not counted again. No account balances are shown: CHENGETA has no connected provider account.'],
    };
  },
  inspection_history(ds, p) {
    const ids = new Set(filterVehicles(ds, p).map((v) => v.id));
    const vmap = new Map(ds.vehicles.map((v) => [v.id, v]));
    const list = ds.inspections
      .filter((i) => ids.has(i.vehicleId))
      .filter((i) => {
        const d = i.completedDate ?? i.scheduledDate;
        return d >= p.from! && d <= p.to!;
      })
      .sort((a, b) => (b.completedDate ?? b.scheduledDate).localeCompare(a.completedDate ?? a.scheduledDate));
    return {
      summary: [
        { label: 'Inspections', value: String(list.length) },
        { label: 'Passed', value: String(list.filter((i) => i.result === 'pass' || i.result === 'conditional').length) },
        { label: 'Failed', value: String(list.filter((i) => i.result === 'fail').length) },
        { label: 'Open corrective actions', value: String(list.reduce((n, i) => n + i.defects.filter((d) => d.status === 'open').length, 0)) },
      ],
      columns: [col('reg', 'Vehicle'), col('date', 'Date'), col('station', 'Station'), col('booking', 'Booking ref.'), col('status', 'Status'), col('result', 'Result'), col('cert', 'Certificate ref.'), col('defects', 'Defects', 'right'), col('open', 'Open actions', 'right'), col('re', 'Re-inspection')],
      rows: list.map((i) => [vmap.get(i.vehicleId)?.registration ?? '—', i.completedDate ?? i.scheduledDate, i.station, i.bookingReference, INSPECTION_STATUS_LABEL[i.status], i.result ? INSPECTION_RESULT_LABEL[i.result] : '', i.certificateReference ?? '', i.defects.length, i.defects.filter((d) => d.status === 'open').length, i.reinspectionOfId ? 'Yes' : '']),
      notes: ['Results and certificate references are recorded from documents issued by the Vehicle Inspection Department. CHENGETA does not issue certificates or approve inspections.'],
    };
  },
  compliance_expenditure(ds, p) {
    const ids = new Set(filterVehicles(ds, p).map((v) => v.id));
    const drivers = new Set(filterDrivers(ds, p).map((d) => d.id));
    const scoped = !!(p.department || p.vehicleType);
    const list = spendEntries(ds).entries.filter((e) => e.date >= p.from! && e.date <= p.to! && (!scoped || (e.vehicleId ? ids.has(e.vehicleId) : e.driverId ? drivers.has(e.driverId) : false)));
    const sums = summariseSpend(list);
    const rows: ReportCell[][] = [];
    for (const s of sums) {
      for (const c of s.byCategory) rows.push(['Category', c.label, s.currency, c.entries, c.amount]);
      for (const d of s.byDepartment) rows.push(['Department', d.label, s.currency, d.entries, d.amount]);
    }
    return {
      summary: [...sums.map((s) => ({ label: `Total ${s.currency}`, value: formatMoney({ amount: s.total, currency: s.currency }) })), ...sums.map((s) => ({ label: `Outstanding ${s.currency}`, value: formatMoney({ amount: s.outstanding, currency: s.currency }) }))],
      columns: [col('group', 'Grouping'), col('label', 'Category or department'), col('cur', 'Currency'), col('n', 'Payments', 'right'), col('amount', 'Amount', 'right')],
      rows,
      notes: ['USD and ZWG are reported separately and never added together. CHENGETA records payments; it does not process them or hold funds.'],
    };
  },
  audit_trail(ds, p) {
    const list = ds.audit.filter((e) => day(e.at) >= p.from! && day(e.at) <= p.to!);
    return {
      summary: [
        { label: 'Events', value: String(list.length) },
        { label: 'People', value: String(new Set(list.map((e) => e.actor)).size) },
      ],
      columns: [col('at', 'When'), col('actor', 'Who'), col('role', 'Role'), col('action', 'Action'), col('target', 'Subject'), col('summary', 'Description')],
      rows: list.map((e) => [e.at.replace('T', ' ').slice(0, 16), e.actor, e.actorRole, e.action.replace(/_/g, ' '), auditTarget(ds, e), `${e.actor} ${e.summary}`]),
      notes: ['The audit trail is append-only. Entries cannot be edited or deleted.'],
    };
  },
};

function validate(id: ReportId, params: ReportParams) {
  const def = REPORTS.find((r) => r.id === id);
  if (!def) throw new ApiError(404, { code: 'not_found', message: 'Report was not found.' });
  if (def.permission && !roleHas(currentRole(), def.permission)) throw new ApiError(403, { code: 'forbidden', message: 'Your role does not allow this report.' });
  const p: ReportParams = { ...params };
  if (def.uses.dateRange) {
    if (!p.from || !p.to || !DATE_RE.test(p.from) || !DATE_RE.test(p.to) || p.from > p.to) throw new ApiError(422, { code: 'validation_error', message: 'Choose a valid date range.' });
  }
  if (def.uses.horizon) {
    p.horizon = Math.min(Math.max(Math.round(p.horizon ?? 30), 1), 365);
  }
  return { def, p };
}

export const mockReportService = {
  async run(orgId: string, id: ReportId, params: ReportParams): Promise<ReportResult> {
    assertModule(orgId, 'reports');
    const { def, p } = validate(id, params);
    const ds = getDataset(orgId);
    const now = new Date();
    const built = builders[id](ds, p, now);
    return mockDelay(
      {
        id,
        title: def.title,
        organisationName: MOCK_ORGANISATIONS.find((o) => o.id === orgId)?.name ?? orgId,
        generatedAt: now.toISOString(),
        generatedBy: `${currentActor().name}${currentRole() ? ` (${ROLE_LABEL[currentRole()!]})` : ''}`,
        parameters: describe(def, p),
        ...built,
      },
      300,
    );
  },
  /** Exports are audited. The file itself is built in the browser from the report just generated. */
  async recordExport(orgId: string, id: ReportId, format: 'csv' | 'pdf', rows: number): Promise<void> {
    requirePermission('reports:export');
    const def = REPORTS.find((r) => r.id === id);
    if (!def) throw new ApiError(404, { code: 'not_found', message: 'Report was not found.' });
    if (def.permission && !roleHas(currentRole(), def.permission)) throw new ApiError(403, { code: 'forbidden', message: 'Your role does not allow this report.' });
    recordAudit(orgId, { entity: 'report', entityId: newId('rep'), vehicleId: null, driverId: null, action: 'exported', summary: `exported the ${def.title.toLowerCase()} report as ${format.toUpperCase()} (${rows} rows, ${toIsoDate(new Date())}).` });
    return mockDelay(undefined, 100);
  },
};
