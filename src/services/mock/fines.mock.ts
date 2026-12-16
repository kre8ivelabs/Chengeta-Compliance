/**
 * Demonstration traffic fines. Mirrors the API contract in
 * server/src/routes/fines.ts over in-browser data. Nothing here talks to ZRP
 * or PayMyFines: the provider is Not connected, payment happens only on the
 * official portal, and a notice is Paid only when a second person verifies
 * the official receipt.
 */
import { csvToObjects } from '@/domain/csv';
import {
  DISPUTE_FLOW,
  FINE_DISPUTE_LABEL,
  OFFICIAL_FINE_PORTAL,
  OPEN_ATTEMPT,
  fineNoticesCsv,
  normaliseNoticeReference,
  paymentBlocker,
  summariseFines,
  type FineAttemptStatus,
  type FineDisputeStatus,
  type FinePaymentStatus,
  type FineSummary,
} from '@/domain/fines';
import type { CandidateFine } from '@/domain/alertCandidates';
import { normaliseRegistration } from '@/domain/tolls';
import { ApiError } from '@/services/api/errors';
import type { Currency } from '@/types/compliance';
import type { FineHistoryEntry, FineNoticeDetail, FineNoticeInput, FineNoticeView, FinePaymentHandoff, FinePaymentHistoryRow, FineProviderView } from '@/types/fines';
import { attributeFine, isManualAttribution, isOffenceTime, type AttributionMethod, type AttributionResult } from '@/domain/fineAttribution';
import type { BulkPaymentResult, DriverFinesView, FineAttributionAction, FineAttributionEventView, FineAttributionRequestView } from '@/types/fines';
import { assignmentLikes, onAssignmentsChanged } from './assignments.mock';
import { demoFineNotices } from './data/fines';
import { mockDelay } from './delay';
import { currentActor, getDataset, newId, recordAudit, requirePermission } from './db';
import { assertFeature, assertModule } from './platformStore';

interface Store {
  notices: FineNoticeDetail[];
  idempotency: Map<string, { attemptId: string; noticeId: string }>;
  /** Receipt id to the attempt it settles, when one was named. */
  receiptAttempt: Map<string, string | null>;
  connection: Pick<FineProviderView, 'status' | 'evidence' | 'lastHealthAt' | 'lastHealthStatus' | 'lastError' | 'history'>;
}

const stores = new Map<string, Store>();
const DEMO = 'Demonstration data';
const todayIso = () => new Date().toISOString().slice(0, 10);
const nowIso = () => new Date().toISOString();
const fail = (status: number, code: string, message: string, details?: Record<string, string[]>): never => {
  throw new ApiError(status, { code, message, ...(details ? { details } : {}) });
};
const notFound = (what: string) => fail(404, 'not_found', `${what} was not found.`);
const invalid = (message: string, details?: Record<string, string[]>) => fail(422, 'validation_failed', message, details);
const conflict = (message: string) => fail(409, 'conflict', message);

function store(orgId: string): Store {
  let s = stores.get(orgId);
  if (!s) {
    const ds = getDataset(orgId);
    s = {
      notices: demoFineNotices(orgId, ds.vehicles, new Date(), newId),
      idempotency: new Map(),
      receiptAttempt: new Map(),
      connection: { status: 'not_connected', evidence: null, lastHealthAt: null, lastHealthStatus: null, lastError: null, history: [] },
    };
    stores.set(orgId, s);
    // Demonstration notices are matched against the demonstration assignment history.
    for (const n of s.notices) rematch(orgId, n, { actor: DEMO });
  }
  return s;
}

onAssignmentsChanged((orgId, vehicleId) => {
  if (!stores.has(orgId)) return;
  for (const n of store(orgId).notices.filter((x) => x.vehicleId === vehicleId)) rematch(orgId, n, { note: 'Assignment history changed.', audit: true });
});

const driverLabel = (orgId: string, id: string | null) => {
  const d = id ? getDataset(orgId).drivers.find((x) => x.id === id) : undefined;
  return d ? `${d.firstName} ${d.lastName}` : null;
};

type Change = Pick<AttributionResult, 'status' | 'method' | 'confidence' | 'driverId' | 'suggestedDriverId' | 'assignmentId' | 'candidates' | 'reason'>;

/** Writes an attribution and appends it to the notice's attribution log, as the server does. */
function applyAttr(orgId: string, n: FineNoticeDetail, next: Change, kind: string, opts: { note?: string; actor?: string; audit?: boolean } = {}): void {
  const a = n.attribution;
  const same = a.status === next.status && a.method === next.method && n.driverId === next.driverId && a.suggestedDriverId === next.suggestedDriverId && a.assignmentId === next.assignmentId && a.reason === next.reason;
  if (same && kind === 'automatic') return;
  const actor = opts.actor ?? currentActor().name;
  const at = nowIso();
  const event: FineAttributionEventView = {
    id: newId('fattr'),
    noticeId: n.id,
    kind,
    fromStatus: a.reason || n.attributionEvents.length ? a.status : null,
    toStatus: next.status,
    fromDriverId: n.driverId,
    fromDriverName: driverLabel(orgId, n.driverId),
    toDriverId: next.driverId,
    toDriverName: driverLabel(orgId, next.driverId),
    method: next.method,
    reason: opts.note ? `${opts.note}${next.reason && next.reason !== opts.note ? ` — ${next.reason}` : ''}` : next.reason,
    actor,
    at,
  };
  const changedDriver = n.driverId !== next.driverId;
  n.attributionEvents.unshift(event);
  n.attribution = { status: next.status, method: next.method, confidence: next.confidence, reason: next.reason, suggestedDriverId: next.suggestedDriverId, suggestedDriverName: null, assignmentId: next.assignmentId, candidates: next.candidates.map((c) => ({ ...c, driverName: null })), attributedAt: at, attributedBy: actor };
  n.attributionStatus = next.status;
  n.driverId = next.driverId;
  n.driverVerifiedBy = isManualAttribution(next.method) && next.driverId ? actor : null;
  if (opts.audit !== false && actor !== DEMO && (changedDriver || event.fromStatus !== next.status)) {
    recordAudit(orgId, { entity: 'fine', entityId: n.id, vehicleId: n.vehicleId, driverId: next.driverId ?? event.fromDriverId, action: kind === 'corrected' ? 'updated' : 'status_changed', summary: `${next.driverId && changedDriver ? `linked traffic notice ${n.noticeReference} to driver ${event.toDriverName}` : !next.driverId && event.fromDriverId ? `removed driver ${event.fromDriverName} from traffic notice ${n.noticeReference}` : `set the driver attribution of traffic notice ${n.noticeReference} to ${next.status.replace('_', ' ')}`} (${kind === 'automatic' ? 'assignment history' : 'reviewer decision'}).` });
  }
}

