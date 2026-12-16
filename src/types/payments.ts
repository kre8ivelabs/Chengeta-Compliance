/**
 * Compliance-to-payment model.
 *
 * CHENGETA records what an organisation owes to authorities, insurers and toll
 * operators, builds quotations from those records and routes payments only
 * through channels that have a real settlement arrangement. It never invents
 * fee amounts, never marks a payment paid without provider or finance
 * confirmation, and never holds customer funds.
 *
 * Amounts are integers in minor units (cents). USD and ZWG are never added together.
 */
import type { Currency } from './compliance';

// ---------------- Providers and channels ----------------

export type PaymentChannel = 'ecocash' | 'onemoney' | 'innbucks' | 'visa' | 'mastercard' | 'zimswitch' | 'bank_transfer' | 'other_local';

/**
 * How a provider connection is running.
 * - not_configured: no agreement or credentials; cannot be used.
 * - demonstration: CHENGETA's built-in simulator; no money moves.
 * - sandbox: the provider's test environment with test credentials; no money moves.
 * - live: real payments. Allowed only once the agreement, certification and a live test are recorded.
 */
export type ProviderMode = 'not_configured' | 'demonstration' | 'sandbox' | 'live';

/** A capability is confirmed only once checked against the provider's documentation or agreement. */
export type Capability = 'supported' | 'not_supported' | 'unconfirmed';

export interface ProviderCapabilities {
  hostedCheckout: Capability;
  apiCheckout: Capability;
  statusLookup: Capability;
  webhooks: Capability;
  refunds: Capability;
  payouts: Capability;
  splitSettlement: Capability;
}

export interface PaymentProvider {
  id: string;
  name: string;
  /** Short note from the provider evaluation. */
  summary: string;
  mode: ProviderMode;
  /** Channels the provider says it offers; to be confirmed against the agreement. */
  channels: PaymentChannel[];
  capabilities: ProviderCapabilities;
  currencies: Currency[];
  /** Whether merchant credentials are stored on the server. Values never leave the server. */
  credentialsConfigured: boolean;
  agreementSignedAt: string | null;
  certificationCompletedAt: string | null;
  liveTestPassedAt: string | null;
  /** Percentage and fixed fee charged by the provider, as recorded from the agreement. Null until known. */
  feePercent: number | null;
  feeFixedMinor: number | null;
  updatedAt: string;
  updatedBy: string;
}

// ---------------- Beneficiaries ----------------

export type BeneficiaryType = 'chengeta' | 'authority' | 'insurer' | 'toll_operator' | 'service_provider';

/**
 * How money reaches a beneficiary.
 * - chengeta_collection: CHENGETA's own merchant account (CHENGETA invoices only).
 * - provider_split: a provider settles directly to the beneficiary under a recorded arrangement.
 * - beneficiary_channel: the customer pays the beneficiary through the beneficiary's own channel; CHENGETA records it.
 * - manual_transfer: the customer pays by bank transfer to the beneficiary; finance confirms it.
 */
export type SettlementMethod = 'chengeta_collection' | 'provider_split' | 'beneficiary_channel' | 'manual_transfer';

export interface Beneficiary {
  id: string;
  name: string;
  type: BeneficiaryType;
  settlement: SettlementMethod;
  /** Provider that settles to this beneficiary (provider_split only). */
  providerId: string | null;
  /** Reference of the signed settlement arrangement. Required for provider_split. */
  arrangementReference: string | null;
  /** Instructions shown to customers paying directly (account, payment portal, reference format). */
  instructions: string;
  currencies: Currency[];
  active: boolean;
  /** Demonstration beneficiaries exist only in demonstration mode and are labelled as such. */
  demonstration: boolean;
}

// ---------------- Obligations and arrears ----------------

export type FeeCategory =
  | 'vehicle_licence'
  | 'zinara_other'
  | 'road_user_charge'
  | 'insurance_premium'
  | 'inspection_fee'
  | 'toll'
  | 'permit_fee'
  | 'other';

/**
 * Where an amount came from.
 * - provider_api: returned by an authorised provider integration.
 * - imported_statement: imported from a statement issued by the beneficiary.
 * - manual_entry: typed in by a user from a document they hold.
 * - chengeta_estimate: worked out from the organisation's own fee schedule. Never official.
 */
export type AmountSource = 'provider_api' | 'imported_statement' | 'manual_entry' | 'chengeta_estimate';
export type AmountVerification = 'verified' | 'unverified' | 'disputed';

