import type { Env } from '../env.ts';
import { HttpError } from '../errors.ts';
import { verifyWebhookSignature } from '../../../src/domain/payments/webhooks.ts';
import { DEMO_PROVIDER_ID } from '../../../src/domain/payments/providers.ts';

/**
 * Provider-independent payment orchestration. Every provider sits behind this
 * interface, so the payment engine never depends on one gateway. Only the
 * simulator is implemented; the others say plainly that their integration is
 * not built, whatever credentials are present. Nothing here assumes that a
 * provider supports payouts, refunds or split settlement.
 */

export interface CheckoutInput {
  transactionId: string;
  paymentReference: string;
  amountMinor: number;
  currency: string;
  channel: string;
}

export interface CheckoutResult {
  providerReference: string;
  checkoutUrl: string | null;
}

/** A notification after the signature has been checked. */
export interface VerifiedNotification {
  eventId: string;
  transactionId: string;
  status: 'succeeded' | 'failed' | 'processing' | 'partial' | string;
  amountMinor?: number;
  reason?: string;
}

export type NotificationCheck = { valid: true; notification: VerifiedNotification } | { valid: false; reason: string; claimedEventId: string; claimedTransactionId: string | null };

export interface ProviderAdapter {
  id: string;
  /** Whether merchant credentials for this provider exist in the server environment. Values are never returned. */
  credentialsConfigured: boolean;
  /** Whether CHENGETA has built and tested this integration. */
  implemented: boolean;
  createCheckout(input: CheckoutInput): Promise<CheckoutResult>;
  /** Asks the provider for the transaction's status. Null means the provider has nothing newer. */
  lookup(providerReference: string | null): Promise<VerifiedNotification | null>;
  verifyNotification(rawBody: string, headers: Record<string, string | undefined>, nowSeconds: number): Promise<NotificationCheck>;
}

const notImplemented = (name: string) =>
  new HttpError(503, 'provider_not_implemented', `${name} is not integrated yet. Payments through ${name} need a signed merchant agreement, sandbox testing and certification before they can be offered.`);

function parse(raw: string): Partial<VerifiedNotification> {
  try {
    const v = JSON.parse(raw) as unknown;
    return v && typeof v === 'object' ? (v as Partial<VerifiedNotification>) : {};
  } catch {
    return {};
  }
}

function simulator(env: Env): ProviderAdapter {
  const secret = env.PAYMENT_SIMULATOR_WEBHOOK_SECRET ?? '';
  return {
    id: DEMO_PROVIDER_ID,
    credentialsConfigured: env.PAYMENT_SIMULATOR_ENABLED,
    implemented: true,
    async createCheckout(input) {
      if (!env.PAYMENT_SIMULATOR_ENABLED) throw new HttpError(503, 'provider_disabled', 'The payment simulator is switched off on this server.');
      return { providerReference: `DEMO-${input.transactionId.slice(0, 8).toUpperCase()}`, checkoutUrl: `${env.WEB_ORIGIN}/payments/checkout?txn=${encodeURIComponent(input.transactionId)}` };
    },
    // The simulator reports outcomes only through signed notifications.
    async lookup() {
      return null;
    },
    async verifyNotification(raw, headers, now) {
      const body = parse(raw);
      const claimed = { claimedEventId: String(body.eventId ?? '(unknown)'), claimedTransactionId: typeof body.transactionId === 'string' ? body.transactionId : null };
      if (!env.PAYMENT_SIMULATOR_ENABLED) return { valid: false, reason: 'The simulator is switched off.', ...claimed };
      const sig = await verifyWebhookSignature(secret, raw, headers['chengeta-signature'], now, env.PAYMENT_WEBHOOK_TOLERANCE_SECONDS);
      if (!sig.valid) return { valid: false, reason: sig.reason, ...claimed };
      if (typeof body.eventId !== 'string' || typeof body.transactionId !== 'string' || typeof body.status !== 'string') return { valid: false, reason: 'Notification is missing its event id, transaction id or status.', ...claimed };
      return { valid: true, notification: { eventId: body.eventId, transactionId: body.transactionId, status: body.status, amountMinor: typeof body.amountMinor === 'number' ? body.amountMinor : undefined, reason: typeof body.reason === 'string' ? body.reason : undefined } };
    },
  };
}

function pending(id: string, name: string, configured: boolean): ProviderAdapter {
  return {
    id,
    credentialsConfigured: configured,
    implemented: false,
    async createCheckout() {
      throw notImplemented(name);
    },
    async lookup() {
      throw notImplemented(name);
    },
    async verifyNotification(raw) {
      const body = parse(raw);
      return { valid: false, reason: `${name} notifications are not accepted: the integration is not built.`, claimedEventId: String(body.eventId ?? '(unknown)'), claimedTransactionId: null };
    },
  };
}

export function providerAdapters(env: Env): Map<string, ProviderAdapter> {
  const has = (...v: (string | undefined)[]) => v.every((x) => !!x && x.trim().length > 0);
  const list = [
    simulator(env),
    pending('paynow', 'Paynow', has(env.PAYNOW_INTEGRATION_ID, env.PAYNOW_INTEGRATION_KEY)),
    pending('payonify', 'Payonify', has(env.PAYONIFY_API_KEY)),
    pending('pesepay', 'Pesepay', has(env.PESEPAY_INTEGRATION_KEY, env.PESEPAY_ENCRYPTION_KEY)),
    pending('ecocash-direct', 'EcoCash', has(env.ECOCASH_API_KEY, env.ECOCASH_MERCHANT_CODE)),
  ];
  return new Map(list.map((a) => [a.id, a]));
}
