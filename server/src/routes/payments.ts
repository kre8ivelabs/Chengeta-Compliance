import { Router, type Request } from 'express';
import { z } from 'zod';
import type { Db } from '../db.ts';
import type { Env } from '../env.ts';
import type { PaymentProviderConfig, PaymentTransaction as TxnRow, Prisma } from '../../generated/client.ts';
import { requirePermission, tenantOf } from '../context.ts';
import { writeAudit } from '../audit.ts';
import { conflict, forbidden, HttpError, invalid, notFound } from '../errors.ts';
import { parse } from '../validation.ts';
import { addHistoryNote, applyOutcome, approvalPolicyOf, completeRefundTx, ledgerDto, nextNumber, obligationDto, postLedger, receiptDto, refundDto, requestDto, serial, setStatus, transactionDto, type Tx } from '../payments/engine.ts';
import type { ProviderAdapter } from '../payments/providers.ts';
import { receiveNotification } from '../payments/webhooks.ts';
import { validateObligation } from '../../../src/domain/payments/arrears.ts';
import { approvalBlocker, approvalsGiven, approvalsRequired, validatePolicy } from '../../../src/domain/payments/approval.ts';
import { canStartPayment, remainingDue, statusFromAmounts } from '../../../src/domain/payments/lifecycle.ts';
import { CHANNEL_LABEL, DEMO_PROVIDER_ID, defaultProviders, paymentReference, providerFee, providersFor } from '../../../src/domain/payments/providers.ts';
import { FEE_CATEGORY_LABEL, obligationOutstanding } from '../../../src/domain/payments/quotation.ts';
import { signWebhook } from '../../../src/domain/payments/webhooks.ts';
import type { Beneficiary, LedgerKey, PaymentAllocation, PaymentChannel, PaymentProvider, PaymentStatus } from '../../../src/types/payments.ts';
import type { Currency } from '../../../src/types/compliance.ts';

const CURRENCY = z.enum(['USD', 'ZWG']);
const CHANNELS = Object.keys(CHANNEL_LABEL) as [PaymentChannel, ...PaymentChannel[]];
const CATEGORIES = Object.keys(FEE_CATEGORY_LABEL) as [string, ...string[]];
const LEDGERS: LedgerKey[] = ['revenue', 'obligations', 'gateway_fees', 'refunds_adjustments', 'settlements'];
const OPEN_REQUEST = { notIn: ['cancelled', 'failed', 'refunded'] };
const money = (c: string, m: number) => `${c} ${(m / 100).toFixed(2)}`;
const minor = z.number().int().positive();
const note = (min: number, message: string) => z.string().trim().min(min, message).max(1000);

function idempotencyKey(req: Request): string {
  const key = req.get('Idempotency-Key') ?? '';
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(key)) throw invalid('Send an Idempotency-Key header (8–80 letters, digits, - or _) with every payment attempt.');
  return key;
}

/** Inserts the evaluated providers once, all not configured except the simulator. Evidence and modes are then changed only by CHENGETA staff. */
export async function ensureProviders(db: Db | Tx) {
  if ((await db.paymentProviderConfig.count()) > 0) return;
  const now = new Date().toISOString();
  await db.paymentProviderConfig.createMany({
    data: defaultProviders(now).map((p) => ({ id: p.id, name: p.name, summary: p.summary, mode: p.mode, channels: p.channels, capabilities: p.capabilities as unknown as Prisma.InputJsonValue, currencies: p.currencies })),
    skipDuplicates: true,
  });
}

export function providerDto(p: PaymentProviderConfig, adapters: Map<string, ProviderAdapter>): PaymentProvider {
  const a = adapters.get(p.id);
  return {
    id: p.id,
    name: p.name,
    summary: p.summary,
    // A provider whose adapter is not built is never offered, whatever its stored mode.
    mode: (a?.implemented ? p.mode : p.mode === 'demonstration' ? 'not_configured' : p.mode === 'live' || p.mode === 'sandbox' ? 'not_configured' : p.mode) as PaymentProvider['mode'],
    channels: p.channels as PaymentChannel[],
    capabilities: p.capabilities as unknown as PaymentProvider['capabilities'],
    currencies: p.currencies as Currency[],
    credentialsConfigured: a?.credentialsConfigured ?? false,
    agreementSignedAt: p.agreementSignedAt?.toISOString() ?? null,
    certificationCompletedAt: p.certificationCompletedAt?.toISOString() ?? null,
    liveTestPassedAt: p.liveTestPassedAt?.toISOString() ?? null,
    feePercent: p.feePercent,
    feeFixedMinor: p.feeFixedMinor,
    updatedAt: p.updatedAt.toISOString(),
    updatedBy: p.updatedBy,
  };
}

function beneficiaryDto(b: { id: string; name: string; type: string; settlement: string; providerId: string | null; arrangementReference: string | null; instructions: string; currencies: string[]; active: boolean }): Beneficiary {
  return { ...b, type: b.type as Beneficiary['type'], settlement: b.settlement as Beneficiary['settlement'], currencies: b.currencies as Currency[], demonstration: false };
}

async function findRequest(tx: Tx | Db, orgId: string, id: string) {
  const r = await tx.paymentRequest.findFirst({ where: { id, organisationId: orgId } });
  if (!r) throw notFound('Payment request');
  return r;
}

