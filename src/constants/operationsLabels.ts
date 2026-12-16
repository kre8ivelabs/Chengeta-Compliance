import type { BadgeTone } from '@/components/ui/Badge';
import type { AlertKind, AlertPriority, AlertStatus, NotificationChannel } from '@/domain/alerts';
import type {
  ClaimStatus,
  ClaimType,
  InspectionResult,
  InspectionStatus,
  NotificationDeliveryStatus,
  ReconciliationStatus,
  TransactionCategory,
  TransactionSource,
} from '@/types/operations';
import type { IntegrationCategory, IntegrationStatus } from '@/types/integrations';

export const ALERT_KIND_LABEL: Record<AlertKind, string> = {
  renewal_due: 'Renewal due',
  missing_requirement: 'Missing requirement',
  missing_document: 'Missing document',
  pending_verification: 'Pending verification',
  rejected_document: 'Rejected document',
  failed_inspection: 'Failed inspection',
  outstanding_payment: 'Outstanding payment',
  unmatched_transaction: 'Unmatched transactions',
  outstanding_fine: 'Outstanding traffic fine',
};

export const ALERT_STATUS_LABEL: Record<AlertStatus, string> = { open: 'Open', acknowledged: 'Acknowledged', in_progress: 'In progress', resolved: 'Resolved' };
export const ALERT_STATUS_TONE: Record<AlertStatus, BadgeTone> = { open: 'danger', acknowledged: 'warning', in_progress: 'brand', resolved: 'success' };
export const ALERT_PRIORITY_LABEL: Record<AlertPriority, string> = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low' };
export const ALERT_PRIORITY_TONE: Record<AlertPriority, BadgeTone> = { critical: 'danger', high: 'warning', medium: 'brand', low: 'neutral' };

export const CHANNEL_LABEL: Record<NotificationChannel, string> = { in_app: 'In-app', email: 'Email', sms: 'SMS', whatsapp: 'WhatsApp' };

export const DELIVERY_LABEL: Record<NotificationDeliveryStatus, string> = {
  delivered: 'Shown in app',
  not_sent_provider_not_configured: 'Not sent: no provider',
  queued: 'Queued',
  failed: 'Failed',
  disabled: 'Channel off',
};
export const DELIVERY_TONE: Record<NotificationDeliveryStatus, BadgeTone> = {
  delivered: 'success',
  not_sent_provider_not_configured: 'outline',
  queued: 'brand',
  failed: 'danger',
  disabled: 'neutral',
};

export const CLAIM_STATUS_LABEL: Record<ClaimStatus, string> = {
  reported: 'Reported',
  submitted: 'Submitted to insurer',
  under_assessment: 'Under assessment',
  approved: 'Approved',
  rejected: 'Rejected by insurer',
  settled: 'Settled',
  closed: 'Closed',
  withdrawn: 'Withdrawn',
};
export const CLAIM_STATUS_TONE: Record<ClaimStatus, BadgeTone> = {
  reported: 'neutral',
  submitted: 'brand',
  under_assessment: 'warning',
  approved: 'success',
  rejected: 'danger',
  settled: 'success',
  closed: 'outline',
  withdrawn: 'outline',
};
export const CLAIM_TYPE_LABEL: Record<ClaimType, string> = {
  accident: 'Accident damage',
  theft: 'Theft',
  fire: 'Fire',
  windscreen: 'Windscreen',
  third_party: 'Third-party liability',
  goods_in_transit: 'Goods in transit',
  other: 'Other',
};

export const RECONCILIATION_LABEL: Record<ReconciliationStatus, string> = { matched: 'Matched', unmatched: 'Unmatched', disputed: 'Disputed', excluded: 'Excluded' };
export const RECONCILIATION_TONE: Record<ReconciliationStatus, BadgeTone> = { matched: 'success', unmatched: 'warning', disputed: 'danger', excluded: 'outline' };
export const TRANSACTION_CATEGORY_LABEL: Record<TransactionCategory, string> = { toll: 'Toll fee', card_top_up: 'Card top-up', card_fee: 'Card fee', road_access_fee: 'Road access fee', other: 'Other' };
export const TRANSACTION_SOURCE_LABEL: Record<TransactionSource, string> = { manual: 'Manual entry', import: 'Imported file', demonstration: 'Demonstration data' };

export const INSPECTION_STATUS_LABEL: Record<InspectionStatus, string> = { scheduled: 'Scheduled', completed: 'Completed', cancelled: 'Cancelled', missed: 'Missed' };
export const INSPECTION_RESULT_LABEL: Record<InspectionResult, string> = { pass: 'Passed', fail: 'Failed', conditional: 'Conditional pass' };
export const INSPECTION_RESULT_TONE: Record<InspectionResult, BadgeTone> = { pass: 'success', fail: 'danger', conditional: 'warning' };

export const INTEGRATION_STATUS_LABEL: Record<IntegrationStatus, string> = {
  not_configured: 'Not configured',
  demonstration: 'Demonstration mode',
  pending_authorisation: 'Pending authorisation',
  connected: 'Connected',
  sync_error: 'Synchronisation error',
  disabled: 'Disabled',
};
export const INTEGRATION_STATUS_TONE: Record<IntegrationStatus, BadgeTone> = {
  not_configured: 'outline',
  demonstration: 'warning',
  pending_authorisation: 'brand',
  connected: 'success',
  sync_error: 'danger',
  disabled: 'neutral',
};
export const INTEGRATION_CATEGORY_LABEL: Record<IntegrationCategory, string> = {
  government_records: 'Government records',
  tolls_payments: 'Tolls and fleet payments',
  insurance: 'Insurers and brokers',
  payments: 'Payment providers',
  messaging: 'Messaging',
};
