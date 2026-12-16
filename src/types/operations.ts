/**
 * Phase 4 operational records. These sit beside compliance records, never in
 * place of them: insurance policies, licences, certificates and permits remain
 * ComplianceRecords. The types here hold what a record alone cannot: claims,
 * toll transactions, inspection bookings, alerts and notification attempts.
 * Relative imports only, so the backend can share these types.
 */
import type { ComplianceCategory } from './compliance';
import type { Money } from '../domain/money';
import type { Alert, AlertKind, AlertPriority, AlertStatus, NotificationChannel } from '../domain/alerts';

export type { Alert, AlertKind, AlertPriority, AlertStatus, NotificationChannel };

export type { Money };

// ---------------- Insurance ----------------

export interface Insurer {
  id: string;
  organisationId: string;
  name: string;
  contactName: string;
  phone: string;
  email: string;
  claimsPhone: string;
  notes?: string;
  active: boolean;
}

export interface Broker {
  id: string;
  organisationId: string;
  name: string;
  contactName: string;
  phone: string;
  email: string;
  active: boolean;
}

export type ClaimStatus = 'reported' | 'submitted' | 'under_assessment' | 'approved' | 'rejected' | 'settled' | 'closed' | 'withdrawn';
export type ClaimType = 'accident' | 'theft' | 'fire' | 'windscreen' | 'third_party' | 'goods_in_transit' | 'other';

export interface StatusHistoryEntry<S extends string> {
  at: string;
  actor: string;
  from: S | null;
  to: S;
  note?: string;
}

