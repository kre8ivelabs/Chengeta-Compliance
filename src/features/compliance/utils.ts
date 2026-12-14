import type { ComplianceCategory } from '@/types/compliance';
import type { RequirementView, SubjectEvaluation } from '@/types/fleet';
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
  /** Awaiting a verification decision rather than new data. */
  needsReview?: boolean;
}

const ORDER = { danger: 0, warning: 1, neutral: 2 } as const;

/**
 * Requirements that need action, from the compliance engine's evaluation:
 * missing, expired, rejected, expiring, unverified or undocumented.
 */
export function outstandingRequirements(evaluation: SubjectEvaluation | undefined, records: ComplianceRecordView[]): OutstandingItem[] {
  if (!evaluation) return [];
  const byId = new Map(records.map((r) => [r.id, r]));
  const items: OutstandingItem[] = [];
  for (const req of evaluation.items.filter((i) => i.scored)) {
    const label = COMPLIANCE_CATEGORY_LABEL[req.category];
    const recs = req.recordIds.map((id) => byId.get(id)).filter((r): r is ComplianceRecordView => !!r);
    if (req.status === 'missing') {
      items.push({ key: `missing-${req.category}`, category: req.category, record: null, title: `${label} missing`, detail: 'Required and not on record. This counts as non-compliant.', severity: 'danger' });
      continue;
    }
    for (const rec of recs) {
      const base = { category: req.category, record: rec };
      if (rec.status === 'overdue') items.push({ ...base, key: `${rec.id}-s`, title: `${label} expired`, detail: formatDaysRemaining(rec.daysRemaining), severity: 'danger' });
      else if (rec.status === 'rejected') items.push({ ...base, key: `${rec.id}-s`, title: `${label} document rejected`, detail: rec.rejectionReason ?? 'Correct the record and upload a new document.', severity: 'danger' });
      else if (rec.status === 'expiring') items.push({ ...base, key: `${rec.id}-s`, title: `${label} expiring`, detail: formatDaysRemaining(rec.daysRemaining), severity: 'warning' });
      else if (rec.status === 'pending') items.push({ ...base, key: `${rec.id}-s`, title: `${label} awaiting verification`, detail: 'Check the record against the original document.', severity: 'neutral', needsReview: true });
      if (rec.documentCount === 0) items.push({ ...base, key: `${rec.id}-d`, title: `${label} document missing`, detail: 'Upload the supporting document.', severity: 'warning' });
    }
  }
  return items.sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);
}

/** Requirements to show as cards: everything scored, plus optional ones on file. */
export function visibleRequirements(evaluation: SubjectEvaluation | undefined): RequirementView[] {
  return (evaluation?.items ?? []).filter((i) => i.level !== 'not_applicable' || i.recordIds.length > 0);
}
