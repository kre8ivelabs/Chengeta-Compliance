import type { BadgeTone } from '@/components/ui/Badge';
import type { AmountVerification, PaymentStatus, ProviderMode, QuotationStatus, RefundStatus, SettlementMethod, TransactionStatus } from '@/types/payments';

export { PAYMENT_STATUS_LABEL } from '@/domain/payments/lifecycle';
export { CHANNEL_LABEL, PROVIDER_MODE_LABEL } from '@/domain/payments/providers';
export { AMOUNT_SOURCE_LABEL, FEE_CATEGORY_LABEL, VERIFICATION_LABEL } from '@/domain/payments/quotation';
export { LEDGER_LABEL } from '@/domain/payments/ledger';

export const PAYMENT_STATUS_TONE: Record<PaymentStatus, BadgeTone> = {
  draft: 'neutral',
  quoted: 'warning',
  approved: 'brand',
  pending_payment: 'brand',
  processing: 'warning',
  paid: 'success',
  partially_paid: 'warning',
  failed: 'danger',
  cancelled: 'neutral',
  refund_pending: 'warning',
  refunded: 'neutral',
  disputed: 'danger',
  reconciled: 'success',
};

export const TRANSACTION_STATUS_LABEL: Record<TransactionStatus, string> = {
  initiated: 'Started — waiting for the provider',
  processing: 'Awaiting confirmation',
  succeeded: 'Confirmed',
  failed: 'Failed',
  cancelled: 'Cancelled',
  expired: 'Expired',
};
export const TRANSACTION_STATUS_TONE: Record<TransactionStatus, BadgeTone> = { initiated: 'brand', processing: 'warning', succeeded: 'success', failed: 'danger', cancelled: 'neutral', expired: 'neutral' };

export const QUOTATION_STATUS_LABEL: Record<QuotationStatus, string> = {
  draft: 'Draft',
  issued: 'Awaiting approval',
  approved: 'Approved',
  rejected: 'Rejected',
  expired: 'Expired',
  superseded: 'Superseded',
  converted: 'Payment requests raised',
};
export const QUOTATION_STATUS_TONE: Record<QuotationStatus, BadgeTone> = { draft: 'neutral', issued: 'warning', approved: 'success', rejected: 'danger', expired: 'neutral', superseded: 'neutral', converted: 'brand' };

export const VERIFICATION_TONE: Record<AmountVerification, BadgeTone> = { verified: 'success', unverified: 'warning', disputed: 'danger' };

export const REFUND_STATUS_LABEL: Record<RefundStatus, string> = { requested: 'Awaiting approval', approved: 'Approved — awaiting return of funds', processing: 'With the provider', completed: 'Completed', rejected: 'Rejected', failed: 'Failed' };

export const SETTLEMENT_LABEL: Record<SettlementMethod, string> = {
  chengeta_collection: 'Paid to CHENGETA',
  provider_split: 'Paid through a provider with a settlement arrangement',
  beneficiary_channel: 'Paid directly to the beneficiary',
  manual_transfer: 'Paid by bank transfer to the beneficiary',
};

export const PROVIDER_MODE_TONE: Record<ProviderMode, BadgeTone> = { not_configured: 'neutral', demonstration: 'warning', sandbox: 'brand', live: 'success' };

/** A new idempotency key for one payment attempt. Reused if the same attempt is retried. */
export function newIdempotencyKey(): string {
  return `att_${crypto.randomUUID().replace(/-/g, '')}`;
}
