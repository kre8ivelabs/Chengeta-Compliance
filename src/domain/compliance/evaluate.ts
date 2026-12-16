import type { ComplianceCategory, ComplianceStatus, RequirementLevel, VerificationStatus } from '../../types/compliance';
import type { CompliancePolicy } from './policy';
import { daysUntil, recordStatus, STATUS_SEVERITY, worstStatus } from './status';

/** The fields of a current compliance record the engine needs. */
export interface EvaluableRecord {
  id: string;
  category: ComplianceCategory;
  expiryDate: string;
  verification: VerificationStatus;
  documentCount: number;
}

export interface RequirementResult<R extends EvaluableRecord = EvaluableRecord> {
  category: ComplianceCategory;
  level: RequirementLevel;
  status: ComplianceStatus;
  /** Current records for this category (several for permits of different types). */
  records: R[];
  /** Days to the earliest expiry among the records; null when missing. */
  daysRemaining: number | null;
  /** 0–100 before weighting. */
  score: number;
  weight: number;
  /** Whether this requirement counts towards the score and overall status. */
  scored: boolean;
  /** Plain-language reasons for the score, for display. */
  reasons: string[];
}

export type RiskLevel = 'low' | 'medium' | 'high' | 'critical';

export interface Evaluation<R extends EvaluableRecord = EvaluableRecord> {
  score: number;
  status: ComplianceStatus;
  risk: RiskLevel;
  riskReasons: string[];
  items: RequirementResult<R>[];
  counts: Record<ComplianceStatus, number>;
}

const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;
const STATUS_REASON: Record<ComplianceStatus, (days: number) => string> = {
  compliant: () => 'Valid and verified.',
  expiring: (d) => (d === 0 ? 'Valid and expires today.' : `Valid but expires in ${plural(d, 'day')}.`),
  overdue: (d) => `Expired ${plural(-d, 'day')} ago.`,
  pending: () => 'On file but not yet verified against the original document.',
  rejected: () => 'Rejected at verification; needs correction.',
  missing: () => 'Not on record.',
};

export function emptyCounts(): Record<ComplianceStatus, number> {
  return { compliant: 0, expiring: 0, overdue: 0, missing: 0, pending: 0, rejected: 0 };
}

/**
 * Evaluates one vehicle or driver against its requirement levels.
 * - Required categories are always scored; a missing one scores 0.
 * - Optional categories are scored only when a record exists.
 * - Not-applicable categories are listed but never scored.
 */
export function evaluate<R extends EvaluableRecord>(
  currentRecords: R[],
  levels: Partial<Record<ComplianceCategory, RequirementLevel>>,
  policy: CompliancePolicy,
  today: Date,
  labelOf: (c: ComplianceCategory) => string = (c) => c,
): Evaluation<R> {
  const categories = new Set<ComplianceCategory>([
    ...(Object.keys(levels) as ComplianceCategory[]),
    ...currentRecords.map((r) => r.category),
  ]);
  const items: RequirementResult<R>[] = [];
  for (const category of categories) {
    const level: RequirementLevel = levels[category] ?? 'optional';
    const records = currentRecords.filter((r) => r.category === category);
    const weight = policy.categoryWeights[category] ?? 1;
    const label = labelOf(category);
    if (records.length === 0) {
      if (level === 'required') {
        items.push({ category, level, status: 'missing', records, daysRemaining: null, score: policy.statusScores.missing, weight, scored: true, reasons: [`${label} is required and not on record.`] });
      } else {
        items.push({ category, level, status: 'missing', records, daysRemaining: null, score: 0, weight, scored: false, reasons: [`${label} is ${level === 'optional' ? 'optional' : 'not applicable'}; nothing on record.`] });
      }
      continue;
    }
    const perRecord = records.map((r) => {
      const days = daysUntil(r.expiryDate, today);
      const status = recordStatus(days, r.verification, policy.expiringWindowDays);
      const penalty = r.documentCount === 0 ? policy.missingDocumentPenalty : 0;
      return { days, status, score: Math.max(0, policy.statusScores[status] - penalty), penalty };
    });
    const worst = perRecord.reduce((a, b) => {
      const d = STATUS_SEVERITY[b.status] - STATUS_SEVERITY[a.status];
      return d < 0 || (d === 0 && b.score < a.score) ? b : a;
    });
    const reasons = [`${STATUS_REASON[worst.status](worst.days)} Scores ${policy.statusScores[worst.status]} of 100.`];
    if (worst.penalty) reasons.push(`Less ${worst.penalty} because a record has no supporting document.`);
    if (records.length > 1) reasons.push(`${records.length} current records; the weakest one counts.`);
    if (level === 'not_applicable') reasons.push('Not applicable to this vehicle, so not scored.');
    items.push({
      category,
      level,
      status: worst.status,
      records,
      daysRemaining: Math.min(...perRecord.map((p) => p.days)),
      score: worst.score,
      weight,
      scored: level !== 'not_applicable',
      reasons,
    });
  }

  const scoredItems = items.filter((i) => i.scored);
  const totalWeight = scoredItems.reduce((s, i) => s + i.weight, 0);
  const score = totalWeight === 0 ? 100 : Math.round(scoredItems.reduce((s, i) => s + i.score * i.weight, 0) / totalWeight);
  const status = scoredItems.length ? worstStatus(scoredItems.map((i) => i.status)) : 'compliant';
  const counts = emptyCounts();
  scoredItems.forEach((i) => counts[i.status]++);

  const riskReasons: string[] = [];
  const req = scoredItems.filter((i) => i.level === 'required');
  const nonCompliant = req.filter((i) => i.status === 'overdue' || i.status === 'missing');
  const soon = scoredItems.filter((i) => i.daysRemaining != null && i.daysRemaining >= 0 && i.daysRemaining <= 14);
  let risk: RiskLevel = 'low';
  if (nonCompliant.length) {
    risk = 'critical';
    riskReasons.push(`${nonCompliant.length} required item${nonCompliant.length > 1 ? 's' : ''} expired or missing.`);
  } else if (counts.rejected || soon.length || score < 60) {
    risk = 'high';
    if (counts.rejected) riskReasons.push('A document was rejected and needs correction.');
    if (soon.length) riskReasons.push(`${plural(soon.length, 'item')} ${soon.length > 1 ? 'expire' : 'expires'} within 14 days.`);
    if (score < 60) riskReasons.push(`Score ${score} is below 60.`);
  } else if (counts.expiring || counts.pending || score < 80) {
    risk = 'medium';
    if (counts.expiring) riskReasons.push(`${plural(counts.expiring, 'item')} ${counts.expiring > 1 ? 'expire' : 'expires'} within ${policy.expiringWindowDays} days.`);
    if (counts.pending) riskReasons.push(`${plural(counts.pending, 'item')} ${counts.pending > 1 ? 'await' : 'awaits'} verification.`);
    if (score < 80) riskReasons.push(`Score ${score} is below 80.`);
  } else riskReasons.push('All required items are valid and verified.');

  return { score, status, risk, riskReasons, items, counts };
}

/** Weighted fleet score: plain mean of subject scores, so each vehicle counts once. */
export function aggregateScore(scores: number[]): number {
  return scores.length ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10 : 100;
}
