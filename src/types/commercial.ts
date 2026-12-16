import type { FeatureId } from '../domain/access';
import type { ModuleId } from '../domain/modules';
import type { Currency } from './compliance';
import type { OrganisationRole } from './auth';
import type { IntegrationStatus } from './integrations';
import type { PaymentChannel, ProviderMode } from './payments';
import type { Industry } from './settings';
import type { FleetSize, Organisation } from './organisation';

// ---------------- Plans and entitlements ----------------

/** Product modules (src/domain/modules.ts). Pages, API routes, plans and the audit trail use these ids. */
export type ModuleKey = ModuleId;

export type PlanCode = 'starter' | 'professional' | 'business' | 'enterprise';
export type BillingPeriod = 'monthly' | 'annual';

/**
 * A commercial plan. Every figure is configuration held by CHENGETA and edited
 * in Platform Administration; the defaults are initial proposals. Each change
 * creates a new version, and invoices keep the figures they were issued with.
 */
export interface PlanConfig {
  code: PlanCode;
  name: string;
  description: string;
  /** Currency the plan is priced in. */
  currency: Currency;
  /** Minor units (cents) per month. Null for custom-agreement plans or when not yet set. */
  monthlyPriceMinor: number | null;
  /**
   * Minor units per year. Null means "12 × monthly less the annual discount"
   * from the commercial settings.
   */
  annualPriceMinor: number | null;
  /** Vehicles included in the price. Null means no limit. */
  includedVehicles: number | null;
  /** Users included. Null means no limit. Users beyond this cannot be added. */
  includedUsers: number | null;
  /**
   * Monthly charge per vehicle above the included number, in minor units.
   * Null means extra vehicles are not available: the included number is a hard limit.
   */
  additionalVehicleMinor: number | null;
  /** Priced per customer under a signed agreement (Enterprise). */
  customAgreement: boolean;
  /** Modules the plan includes. */
  modules: ModuleKey[];
  /** Short statements of what the plan does not include, shown on the plan card. */
  restrictions: string[];
  /** One-off onboarding fee in minor units. Null when agreed per customer or not set. */
  onboardingFeeMinor: number | null;
  /** Tiered features the plan includes (src/domain/access.ts TIERED_FEATURES). */
  features: FeatureId[];
  /** What the plan offers, for the pricing page and billing. Each says whether it is available today. */
  highlights: PlanHighlight[];
  trialDays: number;
  active: boolean;
  /** Increases with every change. Invoices record the version they used. */
  version: number;
  updatedAt: string;
  updatedBy: string;
}

export interface PlanHighlight {
  text: string;
  /** 'in_development' items are sold as part of the plan but not built yet, and are labelled so. */
  availability: 'available' | 'in_development';
}

/**
 * The price an active subscription agreed to. A catalogue change never reprices
 * a subscription that holds a lock; staff release a lock only with notice and a reason.
 */
export interface PriceLock {
  monthlyPriceMinor: number | null;
  annualPriceMinor: number | null;
  additionalVehicleMinor: number | null;
  pricingVersion: number;
  lockedAt: string;
  reason: string;
}

export type PlanConfigInput = Pick<
  PlanConfig,
  'name' | 'description' | 'monthlyPriceMinor' | 'annualPriceMinor' | 'includedVehicles' | 'includedUsers' | 'additionalVehicleMinor' | 'modules' | 'restrictions' | 'trialDays' | 'active'
> &
  Partial<Pick<PlanConfig, 'onboardingFeeMinor' | 'features'>>;

/** A one-off or recurring CHENGETA service with a configured price (onboarding, training, integration work…). */
export type ServiceKind = 'onboarding' | 'training' | 'integration' | 'service';

export interface ServiceFee {
  code: string;
  kind: ServiceKind;
  name: string;
  /** Null until CHENGETA sets the price; such a fee cannot be invoiced. */
  amountMinor: number | null;
  currency: Currency;
  unit: 'once' | 'per_session' | 'per_day' | 'per_vehicle';
  active: boolean;
}