function rematch(orgId: string, n: FineNoticeDetail, opts: { force?: boolean; note?: string; actor?: string; audit?: boolean } = {}): void {
  if (!opts.force && isManualAttribution(n.attribution.method)) return;
  const v = n.vehicleId ? getDataset(orgId).vehicles.find((x) => x.id === n.vehicleId) : undefined;
  const r = attributeFine({ vehicleId: n.vehicleId, vehicleLabel: v ? `${v.fleetNumber} · ${v.registration}` : null, offenceDate: n.offenceDate, offenceTime: n.offenceTime, noticeVerified: n.verification === 'verified', assignments: assignmentLikes(orgId, n.vehicleId) });
  applyAttr(orgId, n, r, opts.force ? 'reset' : 'automatic', opts);
}

function decide(orgId: string, n: FineNoticeDetail, d: FineAttributionAction | { action: 'confirm'; driverId?: string; reason: string }, reason: string): void {
  const candidates = n.attribution.candidates.map(({ driverName: _n, ...c }) => c);
  if (d.action === 'rematch') return rematch(orgId, n, { force: true, note: reason });
  if (d.action === 'unassign') {
    if (!n.driverId && n.attribution.method === 'reviewer_unassigned') conflict('This notice is already recorded as having no identifiable driver.');
    return applyAttr(orgId, n, { status: 'unassigned', method: 'reviewer_unassigned', confidence: 'confirmed', driverId: null, suggestedDriverId: n.attribution.suggestedDriverId, assignmentId: null, candidates, reason: 'A reviewer found no identifiable driver.' }, n.driverId ? 'corrected' : 'unassigned', { note: reason });
  }
  const driverId = d.action === 'confirm' ? ('driverId' in d && d.driverId ? d.driverId : n.attribution.suggestedDriverId) : d.driverId;
  if (!driverId) conflict('There is no suggested driver to confirm. Assign a driver after investigation instead.');
  const name = driverLabel(orgId, driverId!) ?? notFound('Driver');
  const candidate = candidates.find((c) => c.driverId === driverId);
  if (d.action === 'confirm' && driverId !== n.attribution.suggestedDriverId && !candidate) invalid('Only the suggested driver or one of the candidate drivers can be confirmed. Use assign for another driver.');
  if (n.driverId === driverId && n.attributionStatus === 'matched' && ['reviewer_confirmed', 'reviewer_corrected', 'reviewer_assigned'].includes(n.attribution.method)) conflict('This driver is already confirmed for the notice.');
  const method: AttributionMethod = n.driverId && n.driverId !== driverId ? 'reviewer_corrected' : driverId === n.attribution.suggestedDriverId || candidate ? 'reviewer_confirmed' : 'reviewer_assigned';
  applyAttr(
    orgId,
    n,
    {
      status: 'matched',
      method,
      confidence: 'confirmed',
      driverId: driverId!,
      suggestedDriverId: n.attribution.suggestedDriverId,
      assignmentId: candidate?.assignmentId ?? (driverId === n.attribution.suggestedDriverId ? n.attribution.assignmentId : null),
      candidates,
      reason: method === 'reviewer_assigned' ? `${name} assigned by a reviewer after investigation; the assignment history did not show this driver.` : method === 'reviewer_corrected' ? `Corrected to ${name} by a reviewer.` : `${name} confirmed by a reviewer.`,
    },
    method === 'reviewer_corrected' ? 'corrected' : method === 'reviewer_confirmed' ? 'confirmed' : 'assigned',
    { note: reason },
  );
}

function entry(action: string, note?: string): FineHistoryEntry {
  return { at: nowIso(), actor: currentActor().name, action, ...(note ? { note } : {}) };
}

function refresh(orgId: string, n: FineNoticeDetail): FineNoticeDetail {
  const ds = getDataset(orgId);
  const v = n.vehicleId ? ds.vehicles.find((x) => x.id === n.vehicleId) : undefined;
  const d = n.driverId ? ds.drivers.find((x) => x.id === n.driverId) : undefined;
  n.vehicleLabel = v ? `${v.fleetNumber} · ${v.registration}` : null;
  n.department = v?.department || null;
  n.branch = v?.branch || null;
  n.driverName = d ? `${d.firstName} ${d.lastName}` : null;
  n.attribution.suggestedDriverName = driverLabel(orgId, n.attribution.suggestedDriverId);
  n.attribution.candidates = n.attribution.candidates.map((c) => ({ ...c, driverName: driverLabel(orgId, c.driverId) }));
  n.paymentBlocker = paymentBlocker(n);
  return n;
}

const view = (orgId: string, n: FineNoticeDetail): FineNoticeView => {
  const { history: _h, attempts: _a, payments: _p, disputes: _d, attributionEvents: _e, attributionRequests: _r, ...rest } = refresh(orgId, n);
  return structuredClone(rest);
};

function find(orgId: string, id: string): FineNoticeDetail {
  return store(orgId).notices.find((n) => n.id === id) ?? notFound('Traffic notice');
}

function validate(input: FineNoticeInput): FineNoticeInput {
  const errors: Record<string, string[]> = {};
  const ref = input.noticeReference?.trim() ?? '';
  if (ref.length < 3) errors.noticeReference = ['Enter the notice reference.'];
  if ((input.registration?.trim() ?? '').length < 2) errors.registration = ['Enter the registration.'];
  if ((input.offenceDescription?.trim() ?? '').length < 3) errors.offenceDescription = ['Describe the offence as it appears on the notice.'];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.offenceDate ?? '')) errors.offenceDate = ['Enter a date.'];
  if (input.offenceTime && !isOffenceTime(input.offenceTime)) errors.offenceTime = ['Enter the time as HH:MM (24-hour).'];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.noticeDate ?? '')) errors.noticeDate = ['Enter a date.'];
  else if (input.offenceDate > input.noticeDate) errors.noticeDate = ['The notice date cannot be before the offence date.'];
  else if (input.noticeDate > todayIso()) errors.noticeDate = ['The notice date cannot be in the future.'];
  if (input.amount && !(input.amount.amount > 0 && input.amount.amount <= 1e7)) errors.amount = ['Enter an amount greater than zero.'];
  if (Object.keys(errors).length) invalid('Check the highlighted fields.', errors);
  return { ...input, offenceTime: input.offenceTime || null, noticeReference: ref, registration: input.registration.trim().toUpperCase(), offenceDescription: input.offenceDescription.trim() };
}

function vehicleFor(orgId: string, registration: string): string | null {
  const key = normaliseRegistration(registration);
  return getDataset(orgId).vehicles.find((v) => normaliseRegistration(v.registration) === key)?.id ?? null;
}

