/**
 * Intelligence, finance and workflow services for demonstration mode.
 * Every figure is calculated from the shared dataset with the shared domain
 * functions, the same ones the backend uses. Past scores are recalculated
 * from record history (issue, renewal and verification dates); nothing is
 * estimated or randomised.
 */
import type { ComplianceCategory } from '@/types/compliance';
import { DRIVER_CATEGORIES, VEHICLE_CATEGORIES } from '@/types/compliance';
import type { ComplianceRecord } from '@/types/records';
import type { Driver, Vehicle } from '@/types/fleet';
import type {
  AnalyticsFilters,
  ExchangeRateInput,
  FinanceFilters,
  FinanceOverview,
  IntelligenceFilters,
  IntelligenceOverview,
  RecordedExchangeRate,
  RiskSubject,
  ScorePoint,
  WorkflowView,
} from '@/types/intelligence';
import { driverRequirementLevels, evaluate, vehicleRequirementLevels, type EvaluableRecord, type Evaluation } from '@/domain/compliance';
import { aggregateScore } from '@/domain/compliance/evaluate';
import { monthEnds, recordsInEffect, verificationAsOf } from '@/domain/history';
import { categoryImpact, emptyRisk, groupScores, itemComplianceRate, riskRanking, type ScoredSubject } from '@/domain/intelligence';
import { summariseSpend, type SpendEntry } from '@/domain/finance';
import { CURRENCIES } from '@/types/compliance';
import {
  cancelWorkflow,
  completeStep,
  startWorkflow,
  WorkflowError,
  type WorkflowInstance,
  type WorkflowTemplate,
} from '@/domain/workflows';
import { COMPLIANCE_CATEGORY_LABEL } from '@/constants/labels';
import { TRANSACTION_CATEGORY_LABEL } from '@/constants/operationsLabels';
import { ROUTES } from '@/constants/routes';
import { ApiError } from '@/services/api/errors';
import { toIsoDate } from '@/utils/dates';
import { mockDelay } from './delay';
import { currentActor, currentRole, evaluateDriver, evaluateVehicle, getDataset, newId, policyOf, recordAudit, requirePermission } from './db';
import type { MockDataset } from './data/generate';
import { syncAlerts } from './operations.mock';
import { assertModule } from './platformStore';

const label = (c: ComplianceCategory) => COMPLIANCE_CATEGORY_LABEL[c];
const day = (iso: string) => iso.slice(0, 10);

export function analyticsOptions(ds: MockDataset) {
  return {
    departments: [...new Set(ds.vehicles.map((v) => v.department))].sort(),
    vehicleTypes: [...new Set(ds.vehicles.map((v) => v.type))].sort(),
  };
}

export function filterVehicles(ds: MockDataset, f: AnalyticsFilters): Vehicle[] {
  return ds.vehicles.filter((v) => (!f.department || v.department === f.department) && (!f.vehicleType || v.type === f.vehicleType));
}

/** Drivers are filtered by department only; a vehicle-type filter leaves drivers out. */
export function filterDrivers(ds: MockDataset, f: AnalyticsFilters): Driver[] {
  if (f.vehicleType) return [];
  return ds.drivers.filter((d) => d.status !== 'inactive' && (!f.department || d.department === f.department));
}

export const vehicleLabelOf = (v: Vehicle) => `${v.registration} · ${v.fleetNumber}`;
export const driverLabelOf = (d: Driver) => `${d.firstName} ${d.lastName}`;

/** Current evaluations, identical to what profiles and registers show. */
export function currentSubjects(ds: MockDataset, f: AnalyticsFilters, now = new Date()): ScoredSubject[] {
  return [
    ...filterVehicles(ds, f).map((v) => ({ id: v.id, kind: 'vehicle' as const, label: vehicleLabelOf(v), department: v.department, group: v.type, evaluation: evaluateVehicle(ds, v, now) as Evaluation })),
    ...filterDrivers(ds, f).map((d) => ({ id: d.id, kind: 'driver' as const, label: driverLabelOf(d), department: d.department, group: 'Driver', evaluation: evaluateDriver(ds, d, now) as Evaluation })),
  ];
}

