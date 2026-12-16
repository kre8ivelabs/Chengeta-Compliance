/**
 * DEMONSTRATION payments services: arrears register, fee schedule,
 * quotations, payment requests, the payment simulator and its signed
 * webhooks, refunds, reconciliation and ledgers.
 *
 * Rules kept here (and in the API):
 * - A payment is paid only when a provider confirms it (signed webhook or
 *   status lookup) or finance confirms a direct payment. Never from a redirect.
 * - Estimates and unverified amounts cannot be paid.
 * - One payment request per beneficiary and currency; CHENGETA invoices are
 *   never mixed with third-party obligations.
 * - Repeating a start with the same idempotency key returns the same transaction.
 * - Ledger entries are append-only; corrections are reversals.
 */
import type { Currency } from '@/types/compliance';
import type { Invoice } from '@/types/commercial';
import type {
  AmountSource,
  ApprovalPolicy,
  Beneficiary,
  FeeCategory,
  FeeScheduleEntry,
  LedgerEntry,
  LedgerKey,
  Obligation,
  PaymentChannel,
  PaymentProvider,
  PaymentRequest,
  PaymentStatus,
  PaymentTransaction,
  Quotation,
  QuotationLine,
  QuotationScope,
  RefundRecord,
  WebhookEvent,
} from '@/types/payments';
import type { Receipt } from '@/types/commercial';
import { ApiError } from '@/services/api/errors';
import { approvalBlocker, approvalsGiven, approvalsRequired, requesterMayApprove, validatePolicy } from '@/domain/payments/approval';
import { summariseArrears, validateObligation, type ArrearsSummary } from '@/domain/payments/arrears';
import { ledgerBalances, reversalOf } from '@/domain/payments/ledger';
import { assertTransition, canStartPayment, isFinalTransaction, remainingDue, statusFromAmounts } from '@/domain/payments/lifecycle';
import { CHANNEL_LABEL, DEMO_PROVIDER_ID, paymentReference, providerFee, providersFor } from '@/domain/payments/providers';
import { FEE_CATEGORY_LABEL, buildQuotationLines, groupForPayment, obligationOutstanding, partialError, quotationTotals } from '@/domain/payments/quotation';
import { signWebhook, verifyWebhookSignature } from '@/domain/payments/webhooks';
import { csvToObjects } from '@/domain/csv';
import { mockDelay } from './delay';
import { currentRole, getDataset, newId, recordAudit, requirePermission } from './db';
import { readMockSession } from './auth.mock';
import {
  actorName,
  approvalPolicyOf,
  confirmInvoicePayment,
  ensurePaymentsData,
  invoiceBalance,
  nextNumber,
  platform,
  postLedger,
  savePlatform,
  subscriptionOf,
  CHENGETA_BENEFICIARY_ID,
} from './platformStore';

const invalid = (message: string, details?: Record<string, string[]>) => new ApiError(422, { code: 'validation_error', message, details });
const notFound = (what: string) => new ApiError(404, { code: 'not_found', message: `${what} was not found.` });
const conflict = (message: string, code = 'conflict') => new ApiError(409, { code, message });
const forbidden = (message: string) => new ApiError(403, { code: 'forbidden', message });
const nowIso = () => new Date().toISOString();
const clone = <T>(v: T): T => structuredClone(v);

/**
 * Signing secret for the DEMONSTRATION simulator only. It protects nothing
 * real; it exists so the webhook path verifies signatures exactly as the API
 * does. Real provider secrets are held by the API server and never reach the browser.
 */
const DEMO_WEBHOOK_SECRET = 'demonstration-simulator-signing-key';

function session() {
  const s = readMockSession();
  if (!s) throw new ApiError(401, { code: 'unauthorised', message: 'Sign in to continue.' });
  return s;
}

function member(orgId: string) {
  const s = session();
  if (!!s.user.platformRole) throw forbidden('CHENGETA staff cannot see or act on customer payments.');
  if (!s.user.organisationIds.includes(orgId)) throw forbidden('You do not have access to this organisation.');
  ensurePaymentsData(orgId);
  return s;
}

function audit(orgId: string, entity: 'obligation' | 'quotation' | 'payment' | 'refund' | 'settings', entityId: string, action: Parameters<typeof recordAudit>[1]['action'], summary: string, vehicleId: string | null = null) {
  recordAudit(orgId, { entity, entityId, vehicleId, driverId: null, action, summary });
}

function beneficiary(id: string): Beneficiary {
  const b = platform().beneficiaries.find((x) => x.id === id);
  if (!b) throw notFound('Beneficiary');
  return b;
}

function vehicleRefs(orgId: string) {
  return getDataset(orgId).vehicles.map((v) => ({ id: v.id, label: `${v.fleetNumber} · ${v.registration}`, type: v.type }));
}

function setStatus(r: PaymentRequest, to: PaymentStatus, note: string, actor = actorName()) {
  if (r.status === to) return;
  assertTransition(r.status, to);
  r.history.unshift({ at: nowIso(), actor, from: r.status, to, note });
  r.status = to;
  r.updatedAt = nowIso();
}


// =====================================================================
// Centre overview
// =====================================================================

export interface PaymentsCentreOverview {
  arrears: ArrearsSummary;
  /** CHENGETA balance per currency (subscription and service invoices). */
  chengetaOutstanding: Partial<Record<Currency, number>>;
  openQuotations: number;
  awaitingApproval: number;
  awaitingPayment: number;
  awaitingConfirmation: number;
  paidThisMonth: Partial<Record<Currency, number>>;
  subscription: { planName: string; status: string; renewsOn: string };
  /** Payment channels that can be used now, by beneficiary. Honest about demonstration mode. */
  channels: { beneficiaryId: string; beneficiaryName: string; settlement: Beneficiary['settlement']; providers: { name: string; mode: PaymentProvider['mode']; channels: PaymentChannel[] }[] }[];
  demonstration: boolean;
}

export interface PaymentsReference {
  beneficiaries: Beneficiary[];
  /** Provider records hold no secrets: only whether credentials are configured on the server. */
  providers: PaymentProvider[];
  vehicles: { id: string; label: string; type: string }[];
  policy: ApprovalPolicy;
}

function arrearsFor(orgId: string): ArrearsSummary {
  const p = platform();
  const vehicles = vehicleRefs(orgId);
  return summariseArrears(
    p.obligations.filter((o) => o.organisationId === orgId),
    { vehicle: (id) => vehicles.find((v) => v.id === id)?.label ?? 'Organisation-level', category: (c) => FEE_CATEGORY_LABEL[c], beneficiary: (id) => beneficiary(id).name },
    nowIso().slice(0, 10),
  );
}

// =====================================================================
// Customer services
// =====================================================================

