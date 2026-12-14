import type { Db } from '../db.ts';
import type { Prisma, PaymentRequest as RequestRow, PaymentTransaction as TxnRow, Obligation as ObligationRow, PaymentRefund as RefundRow, PaymentReceipt as ReceiptRow, LedgerEntry as LedgerRow } from '../../generated/client.ts';
import { conflict, HttpError } from '../errors.ts';
import { assertTransition, isFinalTransaction, statusFromAmounts, TransitionError } from '../../../src/domain/payments/lifecycle.ts';
import { obligationOutstanding } from '../../../src/domain/payments/quotation.ts';
import { CHANNEL_LABEL } from '../../../src/domain/payments/providers.ts';
import { defaultApprovalPolicy } from '../../../src/domain/payments/approval.ts';
import type { ApprovalPolicy, ApprovalRecord, Obligation, PaymentAllocation, PaymentChannel, PaymentRequest, PaymentStatus, PaymentTransaction, RefundRecord, LedgerEntry, LedgerKey } from '../../../src/types/payments.ts';
import type { Receipt } from '../../../src/types/commercial.ts';
import type { Currency } from '../../../src/types/compliance.ts';

export type Tx = Prisma.TransactionClient;
type History = PaymentRequest['history'];

/**
 * Runs a money-changing operation in a serializable transaction and retries
 * on serialization conflicts, so two concurrent notifications or clicks can
 * never both apply.
 */
export async function serial<T>(db: Db, fn: (tx: Tx) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await db.$transaction(fn, { isolationLevel: 'Serializable', timeout: 15_000 });
    } catch (e) {
      const code = (e as { code?: string }).code;
      if ((code === 'P2034' || code === '40001') && attempt < 4) continue;
      if (e instanceof TransitionError) throw conflict(e.message);
      throw e;
    }
  }
}

export async function nextNumber(tx: Tx, name: string): Promise<number> {
  const c = await tx.counter.upsert({ where: { name }, create: { name, value: 1 }, update: { value: { increment: 1 } } });
  return c.value;
}

export async function approvalPolicyOf(tx: Tx | Db, orgId: string): Promise<ApprovalPolicy> {
  const row = await tx.paymentApprovalPolicy.findUnique({ where: { organisationId: orgId } });
  return row ? (row.data as unknown as ApprovalPolicy) : defaultApprovalPolicy(new Date(0).toISOString());
}

/**
 * Changes a request's status under the lifecycle rules and an optimistic
 * version check. Returns the updated row.
 */
export async function setStatus(tx: Tx, r: RequestRow, to: PaymentStatus, note: string, actor: string, extra: Partial<Prisma.PaymentRequestUpdateInput> = {}): Promise<RequestRow> {
  const from = r.status as PaymentStatus;
  assertTransition(from, to);
  const history = [{ at: new Date().toISOString(), actor, from, to, note }, ...((r.history as unknown as History) ?? [])];
  const res = await tx.paymentRequest.updateMany({ where: { id: r.id, version: r.version }, data: { ...(extra as Prisma.PaymentRequestUpdateManyMutationInput), status: to, history: history as unknown as Prisma.InputJsonValue, version: { increment: 1 } } });
  if (res.count !== 1) throw new HttpError(409, 'stale', 'This payment changed while you were working. Reload and try again.');
  return tx.paymentRequest.findUniqueOrThrow({ where: { id: r.id } });
}

export async function addHistoryNote(tx: Tx, r: RequestRow, note: string, actor: string, extra: Partial<Prisma.PaymentRequestUpdateManyMutationInput> = {}): Promise<RequestRow> {
  const history = [{ at: new Date().toISOString(), actor, from: r.status, to: r.status, note }, ...((r.history as unknown as History) ?? [])];
  const res = await tx.paymentRequest.updateMany({ where: { id: r.id, version: r.version }, data: { ...extra, history: history as unknown as Prisma.InputJsonValue, version: { increment: 1 } } });
  if (res.count !== 1) throw new HttpError(409, 'stale', 'This payment changed while you were working. Reload and try again.');
  return tx.paymentRequest.findUniqueOrThrow({ where: { id: r.id } });
}

