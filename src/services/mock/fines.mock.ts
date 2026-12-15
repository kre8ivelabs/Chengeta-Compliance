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
import { demoFineNotices } from './data/fines';
import { mockDelay } from './delay';
import { currentActor, getDataset, newId, recordAudit, requirePermission } from './db';
import { assertModule } from './platformStore';

interface Store {
  notices: FineNoticeDetail[];
  idempotency: Map<string, { attemptId: string; noticeId: string }>;
  /** Receipt id to the attempt it settles, when one was named. */
  receiptAttempt: Map<string, string | null>;
  connection: Pick<FineProviderView, 'status' | 'evidence' | 'lastHealthAt' | 'lastHealthStatus' | 'lastError' | 'history'>;
}

const stores = new Map<string, Store>();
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
  }
  return s;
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
  n.paymentBlocker = paymentBlocker(n);
  return n;
}

const view = (orgId: string, n: FineNoticeDetail): FineNoticeView => {
  const { history: _h, attempts: _a, payments: _p, disputes: _d, ...rest } = refresh(orgId, n);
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
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.noticeDate ?? '')) errors.noticeDate = ['Enter a date.'];
  else if (input.offenceDate > input.noticeDate) errors.noticeDate = ['The notice date cannot be before the offence date.'];
  else if (input.noticeDate > todayIso()) errors.noticeDate = ['The notice date cannot be in the future.'];
  if (input.amount && !(input.amount.amount > 0 && input.amount.amount <= 1e7)) errors.amount = ['Enter an amount greater than zero.'];
  if (Object.keys(errors).length) invalid('Check the highlighted fields.', errors);
  return { ...input, noticeReference: ref, registration: input.registration.trim().toUpperCase(), offenceDescription: input.offenceDescription.trim() };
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
  };
  store(orgId).notices.unshift(n);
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

export const mockFineService = {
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
    Object.assign(n, {
      noticeReference: clean.noticeReference,
      registration: clean.registration,
      vehicleId: vehicleFor(orgId, clean.registration),
      offenceDescription: clean.offenceDescription,
      offenceCode: clean.offenceCode || null,
      offenceDate: clean.offenceDate,
      noticeDate: clean.noticeDate,
      location: clean.location || null,
      amount: clean.amount,
      notes: clean.notes ?? '',
      // A corrected notice must be checked again.
      verification: 'unverified',
      amountVerified: false,
    });
    touch(n, entry('corrected', 'Details changed; verification reset.'));
    recordAudit(orgId, { entity: 'fine', entityId: n.id, vehicleId: n.vehicleId, driverId: null, action: 'updated', summary: `corrected traffic notice ${n.noticeReference}; it must be verified again.` });
    return mockDelay(view(orgId, n), 200);
  },

  async verify(orgId: string, id: string, body: { amountVerified: boolean; driverId?: string | null; note?: string }): Promise<FineNoticeView> {
    assertModule(orgId, 'traffic_fines');
    requirePermission('fines.verify');
    const n = find(orgId, id);
    if (body.amountVerified && !n.amount) invalid('Record the amount shown on the official portal before confirming it.');
    if (body.driverId && !getDataset(orgId).drivers.some((d) => d.id === body.driverId)) notFound('Driver');
    const actor = currentActor().name;
    n.verification = 'verified';
    n.amountVerified = body.amountVerified;
    n.lastVerifiedAt = nowIso();
    n.lastVerifiedBy = actor;
    if (body.driverId !== undefined) {
      n.driverId = body.driverId;
      n.driverVerifiedBy = body.driverId ? actor : null;
    }
    touch(n, entry('verified', body.note || 'Checked against the official portal.'));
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
    assertModule(orgId, 'traffic_fines');
    requirePermission('fines.payment.initiate');
    if (!/^[A-Za-z0-9_-]{16,128}$/.test(idempotencyKey)) invalid('Send an Idempotency-Key header (16 to 128 letters, digits, - or _).');
    const s = store(orgId);
    const replay = s.idempotency.get(idempotencyKey);
    if (replay) {
      if (replay.noticeId !== id) conflict('This Idempotency-Key was used for another notice.');
      const n = find(orgId, id);
      const a = n.attempts.find((x) => x.id === replay.attemptId)!;
      return mockDelay({ attemptId: a.id, officialUrl: a.officialUrl, noticeReference: n.noticeReference, replayed: true, notice: view(orgId, n) }, 120);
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
    return mockDelay({ attemptId: a.id, officialUrl: a.officialUrl, noticeReference: n.noticeReference, replayed: false, notice: view(orgId, n) }, 200);
  },

  async setAttemptStatus(orgId: string, attemptId: string, status: 'awaiting_receipt' | 'failed' | 'cancelled', note?: string): Promise<FineNoticeView> {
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
      ...n.attempts.map((a) => ({ id: a.id, kind: 'attempt' as const, noticeId: n.id, noticeReference: n.noticeReference, registration: n.registration, status: a.status, amount: null, reference: null, actor: a.initiatedBy, at: a.createdAt, note: a.resolution })),
      ...n.payments.map((p) => ({ id: p.id, kind: 'receipt' as const, noticeId: n.id, noticeReference: n.noticeReference, registration: n.registration, status: p.status, amount: p.amount, reference: p.receiptNumber, actor: p.verifiedBy ?? p.recordedBy, at: p.verifiedAt ?? p.paidAt, note: p.rejectionReason })),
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