function create(orgId: string, input: FineNoticeInput, source: 'manual' | 'import'): FineNoticeDetail {
  const at = nowIso();
  const n: FineNoticeDetail = {
    id: newId('fine'),
    organisationId: orgId,
    vehicleId: vehicleFor(orgId, input.registration),
    vehicleLabel: null,
    department: null,
    branch: null,
    noticeReference: input.noticeReference,
    registration: input.registration,
    driverId: null,
    driverName: null,
    driverVerifiedBy: null,
    attributionStatus: 'unverified',
    attribution: { status: 'unverified', method: 'none', confidence: 'none', reason: '', suggestedDriverId: null, suggestedDriverName: null, assignmentId: null, candidates: [], attributedAt: null, attributedBy: null },
    offenceTime: input.offenceTime ?? null,
    offenceDescription: input.offenceDescription,
    offenceCode: input.offenceCode || null,
    offenceDate: input.offenceDate,
    noticeDate: input.noticeDate,
    location: input.location || null,
    amount: input.amount,
    amountVerified: false,
    verification: 'unverified',
    paymentStatus: 'outstanding',
    disputeStatus: 'none',
    source,
    providerCode: 'paymyfines',
    officialReceiptRef: null,
    lastVerifiedAt: null,
    lastVerifiedBy: null,
    notes: input.notes ?? '',
    recordedBy: currentActor().name,
    createdAt: at,
    updatedAt: at,
    paymentBlocker: null,
    history: [entry(source === 'import' ? 'imported' : 'recorded', 'Recorded as unverified until checked on the official portal.')],
    attempts: [],
    payments: [],
    disputes: [],
    attributionEvents: [],
    attributionRequests: [],
  };
  store(orgId).notices.unshift(n);
  rematch(orgId, n);
  return refresh(orgId, n);
}

function touch(n: FineNoticeDetail, e: FineHistoryEntry) {
  n.history.push(e);
  n.updatedAt = e.at;
}

export interface FineFilters {
  q?: string;
  paymentStatus?: FinePaymentStatus;
  verification?: 'unverified' | 'verified';
  disputeStatus?: FineDisputeStatus;
  vehicleId?: string;
  driverId?: string;
  attributionStatus?: string;
  /** Offence date range, inclusive. */
  from?: string;
  to?: string;
}

export interface FineImportResult {
  dryRun: boolean;
  rows: { row: number; status: 'imported' | 'duplicate' | 'invalid'; messages: string[]; reference?: string }[];
  ready: number;
  imported: number;
  duplicates: number;
  invalid: number;
}

/** Outstanding notices for the shared alert engine. */
export function fineAlertCandidates(orgId: string): CandidateFine[] {
  return store(orgId)
    .notices.filter((n) => !['paid', 'cancelled'].includes(n.paymentStatus) && !['open', 'under_review', 'upheld'].includes(n.disputeStatus))
    .map((n) => ({ id: n.id, noticeReference: n.noticeReference, vehicleId: n.vehicleId, driverId: n.driverId, vehicleLabel: refresh(orgId, n).vehicleLabel?.split(' · ')[0] ?? n.registration, noticeDate: n.noticeDate, verified: n.verification === 'verified' }));
}