/** Platform-wide commercial settings. */
export interface CommercialSettings {
  /** Discount on annual subscriptions, in percent. Initially 10. */
  annualDiscountPercent: number;
  /** Days between invoice issue and due date. */
  paymentTermsDays: number;
  serviceFees: ServiceFee[];
  version: number;
  updatedAt: string;
  updatedBy: string;
}

/** A recorded change to a plan or commercial setting. Kept forever. */
export interface PricingChange {
  id: string;
  at: string;
  actor: string;
  subject: string;
  version: number;
  changes: { field: string; from: string; to: string }[];
  /** Why the change was made (recorded since Phase 7). */
  reason?: string;
}

/** Terms agreed with one customer (Enterprise, or a negotiated discount). */
export interface CustomTerms {
  agreementReference: string;
  monthlyPriceMinor: number | null;
  annualPriceMinor: number | null;
  includedVehicles: number | null;
  includedUsers: number | null;
  additionalVehicleMinor: number | null;
  /** Percentage discount on subscription charges. */
  discountPercent: number;
  agreedBy: string;
  agreedAt: string;
}

// ---------------- Subscriptions ----------------

export type SubscriptionStatus = 'trialing' | 'active' | 'past_due' | 'suspended' | 'cancelled' | 'expired';

export interface Subscription {
  organisationId: string;
  planCode: PlanCode;
  status: SubscriptionStatus;
  billingPeriod: BillingPeriod;
  trialEndsAt: string | null;
  /** When the free trial started (email confirmed). Null or absent when there was no trial. */
  trialStartedAt?: string | null;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  /** Downgrades take effect at the end of the period. */
  scheduledChange: { planCode: PlanCode; billingPeriod: BillingPeriod; effectiveAt: string; requestedBy: string } | null;
  cancelAtPeriodEnd: boolean;
  customTerms: CustomTerms | null;
  /** Agreed price that catalogue changes do not alter. */
  priceLock?: PriceLock | null;
}

export type SubscriptionEventType =
  | 'trial_started'
  | 'upgraded'
  | 'downgrade_scheduled'
  | 'downgrade_cancelled'
  | 'downgraded'
  | 'activated'
  | 'renewed'
  | 'period_changed'
  | 'cancellation_scheduled'
  | 'cancellation_withdrawn'
  | 'suspended'
  | 'reactivated'
  | 'terms_changed'
  | 'invoice_issued'
  | 'payment_confirmed'
  | 'past_due'
  | 'expired'
  | 'cancelled'
  | 'modules_changed'
  | 'trial_extended'
  | 'plan_changed';

export interface SubscriptionEvent {
  id: string;
  organisationId: string;
  at: string;
  actor: string;
  type: SubscriptionEventType;
  summary: string;
}

// ---------------- CHENGETA billing ----------------

/**
 * Invoices from CHENGETA TECHNOLOGIES for its own services. They are kept
 * apart from third-party compliance obligations, which are owed to
 * authorities, insurers and toll operators and never appear on these invoices.
 */
export type InvoiceKind = 'subscription' | 'renewal' | 'onboarding' | 'training' | 'integration' | 'service';
export type InvoiceStatus = 'draft' | 'issued' | 'partially_paid' | 'payment_reported' | 'paid' | 'overdue' | 'void';

export interface InvoiceLine {
  description: string;
  quantity: number;
  unitMinor: number;
  /** Negative for discounts. */
  amountMinor: number;
}

export interface Invoice {
  id: string;
  number: string;
  organisationId: string;
  kind: InvoiceKind;
  planCode: PlanCode | null;
  planName: string | null;
  /** Plan or settings version the prices came from. */
  pricingVersion: number | null;
  periodStart: string | null;
  periodEnd: string | null;
  issuedAt: string;
  dueDate: string;
  lines: InvoiceLine[];
  subtotalMinor: number;
  totalMinor: number;
  currency: Currency;
  /** Confirmed payments less refunds. */
  paidMinor: number;
  /** Credit notes applied. */
  creditedMinor: number;
  status: InvoiceStatus;
  /** Reference the customer quoted on a bank transfer, awaiting confirmation. */
  paymentReference?: string;
  paymentReportedAt?: string;
  paymentReportedBy?: string;
  paidAt?: string;
  voidReason?: string;
  /** Hosted payment link, when a payment provider is configured. */
  paymentRequestId?: string;
}

