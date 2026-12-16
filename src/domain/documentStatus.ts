/**
 * Document lifecycle shown to users. Shared by the web app and the API.
 *
 *  - Uploaded: the file is stored but not attached to a compliance record, so
 *    nobody has been asked to review it.
 *  - Under review: attached to a record and waiting for someone with
 *    verification rights to check it against the original.
 *  - Verified / Rejected: the reviewer's decision.
 *  - Expired: the document's expiry date has passed, whatever the decision.
 *
 * Only "verified" can support a compliant requirement, and only while the
 * record itself is in date.
 */
export type DocumentLifecycle = 'uploaded' | 'under_review' | 'verified' | 'rejected' | 'expired';

export const DOCUMENT_LIFECYCLES: readonly DocumentLifecycle[] = ['uploaded', 'under_review', 'verified', 'rejected', 'expired'];

export const DOCUMENT_LIFECYCLE_LABEL: Record<DocumentLifecycle, string> = {
  uploaded: 'Uploaded',
  under_review: 'Under review',
  verified: 'Verified',
  rejected: 'Rejected',
  expired: 'Expired',
};

export function documentLifecycle(d: { reviewStatus: 'pending' | 'verified' | 'rejected'; recordId: string | null; expiryDate: string | null }, todayIso: string): DocumentLifecycle {
  if (d.reviewStatus === 'rejected') return 'rejected';
  if (d.expiryDate && d.expiryDate < todayIso) return 'expired';
  if (d.reviewStatus === 'verified') return 'verified';
  return d.recordId ? 'under_review' : 'uploaded';
}
