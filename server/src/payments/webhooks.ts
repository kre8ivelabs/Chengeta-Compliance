import express, { Router } from 'express';
import type { Db } from '../db.ts';
import type { WebhookEvent as WebhookRow } from '../../generated/client.ts';
import { HttpError } from '../errors.ts';
import { rateLimit } from '../middleware/security.ts';
import { isFinalTransaction } from '../../../src/domain/payments/lifecycle.ts';
import type { PaymentTransaction, WebhookEvent } from '../../../src/types/payments.ts';
import { applyOutcome, serial, setStatus, systemAudit } from './engine.ts';
import type { ProviderAdapter } from './providers.ts';

const dto = (w: WebhookRow): WebhookEvent => ({ id: w.id, providerId: w.providerId, eventId: w.eventId, receivedAt: w.receivedAt.toISOString(), signatureValid: w.signatureValid, outcome: w.outcome as WebhookEvent['outcome'], detail: w.detail, transactionId: w.transactionId });

/**
 * Receives a provider notification: verifies the signature, ignores replays,
 * applies the outcome once. Every notification is logged, valid or not.
 */
export async function receiveNotification(db: Db, adapters: Map<string, ProviderAdapter>, providerId: string, raw: string, headers: Record<string, string | undefined>): Promise<WebhookEvent> {
  const log = async (e: Omit<WebhookRow, 'id' | 'providerId' | 'receivedAt'>) => dto(await db.webhookEvent.create({ data: { providerId, ...e } }));
  const adapter = adapters.get(providerId);
  if (!adapter) throw new HttpError(404, 'not_found', 'Unknown provider.');
  const check = await adapter.verifyNotification(raw, headers, Math.floor(Date.now() / 1000));
  if (!check.valid) {
    // A rejected notification is linked to a transaction only if one with that id exists for this provider; nothing is applied.
    const known = check.claimedTransactionId ? await db.paymentTransaction.findFirst({ where: { id: check.claimedTransactionId, providerId }, select: { id: true } }) : null;
    return log({ eventId: check.claimedEventId.slice(0, 120), signatureValid: false, outcome: 'rejected', detail: `Signature check failed: ${check.reason}`, transactionId: known?.id ?? null });
  }
  const n = check.notification;
  const result = await serial(db, async (tx) => {
    const t = await tx.paymentTransaction.findFirst({ where: { id: n.transactionId, providerId } });
    if (!t) return { outcome: 'rejected' as const, detail: 'No matching transaction.', transactionId: null };
    if (await tx.processedWebhook.findUnique({ where: { providerId_eventId: { providerId, eventId: n.eventId } } })) return { outcome: 'duplicate' as const, detail: 'Already processed; ignored.', transactionId: t.id };
    if (isFinalTransaction(t.status as PaymentTransaction['status'])) return { outcome: 'ignored' as const, detail: `Transaction already ${t.status}.`, transactionId: t.id };
    const by = `${t.providerName} (signed notification)`;
    if (n.status === 'succeeded' || n.status === 'partial') {
      await applyOutcome(tx, t, 'succeeded', 'provider_webhook', by, { paidMinor: n.status === 'partial' ? n.amountMinor : undefined });
      await systemAudit(tx, t.organisationId, t.paymentRequestId, 'payment_confirmed', `confirmed ${t.currency} ${((n.status === 'partial' ? (n.amountMinor ?? t.amountMinor) : t.amountMinor) / 100).toFixed(2)} for ${t.paymentReference}.`, by);
    } else if (n.status === 'failed') {
      await applyOutcome(tx, t, 'failed', 'provider_webhook', by, { failureReason: n.reason ?? 'Declined.' });
      await systemAudit(tx, t.organisationId, t.paymentRequestId, 'payment_failed', `reported that the payment for ${t.paymentReference} failed: ${n.reason ?? 'declined'}.`, by);
    } else if (n.status === 'processing') {
      await tx.paymentTransaction.update({ where: { id: t.id }, data: { status: 'processing' } });
      const r = await tx.paymentRequest.findUniqueOrThrow({ where: { id: t.paymentRequestId } });
      if (r.status === 'pending_payment' || r.status === 'partially_paid') await setStatus(tx, r, 'processing', 'Provider is processing the payment.', t.providerName);
    } else return { outcome: 'ignored' as const, detail: `Unknown status “${n.status.slice(0, 40)}”.`, transactionId: t.id };
    await tx.processedWebhook.create({ data: { providerId, eventId: n.eventId, transactionId: t.id } });
    return { outcome: 'applied' as const, detail: `Status ${n.status}.`, transactionId: t.id };
  }).catch(async (e) => {
    // A replay racing the original loses on the primary key: report it as a duplicate.
    if ((e as { code?: string }).code === 'P2002') return { outcome: 'duplicate' as const, detail: 'Already processed; ignored.', transactionId: n.transactionId };
    throw e;
  });
  return log({ eventId: n.eventId.slice(0, 120), signatureValid: true, ...result });
}

/**
 * Public endpoint providers call. It reads the raw body (signatures cover the
 * exact bytes), sits outside the session and CSRF checks, and answers 200 for
 * every notification it has logged so providers do not retry rejected ones forever.
 */
export function webhookRoutes(db: Db, adapters: Map<string, ProviderAdapter>, perMinute: number): Router {
  const r = Router();
  r.post(
    '/webhooks/payments/:providerId',
    rateLimit({ windowMs: 60_000, max: perMinute, key: (req) => `webhook:${req.ip}` }),
    express.raw({ type: '*/*', limit: '64kb' }),
    async (req, res) => {
      const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
      const headers = { 'chengeta-signature': req.get('Chengeta-Signature') ?? undefined };
      const event = await receiveNotification(db, adapters, String(req.params.providerId), raw, headers);
      res.status(event.outcome === 'rejected' && !event.signatureValid ? 401 : 200).json({ received: true, outcome: event.outcome });
    },
  );
  return r;
}
