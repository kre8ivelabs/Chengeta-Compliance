import type { PaymentStatus, TransactionStatus } from '../../types/payments';

/**
 * Allowed status changes for a payment request. Anything else is rejected,
 * so a request cannot jump to "paid" except through a confirmed transaction.
 */
const TRANSITIONS: Record<PaymentStatus, PaymentStatus[]> = {
  draft: ['quoted', 'approved', 'cancelled'],
  quoted: ['approved', 'cancelled'],
  approved: ['pending_payment', 'cancelled'],
  pending_payment: ['processing', 'paid', 'partially_paid', 'failed', 'cancelled'],
  processing: ['paid', 'partially_paid', 'failed', 'pending_payment'],
  failed: ['pending_payment', 'cancelled'],
  partially_paid: ['processing', 'pending_payment', 'paid', 'refund_pending', 'disputed'],
  paid: ['refund_pending', 'disputed', 'reconciled'],
  reconciled: ['refund_pending', 'disputed'],
  refund_pending: ['refunded', 'paid', 'partially_paid', 'reconciled'],
  refunded: [],
  disputed: ['paid', 'partially_paid', 'refund_pending', 'reconciled'],
  cancelled: [],
};

export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  draft: 'Draft',
  quoted: 'Awaiting approval',
  approved: 'Approved',
  pending_payment: 'Pending payment',
  processing: 'Processing',
  paid: 'Paid',
  partially_paid: 'Partially paid',
  failed: 'Failed',
  cancelled: 'Cancelled',
  refund_pending: 'Refund pending',
  refunded: 'Refunded',
  disputed: 'Disputed',
  reconciled: 'Reconciled',
};

export function canTransition(from: PaymentStatus, to: PaymentStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export class TransitionError extends Error {
  constructor(
    readonly from: PaymentStatus,
    readonly to: PaymentStatus,
  ) {
    super(`A payment cannot move from ${PAYMENT_STATUS_LABEL[from]} to ${PAYMENT_STATUS_LABEL[to]}.`);
    this.name = 'TransitionError';
  }
}

export function assertTransition(from: PaymentStatus, to: PaymentStatus): void {
  if (from !== to && !canTransition(from, to)) throw new TransitionError(from, to);
}

/** Statuses in which a new payment attempt may be started. */
export function canStartPayment(status: PaymentStatus): boolean {
  return status === 'approved' || status === 'pending_payment' || status === 'failed' || status === 'partially_paid';
}

/** Terminal transaction statuses. A webhook for a terminal transaction changes nothing. */
export function isFinalTransaction(status: TransactionStatus): boolean {
  return status === 'succeeded' || status === 'failed' || status === 'cancelled' || status === 'expired';
}

/**
 * The request status implied by confirmed money against it. Used after every
 * confirmed transaction or refund; never from a browser redirect.
 */
export function statusFromAmounts(amountMinor: number, paidMinor: number, refundedMinor: number): PaymentStatus | null {
  const net = paidMinor - refundedMinor;
  if (refundedMinor > 0 && net <= 0) return 'refunded';
  if (net >= amountMinor) return 'paid';
  if (net > 0) return 'partially_paid';
  return null;
}

/** Guards against paying more than is due. Returns the amount that may still be paid. */
export function remainingDue(amountMinor: number, paidMinor: number, refundedMinor: number): number {
  return Math.max(0, amountMinor - (paidMinor - refundedMinor));
}