/** Evaluations as they stood at the end of `asOf`, from record history. */
function subjectsAsOf(ds: MockDataset, f: AnalyticsFilters, asOf: string, byVehicle: Map<string, ComplianceRecord[]>, byDriver: Map<string, ComplianceRecord[]>, docsByRecord: Map<string, { uploadedAt: string; deletedAt?: string }[]>): ScoredSubject[] {
  const at = new Date(`${asOf}T21:59:00Z`); // End of the day in Harare.
  const policy = policyOf(ds);
  const toEvaluable = (rs: ComplianceRecord[]): EvaluableRecord[] =>
    recordsInEffect(rs, asOf).map((r) => ({
      id: r.id,
      category: r.category,
      expiryDate: r.expiryDate,
      verification: verificationAsOf(r, asOf),
      documentCount: (docsByRecord.get(r.id) ?? []).filter((d) => day(d.uploadedAt) <= asOf && !(d.deletedAt && day(d.deletedAt) <= asOf)).length,
    }));
  const vehicles = filterVehicles(ds, f)
    .filter((v) => day(v.createdAt) <= asOf)
    .map((v) => ({
      id: v.id,
      kind: 'vehicle' as const,
      label: vehicleLabelOf(v),
      department: v.department,
      group: v.type,
      evaluation: evaluate(toEvaluable(byVehicle.get(v.id) ?? []), vehicleRequirementLevels(policy, v.type, v.requirementOverrides), policy, at, label),
    }));
  const drivers = filterDrivers(ds, f)
    .filter((d) => day(d.createdAt) <= asOf)
    .map((d) => ({
      id: d.id,
      kind: 'driver' as const,
      label: driverLabelOf(d),
      department: d.department,
      group: 'Driver',
      evaluation: evaluate(toEvaluable(byDriver.get(d.id) ?? []), driverRequirementLevels(policy, d.licenceClasses), policy, at, label),
    }));
  return [...vehicles, ...drivers];
}

function indexRecords(ds: MockDataset) {
  const byVehicle = new Map<string, ComplianceRecord[]>();
  const byDriver = new Map<string, ComplianceRecord[]>();
  for (const r of ds.records) {
    if (r.vehicleId && (VEHICLE_CATEGORIES as readonly string[]).includes(r.category)) byVehicle.set(r.vehicleId, [...(byVehicle.get(r.vehicleId) ?? []), r]);
    if (r.driverId && (DRIVER_CATEGORIES as readonly string[]).includes(r.category)) byDriver.set(r.driverId, [...(byDriver.get(r.driverId) ?? []), r]);
  }
  const docsByRecord = new Map<string, { uploadedAt: string; deletedAt?: string }[]>();
  for (const d of ds.documents) if (d.recordId) docsByRecord.set(d.recordId, [...(docsByRecord.get(d.recordId) ?? []), d]);
  return { byVehicle, byDriver, docsByRecord };
}

function point(date: string, subjects: ScoredSubject[]): ScorePoint {
  const vehicles = subjects.filter((s) => s.kind === 'vehicle');
  const drivers = subjects.filter((s) => s.kind === 'driver');
  return {
    date,
    fleetScore: aggregateScore(vehicles.map((s) => s.evaluation.score)),
    driverScore: drivers.length ? aggregateScore(drivers.map((s) => s.evaluation.score)) : null,
    itemRate: itemComplianceRate(subjects.map((s) => s.evaluation)).rate,
    vehicles: vehicles.length,
    compliantVehicles: vehicles.filter((s) => s.evaluation.status === 'compliant').length,
  };
}

/** Score history: month ends from record history, then today from current evaluations. */
export function scoreTrend(ds: MockDataset, f: AnalyticsFilters, months: number, now = new Date()): ScorePoint[] {
  const idx = indexRecords(ds);
  const dates = monthEnds(toIsoDate(now), months);
  return dates.map((d, i) => (i === dates.length - 1 ? point(d, currentSubjects(ds, f, now)) : point(d, subjectsAsOf(ds, f, d, idx.byVehicle, idx.byDriver, idx.docsByRecord))));
}

