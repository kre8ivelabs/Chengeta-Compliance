import type { ComplianceStatus } from '@/types/compliance';

/** Days ahead of expiry at which an item is treated as "expiring soon". */
export const EXPIRING_WINDOW_DAYS = 30;

const SEVERITY: Record<ComplianceStatus, number> = { overdue: 3, expiring: 2, pending: 1, compliant: 0 };

export function deriveItemStatus(daysRemaining: number, verified: boolean): ComplianceStatus {
  if (daysRemaining < 0) return 'overdue';
  if (daysRemaining <= EXPIRING_WINDOW_DAYS) return 'expiring';
  if (!verified) return 'pending';
  return 'compliant';
}

/** A vehicle takes the most severe status of its compliance items. */
export function worstStatus(statuses: ComplianceStatus[]): ComplianceStatus {
  return statuses.reduce<ComplianceStatus>((worst, s) => (SEVERITY[s] > SEVERITY[worst] ? s : worst), 'compliant');
}

/**
 * Compliance score (0–100) for a set of current records.
 * Each record scores by status; a record without a supporting document
 * loses 10 points. The score is the mean across records.
 */
export const STATUS_SCORE: Record<ComplianceStatus, number> = { compliant: 100, pending: 75, expiring: 50, overdue: 0 };
export const MISSING_DOCUMENT_PENALTY = 10;

export function complianceScore(records: { status: ComplianceStatus; documentCount: number }[]): number {
  if (records.length === 0) return 0;
  const total = records.reduce(
    (sum, r) => sum + Math.max(0, STATUS_SCORE[r.status] - (r.documentCount === 0 ? MISSING_DOCUMENT_PENALTY : 0)),
    0,
  );
  return Math.round(total / records.length);
}

export function scoreTone(score: number): 'success' | 'warning' | 'danger' {
  if (score >= 80) return 'success';
  if (score >= 60) return 'warning';
  return 'danger';
}