export const mockPaymentsService = {
  async overview(orgId: string): Promise<PaymentsCentreOverview> {
    member(orgId);
    const p = platform();
    const sub = subscriptionOf(orgId);
    const plan = p.plans.find((x) => x.code === sub.planCode)!;
    const reqs = p.paymentRequests.filter((r) => r.organisationId === orgId);
    const monthStart = nowIso().slice(0, 7);
    const paidThisMonth: Partial<Record<Currency, number>> = {};
    for (const t of p.transactions) if (t.organisationId === orgId && t.status === 'succeeded' && (t.confirmedAt ?? '').startsWith(monthStart)) paidThisMonth[t.currency] = (paidThisMonth[t.currency] ?? 0) + t.amountMinor;
    const chengetaOutstanding: Partial<Record<Currency, number>> = {};
    for (const i of p.invoices) if (i.organisationId === orgId && ['issued', 'overdue', 'partially_paid', 'payment_reported'].includes(i.status)) chengetaOutstanding[i.currency] = (chengetaOutstanding[i.currency] ?? 0) + invoiceBalance(i);
    const used = new Set(p.obligations.filter((o) => o.organisationId === orgId).map((o) => o.beneficiaryId));
    used.add(CHENGETA_BENEFICIARY_ID);
    return mockDelay(
      clone({
        arrears: arrearsFor(orgId),
        chengetaOutstanding,
        openQuotations: p.quotations.filter((q) => q.organisationId === orgId && (q.status === 'draft' || q.status === 'issued')).length,
        awaitingApproval: reqs.filter((r) => r.status === 'quoted').length,
        awaitingPayment: reqs.filter((r) => ['approved', 'pending_payment', 'failed', 'partially_paid'].includes(r.status)).length,
        awaitingConfirmation: p.transactions.filter((t) => t.organisationId === orgId && t.status === 'processing').length,
        paidThisMonth,
        subscription: { planName: plan.name, status: sub.status, renewsOn: sub.trialEndsAt ?? sub.currentPeriodEnd },
        channels: p.beneficiaries
          .filter((b) => b.active && used.has(b.id))
          .map((b) => ({
            beneficiaryId: b.id,
            beneficiaryName: b.name,
            settlement: b.settlement,
            providers: providersFor(b, p.providers, 'USD', true).map((x) => ({ name: x.name, mode: x.mode, channels: x.channels })),
          })),
        demonstration: true,
      }),
      200,
    );
  },

  async reference(orgId: string): Promise<PaymentsReference> {
    member(orgId);
    const p = platform();
    return mockDelay(
      clone({
        beneficiaries: p.beneficiaries.filter((b) => b.active),
        providers: p.providers,
        vehicles: vehicleRefs(orgId),
        policy: approvalPolicyOf(orgId),
      }),
      120,
    );
  },

  // ---------------- Arrears register ----------------

  async obligations(orgId: string): Promise<Obligation[]> {
    member(orgId);
    return mockDelay(clone(platform().obligations.filter((o) => o.organisationId === orgId).sort((a, b) => a.dueDate.localeCompare(b.dueDate))), 200);
  },

  async createObligation(
    orgId: string,
    input: Pick<Obligation, 'vehicleId' | 'beneficiaryId' | 'category' | 'description' | 'reference' | 'amountMinor' | 'penaltiesMinor' | 'currency' | 'dueDate' | 'sourceDetail'> & { source: Exclude<AmountSource, 'chengeta_estimate' | 'provider_api'> },
  ): Promise<Obligation> {
    requirePermission('payments.initiate');
    member(orgId);
    const errors = validateObligation(input);
    if (Object.keys(errors).length) throw invalid('Check the highlighted fields.', Object.fromEntries(Object.entries(errors).map(([k, v]) => [k, [v]])));
    const b = beneficiary(input.beneficiaryId);
    if (!b.currencies.includes(input.currency)) throw invalid(`${b.name} is not set up for ${input.currency}.`);
    const ds = getDataset(orgId);
    const v = input.vehicleId ? ds.vehicles.find((x) => x.id === input.vehicleId) : null;
    if (input.vehicleId && !v) throw notFound('Vehicle');
    const p = platform();
    const dup = p.obligations.find((o) => o.organisationId === orgId && o.beneficiaryId === input.beneficiaryId && o.reference.trim().toLowerCase() === input.reference.trim().toLowerCase() && o.status !== 'cancelled');
    if (dup) throw conflict(`An obligation with reference ${input.reference.trim()} for ${b.name} is already on the register.`, 'duplicate');
    const at = nowIso();
    const o: Obligation = {
      id: newId('obl'),
      organisationId: orgId,
      vehicleId: v?.id ?? null,
      vehicleLabel: v ? `${v.fleetNumber} · ${v.registration}` : null,
      beneficiaryId: b.id,
      category: input.category,
      description: input.description.trim(),
      reference: input.reference.trim(),
      amountMinor: input.amountMinor,
      penaltiesMinor: input.penaltiesMinor,
      currency: input.currency,
      dueDate: input.dueDate,
      source: input.source,
      sourceDetail: input.sourceDetail.trim(),
      verification: 'unverified',
      verifiedBy: null,
      verifiedAt: null,
      paidMinor: 0,
      status: 'outstanding',
      createdAt: at,
      createdBy: actorName(),
      updatedAt: at,
    };
    p.obligations.push(o);
    postLedger({ ledger: 'obligations', organisationId: orgId, at, type: 'obligation_recorded', reference: o.reference, description: `${FEE_CATEGORY_LABEL[o.category]} owed to ${b.name}${o.vehicleLabel ? ` (${o.vehicleLabel})` : ''} — unverified`, debitMinor: o.amountMinor + o.penaltiesMinor, creditMinor: 0, currency: o.currency, relatedId: o.id, createdBy: actorName() });
    audit(orgId, 'obligation', o.id, 'created', `recorded ${FEE_CATEGORY_LABEL[o.category].toLowerCase()} of ${o.currency} ${(o.amountMinor / 100).toFixed(2)} owed to ${b.name} (unverified).`, o.vehicleId);
    savePlatform();
    return mockDelay(clone(o), 250);
  },

  /** Imports a beneficiary statement. Rows are unverified until someone checks them against the statement. */
  async importStatement(orgId: string, beneficiaryId: string, statementName: string, csv: string, dryRun: boolean): Promise<{ rows: { line: number; ok: boolean; message: string; label: string }[]; created: number }> {
    requirePermission('payments.initiate');
    member(orgId);
    const b = beneficiary(beneficiaryId);
    if (statementName.trim().length < 3) throw invalid('Name the statement (for example “ZINARA statement March 2026”).', { statementName: ['Name the statement.'] });
    let rows: Record<string, string>[];
    try {
      rows = csvToObjects(csv).rows;
    } catch (e) {
      throw invalid((e as Error).message);
    }
    if (rows.length === 0) throw invalid('The file has no rows.');
    if (rows.length > 1000) throw invalid('Import at most 1,000 rows at a time.');
    const ds = getDataset(orgId);
    const p = platform();
    const seen = new Set<string>();
    const out: { line: number; ok: boolean; message: string; label: string }[] = [];
    const accepted: Obligation[] = [];
    rows.forEach((r, i) => {
      const line = i + 2;
      const reg = (r.registration ?? '').trim().toUpperCase().replace(/\s+/g, ' ');
      const v = reg ? ds.vehicles.find((x) => x.registration.toUpperCase().replace(/\s+/g, ' ') === reg) : null;
      const amount = Math.round(Number(r.amount) * 100);
      const penalties = Math.round(Number(r.penalties || 0) * 100);
      const category = (r.category ?? '').trim() as FeeCategory;
      const reference = (r.reference ?? '').trim();
      const currency = (r.currency ?? '').trim().toUpperCase() as Currency;
      const errs = validateObligation({ amountMinor: amount, penaltiesMinor: penalties, currency, dueDate: (r.due_date ?? '').trim(), reference, description: (r.description ?? '').trim() || FEE_CATEGORY_LABEL[category] || '', source: 'imported_statement', sourceDetail: statementName });
      if (!(category in FEE_CATEGORY_LABEL)) errs.category = `Unknown category “${r.category ?? ''}”.`;
      if (reg && !v) errs.registration = `No vehicle with registration ${reg}.`;
      const key = reference.toLowerCase();
      if (seen.has(key)) errs.reference = 'Reference repeated in this file.';
      else if (p.obligations.some((o) => o.organisationId === orgId && o.beneficiaryId === b.id && o.reference.toLowerCase() === key && o.status !== 'cancelled')) errs.reference = 'Already on the register.';
      seen.add(key);
      const label = `${reference || '—'} · ${reg || 'organisation'} · ${currency} ${(amount / 100).toFixed(2)}`;
      if (Object.keys(errs).length) return out.push({ line, ok: false, message: Object.values(errs).join(' '), label });
      out.push({ line, ok: true, message: 'Ready to import (unverified).', label });
      accepted.push({
        id: newId('obl'),
        organisationId: orgId,
        vehicleId: v?.id ?? null,
        vehicleLabel: v ? `${v.fleetNumber} · ${v.registration}` : null,
        beneficiaryId: b.id,
        category,
        description: (r.description ?? '').trim() || FEE_CATEGORY_LABEL[category],
        reference,
        amountMinor: amount,
        penaltiesMinor: penalties,
        currency,
        dueDate: (r.due_date ?? '').trim(),
        source: 'imported_statement',
        sourceDetail: statementName.trim(),
        verification: 'unverified',
        verifiedBy: null,
        verifiedAt: null,
        paidMinor: 0,
        status: 'outstanding',
        createdAt: nowIso(),
        createdBy: actorName(),
        updatedAt: nowIso(),
      });
    });
    if (!dryRun && accepted.length) {
      p.obligations.push(...accepted);
      for (const o of accepted) postLedger({ ledger: 'obligations', organisationId: orgId, at: o.createdAt, type: 'obligation_imported', reference: o.reference, description: `${FEE_CATEGORY_LABEL[o.category]} owed to ${b.name} from ${statementName.trim()} — unverified`, debitMinor: o.amountMinor + o.penaltiesMinor, creditMinor: 0, currency: o.currency, relatedId: o.id, createdBy: actorName() });
      audit(orgId, 'obligation', newId('imp'), 'imported', `imported ${accepted.length} obligation${accepted.length === 1 ? '' : 's'} from “${statementName.trim()}” (${out.length - accepted.length} rejected). All are unverified until checked.`);
      savePlatform();
    }
    return mockDelay({ rows: out, created: dryRun ? 0 : accepted.length }, 350);
  },

  /** Marks an amount as checked against the beneficiary's own statement or notice. Needs a different person from the one who recorded it. */
  async verifyObligation(orgId: string, obligationId: string, decision: 'verified' | 'disputed', note: string): Promise<Obligation> {
    requirePermission('payments.verify');
    const s = member(orgId);
    const o = platform().obligations.find((x) => x.id === obligationId && x.organisationId === orgId);
    if (!o) throw notFound('Obligation');
    if (o.source === 'chengeta_estimate') throw conflict('A CHENGETA estimate cannot be verified. Record the official amount instead.');
    if (o.createdBy === actorName() && approvalPolicyOf(orgId).makerChecker) throw forbidden('Separation of duties: someone other than the person who recorded this amount must verify it.');
    if (note.trim().length < 3) throw invalid('Say what you checked the amount against.', { note: ['Say what you checked the amount against.'] });
    Object.assign(o, { verification: decision, verifiedBy: `${s.user.firstName} ${s.user.lastName}`, verifiedAt: nowIso(), updatedAt: nowIso() });
    audit(orgId, 'obligation', o.id, decision === 'verified' ? 'verified' : 'rejected', `${decision === 'verified' ? 'verified' : 'disputed'} ${o.reference} (${o.currency} ${(o.amountMinor / 100).toFixed(2)}): ${note.trim()}`, o.vehicleId);
    savePlatform();
    return mockDelay(clone(o), 200);
  },

  async cancelObligation(orgId: string, obligationId: string, reason: string): Promise<Obligation> {
    requirePermission('payments.initiate');
    member(orgId);
    const o = platform().obligations.find((x) => x.id === obligationId && x.organisationId === orgId);
    if (!o) throw notFound('Obligation');
    if (o.paidMinor > 0) throw conflict('Payments have been recorded against this obligation. It cannot be cancelled; record a correction instead.');
    if (o.status === 'cancelled') throw conflict('Already cancelled.');
    if (reason.trim().length < 5) throw invalid('Give a reason.', { reason: ['Give a reason.'] });
    o.status = 'cancelled';
    o.updatedAt = nowIso();
    const original = platform().ledger.find((e) => e.relatedId === o.id && e.ledger === 'obligations' && !e.correctsEntryId);
    if (original) postLedger(reversalOf(original, nowIso(), actorName(), reason.trim()));
    audit(orgId, 'obligation', o.id, 'status_changed', `cancelled obligation ${o.reference}: ${reason.trim()}`, o.vehicleId);
    savePlatform();
    return mockDelay(clone(o), 200);
  },

  // ---------------- Fee schedule ----------------

  async feeSchedule(orgId: string): Promise<FeeScheduleEntry[]> {
    member(orgId);
    return mockDelay(clone(platform().feeSchedule.filter((f) => f.organisationId === orgId)), 150);
  },

  async saveFee(orgId: string, input: Omit<FeeScheduleEntry, 'id' | 'organisationId' | 'enteredBy' | 'enteredAt'> & { id?: string }): Promise<FeeScheduleEntry[]> {
    requirePermission('payments.initiate');
    member(orgId);
    const errors: Record<string, string[]> = {};
    if (!Number.isInteger(input.amountMinor) || input.amountMinor <= 0) errors.amount = ['Enter the fee amount.'];
    if (input.sourceNote.trim().length < 5) errors.sourceNote = ['Say where this figure comes from (fee notice, invoice, published tariff).'];
    if (input.description.trim().length < 3) errors.description = ['Describe the fee.'];
    if (Object.keys(errors).length) throw invalid('Check the highlighted fields.', errors);
    beneficiary(input.beneficiaryId);
    const p = platform();
    const entry: FeeScheduleEntry = { ...input, id: input.id ?? newId('fee'), organisationId: orgId, description: input.description.trim(), sourceNote: input.sourceNote.trim(), enteredBy: actorName(), enteredAt: nowIso() };
    const i = p.feeSchedule.findIndex((f) => f.id === entry.id && f.organisationId === orgId);
    if (i >= 0) p.feeSchedule[i] = entry;
    else p.feeSchedule.push(entry);
    audit(orgId, 'settings', entry.id, 'settings_changed', `${i >= 0 ? 'updated' : 'added'} the fee-schedule entry “${entry.description}” (${entry.currency} ${(entry.amountMinor / 100).toFixed(2)}, source: ${entry.sourceNote}). Used only for estimates.`);
    savePlatform();
    return mockDelay(clone(p.feeSchedule.filter((f) => f.organisationId === orgId)), 200);
  },

  async deleteFee(orgId: string, feeId: string): Promise<FeeScheduleEntry[]> {
    requirePermission('payments.initiate');
    member(orgId);
    const p = platform();
    const f = p.feeSchedule.find((x) => x.id === feeId && x.organisationId === orgId);
    if (!f) throw notFound('Fee');
    p.feeSchedule = p.feeSchedule.filter((x) => x !== f);
    audit(orgId, 'settings', f.id, 'settings_changed', `removed the fee-schedule entry “${f.description}”.`);
    savePlatform();
    return mockDelay(clone(p.feeSchedule.filter((x) => x.organisationId === orgId)), 150);
  },

  // ---------------- Quotations ----------------

  async quotations(orgId: string): Promise<Quotation[]> {
    member(orgId);
    return mockDelay(clone(platform().quotations.filter((q) => q.organisationId === orgId).sort((a, b) => b.createdAt.localeCompare(a.createdAt))), 200);
  },

  async previewQuotation(orgId: string, sel: { vehicleIds: string[] | 'all'; categories: FeeCategory[] | 'all'; includeEstimates: boolean }): Promise<{ lines: QuotationLine[]; totals: Quotation['totals'] }> {
    member(orgId);
    const p = platform();
    const lines = buildQuotationLines(sel, p.obligations.filter((o) => o.organisationId === orgId), p.feeSchedule.filter((f) => f.organisationId === orgId), vehicleRefs(orgId), p.beneficiaries);
    return mockDelay({ lines, totals: quotationTotals(lines) }, 250);
  },

  async createQuotation(
    orgId: string,
    input: { title: string; scope: QuotationScope; vehicleIds: string[] | 'all'; categories: FeeCategory[] | 'all'; includeEstimates: boolean; allowPartial: boolean; validDays: number; notes: string; revisionOf?: string; payAmounts?: Record<string, number> },
  ): Promise<Quotation> {
    requirePermission('payments.initiate');
    member(orgId);
    const p = platform();
    if (input.title.trim().length < 3) throw invalid('Give the quotation a title.', { title: ['Give the quotation a title.'] });
    if (!Number.isInteger(input.validDays) || input.validDays < 1 || input.validDays > 60) throw invalid('Validity must be 1–60 days.', { validDays: ['Choose 1–60 days.'] });
    const lines = buildQuotationLines(input, p.obligations.filter((o) => o.organisationId === orgId), p.feeSchedule.filter((f) => f.organisationId === orgId), vehicleRefs(orgId), p.beneficiaries);
    if (lines.length === 0) throw invalid('Nothing is recorded for the selected vehicles and categories. Record obligations in the arrears register, or add fee-schedule entries for estimates.');
    for (const l of lines) {
      const key = l.obligationId ?? l.feeScheduleId ?? '';
      const want = input.payAmounts?.[key];
      if (want != null && l.basis === 'official') {
        const err = partialError(l, want, input.allowPartial);
        if (err) throw invalid(`${l.description}: ${err}`);
        l.payMinor = want;
      }
    }
    let revision = 1;
    let prior: Quotation | undefined;
    if (input.revisionOf) {
      prior = p.quotations.find((q) => q.id === input.revisionOf && q.organisationId === orgId);
      if (!prior) throw notFound('Quotation');
      if (prior.status === 'converted') throw conflict('This quotation has already become payment requests. Create a new quotation instead.');
      revision = prior.revision + 1;
    }
    const at = nowIso();
    const q: Quotation = {
      id: newId('quo'),
      number: prior ? `${prior.number.replace(/-R\d+$/, '')}-R${revision}` : nextNumber('quotation', 'QUO'),
      organisationId: orgId,
      title: input.title.trim(),
      scope: input.scope,
      status: 'draft',
      lines,
      totals: quotationTotals(lines),
      allowPartial: input.allowPartial,
      revision,
      revisionOf: prior?.id ?? null,
      supersededBy: null,
      expiresAt: new Date(Date.now() + input.validDays * 86_400_000).toISOString(),
      createdAt: at,
      createdBy: actorName(),
      issuedAt: null,
      decidedAt: null,
      decidedBy: null,
      rejectionReason: null,
      paymentRequestIds: [],
      notes: input.notes.trim(),
    };
    if (prior) {
      prior.status = 'superseded';
      prior.supersededBy = q.id;
    }
    p.quotations.push(q);
    audit(orgId, 'quotation', q.id, 'created', `${prior ? `revised ${prior.number} as` : 'prepared'} quotation ${q.number} “${q.title}” with ${lines.length} line${lines.length === 1 ? '' : 's'}.`);
    savePlatform();
    return mockDelay(clone(q), 300);
  },

  async issueQuotation(orgId: string, id: string): Promise<Quotation> {
    requirePermission('payments.initiate');
    member(orgId);
    const q = platform().quotations.find((x) => x.id === id && x.organisationId === orgId);
    if (!q) throw notFound('Quotation');
    if (q.status !== 'draft') throw conflict('Only a draft can be issued for approval.');
    q.status = 'issued';
    q.issuedAt = nowIso();
    audit(orgId, 'quotation', q.id, 'status_changed', `issued quotation ${q.number} for approval.`);
    savePlatform();
    return mockDelay(clone(q), 200);
  },

  async decideQuotation(orgId: string, id: string, decision: 'approved' | 'rejected', reason: string): Promise<Quotation> {
    requirePermission('payments.verify');
    member(orgId);
    const q = platform().quotations.find((x) => x.id === id && x.organisationId === orgId);
    if (!q) throw notFound('Quotation');
    if (new Date(q.expiresAt) < new Date()) {
      q.status = 'expired';
      savePlatform();
      throw conflict('This quotation has expired. Revise it to refresh the amounts.');
    }
    if (q.status !== 'issued') throw conflict('Only an issued quotation can be approved or rejected.');
    if (decision === 'rejected' && reason.trim().length < 3) throw invalid('Give a reason for rejecting.', { reason: ['Give a reason.'] });
    const payable = Object.values(q.totals).reduce((s, t) => s + (t?.payMinor ?? 0), 0);
    if (decision === 'approved' && payable === 0) throw conflict('Nothing on this quotation can be paid yet: every line is an estimate or unverified.');
    q.status = decision;
    q.decidedAt = nowIso();
    q.decidedBy = actorName();
    q.rejectionReason = decision === 'rejected' ? reason.trim() : null;
    audit(orgId, 'quotation', q.id, decision === 'approved' ? 'approved' : 'rejected', `${decision} quotation ${q.number}${decision === 'rejected' ? `: ${reason.trim()}` : ''}.`);
    savePlatform();
    return mockDelay(clone(q), 200);
  },

  /** Turns an approved quotation into payment requests, one per beneficiary and currency. */
  async convertQuotation(orgId: string, id: string): Promise<{ requests: PaymentRequest[]; excluded: { description: string; reason: string }[] }> {
    requirePermission('payments.initiate');
    const s = member(orgId);
    const p = platform();
    const q = p.quotations.find((x) => x.id === id && x.organisationId === orgId);
    if (!q) throw notFound('Quotation');
    if (q.status !== 'approved') throw conflict(q.status === 'converted' ? 'Payment requests already exist for this quotation.' : 'Approve the quotation first.');
    const { groups, excluded } = groupForPayment(q);
    // Duplicate-payment protection: an obligation already in an open request is not requested again.
    const open = new Set(
      p.paymentRequests
        .filter((r) => r.organisationId === orgId && !['cancelled', 'failed', 'refunded'].includes(r.status))
        .flatMap((r) => r.allocations.map((a) => a.obligationId))
        .filter(Boolean),
    );
    const policy = approvalPolicyOf(orgId);
    const requests: PaymentRequest[] = [];
    const skipped: { description: string; reason: string }[] = excluded.map((e) => ({ description: e.line.description, reason: e.reason }));
    for (const g of groups) {
      const lines = g.lines.filter((l) => {
        if (l.obligationId && open.has(l.obligationId)) {
          skipped.push({ description: l.description, reason: 'Already in an open payment request.' });
          return false;
        }
        return true;
      });
      if (!lines.length) continue;
      const amount = lines.reduce((sum, l) => sum + l.payMinor, 0);
      const b = beneficiary(g.beneficiaryId);
      const at = nowIso();
      p.counters.payment += 1;
      const r: PaymentRequest = {
        id: newId('pay'),
        reference: paymentReference('PR', p.counters.payment),
        organisationId: orgId,
        kind: 'compliance',
        sourceType: 'quotation',
        sourceId: q.id,
        sourceNumber: q.number,
        beneficiaryId: b.id,
        beneficiaryName: b.name,
        settlement: b.settlement,
        allocations: lines.map((l) => ({ obligationId: l.obligationId, invoiceId: null, description: `${l.vehicleLabel ? `${l.vehicleLabel} — ` : ''}${l.description} (${l.reference})`, amountMinor: l.payMinor })),
        amountMinor: amount,
        currency: g.currency,
        paidMinor: 0,
        refundedMinor: 0,
        status: 'draft',
        approvalsRequired: approvalsRequired(policy, amount, g.currency),
        approvals: [],
        requestedBy: actorName(),
        requestedByEmail: s.user.email,
        createdAt: at,
        updatedAt: at,
        history: [{ at, actor: actorName(), from: null, to: 'draft', note: `Created from quotation ${q.number}.` }],
      };
      setStatus(r, 'quoted', 'Awaiting approval under the organisation’s payment policy.');
      p.paymentRequests.push(r);
      requests.push(r);
      for (const l of lines) if (l.obligationId) open.add(l.obligationId);
      audit(orgId, 'payment', r.id, 'created', `raised payment request ${r.reference} for ${r.currency} ${(amount / 100).toFixed(2)} to ${b.name} from quotation ${q.number}.`);
    }
    if (!requests.length) throw conflict('No payment requests were created: every line is excluded.', 'nothing_payable');
    q.status = 'converted';
    q.paymentRequestIds = requests.map((r) => r.id);
    savePlatform();
    return mockDelay(clone({ requests, excluded: skipped }), 350);
  },

  // ---------------- Payment requests ----------------

  async paymentRequests(orgId: string): Promise<PaymentRequest[]> {
    member(orgId);
    return mockDelay(clone(platform().paymentRequests.filter((r) => r.organisationId === orgId).sort((a, b) => b.createdAt.localeCompare(a.createdAt))), 200);
  },

  /** Creates a payment request for a CHENGETA invoice, kept separate from third-party obligations. */
  async payInvoice(orgId: string, invoiceId: string): Promise<PaymentRequest> {
    requirePermission('subscription.invoices.pay');
    const s = member(orgId);
    const p = platform();
    const inv = p.invoices.find((i) => i.id === invoiceId && i.organisationId === orgId);
    if (!inv) throw notFound('Invoice');
    if (!['issued', 'overdue', 'partially_paid'].includes(inv.status)) throw conflict('This invoice is not awaiting payment.');
    const existing = p.paymentRequests.find((r) => r.sourceType === 'invoice' && r.sourceId === inv.id && !['cancelled', 'failed', 'refunded', 'paid', 'reconciled'].includes(r.status));
    if (existing) return mockDelay(clone(existing), 150);
    const at = nowIso();
    p.counters.payment += 1;
    const amount = invoiceBalance(inv);
    const r: PaymentRequest = {
      id: newId('pay'),
      reference: paymentReference('INV', p.counters.payment),
      organisationId: orgId,
      kind: 'chengeta_invoice',
      sourceType: 'invoice',
      sourceId: inv.id,
      sourceNumber: inv.number,
      beneficiaryId: CHENGETA_BENEFICIARY_ID,
      beneficiaryName: 'CHENGETA TECHNOLOGIES',
      settlement: 'chengeta_collection',
      allocations: [{ obligationId: null, invoiceId: inv.id, description: `Invoice ${inv.number}`, amountMinor: amount }],
      amountMinor: amount,
      currency: inv.currency,
      paidMinor: 0,
      refundedMinor: 0,
      status: 'draft',
      approvalsRequired: 0,
      approvals: [],
      requestedBy: actorName(),
      requestedByEmail: s.user.email,
      createdAt: at,
      updatedAt: at,
      history: [{ at, actor: actorName(), from: null, to: 'draft', note: `Payment link for invoice ${inv.number}.` }],
    };
    // Paying CHENGETA's own invoice is authorised by billing permission; no maker-checker step.
    setStatus(r, 'approved', 'CHENGETA invoice; approved by billing permission.');
    setStatus(r, 'pending_payment', 'Ready to pay.');
    inv.paymentRequestId = r.id;
    p.paymentRequests.push(r);
    audit(orgId, 'payment', r.id, 'created', `opened a payment link ${r.reference} for invoice ${inv.number}.`);
    savePlatform();
    return mockDelay(clone(r), 250);
  },

  async decidePayment(orgId: string, requestId: string, decision: 'approved' | 'rejected', note: string): Promise<PaymentRequest> {
    requirePermission('payments.verify');
    const s = member(orgId);
    const p = platform();
    const r = p.paymentRequests.find((x) => x.id === requestId && x.organisationId === orgId);
    if (!r) throw notFound('Payment request');
    if (r.status !== 'quoted') throw conflict('This payment is not awaiting approval.');
    const policy = approvalPolicyOf(orgId);
    const blocker = approvalBlocker(policy, r, { email: s.user.email, role: currentRole() ?? '' });
    if (blocker && decision === 'approved') throw forbidden(blocker);
    if (decision === 'rejected' && note.trim().length < 3) throw invalid('Give a reason for rejecting.', { note: ['Give a reason.'] });
    r.approvals.push({ by: actorName(), byEmail: s.user.email, role: currentRole() ?? '', at: nowIso(), decision, note: note.trim() });
    if (decision === 'rejected') {
      setStatus(r, 'cancelled', `Rejected by ${actorName()}: ${note.trim()}`);
      audit(orgId, 'payment', r.id, 'rejected', `rejected payment request ${r.reference}: ${note.trim()}`);
    } else {
      const needed = Math.max(1, r.approvalsRequired);
      const given = approvalsGiven(r.approvals);
      if (given >= needed) {
        setStatus(r, 'approved', `Approved (${given} of ${needed}).`);
        setStatus(r, 'pending_payment', 'Ready to pay.');
      } else r.history.unshift({ at: nowIso(), actor: actorName(), from: r.status, to: r.status, note: `Approval ${given} of ${needed} recorded. Another approver is needed.` });
      audit(orgId, 'payment', r.id, 'approved', `approved payment request ${r.reference} (${given} of ${needed}).`);
    }
    savePlatform();
    return mockDelay(clone(r), 250);
  },

  async cancelPayment(orgId: string, requestId: string, reason: string): Promise<PaymentRequest> {
    requirePermission('payments.initiate');
    member(orgId);
    const r = platform().paymentRequests.find((x) => x.id === requestId && x.organisationId === orgId);
    if (!r) throw notFound('Payment request');
    if (platform().transactions.some((t) => t.paymentRequestId === r.id && (t.status === 'processing' || t.status === 'initiated'))) throw conflict('A payment attempt is in progress. Wait for the provider’s result.');
    if (reason.trim().length < 3) throw invalid('Give a reason.', { reason: ['Give a reason.'] });
    setStatus(r, 'cancelled', reason.trim());
    audit(orgId, 'payment', r.id, 'status_changed', `cancelled payment request ${r.reference}: ${reason.trim()}`);
    savePlatform();
    return mockDelay(clone(r), 200);
  },

  /**
   * Starts a payment attempt through a provider. The same idempotency key
   * always returns the same transaction, so a double click or a retried
   * request cannot start two payments.
   */
  async startPayment(orgId: string, requestId: string, input: { providerId: string; channel: PaymentChannel; amountMinor?: number; idempotencyKey: string }): Promise<PaymentTransaction> {
    member(orgId);
    const p = platform();
    const r = p.paymentRequests.find((x) => x.id === requestId && x.organisationId === orgId);
    if (!r) throw notFound('Payment request');
    requirePermission(r.kind === 'chengeta_invoice' ? 'subscription.invoices.pay' : 'payments.initiate');
    if (!/^[A-Za-z0-9_-]{8,80}$/.test(input.idempotencyKey)) throw invalid('Missing idempotency key.');
    const key = `${orgId}:${input.idempotencyKey}`;
    const prior = p.idempotency[key];
    if (prior) {
      const t = p.transactions.find((x) => x.id === prior)!;
      if (t.paymentRequestId !== r.id) throw conflict('This idempotency key was used for a different payment.', 'idempotency_mismatch');
      return mockDelay(clone(t), 100);
    }
    if (!canStartPayment(r.status)) throw conflict(r.status === 'quoted' ? 'This payment needs approval first.' : 'This payment cannot be paid in its current state.');
    if (p.transactions.some((t) => t.paymentRequestId === r.id && (t.status === 'initiated' || t.status === 'processing'))) throw conflict('A payment attempt is already in progress for this request. Wait for the provider’s result.', 'duplicate_attempt');
    const b = beneficiary(r.beneficiaryId);
    const provider = providersFor(b, p.providers, r.currency, true).find((x) => x.id === input.providerId);
    if (!provider) {
      throw conflict(
        b.settlement === 'beneficiary_channel' || b.settlement === 'manual_transfer'
          ? `${b.name} is paid directly through its own channels. Pay there, then record the receipt here for finance to confirm.`
          : 'This provider is not available for this payment.',
        'channel_unavailable',
      );
    }
    if (!provider.channels.includes(input.channel)) throw invalid(`${provider.name} does not offer ${CHANNEL_LABEL[input.channel]}.`);
    const due = remainingDue(r.amountMinor, r.paidMinor, r.refundedMinor);
    const amount = input.amountMinor ?? due;
    if (!Number.isInteger(amount) || amount <= 0 || amount > due) throw invalid(`Enter an amount between 0.01 and ${(due / 100).toFixed(2)}.`);
    const at = nowIso();
    const t: PaymentTransaction = {
      id: newId('txn'),
      organisationId: orgId,
      paymentRequestId: r.id,
      paymentReference: r.reference,
      providerId: provider.id,
      providerName: provider.name,
      mode: provider.mode,
      channel: input.channel,
      idempotencyKey: input.idempotencyKey,
      providerReference: `${provider.mode === 'demonstration' ? 'DEMO' : provider.id.toUpperCase()}-${Date.now().toString(36).toUpperCase()}`,
      checkoutUrl: provider.id === DEMO_PROVIDER_ID ? `/finance/payments/simulator?txn=PLACEHOLDER` : null,
      amountMinor: amount,
      currency: r.currency,
      providerFeeMinor: providerFee(provider, amount),
      status: 'initiated',
      confirmation: null,
      failureReason: null,
      createdAt: at,
      updatedAt: at,
      confirmedAt: null,
      reconciledAt: null,
      settlementBatchId: null,
    };
    t.checkoutUrl = t.checkoutUrl?.replace('PLACEHOLDER', t.id) ?? null;
    p.transactions.push(t);
    p.idempotency[key] = t.id;
    setStatus(r, 'pending_payment', 'Payment attempt started.');
    audit(orgId, 'payment', r.id, 'payment_initiated', `started a ${provider.mode === 'demonstration' ? 'demonstration ' : ''}${CHANNEL_LABEL[input.channel]} payment of ${r.currency} ${(amount / 100).toFixed(2)} for ${r.reference} via ${provider.name}.`);
    savePlatform();
    return mockDelay(clone(t), 300);
  },

  /** Looks up a transaction's status with the provider (the simulator here). Never trusts the browser. */
  async lookupTransaction(orgId: string, transactionId: string): Promise<PaymentTransaction> {
    member(orgId);
    const t = platform().transactions.find((x) => x.id === transactionId && x.organisationId === orgId);
    if (!t) throw notFound('Transaction');
    return mockDelay(clone(t), 200);
  },

  async transactions(orgId: string): Promise<PaymentTransaction[]> {
    member(orgId);
    return mockDelay(clone(platform().transactions.filter((t) => t.organisationId === orgId).sort((a, b) => b.createdAt.localeCompare(a.createdAt))), 200);
  },

  /**
   * Records a payment made directly to a beneficiary through its own channel
   * (e.g. ZINARA). It stays "processing" until someone with approval rights,
   * other than the recorder, confirms it against the beneficiary's receipt.
   */
  async recordDirectPayment(orgId: string, requestId: string, input: { amountMinor: number; beneficiaryReceipt: string; paidOn: string; idempotencyKey: string }): Promise<PaymentTransaction> {
    requirePermission('payments.initiate');
    member(orgId);
    const p = platform();
    const r = p.paymentRequests.find((x) => x.id === requestId && x.organisationId === orgId);
    if (!r) throw notFound('Payment request');
    const key = `${orgId}:${input.idempotencyKey}`;
    if (p.idempotency[key]) return mockDelay(clone(p.transactions.find((x) => x.id === p.idempotency[key])!), 100);
    if (r.settlement !== 'beneficiary_channel' && r.settlement !== 'manual_transfer') throw conflict('This payment is made through a payment provider, not recorded manually.');
    if (!canStartPayment(r.status)) throw conflict(r.status === 'quoted' ? 'This payment needs approval first.' : 'This payment cannot be paid in its current state.');
    if (input.beneficiaryReceipt.trim().length < 3) throw invalid('Enter the receipt or transaction number the beneficiary issued.', { beneficiaryReceipt: ['Enter the beneficiary’s receipt number.'] });
    const due = remainingDue(r.amountMinor, r.paidMinor, r.refundedMinor);
    if (!Number.isInteger(input.amountMinor) || input.amountMinor <= 0 || input.amountMinor > due) throw invalid(`Enter an amount between 0.01 and ${(due / 100).toFixed(2)}.`);
    if (p.transactions.some((t) => t.organisationId === orgId && t.providerReference === input.beneficiaryReceipt.trim() && t.status !== 'failed')) throw conflict('This beneficiary receipt number has already been recorded.', 'duplicate');
    const at = nowIso();
    const t: PaymentTransaction = {
      id: newId('txn'),
      organisationId: orgId,
      paymentRequestId: r.id,
      paymentReference: r.reference,
      providerId: 'direct',
      providerName: `Paid directly to ${r.beneficiaryName}`,
      mode: 'live',
      channel: r.settlement === 'manual_transfer' ? 'bank_transfer' : 'other_local',
      idempotencyKey: input.idempotencyKey,
      providerReference: input.beneficiaryReceipt.trim(),
      checkoutUrl: null,
      amountMinor: input.amountMinor,
      currency: r.currency,
      providerFeeMinor: null,
      status: 'processing',
      confirmation: null,
      failureReason: null,
      createdAt: at,
      updatedAt: at,
      confirmedAt: null,
      reconciledAt: null,
      settlementBatchId: null,
    };
    p.transactions.push(t);
    p.idempotency[key] = t.id;
    setStatus(r, r.status === 'pending_payment' ? 'processing' : r.status === 'partially_paid' ? 'processing' : 'pending_payment', `Direct payment recorded (receipt ${t.providerReference}, paid ${input.paidOn}); awaiting confirmation.`);
    if (r.status === 'pending_payment') setStatus(r, 'processing', 'Awaiting confirmation of the direct payment.');
    audit(orgId, 'payment', r.id, 'payment_recorded', `recorded a direct payment of ${r.currency} ${(input.amountMinor / 100).toFixed(2)} to ${r.beneficiaryName} (receipt ${t.providerReference}) for ${r.reference}. Awaiting confirmation.`);
    savePlatform();
    return mockDelay(clone(t), 250);
  },

  async confirmDirectPayment(orgId: string, transactionId: string, decision: 'confirmed' | 'rejected', note: string): Promise<PaymentTransaction> {
    requirePermission('payments.verify');
    const s = member(orgId);
    const p = platform();
    const t = p.transactions.find((x) => x.id === transactionId && x.organisationId === orgId);
    if (!t || t.providerId !== 'direct') throw notFound('Direct payment');
    if (t.status !== 'processing') throw conflict('This payment has already been decided.');
    const r = p.paymentRequests.find((x) => x.id === t.paymentRequestId)!;
    const recorder = r.history.find((h) => h.note.includes(t.providerReference ?? '#'))?.actor;
    if (recorder === actorName() && approvalPolicyOf(orgId).makerChecker) throw forbidden('Separation of duties: someone other than the person who recorded this payment must confirm it.');
    if (note.trim().length < 3) throw invalid('Say how you confirmed it (e.g. “ZINARA receipt sighted”).', { note: ['Say how you confirmed it.'] });
    applyOutcome(t, decision === 'confirmed' ? 'succeeded' : 'failed', 'manual_confirmation', decision === 'rejected' ? note.trim() : null, `${s.user.firstName} ${s.user.lastName}`);
    audit(orgId, 'payment', r.id, decision === 'confirmed' ? 'payment_confirmed' : 'rejected', `${decision} the direct payment ${t.providerReference} for ${r.reference}: ${note.trim()}`);
    savePlatform();
    return mockDelay(clone(t), 250);
  },

  // ---------------- Refunds ----------------

  async refunds(orgId: string): Promise<RefundRecord[]> {
    member(orgId);
    return mockDelay(clone(platform().refunds.filter((r) => r.organisationId === orgId)), 150);
  },

  async requestRefund(orgId: string, requestId: string, amountMinor: number, reason: string): Promise<RefundRecord> {
    requirePermission('payments.initiate');
    member(orgId);
    const p = platform();
    const r = p.paymentRequests.find((x) => x.id === requestId && x.organisationId === orgId);
    if (!r) throw notFound('Payment request');
    const refundable = r.paidMinor - r.refundedMinor - p.refunds.filter((x) => x.paymentRequestId === r.id && ['requested', 'approved', 'processing'].includes(x.status)).reduce((s, x) => s + x.amountMinor, 0);
    if (!Number.isInteger(amountMinor) || amountMinor <= 0 || amountMinor > refundable) throw invalid(`A refund can be at most ${(refundable / 100).toFixed(2)}.`);
    if (reason.trim().length < 5) throw invalid('Give a reason.', { reason: ['Give a reason.'] });
    const txn = p.transactions.find((t) => t.paymentRequestId === r.id && t.status === 'succeeded');
    const provider = p.providers.find((x) => x.id === txn?.providerId);
    const route: RefundRecord['route'] = provider && provider.capabilities.refunds === 'supported' ? 'provider' : r.settlement === 'beneficiary_channel' || r.settlement === 'manual_transfer' ? 'beneficiary' : 'manual';
    const refund: RefundRecord = { id: newId('ref'), organisationId: orgId, paymentRequestId: r.id, invoiceId: null, transactionId: txn?.id ?? null, amountMinor, currency: r.currency, reason: reason.trim(), status: 'requested', requestedBy: actorName(), requestedAt: nowIso(), approvedBy: null, approvedAt: null, route, completedAt: null, note: route === 'beneficiary' ? `${r.beneficiaryName} must return the money; CHENGETA records the outcome.` : route === 'provider' ? `Returned through ${provider!.name}.` : 'Returned by manual transfer.' };
    p.refunds.unshift(refund);
    setStatus(r, 'refund_pending', `Refund of ${(amountMinor / 100).toFixed(2)} requested: ${reason.trim()}`);
    audit(orgId, 'refund', refund.id, 'refund_requested', `requested a refund of ${r.currency} ${(amountMinor / 100).toFixed(2)} on ${r.reference}: ${reason.trim()}`);
    savePlatform();
    return mockDelay(clone(refund), 250);
  },

  async decideRefund(orgId: string, refundId: string, decision: 'approved' | 'rejected', note: string): Promise<RefundRecord> {
    requirePermission('payments.verify');
    const s = member(orgId);
    const p = platform();
    const refund = p.refunds.find((x) => x.id === refundId && x.organisationId === orgId);
    if (!refund) throw notFound('Refund');
    if (refund.status !== 'requested') throw conflict('This refund has already been decided.');
    if (!approvalPolicyOf(orgId).refundApproverRoles.includes(currentRole() ?? '')) throw forbidden('Your role cannot approve refunds under your organisation’s policy.');
    if (refund.requestedBy === actorName()) throw forbidden('Separation of duties: you requested this refund, so another person must approve it.');
    const r = p.paymentRequests.find((x) => x.id === refund.paymentRequestId)!;
    refund.approvedBy = `${s.user.firstName} ${s.user.lastName}`;
    refund.approvedAt = nowIso();
    if (decision === 'rejected') {
      refund.status = 'rejected';
      refund.note = `${refund.note} Rejected: ${note.trim()}`;
      setStatus(r, statusFromAmounts(r.amountMinor, r.paidMinor, r.refundedMinor) ?? 'paid', 'Refund rejected.');
    } else {
      refund.status = refund.route === 'provider' ? 'processing' : 'approved';
      if (refund.route === 'provider') {
        // Demonstration simulator: the provider confirms the refund immediately.
        completeRefund(refund, 'Refund confirmed by the demonstration simulator.');
      }
    }
    audit(orgId, 'refund', refund.id, decision === 'approved' ? 'approved' : 'rejected', `${decision} the refund of ${refund.currency} ${(refund.amountMinor / 100).toFixed(2)} on ${r.reference}${note.trim() ? `: ${note.trim()}` : ''}.`);
    savePlatform();
    return mockDelay(clone(refund), 250);
  },

  /** For beneficiary or manual refunds: records that the money came back. */
  async completeRefund(orgId: string, refundId: string, note: string): Promise<RefundRecord> {
    requirePermission('payments.verify');
    member(orgId);
    const refund = platform().refunds.find((x) => x.id === refundId && x.organisationId === orgId);
    if (!refund) throw notFound('Refund');
    if (refund.status !== 'approved') throw conflict('Only an approved refund can be completed.');
    if (note.trim().length < 3) throw invalid('Give the refund reference.', { note: ['Give the refund reference.'] });
    completeRefund(refund, note.trim());
    audit(orgId, 'refund', refund.id, 'resolved', `recorded the refund of ${refund.currency} ${(refund.amountMinor / 100).toFixed(2)} as received: ${note.trim()}`);
    savePlatform();
    return mockDelay(clone(refund), 200);
  },

  // ---------------- Policy, receipts, ledgers, reconciliation ----------------

  async approvalPolicy(orgId: string): Promise<ApprovalPolicy> {
    member(orgId);
    return mockDelay(clone(approvalPolicyOf(orgId)), 120);
  },

  async updateApprovalPolicy(orgId: string, input: Pick<ApprovalPolicy, 'makerChecker' | 'thresholds' | 'secondApprovalThresholds' | 'approverRoles' | 'refundApproverRoles'>): Promise<ApprovalPolicy> {
    requirePermission('organisation.settings.manage');
    member(orgId);
    if (currentRole() !== 'organisation_admin') throw forbidden('Only an organisation administrator can change the payment approval policy.');
    const errors = validatePolicy(input);
    if (errors.length) throw invalid(errors[0]!, { policy: errors });
    const p = platform();
    const before = approvalPolicyOf(orgId);
    p.approvalPolicies[orgId] = { ...input, updatedAt: nowIso(), updatedBy: actorName() };
    const fmt = (x: ApprovalPolicy) => `maker-checker ${x.makerChecker ? 'on' : 'off'}, self-approval up to US$${(x.thresholds.USD / 100).toFixed(2)} / ZWG ${(x.thresholds.ZWG / 100).toFixed(2)}`;
    audit(orgId, 'settings', orgId, 'settings_changed', `changed the payment approval policy (${fmt(before)} → ${fmt(p.approvalPolicies[orgId]!)}).`);
    savePlatform();
    return mockDelay(clone(p.approvalPolicies[orgId]!), 200);
  },

  async receipts(orgId: string): Promise<Receipt[]> {
    member(orgId);
    return mockDelay(clone(platform().receipts.filter((r) => r.organisationId === orgId)), 150);
  },

  async ledger(orgId: string, ledger?: LedgerKey): Promise<{ entries: LedgerEntry[]; balances: ReturnType<typeof ledgerBalances> }> {
    member(orgId);
    const entries = platform().ledger.filter((e) => e.organisationId === orgId && (!ledger || e.ledger === ledger));
    return mockDelay(clone({ entries: [...entries].sort((a, b) => b.at.localeCompare(a.at)), balances: ledgerBalances(entries) }), 200);
  },

  /** Confirmed payments and their matching status, for the organisation's own reconciliation. */
  async reconciliation(orgId: string): Promise<{ matched: PaymentTransaction[]; unmatched: PaymentTransaction[]; awaiting: PaymentTransaction[] }> {
    member(orgId);
    const tx = platform().transactions.filter((t) => t.organisationId === orgId);
    return mockDelay(
      clone({
        matched: tx.filter((t) => t.status === 'succeeded' && t.reconciledAt),
        unmatched: tx.filter((t) => t.status === 'succeeded' && !t.reconciledAt),
        awaiting: tx.filter((t) => t.status === 'processing' || t.status === 'initiated'),
      }),
      200,
    );
  },

  /** Marks confirmed payments as matched to the organisation's bank or beneficiary statement. */
  async reconcile(orgId: string, transactionIds: string[], statementReference: string): Promise<number> {
    requirePermission('finance.manage');
    member(orgId);
    if (statementReference.trim().length < 3) throw invalid('Name the statement you matched against.', { statementReference: ['Name the statement.'] });
    const p = platform();
    let n = 0;
    for (const id of transactionIds) {
      const t = p.transactions.find((x) => x.id === id && x.organisationId === orgId);
      if (!t || t.status !== 'succeeded' || t.reconciledAt) continue;
      t.reconciledAt = nowIso();
      n++;
      const r = p.paymentRequests.find((x) => x.id === t.paymentRequestId);
      if (r && r.status === 'paid' && p.transactions.filter((x) => x.paymentRequestId === r.id && x.status === 'succeeded').every((x) => x.reconciledAt)) setStatus(r, 'reconciled', `Matched to ${statementReference.trim()}.`);
    }
    if (n) audit(orgId, 'payment', newId('rec'), 'updated', `reconciled ${n} payment${n === 1 ? '' : 's'} against ${statementReference.trim()}.`);
    savePlatform();
    return mockDelay(n, 200);
  },
};