export interface CreditNote {
  id: string;
  number: string;
  organisationId: string;
  invoiceId: string;
  invoiceNumber: string;
  amountMinor: number;
  currency: Currency;
  reason: string;
  issuedAt: string;
  issuedBy: string;
}

export interface Receipt {
  id: string;
  number: string;
  organisationId: string;
  /** What was paid: a CHENGETA invoice or a compliance payment request. */
  subject: 'invoice' | 'payment_request';
  subjectId: string;
  subjectNumber: string;
  beneficiaryName: string;
  amountMinor: number;
  currency: Currency;
  channel: string;
  providerReference: string | null;
  paymentReference: string;
  issuedAt: string;
  confirmedBy: string;
  /** How the payment was confirmed. Receipts exist only for confirmed payments. */
  confirmation: 'provider_webhook' | 'provider_status_lookup' | 'manual_confirmation';
}

export interface Usage {
  vehicles: number;
  users: number;
}

/** Charges for a subscription period, worked out from configuration. */
export interface SubscriptionCharge {
  period: BillingPeriod;
  currency: Currency;
  lines: InvoiceLine[];
  totalMinor: number;
  /** False when the price is not set (custom agreement pending, or unconfigured). */
  priced: boolean;
}

export interface BillingOverview {
  subscription: Subscription;
  plan: PlanConfig;
  plans: PlanConfig[];
  settings: CommercialSettings;
  usage: Usage;
  /** What the next period would cost at today's usage and prices. */
  nextCharge: SubscriptionCharge;
  invoices: Invoice[];
  creditNotes: CreditNote[];
  receipts: Receipt[];
  history: SubscriptionEvent[];
  /** Outstanding CHENGETA balance per currency (issued, overdue and part-paid invoices). */
  outstanding: Partial<Record<Currency, number>>;
  /** Payment channels that can be used for CHENGETA invoices right now. */
  paymentOptions: { providerName: string; mode: ProviderMode; channels: PaymentChannel[] }[];
  /** Bank details for manual payment, as configured by CHENGETA. Null until configured. */
  manualPaymentInstructions: string | null;
  /**
   * Activation invoice awaiting confirmed payment. The subscription becomes
   * active only when CHENGETA confirms payment of this invoice, never because
   * the customer reported one.
   */
  pendingActivationInvoiceId?: string | null;
  /** Modules the organisation can use (plan plus any CHENGETA override). */
  modules?: ModuleKey[];
  /** Organisation account status set by CHENGETA. */
  accountStatus?: AccountStatus;
}

// ---------------- Registration and onboarding ----------------

export interface RegistrationInput {
  organisation: {
    legalName: string;
    tradingName: string;
    /** Optional: the server derives it from the legal name when left out. */
    shortName?: string;
    registrationNumber: string;
    taxNumber: string;
    industry: Industry;
    address: string;
    city: string;
    country: string;
    phone: string;
    email: string;
    fleetSize: FleetSize;
    departments: string[];
    branches: string[];
  };
  administrator: { firstName: string; lastName: string; email: string; jobTitle: string; password: string };
  planCode: PlanCode;
  /** The administrator accepted the terms of use and privacy notice. Required by the server. */
  acceptedTerms: true;
}

export interface RegistrationResult {
  organisation: Organisation;
  replayed?: boolean;
  /** The confirmation email is recorded; `link` is returned only by development servers without an email provider. */
  verification?: { emailSent: boolean; link: string | null };
  /** Registration never starts the trial: it starts when the administrator confirms their email. */
  activation?: { status: 'pending_verification' | 'pending_review' | 'active'; trialDays: number | null };
}

export interface Invitation {
  email: string;
  name: string;
  role: OrganisationRole;
  department?: string;
}

/** Onboarding steps after registration. Steps 1–6 happen before the account exists. */
export const ONBOARDING_STEPS = [
  'Organisation registration',
  'Organisation profile',
  'Contact information',
  'Industry',
  'Fleet configuration',
  'Administrator account',
  'User invitations',
  'Subscription',
  'Initial vehicle import',
  'Compliance configuration',
  'Completion checklist',
] as const;

