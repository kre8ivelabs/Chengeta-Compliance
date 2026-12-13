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