export interface InsuranceClaim {
  id: string;
  organisationId: string;
  vehicleId: string;
  driverId: string | null;
  /** The insurance compliance record (policy) the claim is made under. */
  policyRecordId: string;
  claimNumber: string;
  /** Reference issued by the insurer, once known. */
  insurerReference?: string;
  type: ClaimType;
  incidentDate: string;
  reportedDate: string;
  location: string;
  description: string;
  amountClaimed: Money;
  amountSettled?: Money;
  excess?: Money;
  status: ClaimStatus;
  history: StatusHistoryEntry<ClaimStatus>[];
  documentIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ClaimView extends InsuranceClaim {
  vehicleLabel: string;
  insurer: string;
  policyNumber: string;
}

export interface ClaimInput {
  vehicleId: string;
  driverId: string | null;
  policyRecordId: string;
  type: ClaimType;
  incidentDate: string;
  location: string;
  description: string;
  amountClaimed: Money;
  excess?: Money;
  insurerReference?: string;
}

// ---------------- Tolls and ICEcash ----------------

/**
 * A toll or fuel-card account the organisation holds with a provider. CHENGETA
 * never stores or displays a live balance: balances come only from the
 * provider and only when an integration is connected.
 */
export interface TollAccount {
  id: string;
  organisationId: string;
  provider: 'ICEcash' | 'ZINARA' | 'Other';
  accountReference: string;
  label: string;
  /** Integration status for this account; 'not_connected' means manual or imported data only. */
  connection: 'not_connected' | 'demonstration' | 'connected';
  createdAt: string;
}

export type TransactionCategory = 'toll' | 'card_top_up' | 'card_fee' | 'road_access_fee' | 'other';
export type ReconciliationStatus = 'matched' | 'unmatched' | 'disputed' | 'excluded';
export type TransactionSource = 'manual' | 'import' | 'demonstration';

export interface TollTransaction {
  id: string;
  organisationId: string;
  accountId: string;
  /** Provider's transaction reference. Unique per account; used to reject duplicates on import. */
  reference: string;
  date: string;
  /** Toll plaza or merchant. */
  location: string;
  /** As the provider reported it; used for matching. */
  registration: string | null;
  cardNumber: string | null;
  vehicleId: string | null;
  category: TransactionCategory;
  amount: Money;
  source: TransactionSource;
  importBatchId?: string;
  receiptDocumentId?: string;
  reconciliation: ReconciliationStatus;
  reconciliationNote?: string;
  reconciledBy?: string;
  reconciledAt?: string;
  createdAt: string;
}

export interface TollTransactionView extends TollTransaction {
  vehicleLabel: string | null;
  accountLabel: string;
}

export interface TollTransactionInput {
  accountId: string;
  reference: string;
  date: string;
  location: string;
  registration: string | null;
  cardNumber: string | null;
  category: TransactionCategory;
  amount: Money;
}

export interface ImportRowResult {
  row: number;
  status: 'imported' | 'duplicate' | 'invalid';
  messages: string[];
  reference?: string;
}

export interface ImportResult {
  batchId: string | null;
  dryRun: boolean;
  rows: ImportRowResult[];
  imported: number;
  duplicates: number;
  invalid: number;
}

// ---------------- VID inspections ----------------

export type InspectionStatus = 'scheduled' | 'completed' | 'cancelled' | 'missed';
export type InspectionResult = 'pass' | 'fail' | 'conditional';

export interface CorrectiveAction {
  id: string;
  description: string;
  assignee: string | null;
  dueDate: string;
  status: 'open' | 'completed';
  completedAt?: string;
  completedBy?: string;
  note?: string;
}

/**
 * A booking with the Vehicle Inspection Department and its outcome as reported
 * by the organisation. CHENGETA does not conduct, approve or certify inspections.
 */
export interface Inspection {
  id: string;
  organisationId: string;
  vehicleId: string;
  scheduledDate: string;
  station: string;
  bookingReference: string;
  status: InspectionStatus;
  result?: InspectionResult;
  completedDate?: string;
  /** Certificate number as printed on the VID certificate, when passed. */
  certificateReference?: string;
  /** Roadworthiness compliance record created from a pass. */
  certificateRecordId?: string;
  examiner?: string;
  defects: CorrectiveAction[];
  /** Set when this booking is a re-inspection after a failure. */
  reinspectionOfId?: string;
  notes?: string;
  history: StatusHistoryEntry<InspectionStatus | InspectionResult>[];
  createdAt: string;
  updatedAt: string;
}

export interface InspectionView extends Inspection {
  vehicleLabel: string;
  /** Days from today to the scheduled date. */
  daysUntil: number;
  openActions: number;
}

export interface InspectionBookingInput {
  vehicleId: string;
  scheduledDate: string;
  station: string;
  bookingReference: string;
  reinspectionOfId?: string;
  notes?: string;
}

export interface InspectionOutcomeInput {
  result: InspectionResult;
  completedDate: string;
  examiner?: string;
  certificateReference?: string;
  /** Certificate expiry, required for a pass so the roadworthiness record can be captured. */
  certificateExpiryDate?: string;
  defects: { description: string; dueDate: string; assignee: string | null }[];
  notes?: string;
}

// ---------------- Alerts and notifications ----------------

export interface AlertView extends Alert {
  subjectLabel: string | null;
  assigneeName: string | null;
  link: string | null;
}

export interface AlertFilters {
  status?: AlertStatus | 'active';
  kind?: AlertKind;
  priority?: AlertPriority;
  category?: ComplianceCategory;
  assigneeId?: string | 'unassigned';
}

export type NotificationDeliveryStatus = 'delivered' | 'not_sent_provider_not_configured' | 'queued' | 'failed' | 'disabled';

/**
 * One delivery attempt per channel. When no provider is configured for a
 * channel the attempt is logged as not sent; it is never shown as delivered.
 */
export interface NotificationLogEntry {
  id: string;
  organisationId: string;
  alertId: string;
  alertTitle: string;
  channel: NotificationChannel;
  recipient: string;
  status: NotificationDeliveryStatus;
  reason: string;
  at: string;
}

export interface AlertSummary {
  active: number;
  unassigned: number;
  critical: number;
  escalated: number;
  byStage: { stage: string; label: string; count: number }[];
  byKind: Partial<Record<AlertKind, number>>;
  lastReconciledAt: string;
}
