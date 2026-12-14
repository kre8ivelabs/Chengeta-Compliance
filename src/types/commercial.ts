import type { Currency } from './compliance';
import type { OrganisationRole } from './auth';
import type { IntegrationStatus } from './integrations';
import type { Industry } from './settings';
import type { FleetSize, Organisation } from './organisation';

// ---------------- Plans and entitlements ----------------

/** Product modules a plan can include. Pages and API routes check these. */
export type ModuleKey =
  | 'compliance_register'
  | 'documents'
  | 'renewals'
  | 'compliance_operations'
  | 'workflows'
  | 'finance'
  | 'reports'
  | 'intelligence'
  | 'integrations'
  | 'api_access';

export type PlanCode = 'starter' | 'professional' | 'enterprise' | 'corporate';
export type BillingPeriod = 'monthly' | 'annual';

/**
 * A commercial plan. Prices are configured by CHENGETA staff in Platform
 * Administration and are null until set: no price is written in code.
 */
export interface PlanConfig {
  code: PlanCode;
  name: string;
  description: string;
  /** Minor units (cents). Null until CHENGETA sets the price. */
  priceMinor: number | null;
  currency: Currency | null;
  billingPeriod: BillingPeriod;
  /** Null means no limit. */
  maxVehicles: number | null;
  maxUsers: number | null;
  modules: ModuleKey[];
  trialDays: number;
  active: boolean;
  updatedAt: string;
  updatedBy: string;
}

export type PlanConfigInput = Pick<PlanConfig, 'priceMinor' | 'currency' | 'billingPeriod' | 'maxVehicles' | 'maxUsers' | 'modules' | 'trialDays' | 'active'>;

// ---------------- Subscriptions ----------------

export type SubscriptionStatus = 'trialing' | 'active' | 'past_due' | 'suspended' | 'cancelled';

export interface Subscription {
  organisationId: string;
  planCode: PlanCode;
  status: SubscriptionStatus;
  billingPeriod: BillingPeriod;
  trialEndsAt: string | null;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  /** Downgrades take effect at the end of the period. */
  scheduledChange: { planCode: PlanCode; effectiveAt: string; requestedBy: string } | null;
  cancelAtPeriodEnd: boolean;
}

export type SubscriptionEventType =
  | 'trial_started'
  | 'upgraded'
  | 'downgrade_scheduled'
  | 'downgrade_cancelled'
  | 'downgraded'
  | 'activated'
  | 'renewed'
  | 'cancellation_scheduled'
  | 'cancellation_withdrawn'
  | 'suspended'
  | 'reactivated';

export interface SubscriptionEvent {
  id: string;
  organisationId: string;
  at: string;
  actor: string;
  type: SubscriptionEventType;
  summary: string;
}

// ---------------- Billing ----------------

/**
 * Invoices are requests for payment to CHENGETA. Payment happens outside the
 * platform (bank transfer, or an authorised payment provider once connected).
 * CHENGETA never holds customer funds; there is no wallet or stored balance.
 */
export type InvoiceStatus = 'issued' | 'payment_reported' | 'paid' | 'overdue' | 'void';

export interface Invoice {
  id: string;
  number: string;
  organisationId: string;
  planCode: PlanCode;
  planName: string;
  periodStart: string;
  periodEnd: string;
  issuedAt: string;
  dueDate: string;
  amountMinor: number;
  currency: Currency;
  status: InvoiceStatus;
  /** Reference the customer quoted on their bank transfer. */
  paymentReference?: string;
  paymentReportedAt?: string;
  paymentReportedBy?: string;
  /** Set when CHENGETA finance confirms the money arrived. */
  paidAt?: string;
  confirmedBy?: string;
  receiptNumber?: string;
  voidReason?: string;
}

export interface Usage {
  vehicles: number;
  users: number;
}

export interface BillingOverview {
  subscription: Subscription;
  plan: PlanConfig;
  plans: PlanConfig[];
  usage: Usage;
  invoices: Invoice[];
  history: SubscriptionEvent[];
  /** Status of the payment-provider integration. Null when the module is not included. */
  paymentProvider: { name: string; status: IntegrationStatus };
  /** Bank details for manual payment, as configured by CHENGETA. Null until configured. */
  manualPaymentInstructions: string | null;
}

// ---------------- Registration and onboarding ----------------

export interface RegistrationInput {
  organisation: {
    legalName: string;
    tradingName: string;
    shortName: string;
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
}

export interface RegistrationResult {
  organisation: Organisation;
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
}

export interface FleetImportResult {
  kind: ImportKind;
  dryRun: boolean;
  rows: FleetImportRow[];
  created: number;
  counts: Record<ImportRowStatus, number>;
}

// ---------------- Support ----------------

export type TicketCategory = 'technical' | 'account_access' | 'billing' | 'data_import' | 'compliance_records' | 'integrations' | 'feature_request' | 'other';
export type TicketPriority = 'low' | 'normal' | 'high' | 'urgent';
export type TicketStatus = 'open' | 'in_progress' | 'awaiting_customer' | 'resolved' | 'closed';

export interface TicketAttachment {
  id: string;
  name: string;
  sizeBytes: number;
  mimeType: string;
}

export interface TicketComment {
  id: string;
  author: string;
  side: 'customer' | 'support';
  text: string;
  at: string;
  attachments: TicketAttachment[];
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
  comments: TicketComment[];
  history: TicketEvent[];
  resolution: string | null;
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

export type AccountStatus = 'active' | 'suspended';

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