export interface NewLedger {
  ledger: LedgerKey;
  organisationId: string | null;
  type: string;
  reference: string;
  description: string;
  debitMinor?: number;
  creditMinor?: number;
  currency: string;
  relatedId?: string | null;
  correctsEntryId?: string | null;
  createdBy: string;
}

export async function postLedger(tx: Tx, e: NewLedger): Promise<void> {
  if (!(e.debitMinor ?? 0) && !(e.creditMinor ?? 0)) return;
  await tx.ledgerEntry.create({ data: { ...e, debitMinor: e.debitMinor ?? 0, creditMinor: e.creditMinor ?? 0, relatedId: e.relatedId ?? null, correctsEntryId: e.correctsEntryId ?? null } });
}

/** Org-level audit entry written by the system (webhooks), not a signed-in user. */
export async function systemAudit(tx: Tx, orgId: string, entityId: string, action: string, summary: string, actor: string) {
  await tx.auditEvent.create({ data: { organisationId: orgId, entity: 'payment', entityId, action, summary, actor, actorRole: 'Payment provider', actorId: null } });
}

const money = (currency: string, minor: number) => `${currency} ${(minor / 100).toFixed(2)}`;

/**
 * Applies a confirmed outcome to a transaction: the only path by which money
 * is marked as received. Called from signed webhooks, provider status lookups
 * and second-person confirmation of direct payments, never from a redirect.
 */
export async function applyOutcome(
  tx: Tx,
  t: TxnRow,
  outcome: 'succeeded' | 'failed',
  confirmation: 'provider_webhook' | 'provider_status_lookup' | 'manual_confirmation',
  confirmedBy: string,
  opts: { failureReason?: string; paidMinor?: number } = {},
): Promise<void> {
  if (isFinalTransaction(t.status as PaymentTransaction['status'])) return;
  let r = await tx.paymentRequest.findUniqueOrThrow({ where: { id: t.paymentRequestId } });
  const now = new Date();
  if (outcome === 'failed') {
    await tx.paymentTransaction.update({ where: { id: t.id }, data: { status: 'failed', confirmation, failureReason: opts.failureReason ?? 'Declined by the provider.' } });
    const next: PaymentStatus = r.paidMinor - r.refundedMinor > 0 ? 'partially_paid' : 'failed';
    if (r.status === 'processing' || r.status === 'pending_payment') await setStatus(tx, r, next, `Payment attempt failed: ${opts.failureReason ?? 'declined'}`, confirmedBy);
    return;
  }
  const amount = Math.min(opts.paidMinor ?? t.amountMinor, t.amountMinor);
  if (!Number.isInteger(amount) || amount <= 0) throw new HttpError(422, 'validation_error', 'A confirmed amount must be positive.');
  await tx.paymentTransaction.update({ where: { id: t.id }, data: { status: 'succeeded', confirmation, confirmedAt: now, amountMinor: amount } });
  const paid = r.paidMinor + amount;
  const next = statusFromAmounts(r.amountMinor, paid, r.refundedMinor) ?? 'pending_payment';
  const how = confirmation === 'provider_webhook' ? 'Confirmed by signed provider notification' : confirmation === 'provider_status_lookup' ? 'Confirmed by provider status lookup' : `Confirmed by ${confirmedBy}`;
  if (r.status === 'pending_payment' && next !== 'pending_payment') r = await setStatus(tx, r, 'processing', 'Provider reported the payment.', confirmedBy);
  r = await setStatus(tx, r, next, `${how}: ${money(r.currency, amount)}.`, confirmedBy, { paidMinor: paid });

  // Allocate the money to what was being paid, in order.
  let left = amount;
  for (const a of r.allocations as unknown as PaymentAllocation[]) {
    if (left <= 0) break;
    if (!a.obligationId) continue;
    const o = await tx.obligation.findFirst({ where: { id: a.obligationId, organisationId: r.organisationId } });
    if (!o) continue;
    const take = Math.min(left, a.amountMinor, obligationOutstanding(o));
    if (take <= 0) continue;
    const paidMinor = o.paidMinor + take;
    await tx.obligation.update({ where: { id: o.id }, data: { paidMinor, status: obligationOutstanding({ ...o, paidMinor }) === 0 ? 'settled' : 'part_paid' } });
    left -= take;
    await postLedger(tx, { ledger: 'obligations', organisationId: r.organisationId, type: 'payment_confirmed', reference: r.reference, description: `Paid ${o.reference} to ${r.beneficiaryName}`, creditMinor: take, currency: r.currency, relatedId: t.id, createdBy: confirmedBy });
  }
  const number = await nextNumber(tx, 'receipt');
  await tx.paymentReceipt.create({
    data: {
      number: `RCT-${String(number).padStart(6, '0')}`,
      organisationId: r.organisationId,
      subject: 'payment_request',
      subjectId: r.id,
      subjectNumber: r.reference,
      beneficiaryName: r.beneficiaryName,
      amountMinor: amount,
      currency: r.currency,
      channel: CHANNEL_LABEL[t.channel as PaymentChannel] ?? t.channel,
      providerReference: t.providerReference,
      paymentReference: r.reference,
      transactionId: t.id,
      confirmedBy,
      confirmation,
    },
  });
  if (t.providerFeeMinor) await postLedger(tx, { ledger: 'gateway_fees', organisationId: r.organisationId, type: 'provider_fee', reference: r.reference, description: `${t.providerName} fee on ${t.providerReference ?? t.id}`, debitMinor: t.providerFeeMinor, currency: t.currency, relatedId: t.id, createdBy: 'System' });
}

