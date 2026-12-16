import { DEFAULT_POLICY } from '@/domain/compliance/policy';

export { STATUS_SEVERITY, worstStatus, daysUntil, recordStatus } from '@/domain/compliance/status';

/** Default expiring window, for display only. Organisation settings may differ. */
export const EXPIRING_WINDOW_DAYS = DEFAULT_POLICY.expiringWindowDays;

export function scoreTone(score: number): 'success' | 'warning' | 'danger' {
  if (score >= 80) return 'success';
  if (score >= 60) return 'warning';
  return 'danger';
}