export type ObligationStatus = 'outstanding' | 'part_paid' | 'settled' | 'cancelled';

export interface Obligation {
  id: string;
  organisationId: string;
  vehicleId: string | null;
  vehicleLabel: string | null;
  beneficiaryId: string;
  category: FeeCategory;
  description: string;
  /** Beneficiary's own reference (account, policy, statement line). */
  reference: string;
  amountMinor: number;
  /** Penalties confirmed by the beneficiary. Never estimated. */
  penaltiesMinor: number;
  currency: Currency;
  dueDate: string;
  source: AmountSource;
  /** Statement name, integration, or person who entered it. */
  sourceDetail: string;
  verification: AmountVerification;
  verifiedBy: string | null;
  verifiedAt: string | null;
  paidMinor: number;
  status: ObligationStatus;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
}

/** An organisation's own record of a fee, used only to produce clearly labelled estimates. */
export interface FeeScheduleEntry {
  id: string;
  organisationId: string;
  category: FeeCategory;
  /** Null applies to every vehicle category. */
  vehicleType: string | null;
  beneficiaryId: string;
  description: string;
  amountMinor: number;
  currency: Currency;
  /** Where the figure came from (e.g. "ZINARA fee notice dated …"). Required. */
  sourceNote: string;
  enteredBy: string;
  enteredAt: string;
}

// ---------------- Quotations ----------------

export type QuotationScope = 'vehicle' | 'fleet' | 'category' | 'full_settlement' | 'custom';
export type QuotationStatus = 'draft' | 'issued' | 'approved' | 'rejected' | 'expired' | 'superseded' | 'converted';

/**
 * official: a verified amount from the beneficiary (provider API or verified statement or document).
 * estimate: unverified, or calculated by CHENGETA from the fee schedule. Cannot be paid until verified.
 */
export type QuotationBasis = 'official' | 'estimate';

export interface QuotationLine {
  id: string;
  obligationId: string | null;
  feeScheduleId: string | null;
  vehicleId: string | null;
  vehicleLabel: string | null;
  category: FeeCategory;
  beneficiaryId: string;
  beneficiaryName: string;
  description: string;
  reference: string;
  amountMinor: number;
  penaltiesMinor: number;
  currency: Currency;
  basis: QuotationBasis;
  source: AmountSource;
  verification: AmountVerification;
  /** Amount the customer chose to pay now; equals the full amount unless partial settlement is used. */
  payMinor: number;
}

export interface Quotation {
  id: string;
  number: string;
  organisationId: string;
  title: string;
  scope: QuotationScope;
  status: QuotationStatus;
  lines: QuotationLine[];
  /** Totals per currency; never combined. */
  totals: Partial<Record<Currency, { officialMinor: number; estimateMinor: number; payMinor: number }>>;
  allowPartial: boolean;
  revision: number;
  /** The quotation this one revises. */
  revisionOf: string | null;
  supersededBy: string | null;
  expiresAt: string;
  createdAt: string;
  createdBy: string;
  issuedAt: string | null;
  decidedAt: string | null;
  decidedBy: string | null;
  rejectionReason: string | null;
  paymentRequestIds: string[];
  notes: string;
}

// ---------------- Payment requests and transactions ----------------

export type PaymentStatus =
  | 'draft'
  | 'quoted'
  | 'approved'
  | 'pending_payment'
  | 'processing'
  | 'paid'
  | 'partially_paid'
  | 'failed'
  | 'cancelled'
  | 'refund_pending'
  | 'refunded'
  | 'disputed'
  | 'reconciled';

export interface PaymentAllocation {
  obligationId: string | null;
  invoiceId: string | null;
  description: string;
  amountMinor: number;
}

export interface ApprovalRecord {
  by: string;
  byEmail: string;
  role: string;
  at: string;
  decision: 'approved' | 'rejected';
  note: string;
}

export interface PaymentRequest {
  id: string;
  /** Unique, quoted on every provider transaction and bank transfer. */
  reference: string;
  organisationId: string;
  /** CHENGETA invoices and third-party obligations are never mixed in one request. */
  kind: 'chengeta_invoice' | 'compliance';
  sourceType: 'invoice' | 'quotation' | 'obligation';
  sourceId: string;
  sourceNumber: string;
  beneficiaryId: string;
  beneficiaryName: string;
  settlement: SettlementMethod;
  allocations: PaymentAllocation[];
  amountMinor: number;
  currency: Currency;
  paidMinor: number;
  refundedMinor: number;
  status: PaymentStatus;
  /** Approvals needed under the organisation's policy when the request was raised. */
  approvalsRequired: number;
  approvals: ApprovalRecord[];
  requestedBy: string;
  requestedByEmail: string;
  createdAt: string;
  updatedAt: string;
  /** Status changes, newest first. */
  history: { at: string; actor: string; from: PaymentStatus | null; to: PaymentStatus; note: string }[];
}