/** Records a completed refund: request totals, ledger D, and reopens what the money had settled. */
export async function completeRefundTx(tx: Tx, refund: RefundRow, note: string, actor: string): Promise<void> {
  let r = await tx.paymentRequest.findUniqueOrThrow({ where: { id: refund.paymentRequestId } });
  const at = new Date();
  await tx.paymentRefund.update({ where: { id: refund.id }, data: { status: 'completed', completedAt: at, note: `${refund.note} ${note}`.trim() } });
  const refunded = r.refundedMinor + refund.amountMinor;
  r = await setStatus(tx, r, statusFromAmounts(r.amountMinor, r.paidMinor, refunded) ?? 'refunded', `Refund of ${money(r.currency, refund.amountMinor)} completed.`, actor, { refundedMinor: refunded });
  await postLedger(tx, { ledger: 'refunds_adjustments', organisationId: r.organisationId, type: 'refund', reference: r.reference, description: `Refund to customer: ${refund.reason}`, creditMinor: refund.amountMinor, currency: refund.currency, relatedId: refund.id, createdBy: actor });
  let left = refund.amountMinor;
  for (const a of [...(r.allocations as unknown as PaymentAllocation[])].reverse()) {
    if (left <= 0 || !a.obligationId) continue;
    const o = await tx.obligation.findFirst({ where: { id: a.obligationId, organisationId: r.organisationId } });
    if (!o) continue;
    const back = Math.min(left, o.paidMinor);
    if (back <= 0) continue;
    await tx.obligation.update({ where: { id: o.id }, data: { paidMinor: o.paidMinor - back, status: o.paidMinor - back === 0 ? 'outstanding' : 'part_paid' } });
    left -= back;
    await postLedger(tx, { ledger: 'obligations', organisationId: r.organisationId, type: 'refund_reopened', reference: o.reference, description: `Refunded payment reopened ${o.reference}`, debitMinor: back, currency: o.currency, relatedId: refund.id, createdBy: 'System' });
  }
}

// ---------------- DTOs ----------------

const iso = (d: Date | null) => (d ? d.toISOString() : null);

export function obligationDto(o: ObligationRow): Obligation {
  return {
    id: o.id,
    organisationId: o.organisationId,
    vehicleId: o.vehicleId,
    vehicleLabel: o.vehicleLabel,
    beneficiaryId: o.beneficiaryId,
    category: o.category as Obligation['category'],
    description: o.description,
    reference: o.reference,
    amountMinor: o.amountMinor,
    penaltiesMinor: o.penaltiesMinor,
    currency: o.currency as Currency,
    dueDate: o.dueDate,
    source: o.source as Obligation['source'],
    sourceDetail: o.sourceDetail,
    verification: o.verification as Obligation['verification'],
    verifiedBy: o.verifiedBy,
    verifiedAt: iso(o.verifiedAt),
    paidMinor: o.paidMinor,
    status: o.status as Obligation['status'],
    createdAt: o.createdAt.toISOString(),
    createdBy: o.createdBy,
    updatedAt: o.updatedAt.toISOString(),
  };
}

