import type { ComplianceCategory, ComplianceStatus } from '@/types/compliance';
import type { ComplianceRecordView } from '@/types/records';
import { COMPLIANCE_CATEGORY_LABEL } from '@/constants/labels';
import { formatDaysRemaining } from '@/utils/format';

export interface OutstandingItem {
  key: string;
  category: ComplianceCategory;
  record: ComplianceRecordView | null;
  title: string;
  detail: string;
  severity: 'danger' | 'warning' | 'neutral';
}

const ORDER = { danger: 0, warning: 1, neutral: 2 } as const;

/** Requirements that need action: missing, overdue, expiring, unverified or undocumented. */
export function outstandingRequirements(current: ComplianceRecordView[], required: readonly ComplianceCategory[]): OutstandingItem[] {
  const items: OutstandingItem[] = [];
  for (const category of required) {
    const label = COMPLIANCE_CATEGORY_LABEL[category];
    const rec = current.find((r) => r.category === category);
    if (!rec) {
      items.push({ key: `missing-${category}`, category, record: null, title: `${label} not on record`, detail: 'No record has been captured for this requirement.', severity: 'danger' });
      continue;
    }
    if (rec.status === 'overdue') items.push({ key: `${rec.id}-s`, category, record: rec, title: `${label} expired`, detail: formatDaysRemaining(rec.daysRemaining), severity: 'danger' });
    else if (rec.status === 'expiring') items.push({ key: `${rec.id}-s`, category, record: rec, title: `${label} expiring`, detail: formatDaysRemaining(rec.daysRemaining), severity: 'warning' });
    else if (rec.status === 'pending') items.push({ key: `${rec.id}-s`, category, record: rec, title: `${label} awaiting verification`, detail: 'Check the record against the original document.', severity: 'neutral' });
    if (rec.documentCount === 0) items.push({ key: `${rec.id}-d`, category, record: rec, title: `${label} document missing`, detail: 'Upload the supporting document.', severity: 'warning' });
  }
  return items.sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);
}

export function statusCounts(records: ComplianceRecordView[]): Record<ComplianceStatus, number> {
  const c: Record<ComplianceStatus, number> = { compliant: 0, expiring: 0, overdue: 0, pending: 0 };
  records.forEach((r) => c[r.status]++);
  return c;
}
