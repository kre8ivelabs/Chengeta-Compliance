import type { ComplianceCategory, ComplianceStatus } from './compliance';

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
  amount?: number;
  paymentReference?: string;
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
  verified: boolean;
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
  | 'status_changed';

export interface AuditEvent {
  id: string;
  organisationId: string;
  entity: 'vehicle' | 'driver' | 'record' | 'document';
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