// =====================================================================
// Outcome handling (shared by webhooks, status lookups and manual confirmation)
// =====================================================================

function applyOutcome(t: PaymentTransaction, outcome: 'succeeded' | 'failed', confirmation: NonNullable<PaymentTransaction['confirmation']>, failureReason: string | null, confirmedBy: string, paidMinor?: number): void {
  const p = platform();
  if (isFinalTransaction(t.status)) return;
  const r = p.paymentRequests.find((x) => x.id === t.paymentRequestId)!;
  const at = nowIso();
  if (outcome === 'failed') {
    Object.assign(t, { status: 'failed', confirmation, failureReason: failureReason ?? 'Declined by the provider.', updatedAt: at });
    const next: PaymentStatus = r.paidMinor - r.refundedMinor > 0 ? 'partially_paid' : 'failed';
    if (r.status === 'processing' || r.status === 'pending_payment') setStatus(r, next, `Payment attempt failed: ${t.failureReason}`, confirmedBy);
    return;
  }
  const amount = Math.min(paidMinor ?? t.amountMinor, t.amountMinor);
  Object.assign(t, { status: 'succeeded', confirmation, confirmedAt: at, updatedAt: at, amountMinor: amount, providerFeeMinor: t.providerFeeMinor });
  r.paidMinor += amount;
  const next = statusFromAmounts(r.amountMinor, r.paidMinor, r.refundedMinor) ?? 'pending_payment';
  if (r.status === 'pending_payment' && next !== 'pending_payment') setStatus(r, 'processing', 'Provider reported the payment.', confirmedBy);
  setStatus(r, next, `${confirmation === 'provider_webhook' ? 'Confirmed by signed provider notification' : confirmation === 'provider_status_lookup' ? 'Confirmed by provider status lookup' : `Confirmed by ${confirmedBy}`}: ${r.currency} ${(amount / 100).toFixed(2)}.`, confirmedBy);

  // Allocate to what was being paid, in order.
  let left = amount;
  for (const a of r.allocations) {
    if (left <= 0) break;
    if (a.obligationId) {
      const o = p.obligations.find((x) => x.id === a.obligationId);
      if (!o) continue;
      const take = Math.min(left, obligationOutstanding(o));
      o.paidMinor += take;
      o.status = obligationOutstanding(o) === 0 ? 'settled' : 'part_paid';
      o.updatedAt = at;
      left -= take;
      if (take > 0) postLedger({ ledger: 'obligations', organisationId: r.organisationId, at, type: 'payment_confirmed', reference: r.reference, description: `Paid ${o.reference} to ${r.beneficiaryName}`, debitMinor: 0, creditMinor: take, currency: r.currency, relatedId: t.id, createdBy: confirmedBy });
    }
    if (a.invoiceId) {
      const inv = p.invoices.find((x) => x.id === a.invoiceId) as Invoice | undefined;
      if (!inv) continue;
      const take = Math.min(left, invoiceBalance(inv));
      if (take > 0) confirmInvoicePayment(inv, { at, by: confirmedBy, reference: r.reference, channel: CHANNEL_LABEL[t.channel], providerReference: t.providerReference, confirmation, amountMinor: take });
      left -= take;
    }
  }
  if (r.kind === 'compliance') {
    p.receipts.unshift({
      id: newId('rcp'),
      number: nextNumber('receipt', 'RCT'),
      organisationId: r.organisationId,
      subject: 'payment_request',
      subjectId: r.id,
      subjectNumber: r.reference,
      beneficiaryName: r.beneficiaryName,
      amountMinor: amount,
      currency: r.currency,
      channel: CHANNEL_LABEL[t.channel],
      providerReference: t.providerReference,
      paymentReference: r.reference,
      issuedAt: at,
      confirmedBy,
      confirmation,
    });
  }
  if (t.providerFeeMinor) postLedger({ ledger: 'gateway_fees', organisationId: r.organisationId, at, type: 'provider_fee', reference: r.reference, description: `${t.providerName} fee on ${t.providerReference}`, debitMinor: t.providerFeeMinor, creditMinor: 0, currency: t.currency, relatedId: t.id, createdBy: 'System' });
}