export function requestDto(r: RequestRow): PaymentRequest {
  return {
    id: r.id,
    reference: r.reference,
    organisationId: r.organisationId,
    kind: r.kind as PaymentRequest['kind'],
    sourceType: r.sourceType as PaymentRequest['sourceType'],
    sourceId: r.sourceId,
    sourceNumber: r.sourceNumber,
    beneficiaryId: r.beneficiaryId,
    beneficiaryName: r.beneficiaryName,
    settlement: r.settlement as PaymentRequest['settlement'],
    allocations: r.allocations as unknown as PaymentAllocation[],
    amountMinor: r.amountMinor,
    currency: r.currency as Currency,
    paidMinor: r.paidMinor,
    refundedMinor: r.refundedMinor,
    status: r.status as PaymentStatus,
    approvalsRequired: r.approvalsRequired,
    approvals: r.approvals as unknown as ApprovalRecord[],
    requestedBy: r.requestedBy,
    requestedByEmail: r.requestedByEmail,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    history: r.history as unknown as History,
  };
}

export function transactionDto(t: TxnRow): PaymentTransaction {
  return {
    id: t.id,
    organisationId: t.organisationId,
    paymentRequestId: t.paymentRequestId,
    paymentReference: t.paymentReference,
    providerId: t.providerId,
    providerName: t.providerName,
    mode: t.mode as PaymentTransaction['mode'],
    channel: t.channel as PaymentChannel,
    idempotencyKey: t.idempotencyKey,
    providerReference: t.providerReference,
    checkoutUrl: t.checkoutUrl,
    amountMinor: t.amountMinor,
    currency: t.currency as Currency,
    providerFeeMinor: t.providerFeeMinor,
    status: t.status as PaymentTransaction['status'],
    confirmation: t.confirmation as PaymentTransaction['confirmation'],
    failureReason: t.failureReason,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
    confirmedAt: iso(t.confirmedAt),
    reconciledAt: iso(t.reconciledAt),
    settlementBatchId: t.settlementBatchId,
  };
}

export function refundDto(f: RefundRow): RefundRecord {
  return {
    id: f.id,
    organisationId: f.organisationId,
    paymentRequestId: f.paymentRequestId,
    invoiceId: null,
    transactionId: f.transactionId,
    amountMinor: f.amountMinor,
    currency: f.currency as Currency,
    reason: f.reason,
    status: f.status as RefundRecord['status'],
    requestedBy: f.requestedBy,
    requestedAt: f.requestedAt.toISOString(),
    approvedBy: f.approvedBy,
    approvedAt: iso(f.approvedAt),
    route: f.route as RefundRecord['route'],
    completedAt: iso(f.completedAt),
    note: f.note,
  };
}

export function receiptDto(r: ReceiptRow): Receipt {
  return {
    id: r.id,
    number: r.number,
    organisationId: r.organisationId,
    subject: r.subject as Receipt['subject'],
    subjectId: r.subjectId,
    subjectNumber: r.subjectNumber,
    beneficiaryName: r.beneficiaryName,
    amountMinor: r.amountMinor,
    currency: r.currency as Currency,
    channel: r.channel,
    providerReference: r.providerReference,
    paymentReference: r.paymentReference,
    issuedAt: r.issuedAt.toISOString(),
    confirmedBy: r.confirmedBy,
    confirmation: r.confirmation as Receipt['confirmation'],
  };
}

export function ledgerDto(e: LedgerRow): LedgerEntry {
  return {
    id: e.id,
    ledger: e.ledger as LedgerKey,
    organisationId: e.organisationId,
    at: e.at.toISOString(),
    type: e.type,
    reference: e.reference,
    description: e.description,
    debitMinor: e.debitMinor,
    creditMinor: e.creditMinor,
    currency: e.currency as Currency,
    relatedId: e.relatedId,
    correctsEntryId: e.correctsEntryId,
    createdBy: e.createdBy,
  };
}