const mockFineServiceCore = {
  async summary(orgId: string): Promise<FineSummary> {
    assertModule(orgId, 'traffic_fines');
    return mockDelay(summariseFines(store(orgId).notices.map((n) => refresh(orgId, n)), new Date()), 150);
  },

  async list(orgId: string, f: FineFilters = {}): Promise<FineNoticeView[]> {
    assertModule(orgId, 'traffic_fines');
    const q = f.q?.trim().toLowerCase();
    const rows = store(orgId).notices.filter(
      (n) =>
        (!f.paymentStatus || n.paymentStatus === f.paymentStatus) &&
        (!f.verification || n.verification === f.verification) &&
        (!f.disputeStatus || n.disputeStatus === f.disputeStatus) &&
        (!f.vehicleId || n.vehicleId === f.vehicleId) &&
        (!f.driverId || n.driverId === f.driverId) &&
        (!f.attributionStatus || n.attributionStatus === f.attributionStatus) &&
        (!f.from || n.offenceDate >= f.from) &&
        (!f.to || n.offenceDate <= f.to) &&
        (!q || [n.noticeReference, n.registration, n.offenceDescription].some((x) => x.toLowerCase().includes(q))),
    );
    return mockDelay(
      rows.sort((a, b) => b.noticeDate.localeCompare(a.noticeDate)).map((n) => view(orgId, n)),
      150,
    );
  },

  async get(orgId: string, id: string): Promise<FineNoticeDetail> {
    assertModule(orgId, 'traffic_fines');
    return mockDelay(structuredClone(refresh(orgId, find(orgId, id))), 120);
  },

  async create(orgId: string, input: FineNoticeInput): Promise<FineNoticeView> {
    assertModule(orgId, 'traffic_fines');
    requirePermission('fines.create');
    const clean = validate(input);
    const key = normaliseNoticeReference(clean.noticeReference);
    if (store(orgId).notices.some((n) => normaliseNoticeReference(n.noticeReference) === key)) conflict('This notice reference is already recorded.');
    const n = create(orgId, clean, 'manual');
    recordAudit(orgId, { entity: 'fine', entityId: n.id, vehicleId: n.vehicleId, driverId: null, action: 'created', summary: `recorded traffic notice ${n.noticeReference} as unverified.` });
    return mockDelay(view(orgId, n), 200);
  },

  async importCsv(orgId: string, csv: string, dryRun: boolean): Promise<FineImportResult> {
    assertModule(orgId, 'traffic_fines');
    requirePermission('fines.create');
    const { headers, rows } = csvToObjects(csv);
    const missing = ['notice_reference', 'registration', 'offence', 'offence_date', 'notice_date'].filter((h) => !headers.includes(h));
    if (missing.length) invalid(`The file is missing required columns: ${missing.join(', ')}.`);
    if (rows.length > 5000) invalid('Import at most 5,000 rows at a time.');
    const existing = new Set(store(orgId).notices.map((n) => normaliseNoticeReference(n.noticeReference)));
    const seen = new Set<string>();
    const results: FineImportResult['rows'] = [];
    const accepted: FineNoticeInput[] = [];
    rows.forEach((row, i) => {
      const amount = row.amount ? Number(row.amount.replace(/,/g, '')) : null;
      const currency = (row.currency ?? '').toUpperCase();
      const input: FineNoticeInput = {
        noticeReference: row.notice_reference ?? '',
        registration: row.registration ?? '',
        offenceDescription: row.offence ?? '',
        offenceCode: row.offence_code || undefined,
        offenceDate: row.offence_date ?? '',
        offenceTime: row.offence_time || null,
        noticeDate: row.notice_date ?? '',
        location: row.location || undefined,
        amount: amount != null ? { amount, currency: currency as Currency } : null,
      };
      try {
        if (amount != null && currency !== 'USD' && currency !== 'ZWG') invalid('Currency must be USD or ZWG.');
        const clean = validate(input);
        const key = normaliseNoticeReference(clean.noticeReference);
        if (seen.has(key) || existing.has(key)) return void results.push({ row: i + 2, status: 'duplicate', messages: [seen.has(key) ? 'Repeated earlier in this file.' : 'Already recorded.'], reference: clean.noticeReference });
        seen.add(key);
        accepted.push(clean);
        results.push({ row: i + 2, status: 'imported', messages: dryRun ? ['Ready to import.'] : [], reference: clean.noticeReference });
      } catch (e) {
        const err = e as ApiError;
        results.push({ row: i + 2, status: 'invalid', messages: err.details ? Object.values(err.details).flat() : [err.message], reference: row.notice_reference });
      }
    });
    if (!dryRun && accepted.length) {
      for (const a of accepted) create(orgId, a, 'import');
      recordAudit(orgId, { entity: 'fine', entityId: orgId, vehicleId: null, driverId: null, action: 'imported', summary: `imported ${accepted.length} traffic notice${accepted.length === 1 ? '' : 's'} as unverified.` });
    }
    return mockDelay({ dryRun, rows: results, ready: accepted.length, imported: dryRun ? 0 : accepted.length, duplicates: results.filter((x) => x.status === 'duplicate').length, invalid: results.filter((x) => x.status === 'invalid').length }, 300);
  },

  async update(orgId: string, id: string, input: FineNoticeInput): Promise<FineNoticeView> {
    assertModule(orgId, 'traffic_fines');
    requirePermission('fines.update');
    const n = find(orgId, id);
    if (n.paymentStatus === 'paid') conflict('A paid notice cannot be changed.');
    const clean = validate(input);
    const key = normaliseNoticeReference(clean.noticeReference);
    if (store(orgId).notices.some((x) => x.id !== id && normaliseNoticeReference(x.noticeReference) === key)) conflict('This notice reference is already recorded.');
    const before = { vehicleId: n.vehicleId, offenceDate: n.offenceDate, offenceTime: n.offenceTime };
    Object.assign(n, {
      noticeReference: clean.noticeReference,
      registration: clean.registration,
      vehicleId: vehicleFor(orgId, clean.registration),
      offenceDescription: clean.offenceDescription,
      offenceCode: clean.offenceCode || null,
      offenceDate: clean.offenceDate,
      offenceTime: clean.offenceTime ?? null,
      noticeDate: clean.noticeDate,
      location: clean.location || null,
      amount: clean.amount,
      notes: clean.notes ?? '',
      // A corrected notice must be checked again.
      verification: 'unverified',
      amountVerified: false,
    });
    touch(n, entry('corrected', 'Details changed; verification reset.'));
    const factsChanged = before.vehicleId !== n.vehicleId || before.offenceDate !== n.offenceDate || before.offenceTime !== n.offenceTime;
    rematch(orgId, n, factsChanged ? { force: true, note: 'Vehicle or offence date/time on the notice changed; earlier driver decision set aside for review.' } : {});
    recordAudit(orgId, { entity: 'fine', entityId: n.id, vehicleId: n.vehicleId, driverId: null, action: 'updated', summary: `corrected traffic notice ${n.noticeReference}; it must be verified again.` });
    return mockDelay(view(orgId, n), 200);
  },

  async verify(orgId: string, id: string, body: { amountVerified: boolean; driverId?: string | null; note?: string }): Promise<FineNoticeView> {
    assertFeature(orgId, 'fine_verification_disputes', 'write');
    assertModule(orgId, 'traffic_fines');
    requirePermission('fines.verify');
    const n = find(orgId, id);
    if (body.amountVerified && !n.amount) invalid('Record the amount shown on the official portal before confirming it.');
    if (body.driverId !== undefined) requirePermission('fines.attribution.manage');
    if (body.driverId && !getDataset(orgId).drivers.some((d) => d.id === body.driverId)) notFound('Driver');
    const actor = currentActor().name;
    n.verification = 'verified';
    n.amountVerified = body.amountVerified;
    n.lastVerifiedAt = nowIso();
    n.lastVerifiedBy = actor;
    touch(n, entry('verified', body.note || 'Checked against the official portal.'));
    if (body.driverId === undefined) rematch(orgId, n);
    else decide(orgId, n, body.driverId ? { action: body.driverId === n.attribution.suggestedDriverId ? 'confirm' : n.driverId ? 'correct' : 'assign', driverId: body.driverId, reason: '' } : { action: 'unassign', reason: '' }, body.note || 'Driver confirmed while verifying the notice on the official portal.');
    recordAudit(orgId, { entity: 'fine', entityId: n.id, vehicleId: n.vehicleId, driverId: body.driverId ?? null, action: 'verified', summary: `verified traffic notice ${n.noticeReference} against the official portal${body.amountVerified ? ', including the amount' : ''}.` });
    return mockDelay(view(orgId, n), 200);
  },

  async cancel(orgId: string, id: string, reason: string): Promise<FineNoticeView> {
    assertModule(orgId, 'traffic_fines');
    requirePermission('fines.verify');
    if (reason.trim().length < 10) invalid('Explain why the notice no longer applies (at least 10 characters).', { reason: ['At least 10 characters.'] });
    const n = find(orgId, id);
    if (n.paymentStatus === 'paid') conflict('A paid notice cannot be cancelled.');
    for (const a of n.attempts) if (OPEN_ATTEMPT.includes(a.status)) Object.assign(a, { status: 'cancelled', resolution: 'Notice cancelled.', resolvedAt: nowIso() });
    n.paymentStatus = 'cancelled';
    touch(n, entry('cancelled', reason.trim()));
    recordAudit(orgId, { entity: 'fine', entityId: n.id, vehicleId: n.vehicleId, driverId: null, action: 'cancelled', summary: `marked traffic notice ${n.noticeReference} as cancelled: ${reason.trim()}` });
    return mockDelay(view(orgId, n), 200);
  },

  /** Starts the official-portal handoff. The same key always returns the same attempt. */
  async startPayment(orgId: string, id: string, idempotencyKey: string): Promise<FinePaymentHandoff> {
    assertFeature(orgId, 'fine_portal_handoff', 'write');
    assertModule(orgId, 'traffic_fines');
    requirePermission('fines.payment.initiate');
    if (!/^[A-Za-z0-9_-]{16,128}$/.test(idempotencyKey)) invalid('Send an Idempotency-Key header (16 to 128 letters, digits, - or _).');
    return mockDelay(handoff(orgId, id, idempotencyKey), 200);
  },

  /** Bulk selection: one handoff per notice with the same checks. Nothing becomes paid here. */
  async startBulkPayment(orgId: string, noticeIds: string[], idempotencyKey: string): Promise<BulkPaymentResult> {
    assertFeature(orgId, 'fine_bulk_processing', 'write');
    assertModule(orgId, 'traffic_fines');
    requirePermission('fines.payment.initiate');
    if (!/^[A-Za-z0-9_-]{16,128}$/.test(idempotencyKey)) invalid('Send an Idempotency-Key header (16 to 128 letters, digits, - or _).');
    const ids = [...new Set(noticeIds)];
    if (!ids.length) invalid('Select at least one notice.');
    if (ids.length > 100) invalid('Select at most 100 notices at a time.');
    for (const id of ids) find(orgId, id);
    const out: BulkPaymentResult = { officialUrl: OFFICIAL_FINE_PORTAL, started: [], blocked: [], totals: { USD: 0, ZWG: 0 } };
    for (const id of ids) {
      try {
        const h = handoff(orgId, id, `b-${idempotencyKey}-${id}`.slice(0, 128));
        out.started.push({ noticeId: id, noticeReference: h.noticeReference, attemptId: h.attemptId, replayed: h.replayed });
        const n = find(orgId, id);
        if (n.amount && n.amountVerified) out.totals[n.amount.currency] = Math.round((out.totals[n.amount.currency] + n.amount.amount) * 100) / 100;
      } catch (e) {
        if (!(e instanceof ApiError) || e.status !== 409) throw e;
        out.blocked.push({ noticeId: id, noticeReference: find(orgId, id).noticeReference, reason: e.message });
      }
    }
    if (out.started.some((x) => !x.replayed)) recordAudit(orgId, { entity: 'fine', entityId: orgId, vehicleId: null, driverId: null, action: 'payment_initiated', summary: `opened the official portal to pay ${out.started.length} selected traffic notice${out.started.length === 1 ? '' : 's'} (${out.blocked.length} could not be included).` });
    return mockDelay(out, 250);
  },

  // ---------------- Driver attribution ----------------
  async decideAttribution(orgId: string, id: string, body: FineAttributionAction): Promise<FineNoticeDetail> {
    assertFeature(orgId, 'fine_driver_attribution', 'write');
    assertModule(orgId, 'traffic_fines');
    requirePermission('fines.attribution.manage');
    if ((body.reason?.trim() ?? '').length < 5) invalid('Give the reason (at least 5 characters).', { reason: ['At least 5 characters.'] });
    const n = find(orgId, id);
    decide(orgId, n, body, body.reason.trim());
    return mockDelay(structuredClone(refresh(orgId, n)), 200);
  },

  async rematchAll(orgId: string): Promise<{ checked: number; changed: number }> {
    assertFeature(orgId, 'fine_driver_attribution', 'write');
    assertModule(orgId, 'traffic_fines');
    requirePermission('fines.attribution.manage');
    const rows = store(orgId).notices.filter((n) => !isManualAttribution(n.attribution.method));
    let changed = 0;
    for (const n of rows) {
      const before = n.attributionEvents.length;
      rematch(orgId, n, { note: 'Matching re-run for all notices.' });
      if (n.attributionEvents.length !== before) changed++;
    }
    recordAudit(orgId, { entity: 'fine', entityId: orgId, vehicleId: null, driverId: null, action: 'updated', summary: `re-ran driver matching for ${rows.length} traffic notices; ${changed} changed.` });
    return mockDelay({ checked: rows.length, changed }, 250);
  },

  async attributionRequests(orgId: string, status?: string): Promise<FineAttributionRequestView[]> {
    assertFeature(orgId, 'fine_driver_attribution', 'read');
    assertModule(orgId, 'traffic_fines');
    const me = currentActor().name;
    return mockDelay(
      store(orgId)
        .notices.flatMap((n) => n.attributionRequests)
        .filter((r) => !status || r.status === status)
        .map((r) => ({ ...structuredClone(r), mine: r.requestedBy === me }))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      150,
    );
  },

  async requestAttribution(orgId: string, id: string, body: { kind: 'correction' | 'identification'; proposedDriverId?: string | null; reason: string }): Promise<FineAttributionRequestView> {
    assertFeature(orgId, 'fine_driver_attribution', 'write');
    assertModule(orgId, 'traffic_fines');
    requirePermission('fines.attribution.request');
    if (body.reason.trim().length < 10) invalid('Explain the request (at least 10 characters).', { reason: ['At least 10 characters.'] });
    const n = find(orgId, id);
    if (body.proposedDriverId && !driverLabel(orgId, body.proposedDriverId)) notFound('Driver');
    const me = currentActor().name;
    if (n.attributionRequests.some((r) => r.status === 'open' && r.requestedBy === me)) conflict('You already have an open request for this notice.');
    const r: FineAttributionRequestView = { id: newId('freq'), noticeId: n.id, noticeReference: n.noticeReference, registration: n.registration, kind: body.kind, proposedDriverId: body.proposedDriverId ?? null, proposedDriverName: driverLabel(orgId, body.proposedDriverId ?? null), reason: body.reason.trim(), status: 'open', requestedBy: me, mine: true, resolvedBy: null, resolution: null, createdAt: nowIso(), resolvedAt: null };
    n.attributionRequests.unshift(r);
    n.attributionEvents.unshift({ id: newId('fattr'), noticeId: n.id, kind: 'request_submitted', fromStatus: n.attributionStatus, toStatus: n.attributionStatus, fromDriverId: n.driverId, fromDriverName: driverLabel(orgId, n.driverId), toDriverId: n.driverId, toDriverName: driverLabel(orgId, n.driverId), method: n.attribution.method, reason: `${body.kind === 'correction' ? 'Correction' : 'Identification'} requested: ${r.reason}`, actor: me, at: r.createdAt });
    recordAudit(orgId, { entity: 'fine', entityId: n.id, vehicleId: n.vehicleId, driverId: r.proposedDriverId ?? n.driverId, action: 'created', summary: `requested a driver ${body.kind} for traffic notice ${n.noticeReference}.` });
    return mockDelay(structuredClone(r), 200);
  },

  async decideAttributionRequest(orgId: string, requestId: string, body: { decision: 'accepted' | 'rejected'; driverId?: string | null; reason: string }): Promise<FineNoticeDetail> {
    assertFeature(orgId, 'fine_driver_attribution', 'write');
    assertModule(orgId, 'traffic_fines');
    requirePermission('fines.attribution.manage');
    if (body.reason.trim().length < 5) invalid('Give the reason (at least 5 characters).', { reason: ['At least 5 characters.'] });
    const n = store(orgId).notices.find((x) => x.attributionRequests.some((r) => r.id === requestId)) ?? notFound('Request');
    const r = n.attributionRequests.find((x) => x.id === requestId)!;
    if (r.status !== 'open') conflict('This request has already been decided.');
    const me = currentActor().name;
    if (r.requestedBy === me) fail(403, 'forbidden', 'A request must be decided by someone other than the person who made it.');
    const driverId = body.driverId ?? r.proposedDriverId;
    if (body.decision === 'accepted' && !driverId) invalid('Choose the driver to accept this request.', { driverId: ['Required.'] });
    Object.assign(r, { status: body.decision, resolvedBy: me, resolution: body.reason.trim(), resolvedAt: nowIso() });
    n.attributionEvents.unshift({ id: newId('fattr'), noticeId: n.id, kind: body.decision === 'accepted' ? 'request_accepted' : 'request_rejected', fromStatus: n.attributionStatus, toStatus: n.attributionStatus, fromDriverId: n.driverId, fromDriverName: driverLabel(orgId, n.driverId), toDriverId: n.driverId, toDriverName: driverLabel(orgId, n.driverId), method: n.attribution.method, reason: body.reason.trim(), actor: me, at: nowIso() });
    recordAudit(orgId, { entity: 'fine', entityId: n.id, vehicleId: n.vehicleId, driverId: null, action: body.decision === 'accepted' ? 'approved' : 'rejected', summary: `${body.decision} the driver ${r.kind} request for traffic notice ${n.noticeReference}.` });
    if (body.decision === 'accepted' && n.driverId !== driverId) decide(orgId, n, { action: n.driverId ? 'correct' : 'assign', driverId: driverId!, reason: body.reason }, `Request accepted: ${body.reason.trim()}`);
    return mockDelay(structuredClone(refresh(orgId, n)), 200);
  },

  async withdrawAttributionRequest(orgId: string, requestId: string): Promise<void> {
    assertFeature(orgId, 'fine_driver_attribution', 'write');
    assertModule(orgId, 'traffic_fines');
    requirePermission('fines.attribution.request');
    const n = store(orgId).notices.find((x) => x.attributionRequests.some((r) => r.id === requestId)) ?? notFound('Request');
    const r = n.attributionRequests.find((x) => x.id === requestId)!;
    if (r.requestedBy !== currentActor().name) fail(403, 'forbidden', 'Only the person who made a request can withdraw it.');
    if (r.status !== 'open') conflict('This request has already been decided.');
    Object.assign(r, { status: 'withdrawn', resolvedBy: r.requestedBy, resolution: 'Withdrawn by the requester.', resolvedAt: nowIso() });
    recordAudit(orgId, { entity: 'fine', entityId: n.id, vehicleId: n.vehicleId, driverId: null, action: 'cancelled', summary: `withdrew a driver ${r.kind} request for traffic notice ${n.noticeReference}.` });
    await mockDelay(null, 150);
  },

  async driverFines(orgId: string, driverId: string): Promise<DriverFinesView> {
    assertFeature(orgId, 'fine_driver_attribution', 'read');
    assertModule(orgId, 'traffic_fines');
    const name = driverLabel(orgId, driverId) ?? notFound('Driver');
    const rows = store(orgId).notices.filter((n) => n.driverId === driverId || (!n.driverId && n.attribution.suggestedDriverId === driverId)).map((n) => refresh(orgId, n));
    const linked = rows.filter((n) => n.driverId === driverId);
    const suggested = rows.filter((n) => n.driverId !== driverId);
    const verifiedOutstanding: Record<Currency, number> = { USD: 0, ZWG: 0 };
    for (const n of linked) if (!['paid', 'cancelled'].includes(n.paymentStatus) && n.verification === 'verified' && n.amountVerified && n.amount) verifiedOutstanding[n.amount.currency] = Math.round((verifiedOutstanding[n.amount.currency] + n.amount.amount) * 100) / 100;
    const vehicles = new Map<string, { vehicleId: string | null; label: string; notices: number }>();
    for (const n of linked) {
      const k = n.vehicleId ?? 'none';
      const v = vehicles.get(k) ?? vehicles.set(k, { vehicleId: n.vehicleId, label: n.vehicleLabel ?? n.registration, notices: 0 }).get(k)!;
      v.notices++;
    }
    const ids = new Set(rows.map((n) => n.id));
    const payments = (await mockFineService.payments(orgId)).filter((p) => ids.has(p.noticeId));
    const events = store(orgId)
      .notices.flatMap((n) => n.attributionEvents.filter((e) => ids.has(n.id) || e.fromDriverId === driverId || e.toDriverId === driverId).map((e) => ({ ...e, noticeReference: n.noticeReference })))
      .sort((a, b) => b.at.localeCompare(a.at));
    return mockDelay(
      structuredClone({
        driverId,
        driverName: name,
        summary: {
          total: linked.length,
          outstanding: linked.filter((n) => !['paid', 'cancelled'].includes(n.paymentStatus)).length,
          paid: linked.filter((n) => n.paymentStatus === 'paid').length,
          disputed: linked.filter((n) => ['open', 'under_review'].includes(n.disputeStatus)).length,
          unverified: rows.filter((n) => n.verification === 'unverified').length,
          suggested: suggested.length,
          verifiedOutstanding,
        },
        notices: [...linked, ...suggested].map((n) => view(orgId, n)),
        vehicles: [...vehicles.values()].sort((a, b) => b.notices - a.notices),
        payments,
        events,
      }),
      150,
    );
  },
};