export type TransactionStatus = 'initiated' | 'processing' | 'succeeded' | 'failed' | 'cancelled' | 'expired';

export interface PaymentTransaction {
  id: string;
  organisationId: string;
  paymentRequestId: string;
  paymentReference: string;
  providerId: string;
  providerName: string;
  mode: ProviderMode;
  channel: PaymentChannel;
  /** Idempotency key supplied when the transaction was started. */
  idempotencyKey: string;
  providerReference: string | null;
  checkoutUrl: string | null;
  amountMinor: number;
  currency: Currency;
  providerFeeMinor: number | null;
  status: TransactionStatus;
  /** How the final status was learned. Never from a browser redirect. */
  confirmation: 'provider_webhook' | 'provider_status_lookup' | 'manual_confirmation' | null;
  failureReason: string | null;
  createdAt: string;
  updatedAt: string;
  confirmedAt: string | null;
  /** Set once the transaction has been matched to a provider settlement statement. */
  reconciledAt: string | null;
  settlementBatchId: string | null;
}

export interface WebhookEvent {
  id: string;
  providerId: string;
  /** Provider's event id; processing the same id twice has no effect. */
  eventId: string;
  receivedAt: string;
  signatureValid: boolean;
  outcome: 'applied' | 'duplicate' | 'rejected' | 'ignored';
  detail: string;
  transactionId: string | null;
}

export type RefundStatus = 'requested' | 'approved' | 'rejected' | 'processing' | 'completed' | 'failed';

export interface RefundRecord {
  id: string;
  organisationId: string;
  paymentRequestId: string | null;
  invoiceId: string | null;
  transactionId: string | null;
  amountMinor: number;
  currency: Currency;
  reason: string;
  status: RefundStatus;
  requestedBy: string;
  requestedAt: string;
  approvedBy: string | null;
  approvedAt: string | null;
  /** How the money is returned: through the provider (only if it supports refunds) or by the beneficiary. */
  route: 'provider' | 'beneficiary' | 'manual';
  completedAt: string | null;
  note: string;
}

export interface SettlementBatch {
  id: string;
  providerId: string;
  providerName: string;
  beneficiaryId: string;
  beneficiaryName: string;
  currency: Currency;
  periodStart: string;
  periodEnd: string;
  grossMinor: number;
  feesMinor: number;
  netMinor: number;
  transactionIds: string[];
  statementReference: string;
  status: 'expected' | 'confirmed' | 'discrepancy';
  recordedAt: string;
  recordedBy: string;
  note: string;
}

// ---------------- Approval policy ----------------

export interface ApprovalPolicy {
  /** Two different people for amounts above the threshold. */
  makerChecker: boolean;
  /** Amounts above this need an approver other than the requester. Per currency, minor units. */
  thresholds: Record<Currency, number>;
  /** Amounts above this need two approvers. Per currency. Null disables the second level. */
  secondApprovalThresholds: Record<Currency, number | null>;
  approverRoles: string[];
  refundApproverRoles: string[];
  updatedAt: string;
  updatedBy: string;
}

// ---------------- Ledgers ----------------

/**
 * A. revenue: CHENGETA subscription and service revenue.
 * B. obligations: external compliance obligations and payments against them.
 * C. gateway_fees: payment provider charges.
 * D. refunds_adjustments: refunds, credit notes and corrections.
 * E. settlements: amounts settled to beneficiaries.
 */
export type LedgerKey = 'revenue' | 'obligations' | 'gateway_fees' | 'refunds_adjustments' | 'settlements';

export interface LedgerEntry {
  id: string;
  ledger: LedgerKey;
  /** Null for platform-level entries. */
  organisationId: string | null;
  at: string;
  /** e.g. invoice_issued, payment_confirmed, credit_note, refund, fee, settlement, correction. */
  type: string;
  reference: string;
  description: string;
  debitMinor: number;
  creditMinor: number;
  currency: Currency;
  relatedId: string | null;
  /** A correction points to the entry it reverses. Entries are never edited or deleted. */
  correctsEntryId: string | null;
  createdBy: string;
}
