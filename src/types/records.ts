import type { ComplianceCategory, ComplianceStatus, Currency, VerificationStatus } from './compliance';

export type InspectionOutcome = 'pass' | 'fail' | 'conditional';
export type PaymentStatus = 'paid' | 'outstanding' | 'part_paid';

/** Category-specific fields. All optional; which apply depends on the category. */
export interface RecordDetails {
  insurer?: string;
  broker?: string;
  policyNumber?: string;
  coverType?: string;
  premium?: number;
  paymentStatus?: PaymentStatus;
  inspectionOutcome?: InspectionOutcome;
  testingStation?: string;
  permitType?: string;
  /** Organisation permit category id (settings.permitCategories). */
  permitCategoryId?: string;
  amount?: number;
  paymentReference?: string;
  /** Currency of premium and amount. Amounts in different currencies are never added together. */
  currency?: Currency;
}

/**
 * One compliance obligation for a vehicle or driver over one validity period.
 * Renewing creates a new record and marks the previous one as superseded,
 * so history is never overwritten.
 */
export interface ComplianceRecord {
  id: string;
  organisationId: string;
  vehicleId: string | null;
  driverId: string | null;
  category: ComplianceCategory;
  reference: string;
  issuer: string;
  issueDate: string;
  expiryDate: string;
  verification: VerificationStatus;
  /** Set when verification is 'rejected'. */
  rejectionReason?: string;
  verifiedBy?: string;
  verifiedAt?: string;
  officer: string;
  details: RecordDetails;
  current: boolean;
  supersededById?: string;
  createdAt: string;
  updatedAt: string;
}

/** Record as returned by the API, with derived status fields. */
export interface ComplianceRecordView extends ComplianceRecord {
  status: ComplianceStatus;
  daysRemaining: number;
  documentCount: number;
}

export type RecordUpdateMode = 'renewal' | 'correction';

/** First record for a requirement that has nothing on file yet. */
export interface RecordCreateInput extends Omit<RecordUpdateInput, 'mode'> {
  category: ComplianceRecord['category'];
  vehicleId: string | null;
  driverId: string | null;
}

export interface RecordUpdateInput {
  mode: RecordUpdateMode;
  reference: string;
  issuer: string;
  issueDate: string;
  expiryDate: string;
  verified: boolean;
  details: RecordDetails;
  /** Ids of documents uploaded in the same workflow, to link to the record. */
  documentIds: string[];
}

export type DocumentCategory =
  | 'licence_disc'
  | 'insurance_cover_note'
  | 'insurance_policy'
  | 'inspection_certificate'
  | 'permit'
  | 'payment_receipt'
  | 'driver_licence'
  | 'driver_certificate'
  | 'vehicle_record'
  | 'other';

/** Metadata only. File content lives in private storage behind the API. */
export interface DocumentMeta {
  id: string;
  organisationId: string;
  name: string;
  category: DocumentCategory;
  mimeType: string;
  sizeBytes: number;
  uploadedAt: string;
  uploadedBy: string;
  vehicleId: string | null;
  driverId: string | null;
  recordId: string | null;
  expiryDate: string | null;
  version: number;
  /** Review is separate from upload: a new document is always 'pending'. */
  reviewStatus: VerificationStatus;
  reviewedBy?: string;
  reviewedAt?: string;
  rejectionReason?: string;
  /** Result of the malware scan hook. 'not_configured' when no scanner is connected. */
  scanStatus: 'clean' | 'pending' | 'not_configured' | 'infected';
  /** Soft deletion under the retention policy. Deleted documents are hidden but kept for audit. */
  deletedAt?: string;
}

export interface DocumentUploadInput {
  file: File;
  category: DocumentCategory;
  vehicleId?: string | null;
  driverId?: string | null;
  recordId?: string | null;
  expiryDate?: string | null;
}

export type AuditAction =
  | 'created'
  | 'updated'
  | 'renewed'
  | 'verified'
  | 'document_uploaded'
  | 'assigned'
  | 'unassigned'
  | 'status_changed'
  | 'rejected'
  | 'document_downloaded'
  | 'document_deleted'
  | 'exported'
  | 'acknowledged'
  | 'resolved'
  | 'escalated'
  | 'commented'
  | 'imported'
  | 'settings_changed'
  | 'user_invited'
  | 'invitation_accepted'
  | 'invitation_revoked'
  | 'organisation_registered'
  | 'closed'
  | 'reopened'
  | 'compliance_check_run'
  | 'role_changed'
  | 'user_deactivated'
  | 'integration_synced'
  | 'integration_updated'
  | 'subscription_changed'
  | 'payment_recorded'
  | 'payment_not_matched'
  | 'support_access_requested'
  | 'support_access_granted'
  | 'support_access_revoked'
  | 'support_access_used'
  | 'approved'
  | 'payment_initiated'
  | 'payment_confirmed'
  | 'refund_requested'
  | 'cancelled'
  | 'receipt_recorded'
  | 'disputed';

export type AuditEntity =
  | 'vehicle'
  | 'driver'
  | 'record'
  | 'document'
  | 'alert'
  | 'claim'
  | 'transaction'
  | 'toll_account'
  | 'inspection'
  | 'settings'
  | 'user'
  | 'integration'
  | 'subscription'
  | 'invoice'
  | 'ticket'
  | 'report'
  | 'workflow'
  | 'exchange_rate'
  | 'organisation'
  | 'obligation'
  | 'quotation'
  | 'payment'
  | 'refund'
  | 'fine';

export interface AuditEvent {
  id: string;
  organisationId: string;
  entity: AuditEntity;
  entityId: string;
  vehicleId: string | null;
  driverId: string | null;
  action: AuditAction;
  summary: string;
  actor: string;
  actorRole: string;
  at: string;
  changes?: { field: string; from: string; to: string }[];
  /** Display labels resolved by the server for the related vehicle and driver. */
  vehicleLabel?: string;
  driverLabel?: string;
}