/** One official-portal handoff; the same key returns the same attempt. */
function handoff(orgId: string, id: string, idempotencyKey: string): FinePaymentHandoff {
  {
    const s = store(orgId);
    const replay = s.idempotency.get(idempotencyKey);
    if (replay) {
      if (replay.noticeId !== id) conflict('This Idempotency-Key was used for another notice.');
      const n = find(orgId, id);
      const a = n.attempts.find((x) => x.id === replay.attemptId)!;
      return { attemptId: a.id, officialUrl: a.officialUrl, noticeReference: n.noticeReference, replayed: true, notice: view(orgId, n) };
    }
    const n = find(orgId, id);
    const blocker = paymentBlocker(n);
    if (blocker) fail(409, 'payment_not_allowed', blocker);
    const a = { id: newId('fatt'), status: 'handoff_opened' as FineAttemptStatus, officialUrl: OFFICIAL_FINE_PORTAL, initiatedBy: currentActor().name, resolution: null, createdAt: nowIso(), resolvedAt: null };
    n.attempts.unshift(a);
    s.idempotency.set(idempotencyKey, { attemptId: a.id, noticeId: n.id });
    n.paymentStatus = 'pending_payment';
    touch(n, entry('payment_handoff', 'Official portal opened. Not paid until an official receipt is verified.'));
    recordAudit(orgId, { entity: 'fine', entityId: n.id, vehicleId: n.vehicleId, driverId: null, action: 'payment_initiated', summary: `opened the official portal to pay traffic notice ${n.noticeReference}.` });
    return { attemptId: a.id, officialUrl: a.officialUrl, noticeReference: n.noticeReference, replayed: false, notice: view(orgId, n) };
  }
}

