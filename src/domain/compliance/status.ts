import type { ComplianceStatus, VerificationStatus } from '../../types/compliance';

/** Lower is worse. Used to pick the overall status from several requirements. */
export const STATUS_SEVERITY: Record<ComplianceStatus, number> = { overdue: 0, missing: 1, rejected: 2, expiring: 3, pending: 4, compliant: 5 };

export const NON_COMPLIANT: readonly ComplianceStatus[] = ['overdue', 'missing'];

const DAY = 86_400_000;

/** Whole days from `today` to `iso` (negative when past). Dates are compared at midnight UTC. */
export function daysUntil(iso: string, today: Date): number {
  const t = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return Math.round((Date.UTC(y!, m! - 1, d!) - t) / DAY);
}

/**
 * Status of one record. Order matters: an expired record is non-compliant
 * whatever its review state; a rejected one needs correction even if dates
 * are valid; upload alone (pending) is never compliant.
 */
export function recordStatus(daysRemaining: number, verification: VerificationStatus, expiringWindowDays: number): ComplianceStatus {
  if (daysRemaining < 0) return 'overdue';
  if (verification === 'rejected') return 'rejected';
  if (daysRemaining <= expiringWindowDays) return 'expiring';
  if (verification === 'pending') return 'pending';
  return 'compliant';
}

export function worstStatus(statuses: ComplianceStatus[]): ComplianceStatus {
  return statuses.reduce<ComplianceStatus>((w, s) => (STATUS_SEVERITY[s] < STATUS_SEVERITY[w] ? s : w), 'compliant');
}

export type ReminderStage = number | 'after_expiry';

/**
 * The reminder stage a record is in: the smallest configured interval that is
 * still at or above the days remaining. Null when no reminder is due yet.
 */
export function reminderStage(daysRemaining: number, reminderDays: number[]): ReminderStage | null {
  if (daysRemaining < 0) return 'after_expiry';
  const stages = [...reminderDays].sort((a, b) => a - b);
  return stages.find((s) => daysRemaining <= s) ?? null;
}

export function reminderStageLabel(stage: ReminderStage): string {
  if (stage === 'after_expiry') return 'After expiry';
  if (stage === 0) return 'Expiry date';
  return `${stage}-day reminder`;
}
