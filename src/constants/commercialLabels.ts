import type { BadgeTone } from '@/components/ui/Badge';
import type { AccountStatus, InvoiceKind, InvoiceStatus, SubscriptionStatus, TicketCategory, TicketPriority, TicketStatus } from '@/types/commercial';

export const SUBSCRIPTION_STATUS_LABEL: Record<SubscriptionStatus, string> = {
  trialing: 'Trial',
  active: 'Active',
  past_due: 'Payment overdue',
  suspended: 'Suspended',
  cancelled: 'Cancelled',
};
export const SUBSCRIPTION_STATUS_TONE: Record<SubscriptionStatus, BadgeTone> = {
  trialing: 'brand',
  active: 'success',
  past_due: 'warning',
  suspended: 'danger',
  cancelled: 'neutral',
};

export const INVOICE_STATUS_LABEL: Record<InvoiceStatus, string> = {
  draft: 'Draft',
  partially_paid: 'Part paid',
  issued: 'Awaiting payment',
  payment_reported: 'Payment reported — awaiting confirmation',
  paid: 'Paid',
  overdue: 'Overdue',
  void: 'Void',
};
export const INVOICE_STATUS_TONE: Record<InvoiceStatus, BadgeTone> = {
  draft: 'neutral',
  partially_paid: 'warning',
  issued: 'brand',
  payment_reported: 'warning',
  paid: 'success',
  overdue: 'danger',
  void: 'neutral',
};

export const INVOICE_KIND_LABEL: Record<InvoiceKind, string> = {
  subscription: 'Subscription',
  renewal: 'Subscription renewal',
  onboarding: 'Onboarding',
  training: 'Training',
  integration: 'Integration work',
  service: 'Additional service',
};

export const ACCOUNT_STATUS_LABEL: Record<AccountStatus, string> = { active: 'Active', suspended: 'Suspended' };

export const TICKET_CATEGORY_LABEL: Record<TicketCategory, string> = {
  technical: 'Technical problem',
  account_access: 'Account and sign-in',
  billing: 'Billing and subscription',
  data_import: 'Data import',
  compliance_records: 'Compliance records',
  integrations: 'Integrations',
  feature_request: 'Feature request',
  other: 'Other',
};

export const TICKET_PRIORITY_LABEL: Record<TicketPriority, string> = { low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' };
export const TICKET_PRIORITY_TONE: Record<TicketPriority, BadgeTone> = { low: 'neutral', normal: 'outline', high: 'warning', urgent: 'danger' };

export const TICKET_STATUS_LABEL: Record<TicketStatus, string> = {
  open: 'Open',
  in_progress: 'In progress',
  awaiting_customer: 'Awaiting your reply',
  resolved: 'Resolved',
  closed: 'Closed',
};
export const TICKET_STATUS_TONE: Record<TicketStatus, BadgeTone> = {
  open: 'brand',
  in_progress: 'brand',
  awaiting_customer: 'warning',
  resolved: 'success',
  closed: 'neutral',
};

/** Formats an amount in minor units with its currency. Never mixes currencies. */
export function formatMinor(amountMinor: number, currency: string): string {
  return `${currency} ${(amountMinor / 100).toLocaleString('en-ZW', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