const mockFineServiceRest = {

  async setAttemptStatus(orgId: string, attemptId: string, status: 'awaiting_receipt' | 'failed' | 'cancelled', note?: string): Promise<FineNoticeView> {
    assertFeature(orgId, 'fine_portal_handoff', 'write');
    assertModule(orgId, 'traffic_fines');
    requirePermission('fines.payment.initiate');
    const n = store(orgId).notices.find((x) => x.attempts.some((a) => a.id === attemptId)) ?? notFound('Payment attempt');
    const a = n.attempts.find((x) => x.id === attemptId)!;
    if (!OPEN_ATTEMPT.includes(a.status)) conflict('This payment attempt is already closed.');
    if (status !== 'awaiting_receipt' && !note?.trim()) invalid('Add a note saying what happened.', { note: ['Required.'] });
    a.status = status;
    a.resolution = note?.trim() || null;
    if (status !== 'awaiting_receipt') a.resolvedAt = nowIso();
    // "I paid" is not proof: the notice waits for a verified receipt.
    n.paymentStatus = status === 'awaiting_receipt' ? 'payment_processing' : status === 'failed' ? 'failed' : 'outstanding';
    touch(n, entry(`attempt_${status}`, note?.trim()));
    recordAudit(orgId, { entity: 'fine', entityId: n.id, vehicleId: n.vehicleId, driverId: null, action: 'status_changed', summary: `recorded that the payment of traffic notice ${n.noticeReference} is ${status === 'awaiting_receipt' ? 'awaiting the official receipt' : status}.` });
    return mockDelay(view(orgId, n), 200);
  },

  async recordReceipt(orgId: string, id: string, body: { receiptNumber: string; amount: { amount: number; currency: Currency }; paidAt: string; documentId?: string; attemptId?: string }): Promise<{ id: string; status: 'pending_verification' }> {
    assertFeature(orgId, 'fine_verification_disputes', 'write');
    assertModule(orgId, 'traffic_fines');
    requirePermission('fines.payment.initiate');
    const n = find(orgId, id);
    if (n.paymentStatus === 'paid' || n.paymentStatus === 'cancelled') conflict(`This notice is ${n.paymentStatus}.`);
    const num = body.receiptNumber.trim();
    if (num.length < 3) invalid('Enter the official receipt number.', { receiptNumber: ['Required.'] });
    if (!(body.amount.amount > 0)) invalid('Enter the amount on the receipt.', { amount: ['Required.'] });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(body.paidAt)) invalid('Enter the payment date.', { paidAt: ['Required.'] });
    if (body.paidAt > todayIso()) invalid('The payment date cannot be in the future.');
    if (body.documentId && !getDataset(orgId).documents.some((d) => d.id === body.documentId)) notFound('Document');
    if (body.attemptId && !n.attempts.some((a) => a.id === body.attemptId)) notFound('Payment attempt');
    if (store(orgId).notices.some((x) => x.payments.some((p) => p.receiptNumber === num))) conflict('This receipt number is already recorded. A receipt can settle only one notice.');
    const p = { id: newId('frec'), evidence: 'verified_official_receipt' as const, receiptNumber: num, amount: body.amount, paidAt: body.paidAt, documentId: body.documentId ?? null, status: 'pending_verification' as const, recordedBy: currentActor().name, verifiedBy: null, verifiedAt: null, rejectionReason: null, attemptId: body.attemptId ?? null };
    const { attemptId: _attempt, ...stored } = p;
    n.payments.unshift(stored);
    store(orgId).receiptAttempt.set(p.id, p.attemptId);
    n.paymentStatus = 'payment_processing';
    touch(n, entry('receipt_recorded', `Official receipt ${num} recorded; awaiting verification by a second person.`));
    recordAudit(orgId, { entity: 'fine', entityId: n.id, vehicleId: n.vehicleId, driverId: null, action: 'receipt_recorded', summary: `recorded official receipt ${num} for traffic notice ${n.noticeReference}; it needs verification.` });
    return mockDelay({ id: p.id, status: 'pending_verification' }, 200);
  },

  async reviewReceipt(orgId: string, receiptId: string, decision: 'verified' | 'rejected', reason?: string): Promise<FineNoticeView> {
    assertFeature(orgId, 'fine_verification_disputes', 'write');
    assertModule(orgId, 'traffic_fines');
    requirePermission('fines.payment.verify');
    const n = store(orgId).notices.find((x) => x.payments.some((p) => p.id === receiptId)) ?? notFound('Receipt');
    const p = n.payments.find((x) => x.id === receiptId)!;
    if (p.status !== 'pending_verification') conflict('This receipt has already been reviewed.');
    const actor = currentActor().name;
    if (p.recordedBy === actor) fail(403, 'forbidden', 'A receipt must be verified by someone other than the person who recorded it.');
    if (decision === 'rejected' && !reason?.trim()) invalid('Give the reason for rejecting the receipt.', { reason: ['Required.'] });
    if (decision === 'verified' && n.amount && (n.amount.currency !== p.amount.currency || n.amount.amount !== p.amount.amount) && !reason?.trim()) {
      invalid('The receipt amount differs from the notice amount. Add a note explaining the difference to verify it.', { reason: ['Required when amounts differ.'] });
    }
    Object.assign(p, { status: decision, verifiedBy: actor, verifiedAt: nowIso(), rejectionReason: decision === 'rejected' ? reason!.trim() : null });
    const attemptId = store(orgId).receiptAttempt.get(p.id);
    for (const a of n.attempts) {
      const linked = attemptId ? a.id === attemptId : decision === 'verified' && OPEN_ATTEMPT.includes(a.status);
      if (linked) Object.assign(a, { status: decision === 'verified' ? 'confirmed' : 'failed', resolution: decision === 'verified' ? `Official receipt ${p.receiptNumber} verified.` : `Receipt rejected: ${reason}`, resolvedAt: nowIso() });
    }
    if (decision === 'verified') {
      n.paymentStatus = 'paid';
      n.officialReceiptRef = p.receiptNumber;
      touch(n, entry('paid', `Official receipt ${p.receiptNumber} verified.${reason ? ` ${reason}` : ''}`));
    } else {
      n.paymentStatus = 'outstanding';
      touch(n, entry('receipt_rejected', reason));
    }
    recordAudit(orgId, { entity: 'fine', entityId: n.id, vehicleId: n.vehicleId, driverId: null, action: decision === 'verified' ? 'payment_confirmed' : 'rejected', summary: decision === 'verified' ? `verified official receipt ${p.receiptNumber}; traffic notice ${n.noticeReference} is paid.` : `rejected receipt ${p.receiptNumber} for traffic notice ${n.noticeReference}.` });
    return mockDelay(view(orgId, n), 200);
  },

  async openDispute(orgId: string, id: string, reason: string, officialReference?: string): Promise<FineNoticeDetail> {
    assertFeature(orgId, 'fine_verification_disputes', 'write');
    assertModule(orgId, 'traffic_fines');
    requirePermission('fines.dispute.manage');
    if (reason.trim().length < 10) invalid('Explain the grounds for the dispute (at least 10 characters).', { reason: ['At least 10 characters.'] });
    const n = find(orgId, id);
    if (!DISPUTE_FLOW[n.disputeStatus].includes('open')) conflict('This notice already has an active or closed dispute.');
    if (n.paymentStatus === 'paid') conflict('A paid notice cannot be disputed here.');
    const e = entry('open', reason.trim());
    n.disputes.unshift({ id: newId('fdisp'), status: 'open', reason: reason.trim(), officialReference: officialReference?.trim() || null, outcome: null, openedBy: currentActor().name, createdAt: e.at, history: [e] });
    n.disputeStatus = 'open';
    touch(n, entry('disputed', reason.trim()));
    recordAudit(orgId, { entity: 'fine', entityId: n.id, vehicleId: n.vehicleId, driverId: null, action: 'disputed', summary: `opened a dispute on traffic notice ${n.noticeReference}.` });
    return mockDelay(structuredClone(refresh(orgId, n)), 200);
  },

  async setDisputeStatus(orgId: string, disputeId: string, body: { status: 'under_review' | 'upheld' | 'rejected' | 'withdrawn'; note: string; officialReference?: string }): Promise<FineNoticeView> {
    assertFeature(orgId, 'fine_verification_disputes', 'write');
    assertModule(orgId, 'traffic_fines');
    requirePermission('fines.dispute.manage');
    const n = store(orgId).notices.find((x) => x.disputes.some((d) => d.id === disputeId)) ?? notFound('Dispute');
    const d = n.disputes.find((x) => x.id === disputeId)!;
    if (!DISPUTE_FLOW[d.status].includes(body.status)) conflict(`A dispute that is ${d.status.replace('_', ' ')} cannot move to ${body.status.replace('_', ' ')}.`);
    if (body.note.trim().length < 3) invalid('Add a note.', { note: ['Required.'] });
    if ((body.status === 'upheld' || body.status === 'rejected') && !(body.officialReference?.trim() || d.officialReference)) invalid('Record the official reference for the decision.', { officialReference: ['Required for a decision.'] });
    d.status = body.status;
    d.officialReference = body.officialReference?.trim() || d.officialReference;
    if (body.status === 'upheld' || body.status === 'rejected') d.outcome = body.note.trim();
    d.history.push(entry(body.status, body.note.trim()));
    n.disputeStatus = body.status;
    // An upheld dispute cancels the notice; nothing is owed.
    if (body.status === 'upheld') n.paymentStatus = 'cancelled';
    touch(n, entry(`dispute_${body.status}`, body.note.trim()));
    recordAudit(orgId, { entity: 'fine', entityId: n.id, vehicleId: n.vehicleId, driverId: null, action: 'status_changed', summary: `moved the dispute on traffic notice ${n.noticeReference} to ${FINE_DISPUTE_LABEL[body.status].toLowerCase()}.` });
    return mockDelay(view(orgId, n), 200);
  },

  async payments(orgId: string): Promise<FinePaymentHistoryRow[]> {
    assertModule(orgId, 'traffic_fines');
    const rows: FinePaymentHistoryRow[] = store(orgId).notices.flatMap((n) => [
      ...n.attempts.map((a) => ({ id: a.id, kind: 'attempt' as const, noticeId: n.id, noticeReference: n.noticeReference, registration: n.registration, vehicleId: n.vehicleId, driverId: n.driverId, driverName: driverLabel(orgId, n.driverId), status: a.status, amount: null, reference: null, actor: a.initiatedBy, at: a.createdAt, note: a.resolution })),
      ...n.payments.map((p) => ({ id: p.id, kind: 'receipt' as const, noticeId: n.id, noticeReference: n.noticeReference, registration: n.registration, vehicleId: n.vehicleId, driverId: n.driverId, driverName: driverLabel(orgId, n.driverId), status: p.status, amount: p.amount, reference: p.receiptNumber, actor: p.verifiedBy ?? p.recordedBy, at: p.verifiedAt ?? p.paidAt, note: p.rejectionReason })),
    ]);
    return mockDelay(rows.sort((a, b) => b.at.localeCompare(a.at)), 150);
  },

  async exportCsv(orgId: string): Promise<string> {
    assertModule(orgId, 'traffic_fines');
    requirePermission('fines.export');
    const rows = store(orgId).notices.map((n) => refresh(orgId, n));
    recordAudit(orgId, { entity: 'fine', entityId: orgId, vehicleId: null, driverId: null, action: 'exported', summary: `exported ${rows.length} traffic notice${rows.length === 1 ? '' : 's'}.` });
    return mockDelay(fineNoticesCsv(rows), 150);
  },

  async providers(orgId: string): Promise<FineProviderView[]> {
    assertModule(orgId, 'traffic_fines');
    const c = store(orgId).connection;
    return mockDelay([{ ...PAYMYFINES, ...structuredClone(c), credentialConfigured: false, credentialHint: null }], 120);
  },

  async updateConnection(orgId: string, _code: string, body: { requestReview?: boolean; evidence?: string; credential?: string }): Promise<FineProviderView> {
    assertModule(orgId, 'traffic_fines');
    requirePermission('integrations.manage');
    // Credentials are stored only by the API server, encrypted. The browser demonstration has nowhere safe to keep them.
    if (body.credential) fail(503, 'secret_store_not_configured', 'Credentials can be stored only on the CHENGETA server. The demonstration does not keep them.');
    const c = store(orgId).connection;
    if (body.requestReview && c.status === 'not_connected') c.status = 'under_review';
    if (body.evidence !== undefined) c.evidence = body.evidence;
    c.history.push(entry(body.requestReview ? 'review_requested' : 'evidence_updated'));
    recordAudit(orgId, { entity: 'integration', entityId: 'paymyfines', vehicleId: null, driverId: null, action: 'updated', summary: body.requestReview ? 'requested review of the connection to PayMyFines.' : 'updated the connection evidence for PayMyFines.' });
    return (await this.providers(orgId))[0]!;
  },

  async checkHealth(orgId: string, _code: string): Promise<FineProviderView> {
    assertModule(orgId, 'traffic_fines');
    requirePermission('integrations.manage');
    const c = store(orgId).connection;
    Object.assign(c, { lastHealthAt: nowIso(), lastHealthStatus: 'unavailable', lastError: 'Not connected: no documented API or authorised credentials.' });
    return (await this.providers(orgId))[0]!;
  },
};


const PAYMYFINES: Omit<FineProviderView, 'status' | 'evidence' | 'lastHealthAt' | 'lastHealthStatus' | 'lastError' | 'history' | 'credentialConfigured' | 'credentialHint'> = {
  code: 'paymyfines',
  name: 'PayMyFines (ZRP official portal)',
  officialUrl: OFFICIAL_FINE_PORTAL,
  apiAvailable: false,
  assessment: 'No public API, developer documentation or third-party access process was found. ZRP states no agents are contracted to collect fines. Notices are recorded manually and payment is made by the organisation on the official portal.',
  assessedAt: '2026-12-15T00:00:00.000Z',
};

export const mockFineService = { ...mockFineServiceCore, ...mockFineServiceRest };