export interface OnboardingState {
  /** Step numbers (1–11) completed or explicitly skipped. */
  completedSteps: number[];
  skippedSteps: number[];
  completedAt: string | null;
}

// ---------------- Imports ----------------

export type ImportKind = 'vehicles' | 'drivers';

export type ImportRowStatus = 'valid' | 'duplicate' | 'invalid';

export interface FleetImportRow {
  line: number;
  status: ImportRowStatus;
  /** What the row would create, for display. */
  label: string;
  messages: string[];
  /** The row's values after column mapping, for the failed-row report. */
  values?: Record<string, string>;
}

/** Template column → column name in the customer's file. Unmapped columns are read by their own name. */
export type ImportColumnMapping = Record<string, string>;

export interface FleetImportResult {
  kind: ImportKind;
  dryRun: boolean;
  rows: FleetImportRow[];
  created: number;
  counts: Record<ImportRowStatus, number>;
  /** Set when rows were imported: the import-history entry. */
  batchId?: string | null;
}

/** One committed import, kept in the import history. */
export interface ImportBatchSummary {
  id: string;
  kind: ImportKind;
  fileName: string;
  totalRows: number;
  created: number;
  duplicates: number;
  invalid: number;
  createdBy: string;
  createdAt: string;
}

// ---------------- Support ----------------

export type TicketCategory = 'technical' | 'account_access' | 'billing' | 'data_import' | 'compliance_records' | 'integrations' | 'feature_request' | 'other';
export type TicketPriority = 'low' | 'normal' | 'high' | 'urgent';
export type TicketStatus = 'open' | 'assigned' | 'in_progress' | 'waiting_for_customer' | 'escalated' | 'resolved' | 'closed';

/** Days after resolution during which the customer may reopen a ticket. */
export const TICKET_REOPEN_DAYS = 14;

export interface TicketAttachment {
  id: string;
  name: string;
  sizeBytes: number;
  mimeType: string;
  /** Set when the attachment is a document from the organisation's Document Centre. */
  documentId?: string;
}

export interface TicketComment {
  id: string;
  author: string;
  side: 'customer' | 'support';
  text: string;
  at: string;
  attachments: TicketAttachment[];
  /** Internal CHENGETA note. Never sent to the customer. */
  internal?: boolean;
}

export interface TicketEvent {
  id: string;
  at: string;
  actor: string;
  summary: string;
}

export interface SupportTicket {
  id: string;
  number: string;
  organisationId: string;
  organisationName: string;
  subject: string;
  category: TicketCategory;
  priority: TicketPriority;
  status: TicketStatus;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  /** CHENGETA support agent. */
  assignee: string | null;
  assigneeId?: string | null;
  comments: TicketComment[];
  history: TicketEvent[];
  resolution: string | null;
  firstResponseAt?: string | null;
  resolvedAt?: string | null;
  escalatedAt?: string | null;
  /** Whether the customer may reopen it now. */
  canReopen?: boolean;
}

export interface NewTicketInput {
  subject: string;
  category: TicketCategory;
  priority: TicketPriority;
  description: string;
  attachments: TicketAttachment[];
}

export interface KnowledgeArticle {
  id: string;
  title: string;
  category: string;
  summary: string;
  /** Paragraphs. Lines starting with "- " render as list items. */
  body: string[];
  updatedAt: string;
}

// ---------------- Platform administration ----------------

/** pending_activation: registered, email not confirmed. pending_review: waiting for CHENGETA trial review. */
export type AccountStatus = 'pending_activation' | 'pending_review' | 'active' | 'suspended';

export interface PlatformOrganisationRow {
  id: string;
  name: string;
  shortName: string;
  industry: string;
  city: string;
  createdAt: string;
  accountStatus: AccountStatus;
  planName: string;
  subscriptionStatus: SubscriptionStatus;
  trialEndsAt: string | null;
  vehicles: number;
  maxVehicles: number | null;
  users: number;
  maxUsers: number | null;
  lastActivityAt: string | null;
  /** Modules with any records, as an adoption measure. Counts only; no customer content. */
  modulesUsed: ModuleKey[];
  openTickets: number;
  integrationsConnected: number;
  integrationsTotal: number;
  outstandingInvoices: number;
  onboardingComplete: boolean;
}