function completeRefund(refund: RefundRecord, note: string) {
  const p = platform();
  const r = p.paymentRequests.find((x) => x.id === refund.paymentRequestId)!;
  refund.status = 'completed';
  refund.completedAt = nowIso();
  refund.note = `${refund.note} ${note}`.trim();
  r.refundedMinor += refund.amountMinor;
  setStatus(r, statusFromAmounts(r.amountMinor, r.paidMinor, r.refundedMinor) ?? 'refunded', `Refund of ${(refund.amountMinor / 100).toFixed(2)} completed.`);
  postLedger({ ledger: 'refunds_adjustments', organisationId: r.organisationId, at: refund.completedAt, type: 'refund', reference: r.reference, description: `Refund to customer: ${refund.reason}`, debitMinor: 0, creditMinor: refund.amountMinor, currency: refund.currency, relatedId: refund.id, createdBy: refund.approvedBy ?? 'System' });
  // Reopen the obligations the money had settled, newest allocation first.
  let left = refund.amountMinor;
  for (const a of [...r.allocations].reverse()) {
    if (left <= 0 || !a.obligationId) continue;
    const o = p.obligations.find((x) => x.id === a.obligationId);
    if (!o) continue;
    const back = Math.min(left, o.paidMinor);
    o.paidMinor -= back;
    o.status = o.paidMinor === 0 ? 'outstanding' : 'part_paid';
    left -= back;
    postLedger({ ledger: 'obligations', organisationId: r.organisationId, at: refund.completedAt, type: 'refund_reopened', reference: o.reference, description: `Refunded payment reopened ${o.reference}`, debitMinor: back, creditMinor: 0, currency: o.currency, relatedId: refund.id, createdBy: 'System' });
  }
}

