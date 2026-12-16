import type { Currency } from './compliance';
import type { FineAttemptStatus, FineDisputeStatus, FineNoticeLike, FineSource } from '../domain/fines';
import type { AttributionConfidence, AttributionMethod, AttributionStatus } from '../domain/fineAttribution';
import type { FineSummary } from '../domain/fines';

export interface FineAttributionCandidateView {
  assignmentId: string;
  driverId: string;
  driverName: string | null;
  startsAt: string;
  endsAt: string | null;
}

/** How the driver of a notice was worked out. */
export interface FineAttributionView {
  status: AttributionStatus;
  method: AttributionMethod;
  confidence: AttributionConfidence;
  reason: string;
  suggestedDriverId: string | null;
  suggestedDriverName: string | null;
  assignmentId: string | null;
  candidates: FineAttributionCandidateView[];
  attributedAt: string | null;
  attributedBy: string | null;
}

export interface FineAttributionEventView {
  id: string;
  noticeId: string;
  noticeReference?: string;
  kind: string;
  fromStatus: AttributionStatus | null;
  toStatus: AttributionStatus;
  fromDriverId: string | null;
  fromDriverName: string | null;
  toDriverId: string | null;
  toDriverName: string | null;
  method: AttributionMethod;
  reason: string;
  actor: string;
  at: string;
}

export type FineAttributionRequestKind = 'correction' | 'identification';
export type FineAttributionRequestStatus = 'open' | 'accepted' | 'rejected' | 'withdrawn';

export interface FineAttributionRequestView {
  id: string;
  noticeId: string;
  noticeReference: string;
  registration: string;
  kind: FineAttributionRequestKind;
  proposedDriverId: string | null;
  proposedDriverName: string | null;
  reason: string;
  status: FineAttributionRequestStatus;
  requestedBy: string;
  /** Whether the caller made the request, so may withdraw it. */
  mine: boolean;
  resolvedBy: string | null;
  resolution: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

/** A reviewer's decision on the driver of a notice. */
export type FineAttributionAction =
  | { action: 'confirm'; reason: string }
  | { action: 'correct'; driverId: string; reason: string }
  | { action: 'assign'; driverId: string; reason: string }
  | { action: 'unassign'; reason: string }
  | { action: 'rematch'; reason: string };

export interface DriverFinesView {
  driverId: string;
  driverName: string;
  summary: { total: number; outstanding: number; paid: number; disputed: number; unverified: number; suggested: number; verifiedOutstanding: Record<Currency, number> };
  /** Notices linked to the driver, then notices only suggested for them (attribution not yet matched). */
  notices: FineNoticeView[];
  vehicles: { vehicleId: string | null; label: string; notices: number }[];
  payments: FinePaymentHistoryRow[];
  events: FineAttributionEventView[];
}

export interface BulkPaymentResult {
  officialUrl: string;
  started: { noticeId: string; noticeReference: string; attemptId: string; replayed: boolean }[];
  blocked: { noticeId: string; noticeReference: string; reason: string }[];
  /** Verified amounts of the started notices, per currency. Never added across currencies. */
  totals: Record<Currency, number>;
}

export type { FineSummary };

export interface FineHistoryEntry {
  at: string;
  actor: string;
  action: string;
  note?: string;
}

export interface FineNoticeView extends FineNoticeLike {
  organisationId: string;
  noticeReference: string;
  registration: string;
  driverId: string | null;
  driverName: string | null;
  driverVerifiedBy: string | null;
  attributionStatus: AttributionStatus;
  attribution: FineAttributionView;
  offenceTime: string | null;
  offenceDescription: string;
  offenceCode: string | null;
  location: string | null;
  source: FineSource;
  providerCode: string;
  officialReceiptRef: string | null;
  lastVerifiedAt: string | null;
  lastVerifiedBy: string | null;
  notes: string;
  recordedBy: string;
  createdAt: string;
  updatedAt: string;
  /** Why the payment handoff cannot start now, or null. */
  paymentBlocker: string | null;
}

export interface FineNoticeDetail extends FineNoticeView {
  history: FineHistoryEntry[];
  attempts: { id: string; status: FineAttemptStatus; officialUrl: string; initiatedBy: string; resolution: string | null; createdAt: string; resolvedAt: string | null }[];
  payments: {
    id: string;
    evidence: 'verified_official_receipt' | 'provider_confirmation';
    receiptNumber: string;
    amount: { amount: number; currency: Currency };
    paidAt: string;
    documentId: string | null;
    status: 'pending_verification' | 'verified' | 'rejected';
    recordedBy: string;
    verifiedBy: string | null;
    verifiedAt: string | null;
    rejectionReason: string | null;
  }[];
  disputes: { id: string; status: FineDisputeStatus; reason: string; officialReference: string | null; outcome: string | null; openedBy: string; createdAt: string; history: FineHistoryEntry[] }[];
  attributionEvents: FineAttributionEventView[];
  attributionRequests: FineAttributionRequestView[];
}

export interface FineNoticeInput {
  noticeReference: string;
  registration: string;
  offenceDescription: string;
  offenceCode?: string;
  offenceDate: string;
  /** HH:MM local time from the notice, when shown. */
  offenceTime?: string | null;
  noticeDate: string;
  location?: string;
  amount: { amount: number; currency: Currency } | null;
  notes?: string;
}

export interface FinePaymentHistoryRow {
  id: string;
  kind: 'attempt' | 'receipt';
  noticeId: string;
  noticeReference: string;
  registration: string;
  vehicleId?: string | null;
  driverId?: string | null;
  driverName?: string | null;
  status: string;
  amount: { amount: number; currency: Currency } | null;
  reference: string | null;
  actor: string;
  at: string;
  note: string | null;
}

export type ProviderConnectionStatus = 'not_connected' | 'under_review' | 'agreement_signed' | 'sandbox' | 'testing' | 'approved' | 'live' | 'suspended';

export interface FineProviderView {
  code: string;
  name: string;
  officialUrl: string;
  apiAvailable: boolean;
  assessment: string;
  assessedAt: string;
  status: ProviderConnectionStatus;
  credentialConfigured: boolean;
  credentialHint: string | null;
  evidence: string | null;
  lastHealthAt: string | null;
  lastHealthStatus: string | null;
  lastError: string | null;
  history: FineHistoryEntry[];
}

export interface FinePaymentHandoff {
  attemptId: string;
  officialUrl: string;
  noticeReference: string;
  replayed: boolean;
  notice: FineNoticeView;
}
