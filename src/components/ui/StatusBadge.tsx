import type { ComplianceStatus, Priority } from '@/types/compliance';
import { COMPLIANCE_STATUS_LABEL, PRIORITY_LABEL } from '@/constants/labels';
import { Badge, type BadgeTone } from './Badge';

export const STATUS_TONE: Record<ComplianceStatus, BadgeTone> = {
  compliant: 'success',
  expiring: 'warning',
  overdue: 'danger',
  missing: 'danger',
  pending: 'neutral',
  rejected: 'danger',
};

export function StatusBadge({ status, className }: { status: ComplianceStatus; className?: string }) {
  return (
    <Badge tone={STATUS_TONE[status]} dot className={className}>
      {COMPLIANCE_STATUS_LABEL[status]}
    </Badge>
  );
}

const PRIORITY_TONE: Record<Priority, BadgeTone> = {
  critical: 'danger',
  high: 'warning',
  medium: 'brand',
  low: 'neutral',
};

export function PriorityBadge({ priority }: { priority: Priority }) {
  return <Badge tone={PRIORITY_TONE[priority]}>{PRIORITY_LABEL[priority]}</Badge>;
}
