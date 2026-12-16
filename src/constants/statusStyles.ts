import type { ComplianceStatus } from '@/types/compliance';
import type { RiskLevel } from '@/domain/compliance/evaluate';

/** Colour classes per status. Status is always shown with its text label too. */
export const STATUS_DOT: Record<ComplianceStatus, string> = {
  compliant: 'bg-success',
  expiring: 'bg-warning',
  overdue: 'bg-danger',
  missing: 'bg-danger',
  pending: 'bg-neutral',
  rejected: 'bg-danger',
};

export const STATUS_EDGE: Record<ComplianceStatus, string> = {
  compliant: 'border-l-success',
  expiring: 'border-l-warning',
  overdue: 'border-l-danger',
  missing: 'border-l-danger',
  pending: 'border-l-neutral',
  rejected: 'border-l-danger',
};

export const STATUS_HEX_KEY: Record<ComplianceStatus, 'success' | 'warning' | 'danger' | 'neutral'> = {
  compliant: 'success',
  expiring: 'warning',
  overdue: 'danger',
  missing: 'danger',
  pending: 'neutral',
  rejected: 'danger',
};

export const RISK_LABEL: Record<RiskLevel, string> = { low: 'Low risk', medium: 'Medium risk', high: 'High risk', critical: 'Critical risk' };
export const RISK_TONE: Record<RiskLevel, 'success' | 'warning' | 'danger' | 'neutral'> = { low: 'success', medium: 'neutral', high: 'warning', critical: 'danger' };
