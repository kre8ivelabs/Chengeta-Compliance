import type { Currency } from './compliance';
import type { FineAttemptStatus, FineDisputeStatus, FineNoticeLike, FineSource } from '../domain/fines';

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
}

export interface FineNoticeInput {
  noticeReference: string;
  registration: string;
  offenceDescription: string;
  offenceCode?: string;
  offenceDate: string;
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