export function paymentRoutes(db: Db, env: Env, adapters: Map<string, ProviderAdapter>): Router {
  const r = Router();

  const providers = async () => {
    await ensureProviders(db);
    return (await db.paymentProviderConfig.findMany({ orderBy: { name: 'asc' } })).map((p) => providerDto(p, adapters));
  };

  // ---------------- Reference ----------------

  r.get('/payments/reference', async (req, res) => {
    tenantOf(req);
    const [list, bens] = await Promise.all([providers(), db.beneficiary.findMany({ where: { active: true }, orderBy: { name: 'asc' } })]);
    res.json({ data: { beneficiaries: bens.map(beneficiaryDto), providers: list.filter((p) => p.id !== DEMO_PROVIDER_ID || env.PAYMENT_SIMULATOR_ENABLED), demonstration: env.PAYMENT_SIMULATOR_ENABLED } });
  });

  // ---------------- Obligations ----------------

  r.get('/payments/obligations', async (req, res) => {
    const t = tenantOf(req);
    const rows = await db.obligation.findMany({ where: { organisationId: t.orgId }, orderBy: { dueDate: 'asc' } });
    res.json({ data: rows.map(obligationDto) });
  });

  r.post('/payments/obligations', async (req, res) => {
    const t = requirePermission(req, 'payments:manage');
    const body = parse(
      z.object({
        vehicleId: z.string().uuid().nullable().default(null),
        beneficiaryId: z.string().min(1),
        category: z.enum(CATEGORIES),
        description: z.string().trim().max(300),
        reference: z.string().trim().max(120),
        amountMinor: z.number().int(),
        penaltiesMinor: z.number().int().default(0),
        currency: CURRENCY,
        dueDate: z.string(),
        // CHENGETA estimates and provider API amounts cannot be typed in.
        source: z.enum(['imported_statement', 'manual_entry']),
        sourceDetail: z.string().trim().max(300),
      }),
      req.body,
    );
    const errors = validateObligation(body);
    if (Object.keys(errors).length) throw invalid('Check the highlighted fields.', Object.fromEntries(Object.entries(errors).map(([k, v]) => [k, [v]])));
    const b = await db.beneficiary.findFirst({ where: { id: body.beneficiaryId, active: true } });
    if (!b) throw notFound('Beneficiary');
    if (!b.currencies.includes(body.currency)) throw invalid(`${b.name} is not set up for ${body.currency}.`);
    const v = body.vehicleId ? await db.vehicle.findFirst({ where: { id: body.vehicleId, organisationId: t.orgId } }) : null;
    if (body.vehicleId && !v) throw notFound('Vehicle');
    const o = await serial(db, async (tx) => {
      const dup = await tx.obligation.findFirst({ where: { organisationId: t.orgId, beneficiaryId: b.id, reference: { equals: body.reference, mode: 'insensitive' }, status: { not: 'cancelled' } } });
      if (dup) throw new HttpError(409, 'duplicate', `An obligation with reference ${body.reference} for ${b.name} is already on the register.`);
      const row = await tx.obligation.create({
        data: { ...body, organisationId: t.orgId, vehicleId: v?.id ?? null, vehicleLabel: v ? `${v.fleetNumber} · ${v.registration}` : null, verification: 'unverified', createdById: t.auth.userId, createdBy: t.auth.name },
      });
      await postLedger(tx, { ledger: 'obligations', organisationId: t.orgId, type: 'obligation_recorded', reference: row.reference, description: `${FEE_CATEGORY_LABEL[row.category as keyof typeof FEE_CATEGORY_LABEL]} owed to ${b.name} — unverified`, debitMinor: row.amountMinor + row.penaltiesMinor, currency: row.currency, relatedId: row.id, createdBy: t.auth.name });
      await writeAudit(tx, req, { entity: 'obligation', entityId: row.id, vehicleId: row.vehicleId, action: 'created', summary: `recorded ${money(row.currency, row.amountMinor)} owed to ${b.name} (${row.reference}, unverified).` });
      return row;
    });
    res.status(201).json({ data: obligationDto(o) });
  });

  r.post('/payments/obligations/:id/verification', async (req, res) => {
    const t = requirePermission(req, 'payments:approve');
    const body = parse(z.object({ decision: z.enum(['verified', 'disputed']), note: note(3, 'Say what you checked the amount against.') }), req.body);
    const o = await serial(db, async (tx) => {
      const row = await tx.obligation.findFirst({ where: { id: String(req.params.id), organisationId: t.orgId } });
      if (!row) throw notFound('Obligation');
      if (row.source === 'chengeta_estimate') throw conflict('A CHENGETA estimate cannot be verified. Record the official amount instead.');
      const policy = await approvalPolicyOf(tx, t.orgId);
      if (row.createdById === t.auth.userId && policy.makerChecker) throw forbidden('Separation of duties: someone other than the person who recorded this amount must verify it.');
      const updated = await tx.obligation.update({ where: { id: row.id }, data: { verification: body.decision, verifiedBy: t.auth.name, verifiedAt: new Date() } });
      await writeAudit(tx, req, { entity: 'obligation', entityId: row.id, vehicleId: row.vehicleId, action: body.decision === 'verified' ? 'verified' : 'rejected', summary: `${body.decision} ${row.reference} (${money(row.currency, row.amountMinor)}): ${body.note}` });
      return updated;
    });
    res.json({ data: obligationDto(o) });
  });

  r.post('/payments/obligations/:id/cancel', async (req, res) => {
    const t = requirePermission(req, 'payments:manage');
    const body = parse(z.object({ reason: note(5, 'Give a reason.') }), req.body);
    const o = await serial(db, async (tx) => {
      const row = await tx.obligation.findFirst({ where: { id: String(req.params.id), organisationId: t.orgId } });
      if (!row) throw notFound('Obligation');
      if (row.paidMinor > 0) throw conflict('Payments have been recorded against this obligation. It cannot be cancelled; record a correction instead.');
      if (row.status === 'cancelled') throw conflict('Already cancelled.');
      const open = await tx.paymentRequest.findMany({ where: { organisationId: t.orgId, status: OPEN_REQUEST }, select: { allocations: true } });
      if (open.some((p) => (p.allocations as unknown as PaymentAllocation[]).some((a) => a.obligationId === row.id))) throw conflict('This obligation is in an open payment request. Cancel that request first.');
      const updated = await tx.obligation.update({ where: { id: row.id }, data: { status: 'cancelled' } });
      const original = await tx.ledgerEntry.findFirst({ where: { organisationId: t.orgId, ledger: 'obligations', relatedId: row.id, type: 'obligation_recorded' } });
      if (original) await postLedger(tx, { ledger: 'obligations', organisationId: t.orgId, type: 'correction', reference: original.reference, description: `Reversal: ${body.reason}`, debitMinor: original.creditMinor, creditMinor: original.debitMinor, currency: original.currency, relatedId: row.id, correctsEntryId: original.id, createdBy: t.auth.name });
      await writeAudit(tx, req, { entity: 'obligation', entityId: row.id, vehicleId: row.vehicleId, action: 'status_changed', summary: `cancelled obligation ${row.reference}: ${body.reason}` });
      return updated;
    });
    res.json({ data: obligationDto(o) });
  });

  // ---------------- Payment requests ----------------

  r.get('/payments/requests', async (req, res) => {
    const t = tenantOf(req);
    const rows = await db.paymentRequest.findMany({ where: { organisationId: t.orgId }, orderBy: { createdAt: 'desc' } });
    res.json({ data: rows.map(requestDto) });
  });

  /**
   * Raises payment requests for verified obligations: one per beneficiary and
   * currency. Unverified or disputed amounts are never payable, and an
   * obligation already in an open request is not requested twice.
   */
  r.post('/payments/requests', async (req, res) => {
    const t = requirePermission(req, 'payments:manage');
    const body = parse(z.object({ obligationIds: z.array(z.string().uuid()).min(1).max(500), note: z.string().trim().max(300).default('') }), req.body);
    const out = await serial(db, async (tx) => {
      const rows = await tx.obligation.findMany({ where: { id: { in: body.obligationIds }, organisationId: t.orgId } });
      if (rows.length !== new Set(body.obligationIds).size) throw notFound('Obligation');
      const open = new Set(
        (await tx.paymentRequest.findMany({ where: { organisationId: t.orgId, status: OPEN_REQUEST }, select: { allocations: true } })).flatMap((p) => (p.allocations as unknown as PaymentAllocation[]).map((a) => a.obligationId)),
      );
      const excluded: { description: string; reason: string }[] = [];
      const groups = new Map<string, typeof rows>();
      for (const o of rows) {
        const why =
          o.status === 'cancelled' ? 'Cancelled.' : o.status === 'settled' ? 'Already settled.' : o.verification !== 'verified' ? 'Not verified: only verified official amounts can be paid.' : open.has(o.id) ? 'Already in an open payment request.' : obligationOutstanding(o) <= 0 ? 'Nothing outstanding.' : null;
        if (why) {
          excluded.push({ description: `${o.reference} — ${o.description}`, reason: why });
          continue;
        }
        const k = `${o.beneficiaryId}|${o.currency}`;
        groups.set(k, [...(groups.get(k) ?? []), o]);
      }
      if (!groups.size) throw new HttpError(409, 'nothing_payable', 'No payment requests were created: every obligation is excluded.', Object.fromEntries(excluded.map((e, i) => [`${i}`, [`${e.description}: ${e.reason}`]])));
      const policy = await approvalPolicyOf(tx, t.orgId);
      const created = [];
      for (const [, list] of groups) {
        const first = list[0]!;
        const b = await tx.beneficiary.findUniqueOrThrow({ where: { id: first.beneficiaryId } });
        const allocations: PaymentAllocation[] = list.map((o) => ({ obligationId: o.id, invoiceId: null, description: `${o.vehicleLabel ? `${o.vehicleLabel} — ` : ''}${o.description} (${o.reference})`, amountMinor: obligationOutstanding(o) }));
        const amount = allocations.reduce((s, a) => s + a.amountMinor, 0);
        const seq = await nextNumber(tx, 'payment');
        const now = new Date().toISOString();
        const row = await tx.paymentRequest.create({
          data: {
            reference: paymentReference('PR', seq),
            organisationId: t.orgId,
            kind: 'compliance',
            sourceType: 'obligation',
            sourceId: first.id,
            sourceNumber: list.map((o) => o.reference).join(', ').slice(0, 200),
            beneficiaryId: b.id,
            beneficiaryName: b.name,
            settlement: b.settlement,
            allocations: allocations as unknown as Prisma.InputJsonValue,
            amountMinor: amount,
            currency: first.currency,
            status: 'quoted',
            approvalsRequired: approvalsRequired(policy, amount, first.currency as Currency),
            history: [
              { at: now, actor: t.auth.name, from: 'draft', to: 'quoted', note: 'Awaiting approval under the organisation’s payment policy.' },
              { at: now, actor: t.auth.name, from: null, to: 'draft', note: body.note || 'Raised from verified obligations.' },
            ] as unknown as Prisma.InputJsonValue,
            requestedById: t.auth.userId,
            requestedBy: t.auth.name,
            requestedByEmail: t.auth.email,
          },
        });
        await writeAudit(tx, req, { entity: 'payment', entityId: row.id, action: 'created', summary: `raised payment request ${row.reference} for ${money(row.currency, amount)} to ${b.name}.` });
        created.push(row);
      }
      return { requests: created.map(requestDto), excluded };
    });
    res.status(201).json({ data: out });
  });

  r.post('/payments/requests/:id/decision', async (req, res) => {
    const t = requirePermission(req, 'payments:approve');
    const body = parse(z.object({ decision: z.enum(['approved', 'rejected']), note: z.string().trim().max(1000).default('') }), req.body);
    const out = await serial(db, async (tx) => {
      let row = await findRequest(tx, t.orgId, String(req.params.id));
      if (row.status !== 'quoted') throw conflict('This payment is not awaiting approval.');
      const policy = await approvalPolicyOf(tx, t.orgId);
      const approvals = row.approvals as unknown as Parameters<typeof approvalsGiven>[0];
      // Separation of duties is checked against the signed-in user, never anything the client sends.
      const blocker = approvalBlocker(policy, { amountMinor: row.amountMinor, currency: row.currency as Currency, requestedByEmail: row.requestedByEmail, approvals }, { email: t.auth.email, role: t.role });
      if (body.decision === 'approved' && blocker) throw forbidden(blocker);
      if (!policy.approverRoles.includes(t.role)) throw forbidden('Your role cannot approve or reject payments under your organisation’s approval policy.');
      if (body.decision === 'rejected' && body.note.length < 3) throw invalid('Give a reason for rejecting.', { note: ['Give a reason.'] });
      const next = [...approvals, { by: t.auth.name, byEmail: t.auth.email, role: t.role, at: new Date().toISOString(), decision: body.decision, note: body.note }];
      if (body.decision === 'rejected') {
        row = await setStatus(tx, row, 'cancelled', `Rejected by ${t.auth.name}: ${body.note}`, t.auth.name, { approvals: next as unknown as Prisma.InputJsonValue });
        await writeAudit(tx, req, { entity: 'payment', entityId: row.id, action: 'rejected', summary: `rejected payment request ${row.reference}: ${body.note}` });
        return row;
      }
      const needed = Math.max(1, row.approvalsRequired);
      const given = approvalsGiven(next);
      if (given >= needed) {
        row = await setStatus(tx, row, 'approved', `Approved (${given} of ${needed}).`, t.auth.name, { approvals: next as unknown as Prisma.InputJsonValue });
        row = await setStatus(tx, row, 'pending_payment', 'Ready to pay.', t.auth.name);
      } else row = await addHistoryNote(tx, row, `Approval ${given} of ${needed} recorded. Another approver is needed.`, t.auth.name, { approvals: next as unknown as Prisma.InputJsonValue });
      await writeAudit(tx, req, { entity: 'payment', entityId: row.id, action: 'approved', summary: `approved payment request ${row.reference} (${given} of ${needed}).` });
      return row;
    });
    res.json({ data: requestDto(out) });
  });

  r.post('/payments/requests/:id/cancel', async (req, res) => {
    const t = requirePermission(req, 'payments:manage');
    const body = parse(z.object({ reason: note(3, 'Give a reason.') }), req.body);
    const out = await serial(db, async (tx) => {
      const row = await findRequest(tx, t.orgId, String(req.params.id));
      if (await tx.paymentTransaction.count({ where: { paymentRequestId: row.id, status: { in: ['initiated', 'processing'] } } })) throw conflict('A payment attempt is in progress. Wait for the provider’s result.');
      const updated = await setStatus(tx, row, 'cancelled', body.reason, t.auth.name);
      await writeAudit(tx, req, { entity: 'payment', entityId: row.id, action: 'status_changed', summary: `cancelled payment request ${row.reference}: ${body.reason}` });
      return updated;
    });
    res.json({ data: requestDto(out) });
  });

  /**
   * Starts a payment attempt through a provider. The same Idempotency-Key
   * always returns the same transaction, so a double click or a retried
   * request can never start two payments.
   */
  r.post('/payments/requests/:id/transactions', async (req, res) => {
    const t = tenantOf(req);
    const key = idempotencyKey(req);
    const body = parse(z.object({ providerId: z.string().min(1), channel: z.enum(CHANNELS), amountMinor: minor.optional() }), req.body);
    const prior = await db.paymentTransaction.findUnique({ where: { organisationId_idempotencyKey: { organisationId: t.orgId, idempotencyKey: key } } });
    if (prior) {
      if (prior.paymentRequestId !== String(req.params.id)) throw new HttpError(409, 'idempotency_mismatch', 'This idempotency key was used for a different payment.');
      res.json({ data: transactionDto(prior), replayed: true });
      return;
    }
    const pre = await findRequest(db, t.orgId, String(req.params.id));
    requirePermission(req, pre.kind === 'chengeta_invoice' ? 'billing:manage' : 'payments:manage');
    const adapter = adapters.get(body.providerId);
    if (!adapter) throw new HttpError(409, 'channel_unavailable', 'This provider is not available for this payment.');
    if (!adapter.implemented) throw new HttpError(503, 'provider_not_implemented', `This provider is not integrated yet. Payments through it need a signed merchant agreement, sandbox testing and certification before they can be offered.`);
    await ensureProviders(db);
    let created: TxnRow;
    try {
      const outcome = await serial(db, async (tx) => {
        // Checked again inside the transaction: a concurrent request with the same key may have just committed.
        const same = await tx.paymentTransaction.findUnique({ where: { organisationId_idempotencyKey: { organisationId: t.orgId, idempotencyKey: key } } });
        if (same) return { txn: same, replayed: true };
        const row = await findRequest(tx, t.orgId, pre.id);
        if (!canStartPayment(row.status as PaymentStatus)) throw conflict(row.status === 'quoted' ? 'This payment needs approval first.' : 'This payment cannot be paid in its current state.');
        if (await tx.paymentTransaction.count({ where: { paymentRequestId: row.id, status: { in: ['initiated', 'processing'] } } })) throw new HttpError(409, 'duplicate_attempt', 'A payment attempt is already in progress for this request. Wait for the provider’s result.');
        const b = await tx.beneficiary.findUnique({ where: { id: row.beneficiaryId } });
        if (!b) throw notFound('Beneficiary');
        const configs = (await tx.paymentProviderConfig.findMany()).map((p) => providerDto(p, adapters));
        const provider = providersFor(beneficiaryDto(b), configs, row.currency as Currency, env.PAYMENT_SIMULATOR_ENABLED).find((p) => p.id === body.providerId);
        if (!provider) {
          const direct = b.settlement === 'beneficiary_channel' || b.settlement === 'manual_transfer';
          throw new HttpError(409, 'channel_unavailable', direct ? `${b.name} is paid directly through its own channels. Pay there, then record the receipt here for finance to confirm.` : 'This provider is not available for this payment.');
        }
        if (!provider.channels.includes(body.channel)) throw invalid(`${provider.name} does not offer ${CHANNEL_LABEL[body.channel]}.`);
        const due = remainingDue(row.amountMinor, row.paidMinor, row.refundedMinor);
        const amount = body.amountMinor ?? due;
        if (amount > due) throw invalid(`Enter an amount between 0.01 and ${(due / 100).toFixed(2)}.`);
        const txn = await tx.paymentTransaction.create({
          data: { organisationId: t.orgId, paymentRequestId: row.id, paymentReference: row.reference, providerId: provider.id, providerName: provider.name, mode: provider.mode, channel: body.channel, idempotencyKey: key, amountMinor: amount, currency: row.currency, providerFeeMinor: providerFee(provider, amount), recordedById: t.auth.userId },
        });
        if (row.status !== 'pending_payment') await setStatus(tx, row, 'pending_payment', 'Payment attempt started.', t.auth.name);
        await writeAudit(tx, req, { entity: 'payment', entityId: row.id, action: 'payment_initiated', summary: `started a ${provider.mode === 'demonstration' ? 'demonstration ' : ''}${CHANNEL_LABEL[body.channel]} payment of ${money(row.currency, amount)} for ${row.reference} via ${provider.name}.` });
        return { txn, replayed: false };
      });
      if (outcome.replayed) {
        if (outcome.txn.paymentRequestId !== pre.id) throw new HttpError(409, 'idempotency_mismatch', 'This idempotency key was used for a different payment.');
        res.json({ data: transactionDto(outcome.txn), replayed: true });
        return;
      }
      created = outcome.txn;
    } catch (e) {
      // Two identical requests at once: the unique key lets one through; the other returns it.
      if ((e as { code?: string }).code === 'P2002') {
        const again = await db.paymentTransaction.findUnique({ where: { organisationId_idempotencyKey: { organisationId: t.orgId, idempotencyKey: key } } });
        if (again && again.paymentRequestId === pre.id) {
          res.json({ data: transactionDto(again), replayed: true });
          return;
        }
      }
      throw e;
    }
    // The provider is contacted outside the database transaction.
    try {
      const checkout = await adapter.createCheckout({ transactionId: created.id, paymentReference: created.paymentReference, amountMinor: created.amountMinor, currency: created.currency, channel: created.channel });
      created = await db.paymentTransaction.update({ where: { id: created.id }, data: { providerReference: checkout.providerReference, checkoutUrl: checkout.checkoutUrl } });
    } catch (e) {
      await serial(db, async (tx) => {
        const txn = await tx.paymentTransaction.findUniqueOrThrow({ where: { id: created.id } });
        await applyOutcome(tx, txn, 'failed', 'provider_status_lookup', 'System', { failureReason: `Checkout could not be started: ${e instanceof Error ? e.message : 'provider error'}` });
      });
      throw e;
    }
    res.status(201).json({ data: transactionDto(created) });
  });

  /** Records a payment the customer made directly to a beneficiary (e.g. through its own portal). A second person confirms it. */
  r.post('/payments/requests/:id/direct-payments', async (req, res) => {
    const t = requirePermission(req, 'payments:manage');
    const key = idempotencyKey(req);
    const body = parse(z.object({ amountMinor: minor, beneficiaryReceipt: z.string().trim().min(3, 'Enter the beneficiary’s receipt number.').max(120), paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }), req.body);
    const prior = await db.paymentTransaction.findUnique({ where: { organisationId_idempotencyKey: { organisationId: t.orgId, idempotencyKey: key } } });
    if (prior) {
      res.json({ data: transactionDto(prior), replayed: true });
      return;
    }
    const txn = await serial(db, async (tx) => {
      let row = await findRequest(tx, t.orgId, String(req.params.id));
      if (row.settlement !== 'beneficiary_channel' && row.settlement !== 'manual_transfer') throw conflict('This payment is made through a payment provider, not recorded manually.');
      if (!canStartPayment(row.status as PaymentStatus)) throw conflict(row.status === 'quoted' ? 'This payment needs approval first.' : 'This payment cannot be paid in its current state.');
      const due = remainingDue(row.amountMinor, row.paidMinor, row.refundedMinor);
      if (body.amountMinor > due) throw invalid(`Enter an amount between 0.01 and ${(due / 100).toFixed(2)}.`);
      if (await tx.paymentTransaction.count({ where: { organisationId: t.orgId, providerReference: body.beneficiaryReceipt, status: { not: 'failed' } } })) throw new HttpError(409, 'duplicate', 'This beneficiary receipt number has already been recorded.');
      const created = await tx.paymentTransaction.create({
        data: { organisationId: t.orgId, paymentRequestId: row.id, paymentReference: row.reference, providerId: 'direct', providerName: `Paid directly to ${row.beneficiaryName}`, mode: 'live', channel: row.settlement === 'manual_transfer' ? 'bank_transfer' : 'other_local', idempotencyKey: key, providerReference: body.beneficiaryReceipt, amountMinor: body.amountMinor, currency: row.currency, status: 'processing', recordedById: t.auth.userId },
      });
      if (row.status !== 'pending_payment') row = await setStatus(tx, row, 'pending_payment', 'Direct payment recorded.', t.auth.name);
      await setStatus(tx, row, 'processing', `Direct payment recorded (receipt ${body.beneficiaryReceipt}, paid ${body.paidOn}); awaiting confirmation by a second person.`, t.auth.name);
      await writeAudit(tx, req, { entity: 'payment', entityId: row.id, action: 'payment_recorded', summary: `recorded a direct payment of ${money(row.currency, body.amountMinor)} to ${row.beneficiaryName} (receipt ${body.beneficiaryReceipt}) for ${row.reference}. Awaiting confirmation.` });
      return created;
    });
    res.status(201).json({ data: transactionDto(txn) });
  });

  r.post('/payments/requests/:id/refunds', async (req, res) => {
    const t = requirePermission(req, 'payments:manage');
    const body = parse(z.object({ amountMinor: minor, reason: note(5, 'Give a reason.') }), req.body);
    const refund = await serial(db, async (tx) => {
      const row = await findRequest(tx, t.orgId, String(req.params.id));
      const pendingRefunds = await tx.paymentRefund.aggregate({ where: { paymentRequestId: row.id, status: { in: ['requested', 'approved', 'processing'] } }, _sum: { amountMinor: true } });
      const refundable = row.paidMinor - row.refundedMinor - (pendingRefunds._sum.amountMinor ?? 0);
      if (body.amountMinor > refundable) throw invalid(`A refund can be at most ${(Math.max(0, refundable) / 100).toFixed(2)}.`);
      const txn = await tx.paymentTransaction.findFirst({ where: { paymentRequestId: row.id, status: 'succeeded' }, orderBy: { confirmedAt: 'desc' } });
      const cfg = txn ? await tx.paymentProviderConfig.findUnique({ where: { id: txn.providerId } }) : null;
      const supportsRefunds = !!cfg && (cfg.capabilities as { refunds?: string }).refunds === 'supported' && !!adapters.get(cfg.id)?.implemented;
      // Never assume a provider can refund: only a confirmed capability routes the refund through it.
      const route = supportsRefunds ? 'provider' : row.settlement === 'beneficiary_channel' || row.settlement === 'manual_transfer' ? 'beneficiary' : 'manual';
      const created = await tx.paymentRefund.create({
        data: { organisationId: t.orgId, paymentRequestId: row.id, transactionId: txn?.id ?? null, amountMinor: body.amountMinor, currency: row.currency, reason: body.reason, route, requestedById: t.auth.userId, requestedBy: t.auth.name, note: route === 'beneficiary' ? `${row.beneficiaryName} must return the money; CHENGETA records the outcome.` : route === 'provider' ? `Returned through ${cfg!.name}.` : 'Returned by manual transfer.' },
      });
      await setStatus(tx, row, 'refund_pending', `Refund of ${money(row.currency, body.amountMinor)} requested: ${body.reason}`, t.auth.name);
      await writeAudit(tx, req, { entity: 'refund', entityId: created.id, action: 'refund_requested', summary: `requested a refund of ${money(row.currency, body.amountMinor)} on ${row.reference}: ${body.reason}` });
      return created;
    });
    res.status(201).json({ data: refundDto(refund) });
  });

  // ---------------- Transactions ----------------

  r.get('/payments/transactions', async (req, res) => {
    const t = tenantOf(req);
    const rows = await db.paymentTransaction.findMany({ where: { organisationId: t.orgId }, orderBy: { createdAt: 'desc' } });
    res.json({ data: rows.map(transactionDto) });
  });

  /** Asks the provider for the status. A browser redirect is never evidence of payment. */
  r.post('/payments/transactions/:id/status-lookup', async (req, res) => {
    const t = tenantOf(req);
    const txn = await db.paymentTransaction.findFirst({ where: { id: String(req.params.id), organisationId: t.orgId } });
    if (!txn) throw notFound('Transaction');
    const adapter = adapters.get(txn.providerId);
    const result = adapter && txn.status !== 'succeeded' && txn.status !== 'failed' ? await adapter.lookup(txn.providerReference) : null;
    if (result && (result.status === 'succeeded' || result.status === 'failed')) {
      await serial(db, async (tx) => {
        const fresh = await tx.paymentTransaction.findUniqueOrThrow({ where: { id: txn.id } });
        await applyOutcome(tx, fresh, result.status as 'succeeded' | 'failed', 'provider_status_lookup', `${txn.providerName} (status lookup)`, { failureReason: result.reason, paidMinor: result.amountMinor });
      });
    }
    res.json({ data: transactionDto(await db.paymentTransaction.findUniqueOrThrow({ where: { id: txn.id } })) });
  });

  r.post('/payments/transactions/:id/confirmation', async (req, res) => {
    const t = requirePermission(req, 'payments:approve');
    const body = parse(z.object({ decision: z.enum(['confirmed', 'rejected']), note: note(3, 'Say how you confirmed it.') }), req.body);
    const out = await serial(db, async (tx) => {
      const txn = await tx.paymentTransaction.findFirst({ where: { id: String(req.params.id), organisationId: t.orgId, providerId: 'direct' } });
      if (!txn) throw notFound('Direct payment');
      if (txn.status !== 'processing') throw conflict('This payment has already been decided.');
      const policy = await approvalPolicyOf(tx, t.orgId);
      if (txn.recordedById === t.auth.userId && policy.makerChecker) throw forbidden('Separation of duties: someone other than the person who recorded this payment must confirm it.');
      await applyOutcome(tx, txn, body.decision === 'confirmed' ? 'succeeded' : 'failed', 'manual_confirmation', t.auth.name, { failureReason: body.decision === 'rejected' ? body.note : undefined });
      await writeAudit(tx, req, { entity: 'payment', entityId: txn.paymentRequestId, action: body.decision === 'confirmed' ? 'payment_confirmed' : 'rejected', summary: `${body.decision} the direct payment ${txn.providerReference} for ${txn.paymentReference}: ${body.note}` });
      return tx.paymentTransaction.findUniqueOrThrow({ where: { id: txn.id } });
    });
    res.json({ data: transactionDto(out) });
  });

  // ---------------- Refunds ----------------

  r.get('/payments/refunds', async (req, res) => {
    const t = tenantOf(req);
    res.json({ data: (await db.paymentRefund.findMany({ where: { organisationId: t.orgId }, orderBy: { requestedAt: 'desc' } })).map(refundDto) });
  });

  r.post('/payments/refunds/:id/decision', async (req, res) => {
    const t = requirePermission(req, 'payments:approve');
    const body = parse(z.object({ decision: z.enum(['approved', 'rejected']), note: z.string().trim().max(1000).default('') }), req.body);
    const out = await serial(db, async (tx) => {
      const refund = await tx.paymentRefund.findFirst({ where: { id: String(req.params.id), organisationId: t.orgId } });
      if (!refund) throw notFound('Refund');
      if (refund.status !== 'requested') throw conflict('This refund has already been decided.');
      const policy = await approvalPolicyOf(tx, t.orgId);
      if (!policy.refundApproverRoles.includes(t.role)) throw forbidden('Your role cannot approve refunds under your organisation’s policy.');
      if (refund.requestedById === t.auth.userId) throw forbidden('Separation of duties: you requested this refund, so another person must approve it.');
      const row = await findRequest(tx, t.orgId, refund.paymentRequestId);
      if (body.decision === 'rejected') {
        await tx.paymentRefund.update({ where: { id: refund.id }, data: { status: 'rejected', approvedBy: t.auth.name, approvedAt: new Date(), note: `${refund.note} Rejected: ${body.note}`.trim() } });
        const back = statusFromAmounts(row.amountMinor, row.paidMinor, row.refundedMinor) ?? 'paid';
        await setStatus(tx, row, back, 'Refund rejected.', t.auth.name);
      } else {
        // Provider refunds are sent once a provider integration is built; until then they are completed manually like the others.
        await tx.paymentRefund.update({ where: { id: refund.id }, data: { status: 'approved', approvedBy: t.auth.name, approvedAt: new Date() } });
      }
      await writeAudit(tx, req, { entity: 'refund', entityId: refund.id, action: body.decision, summary: `${body.decision} the refund of ${money(refund.currency, refund.amountMinor)} on ${row.reference}${body.note ? `: ${body.note}` : ''}.` });
      return tx.paymentRefund.findUniqueOrThrow({ where: { id: refund.id } });
    });
    res.json({ data: refundDto(out) });
  });

  r.post('/payments/refunds/:id/complete', async (req, res) => {
    const t = requirePermission(req, 'payments:approve');
    const body = parse(z.object({ note: note(3, 'Give the refund reference.') }), req.body);
    const out = await serial(db, async (tx) => {
      const refund = await tx.paymentRefund.findFirst({ where: { id: String(req.params.id), organisationId: t.orgId } });
      if (!refund) throw notFound('Refund');
      if (refund.status !== 'approved') throw conflict('Only an approved refund can be completed.');
      await completeRefundTx(tx, refund, body.note, t.auth.name);
      await writeAudit(tx, req, { entity: 'refund', entityId: refund.id, action: 'resolved', summary: `recorded the refund of ${money(refund.currency, refund.amountMinor)} as received: ${body.note}` });
      return tx.paymentRefund.findUniqueOrThrow({ where: { id: refund.id } });
    });
    res.json({ data: refundDto(out) });
  });

  // ---------------- Policy, receipts, ledger ----------------

  r.get('/payments/approval-policy', async (req, res) => {
    const t = tenantOf(req);
    res.json({ data: await approvalPolicyOf(db, t.orgId) });
  });

  r.put('/payments/approval-policy', async (req, res) => {
    const t = requirePermission(req, 'settings:manage');
    if (t.role !== 'organisation_admin' || t.support) throw forbidden('Only an organisation administrator can change the payment approval policy.');
    const role = z.string().min(1).max(40);
    const body = parse(
      z.object({
        makerChecker: z.boolean(),
        thresholds: z.object({ USD: z.number().int(), ZWG: z.number().int() }),
        secondApprovalThresholds: z.object({ USD: z.number().int().nullable(), ZWG: z.number().int().nullable() }),
        approverRoles: z.array(role).min(1).max(6),
        refundApproverRoles: z.array(role).min(1).max(6),
      }),
      req.body,
    );
    const errors = validatePolicy(body);
    if (errors.length) throw invalid(errors[0]!, { policy: errors });
    const data = { ...body, updatedAt: new Date().toISOString(), updatedBy: t.auth.name };
    await serial(db, async (tx) => {
      const before = await approvalPolicyOf(tx, t.orgId);
      await tx.paymentApprovalPolicy.upsert({ where: { organisationId: t.orgId }, create: { organisationId: t.orgId, data, updatedBy: t.auth.name }, update: { data, updatedBy: t.auth.name } });
      await writeAudit(tx, req, { entity: 'settings', entityId: t.orgId, action: 'settings_changed', summary: `changed the payment approval policy (maker-checker ${before.makerChecker ? 'on' : 'off'} → ${body.makerChecker ? 'on' : 'off'}).` });
    });
    res.json({ data });
  });

  r.get('/payments/receipts', async (req, res) => {
    const t = tenantOf(req);
    res.json({ data: (await db.paymentReceipt.findMany({ where: { organisationId: t.orgId }, orderBy: { issuedAt: 'desc' } })).map(receiptDto) });
  });

  r.get('/payments/ledger', async (req, res) => {
    const t = tenantOf(req);
    const ledger = typeof req.query.ledger === 'string' ? req.query.ledger : undefined;
    if (ledger && !LEDGERS.includes(ledger as LedgerKey)) throw invalid('Unknown ledger.');
    const entries = await db.ledgerEntry.findMany({ where: { organisationId: t.orgId, ...(ledger ? { ledger } : {}) }, orderBy: { at: 'desc' } });
    // Balances per ledger and per currency. Currencies are never added together.
    const balances: Record<string, Record<string, number>> = {};
    for (const e of entries) {
      const b = (balances[e.ledger] ??= {});
      b[e.currency] = (b[e.currency] ?? 0) + e.debitMinor - e.creditMinor;
    }
    res.json({ data: { entries: entries.map(ledgerDto), balances } });
  });

  // ---------------- Simulator (non-production only) ----------------

  /**
   * Completes a simulator payment by sending a correctly signed notification
   * through the same receiver real providers use. Off unless
   * PAYMENT_SIMULATOR_ENABLED, and refused in production by the configuration check.
   */
  r.post('/payments/simulator/transactions/:id/outcome', async (req, res) => {
    const t = requirePermission(req, 'payments:manage');
    if (!env.PAYMENT_SIMULATOR_ENABLED) throw new HttpError(404, 'not_found', 'This endpoint does not exist.');
    const body = parse(z.object({ outcome: z.enum(['succeeded', 'failed', 'processing', 'partial']), amountMinor: minor.optional() }), req.body);
    const txn = await db.paymentTransaction.findFirst({ where: { id: String(req.params.id), organisationId: t.orgId, providerId: DEMO_PROVIDER_ID } });
    if (!txn) throw notFound('Transaction');
    const raw = JSON.stringify({ eventId: `sim-${txn.id}-${Date.now()}`, transactionId: txn.id, status: body.outcome, amountMinor: body.amountMinor, reason: body.outcome === 'failed' ? 'Declined in the simulator.' : undefined });
    const header = await signWebhook(env.PAYMENT_SIMULATOR_WEBHOOK_SECRET!, raw, Math.floor(Date.now() / 1000));
    const event = await receiveNotification(db, adapters, DEMO_PROVIDER_ID, raw, { 'chengeta-signature': header });
    res.json({ data: { event, transaction: transactionDto(await db.paymentTransaction.findUniqueOrThrow({ where: { id: txn.id } })) } });
  });

  return r;
}

