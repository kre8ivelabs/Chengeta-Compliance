import type { ClaimStatus } from '../types/operations';

/** Allowed claim status transitions. Shared by the API and the interface. */
export const CLAIM_FLOW: Record<ClaimStatus, ClaimStatus[]> = {
  reported: ['submitted', 'withdrawn'],
  submitted: ['under_assessment', 'withdrawn'],
  under_assessment: ['approved', 'rejected'],
  approved: ['settled'],
  rejected: ['closed', 'under_assessment'],
  settled: ['closed'],
  closed: [],
  withdrawn: [],
};

export const OPEN_CLAIM_STATUSES: ClaimStatus[] = ['reported', 'submitted', 'under_assessment', 'approved'];