function riskSubject(ds: MockDataset, s: ScoredSubject): RiskSubject {
  const weakest = s.evaluation.items
    .filter((i) => i.scored && i.score < 100)
    .sort((a, b) => a.score - b.score)
    .slice(0, 3)
    .map((i) => `${label(i.category)}: ${i.reasons[0] ?? ''}`);
  if (s.kind === 'vehicle') {
    const v = ds.vehicles.find((x) => x.id === s.id)!;
    return { id: s.id, kind: 'vehicle', label: v.registration, secondary: `${v.fleetNumber} · ${v.make} ${v.model}`, department: v.department, score: s.evaluation.score, risk: s.evaluation.risk, reasons: s.evaluation.riskReasons, issues: weakest, link: `${ROUTES.complianceProfiles}/${v.id}` };
  }
  const d = ds.drivers.find((x) => x.id === s.id)!;
  return { id: s.id, kind: 'driver', label: driverLabelOf(d), secondary: d.employeeNumber, department: d.department, score: s.evaluation.score, risk: s.evaluation.risk, reasons: s.evaluation.riskReasons, issues: weakest, link: `${ROUTES.drivers}/${d.id}` };
}

export const mockIntelligenceService = {
  async overview(orgId: string, filters: IntelligenceFilters): Promise<IntelligenceOverview> {
    assertModule(orgId, 'intelligence');
    const ds = getDataset(orgId);
    const now = new Date();
    const months = Math.min(Math.max(Math.round(filters.months) || 12, 3), 24);
    const subjects = currentSubjects(ds, filters, now);
    const vehicles = subjects.filter((s) => s.kind === 'vehicle');
    const drivers = subjects.filter((s) => s.kind === 'driver');
    const risk = emptyRisk();
    subjects.forEach((s) => risk[s.evaluation.risk]++);
    const policy = policyOf(ds);
    const weights: Partial<Record<ComplianceCategory, number>> = {};
    for (const s of subjects) for (const i of s.evaluation.items) if (i.scored) weights[i.category] = i.weight;
    return mockDelay(
      {
        generatedAt: now.toISOString(),
        filters: { ...filters, months },
        options: analyticsOptions(ds),
        organisationScore: aggregateScore(subjects.map((s) => s.evaluation.score)),
        fleetScore: aggregateScore(vehicles.map((s) => s.evaluation.score)),
        driverScore: drivers.length ? aggregateScore(drivers.map((s) => s.evaluation.score)) : null,
        vehicles: vehicles.length,
        drivers: drivers.length,
        itemRate: itemComplianceRate(subjects.map((s) => s.evaluation)),
        risk,
        trend: scoreTrend(ds, filters, months, now),
        departments: groupScores(subjects, (s) => s.department),
        vehicleTypes: groupScores(vehicles, (s) => s.group),
        fleetImpact: categoryImpact(vehicles),
        driverImpact: categoryImpact(drivers),
        riskVehicles: riskRanking(vehicles, 12).map((s) => riskSubject(ds, s)),
        riskDrivers: riskRanking(drivers, 8).map((s) => riskSubject(ds, s)),
        methodology: { statusScores: { ...policy.statusScores }, categoryWeights: weights, missingDocumentPenalty: policy.missingDocumentPenalty, expiringWindowDays: policy.expiringWindowDays },
      },
      350,
    );
  },
};

// ---------------- Finance ----------------