// =====================================================================
// Demonstration simulator and webhook receiver
// =====================================================================

/** Webhook receiver: verifies the signature, ignores duplicates, applies the outcome. Mirrors the API's endpoint. */
export async function receiveWebhook(providerId: string, rawBody: string, signatureHeader: string | null): Promise<WebhookEvent> {
  const p = platform();
  const at = nowIso();
  const sig = await verifyWebhookSignature(DEMO_WEBHOOK_SECRET, rawBody, signatureHeader, Math.floor(Date.now() / 1000));
  let body: { eventId?: string; transactionId?: string; providerReference?: string; status?: string; amountMinor?: number; reason?: string } = {};
  try {
    body = JSON.parse(rawBody);
  } catch {
    /* recorded as rejected below */
  }
  const record = (e: Omit<WebhookEvent, 'id' | 'providerId' | 'receivedAt'>): WebhookEvent => {
    const ev: WebhookEvent = { id: newId('whk'), providerId, receivedAt: at, ...e };
    p.webhookEvents.unshift(ev);
    savePlatform();
    return ev;
  };
  // The transaction id of a rejected notification is kept only so staff can see what was attempted; nothing is applied.
  if (!sig.valid) return record({ eventId: body.eventId ?? '(unknown)', signatureValid: false, outcome: 'rejected', detail: `Signature check failed: ${sig.reason}`, transactionId: p.transactions.some((t) => t.id === body.transactionId) ? (body.transactionId ?? null) : null });
  if (!body.eventId || !body.transactionId) return record({ eventId: body.eventId ?? '(unknown)', signatureValid: true, outcome: 'rejected', detail: 'Notification is missing its event or transaction id.', transactionId: null });
  if (p.webhookEvents.some((e) => e.providerId === providerId && e.eventId === body.eventId && e.outcome === 'applied')) {
    return record({ eventId: body.eventId, signatureValid: true, outcome: 'duplicate', detail: 'Already processed; ignored.', transactionId: body.transactionId });
  }
  const t = p.transactions.find((x) => x.id === body.transactionId && x.providerId === providerId);
  if (!t) return record({ eventId: body.eventId, signatureValid: true, outcome: 'rejected', detail: 'No matching transaction.', transactionId: null });
  if (isFinalTransaction(t.status)) return record({ eventId: body.eventId, signatureValid: true, outcome: 'ignored', detail: `Transaction already ${t.status}.`, transactionId: t.id });
  if (body.status === 'succeeded' || body.status === 'partial') {
    applyOutcome(t, 'succeeded', 'provider_webhook', null, `${t.providerName} (signed notification)`, body.status === 'partial' ? body.amountMinor : undefined);
  } else if (body.status === 'failed') {
    applyOutcome(t, 'failed', 'provider_webhook', body.reason ?? 'Declined.', `${t.providerName} (signed notification)`);
  } else if (body.status === 'processing') {
    t.status = 'processing';
    t.updatedAt = at;
    const r = p.paymentRequests.find((x) => x.id === t.paymentRequestId)!;
    if (r.status === 'pending_payment' || r.status === 'partially_paid') setStatus(r, 'processing', 'Provider is processing the payment.', t.providerName);
  } else return record({ eventId: body.eventId, signatureValid: true, outcome: 'ignored', detail: `Unknown status “${body.status ?? ''}”.`, transactionId: t.id });
  return record({ eventId: body.eventId, signatureValid: true, outcome: 'applied', detail: `Status ${body.status}.`, transactionId: t.id });
}