export type SupportAccessScope = 'metadata' | 'metadata_and_documents';

export interface SupportAccessRequest {
  id: string;
  organisationId: string;
  organisationName: string;
  requestedBy: string;
  requestedByEmail: string;
  reason: string;
  at: string;
  status: 'pending' | 'granted' | 'declined';
  decidedBy?: string;
  decidedAt?: string;
}

export interface SupportGrant {
  id: string;
  organisationId: string;
  organisationName: string;
  platformUser: string;
  platformUserEmail: string;
  reason: string;
  scope: SupportAccessScope;
  grantedBy: string;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
}

export interface PlatformAuditEntry {
  id: string;
  at: string;
  actor: string;
  action: string;
  organisationId: string | null;
  summary: string;
}

export interface SystemHealthCheck {
  id: string;
  name: string;
  status: 'ok' | 'degraded' | 'not_configured' | 'demonstration';
  detail: string;
}

export interface PlatformOverview {
  organisations: PlatformOrganisationRow[];
  plans: PlanConfig[];
  health: SystemHealthCheck[];
  moduleAdoption: { module: ModuleKey; organisations: number }[];
  integrationStatus: { key: string; name: string; counts: Partial<Record<IntegrationStatus, number>> }[];
  supportActivity: { open: number; awaitingCustomer: number; resolvedLast30Days: number; urgent: number };
  invoices: Invoice[];
  manualPaymentInstructions: string | null;
}

/** A plan as the public website shows it. Prices are null until CHENGETA publishes them. */
export interface PublicPlan {
  code: string;
  name: string;
  description: string;
  currency: string | null;
  monthlyPriceMinor: number | null;
  annualPriceMinor: number | null;
  pricesPublished: boolean;
  includedVehicles: number | null;
  includedUsers: number | null;
  modules: ModuleKey[];
  customAgreement: boolean;
  trialDays: number;
  selfServiceTrial: boolean;
  /** Annual price per year: the configured annual price or 12 × monthly less the annual discount, applied once. */
  annualDiscountPercent?: number;
  additionalVehicleMinor?: number | null;
  onboardingFeeMinor?: number | null;
  features?: FeatureId[];
  highlights?: PlanHighlight[];
  /**
   * ZWG prices, only when an authorised administrator has approved them.
   * Null means no approved ZWG pricing exists and none is shown.
   */
  zwg?: { monthlyPriceMinor: number | null; annualPriceMinor: number | null; onboardingFeeMinor: number | null; additionalVehicleMinor: number | null; approvedAt: string; source: string } | null;
}

// ---------------- Website enquiries ----------------

export const ENQUIRY_TYPES = ['general', 'enterprise_sales', 'demonstration', 'integration', 'support'] as const;
export type EnquiryType = (typeof ENQUIRY_TYPES)[number];
export const ENQUIRY_TYPE_LABEL: Record<EnquiryType, string> = {
  general: 'General enquiry',
  enterprise_sales: 'Enterprise sales and quotation',
  demonstration: 'Product demonstration',
  integration: 'Integration enquiry',
  support: 'Support enquiry',
};
export type EnquiryStatus = 'new' | 'in_progress' | 'closed';

export interface EnquiryInput {
  type: EnquiryType;
  fullName: string;
  organisation: string;
  email: string;
  phone: string;
  message: string;
  planCode?: string | null;
  fleetSize?: string | null;
  /** Spam trap: a hidden field people leave empty. */
  website?: string;
}

export interface EnquiryReceipt {
  reference: string;
  /** 'recorded': an email to CHENGETA is recorded but not sent (no provider); 'not_configured': no notification address is set. */
  notification: 'not_configured' | 'recorded';
}

export interface EnquiryView {
  id: string;
  reference: string;
  type: EnquiryType;
  fullName: string;
  organisation: string;
  email: string;
  phone: string;
  message: string;
  planCode: string | null;
  fleetSize: string | null;
  status: EnquiryStatus;
  notification: string;
  handledBy: string | null;
  handledAt: string | null;
  notes: { at: string; by: string; text: string; status?: EnquiryStatus }[];
  createdAt: string;
}