/** Every recorded payment, in its own currency. Builds on records, toll transactions and claims. */
export function spendEntries(ds: MockDataset): { entries: SpendEntry[]; topUps: SpendEntry[] } {
  const vehicles = new Map(ds.vehicles.map((v) => [v.id, v]));
  const drivers = new Map(ds.drivers.map((d) => [d.id, d]));
  const receipts = new Set(ds.documents.filter((d) => d.recordId && !d.deletedAt).map((d) => d.recordId));
  const entries: SpendEntry[] = [];
  for (const r of ds.records) {
    const amount = r.details.amount ?? r.details.premium;
    if (amount == null || amount <= 0) continue;
    const v = r.vehicleId ? vehicles.get(r.vehicleId) : undefined;
    const d = r.driverId ? drivers.get(r.driverId) : undefined;
    entries.push({
      id: `rec-${r.id}`,
      date: day(r.issueDate),
      source: 'compliance_record',
      category: r.category,
      categoryLabel: label(r.category),
      vehicleId: r.vehicleId,
      driverId: r.driverId,
      subjectLabel: v ? vehicleLabelOf(v) : d ? driverLabelOf(d) : '—',
      department: v?.department ?? d?.department ?? null,
      reference: r.details.paymentReference ?? r.details.policyNumber ?? r.reference,
      description: `${label(r.category)} ${r.details.premium != null ? 'premium' : 'payment'} · ${r.issuer}`,
      amount: { amount, currency: r.details.currency ?? 'USD' },
      paymentStatus: r.details.paymentStatus ?? 'not_recorded',
      hasReceipt: receipts.has(r.id),
    });
  }
  const topUps: SpendEntry[] = [];
  for (const t of ds.transactions) {
    const v = t.vehicleId ? vehicles.get(t.vehicleId) : undefined;
    const entry: SpendEntry = {
      id: `txn-${t.id}`,
      date: day(t.date),
      source: 'toll_transaction',
      category: `toll_${t.category}`,
      categoryLabel: TRANSACTION_CATEGORY_LABEL[t.category],
      vehicleId: t.vehicleId,
      driverId: null,
      subjectLabel: v ? vehicleLabelOf(v) : (t.registration ?? 'Unmatched'),
      department: v?.department ?? null,
      reference: t.reference,
      description: t.location,
      amount: t.amount,
      paymentStatus: 'paid',
      hasReceipt: !!t.receiptDocumentId,
      reconciliation: t.reconciliation,
    };
    (t.category === 'card_top_up' ? topUps : entries).push(entry);
  }
  for (const c of ds.claims) {
    if (!c.excess || !['approved', 'settled', 'closed'].includes(c.status)) continue;
    const v = vehicles.get(c.vehicleId);
    entries.push({
      id: `clm-${c.id}`,
      date: day(c.updatedAt),
      source: 'insurance_excess',
      category: 'insurance_excess',
      categoryLabel: 'Insurance excess',
      vehicleId: c.vehicleId,
      driverId: c.driverId,
      subjectLabel: v ? vehicleLabelOf(v) : '—',
      department: v?.department ?? null,
      reference: c.claimNumber,
      description: `Excess on claim ${c.claimNumber}`,
      amount: c.excess,
      paymentStatus: 'not_recorded',
      hasReceipt: c.documentIds.length > 0,
    });
  }
  return { entries, topUps };
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const mockFinanceService = {
  async overview(orgId: string, filters: FinanceFilters): Promise<FinanceOverview> {
    assertModule(orgId, 'finance');
    if (!DATE_RE.test(filters.from) || !DATE_RE.test(filters.to) || filters.from > filters.to) {
      throw new ApiError(422, { code: 'validation_error', message: 'Choose a valid date range.' });
    }
    const ds = getDataset(orgId);
    const allowed = new Set(filterVehicles(ds, filters).map((v) => v.id));
    const allowedDrivers = new Set(filterDrivers(ds, filters).map((d) => d.id));
    const filtered = !!(filters.department || filters.vehicleType);
    const keep = (e: SpendEntry) =>
      e.date >= filters.from && e.date <= filters.to && (!filtered || (e.vehicleId ? allowed.has(e.vehicleId) : e.driverId ? allowedDrivers.has(e.driverId) : false));
    const { entries, topUps } = spendEntries(ds);
    const list = entries.filter(keep).sort((a, b) => b.date.localeCompare(a.date));
    const ups = topUps.filter(keep);
    return mockDelay(
      {
        filters,
        options: analyticsOptions(ds),
        summaries: summariseSpend(list),
        entries: list,
        topUps: CURRENCIES.map((currency) => {
          const l = ups.filter((u) => u.amount.currency === currency);
          return { currency, amount: Math.round(l.reduce((s, u) => s + u.amount.amount, 0) * 100) / 100, entries: l.length };
        }).filter((t) => t.entries > 0),
        exchangeRates: [...ds.exchangeRates],
      },
      300,
    );
  },
  async recordExchangeRate(orgId: string, input: ExchangeRateInput): Promise<RecordedExchangeRate> {
    assertModule(orgId, 'finance');
    requirePermission('finance.manage');
    if (input.from === input.to) throw new ApiError(422, { code: 'validation_error', message: 'Choose two different currencies.' });
    if (!(input.rate > 0) || input.rate > 1_000_000) throw new ApiError(422, { code: 'validation_error', message: 'Enter a positive rate.' });
    if (!input.source.trim()) throw new ApiError(422, { code: 'validation_error', message: 'Record where the rate comes from.' });
    if (!DATE_RE.test(input.asOf) || input.asOf > toIsoDate(new Date())) throw new ApiError(422, { code: 'validation_error', message: 'The rate date cannot be in the future.' });
    const ds = getDataset(orgId);
    const rate: RecordedExchangeRate = { ...input, source: input.source.trim(), id: newId('fx'), recordedBy: currentActor().name, recordedAt: new Date().toISOString() };
    ds.exchangeRates.unshift(rate);
    recordAudit(orgId, { entity: 'exchange_rate', entityId: rate.id, vehicleId: null, driverId: null, action: 'created', summary: `recorded an exchange rate of 1 ${input.from} = ${input.rate} ${input.to} (${rate.source}, ${input.asOf}).` });
    return mockDelay(rate, 250);
  },
};

// ---------------- Workflows ----------------

function templateOf(ds: MockDataset, id: string): WorkflowTemplate {
  const t = ds.workflowTemplates.find((x) => x.id === id);
  if (!t) throw new ApiError(404, { code: 'not_found', message: 'Workflow template was not found.' });
  return t;
}

function toWorkflowView(ds: MockDataset, w: WorkflowInstance): WorkflowView {
  const t = ds.workflowTemplates.find((x) => x.id === w.templateId);
  const nextId = w.steps.find((s) => s.status === 'pending')?.stepId;
  const steps = w.steps.map((s) => {
    const def = t?.steps.find((x) => x.id === s.stepId);
    return { id: s.stepId, name: def?.name ?? s.stepId, description: def?.description ?? '', role: def?.role ?? 'organisation_admin', requiresNote: def?.requiresNote ?? false, status: s.status, completedBy: s.completedBy, completedAt: s.completedAt, note: s.note, isNext: s.stepId === nextId && w.status === 'active' };
  });
  return {
    ...w,
    steps,
    progress: { done: w.steps.filter((s) => s.status === 'done').length, total: w.steps.length },
    overdue: w.status === 'active' && w.dueDate < toIsoDate(new Date()),
    nextRole: steps.find((s) => s.isNext)?.role ?? null,
    link: w.vehicleId ? `${ROUTES.complianceProfiles}/${w.vehicleId}${w.recordId ? `?record=${w.recordId}` : ''}` : w.driverId ? `${ROUTES.drivers}/${w.driverId}` : null,
  };
}

function findWorkflow(ds: MockDataset, id: string): WorkflowInstance {
  const w = ds.workflows.find((x) => x.id === id);
  if (!w) throw new ApiError(404, { code: 'not_found', message: 'Workflow was not found.' });
  return w;
}

const asApiError = (e: unknown) => (e instanceof WorkflowError ? new ApiError(422, { code: 'validation_error', message: e.message }) : e);

export const mockWorkflowService = {
  async templates(orgId: string): Promise<WorkflowTemplate[]> {
    return mockDelay(getDataset(orgId).workflowTemplates.map((t) => ({ ...t, steps: t.steps.map((s) => ({ ...s })) })), 150);
  },
  async updateTemplate(orgId: string, id: string, patch: { enabled?: boolean; targetDays?: number }): Promise<WorkflowTemplate> {
    requirePermission('organisation.settings.manage');
    const ds = getDataset(orgId);
    const t = templateOf(ds, id);
    if (patch.targetDays != null && (!Number.isInteger(patch.targetDays) || patch.targetDays < 1 || patch.targetDays > 180)) {
      throw new ApiError(422, { code: 'validation_error', message: 'Target days must be a whole number from 1 to 180.' });
    }
    if (patch.enabled != null) t.enabled = patch.enabled;
    if (patch.targetDays != null) t.targetDays = patch.targetDays;
    recordAudit(orgId, { entity: 'settings', entityId: t.id, vehicleId: null, driverId: null, action: 'settings_changed', summary: `updated the workflow template "${t.name}" (${t.enabled ? 'enabled' : 'disabled'}, ${t.targetDays} days).` });
    return mockDelay({ ...t, steps: t.steps.map((s) => ({ ...s })) }, 200);
  },
  async list(orgId: string): Promise<WorkflowView[]> {
    const ds = getDataset(orgId);
    return mockDelay(
      ds.workflows.map((w) => toWorkflowView(ds, w)).sort((a, b) => Number(b.status === 'active') - Number(a.status === 'active') || a.dueDate.localeCompare(b.dueDate)),
      200,
    );
  },
  async start(orgId: string, input: { templateId: string; alertId: string }): Promise<WorkflowView> {
    assertModule(orgId, 'workflows');
    requirePermission('alerts.manage');
    const ds = syncAlerts(orgId);
    const alert = ds.alerts.find((a) => a.id === input.alertId);
    if (!alert) throw new ApiError(404, { code: 'not_found', message: 'Alert was not found.' });
    if (alert.status === 'resolved') throw new ApiError(409, { code: 'conflict', message: 'This alert is already resolved.' });
    if (ds.workflows.some((w) => w.alertId === alert.id && w.status === 'active')) throw new ApiError(409, { code: 'conflict', message: 'A workflow is already running for this alert.' });
    const t = templateOf(ds, input.templateId);
    if (!t.startsFrom.includes(alert.kind) || (t.categories && (!alert.category || !t.categories.includes(alert.category)))) {
      throw new ApiError(422, { code: 'validation_error', message: 'This workflow does not apply to the alert.' });
    }
    const v = alert.vehicleId ? ds.vehicles.find((x) => x.id === alert.vehicleId) : undefined;
    const d = alert.driverId ? ds.drivers.find((x) => x.id === alert.driverId) : undefined;
    const record = ds.records.find((r) => r.id === alert.sourceId);
    let w: WorkflowInstance;
    try {
      w = startWorkflow(t, { id: newId('wf'), organisationId: orgId, vehicleId: alert.vehicleId, driverId: alert.driverId, recordId: record?.id ?? null, alertId: alert.id, subjectLabel: v ? vehicleLabelOf(v) : d ? driverLabelOf(d) : alert.title, startedBy: currentActor().name }, new Date());
    } catch (e) {
      throw asApiError(e);
    }
    ds.workflows.unshift(w);
    if (alert.status === 'open') {
      alert.status = 'in_progress';
      alert.updatedAt = w.startedAt;
      alert.history.push({ at: w.startedAt, actor: w.startedBy, action: 'status_changed', note: `Workflow "${t.name}" started.` });
    }
    recordAudit(orgId, { entity: 'workflow', entityId: w.id, vehicleId: w.vehicleId, driverId: w.driverId, action: 'created', summary: `started the workflow "${t.name}" for ${w.subjectLabel}.` });
    return mockDelay(toWorkflowView(ds, w), 300);
  },
  async completeStep(orgId: string, id: string, input: { stepId: string; note?: string }): Promise<WorkflowView> {
    const ds = getDataset(orgId);
    const role = currentRole();
    if (!role || role === 'auditor') throw new ApiError(403, { code: 'forbidden', message: 'Your role does not allow this action.' });
    const w = findWorkflow(ds, id);
    const t = templateOf(ds, w.templateId);
    let next: WorkflowInstance;
    try {
      next = completeStep(w, t, input.stepId, { name: currentActor().name, role }, input.note, new Date());
    } catch (e) {
      throw asApiError(e);
    }
    Object.assign(w, next);
    const stepName = t.steps.find((s) => s.id === input.stepId)?.name ?? input.stepId;
    recordAudit(orgId, { entity: 'workflow', entityId: w.id, vehicleId: w.vehicleId, driverId: w.driverId, action: w.status === 'completed' ? 'resolved' : 'updated', summary: `completed "${stepName}" in the workflow "${w.name}" for ${w.subjectLabel}${w.status === 'completed' ? '. The workflow is complete.' : '.'}` });
    return mockDelay(toWorkflowView(ds, w), 250);
  },
  async cancel(orgId: string, id: string, reason: string): Promise<WorkflowView> {
    requirePermission('alerts.manage');
    const ds = getDataset(orgId);
    const w = findWorkflow(ds, id);
    try {
      Object.assign(w, cancelWorkflow(w, reason));
    } catch (e) {
      throw asApiError(e);
    }
    recordAudit(orgId, { entity: 'workflow', entityId: w.id, vehicleId: w.vehicleId, driverId: w.driverId, action: 'status_changed', summary: `cancelled the workflow "${w.name}" for ${w.subjectLabel}: ${w.cancelledReason}.` });
    return mockDelay(toWorkflowView(ds, w), 250);
  },
};