export const mockSimulatorService = {
  /** What the simulator's hosted checkout shows. Readable only by the organisation that started it. */
  async checkout(orgId: string, transactionId: string): Promise<{ transaction: PaymentTransaction; request: PaymentRequest; events: WebhookEvent[] }> {
    member(orgId);
    const p = platform();
    const t = p.transactions.find((x) => x.id === transactionId && x.organisationId === orgId && x.providerId === DEMO_PROVIDER_ID);
    if (!t) throw notFound('Demonstration payment');
    return mockDelay(clone({ transaction: t, request: p.paymentRequests.find((r) => r.id === t.paymentRequestId)!, events: p.webhookEvents.filter((e) => e.transactionId === t.id) }), 150);
  },

  /**
   * The simulated customer's choice at the provider. The simulator then sends a
   * signed notification to the webhook receiver, which is what changes the
   * payment, exactly as a real provider's callback would.
   */
  async complete(orgId: string, transactionId: string, outcome: 'succeeded' | 'failed' | 'partial' | 'processing'): Promise<WebhookEvent> {
    member(orgId);
    const t = platform().transactions.find((x) => x.id === transactionId && x.organisationId === orgId && x.providerId === DEMO_PROVIDER_ID);
    if (!t) throw notFound('Demonstration payment');
    const body = JSON.stringify({
      eventId: `evt-${t.id}-${outcome}`,
      transactionId: t.id,
      providerReference: t.providerReference,
      status: outcome,
      amountMinor: outcome === 'partial' ? Math.floor(t.amountMinor / 2) : t.amountMinor,
      reason: outcome === 'failed' ? 'Insufficient funds (simulated).' : undefined,
    });
    const header = await signWebhook(DEMO_WEBHOOK_SECRET, body, Math.floor(Date.now() / 1000));
    lastDelivery.set(t.id, { body, header });
    return mockDelay(await receiveWebhook(DEMO_PROVIDER_ID, body, header), 400);
  },

  /** Re-sends the last notification, to show that duplicates change nothing. */
  async replay(orgId: string, transactionId: string): Promise<WebhookEvent> {
    member(orgId);
    const last = lastDelivery.get(transactionId);
    if (!last) throw conflict('No notification has been sent for this payment yet.');
    return mockDelay(await receiveWebhook(DEMO_PROVIDER_ID, last.body, last.header), 200);
  },

  /** Sends a notification with a forged signature, to show that it is rejected. */
  async forge(orgId: string, transactionId: string): Promise<WebhookEvent> {
    member(orgId);
    const body = JSON.stringify({ eventId: `forged-${Date.now()}`, transactionId, status: 'succeeded' });
    return mockDelay(await receiveWebhook(DEMO_PROVIDER_ID, body, `t=${Math.floor(Date.now() / 1000)},v1=${'0'.repeat(64)}`), 200);
  },
};

const lastDelivery = new Map<string, { body: string; header: string }>();

/** Exposed for the requester-may-approve hint in the interface. */
export { requesterMayApprove };
