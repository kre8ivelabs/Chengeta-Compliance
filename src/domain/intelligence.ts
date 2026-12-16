/**
 * Explainable aggregation of compliance evaluations: fleet, department and
 * organisation scores, and which requirements cost the most points.
 * Every figure here is derived from engine evaluations; nothing is estimated.
 */
import type { ComplianceCategory, ComplianceStatus } from '../types/compliance';
import { aggregateScore, emptyCounts, type Evaluation, type RiskLevel } from './compliance';

export interface ScoredSubject {
  id: string;
  kind: 'vehicle' | 'driver';
  label: string;
  department: string;
  group: string;
  evaluation: Evaluation;
}

export interface GroupScore {
  key: string;
  subjects: number;
  score: number;
  fullyCompliant: number;
  risk: Record<RiskLevel, number>;
  /** Items needing action: expired, missing, rejected or expiring. */
  actionItems: number;
}

export interface CategoryImpact {
  category: ComplianceCategory;
  /** Average points this requirement removes from each subject's score. */
  pointsLost: number;
  affected: number;
  counts: Record<ComplianceStatus, number>;
}

const ACTION: readonly ComplianceStatus[] = ['overdue', 'missing', 'rejected', 'expiring'];

export function emptyRisk(): Record<RiskLevel, number> {
  return { critical: 0, high: 0, medium: 0, low: 0 };
}

export function groupScores(subjects: ScoredSubject[], keyOf: (s: ScoredSubject) => string): GroupScore[] {
  const groups = new Map<string, ScoredSubject[]>();
  for (const s of subjects) {
    const k = keyOf(s);
    groups.set(k, [...(groups.get(k) ?? []), s]);
  }
  return [...groups.entries()]
    .map(([key, list]) => {
      const risk = emptyRisk();
      list.forEach((s) => risk[s.evaluation.risk]++);
      return {
        key,
        subjects: list.length,
        score: aggregateScore(list.map((s) => s.evaluation.score)),
        fullyCompliant: list.filter((s) => s.evaluation.status === 'compliant').length,
        risk,
        actionItems: list.reduce((n, s) => n + ACTION.reduce((m, st) => m + s.evaluation.counts[st], 0), 0),
      };
    })
    .sort((a, b) => a.score - b.score || a.key.localeCompare(b.key));
}

/**
 * Points each category removes from the average score. A subject's score is
 * the weighted mean of its scored items, so an item costs
 * (100 − itemScore) × weight ÷ totalWeight points. Averaged over all subjects,
 * the category impacts add up to 100 − the group score.
 */
export function categoryImpact(subjects: ScoredSubject[]): CategoryImpact[] {
  const map = new Map<ComplianceCategory, CategoryImpact>();
  for (const s of subjects) {
    const scored = s.evaluation.items.filter((i) => i.scored);
    const total = scored.reduce((n, i) => n + i.weight, 0);
    if (!total) continue;
    for (const i of scored) {
      const c = map.get(i.category) ?? { category: i.category, pointsLost: 0, affected: 0, counts: emptyCounts() };
      const lost = ((100 - i.score) * i.weight) / total;
      c.pointsLost += lost;
      if (lost > 0) c.affected++;
      c.counts[i.status]++;
      map.set(i.category, c);
    }
  }
  const n = subjects.length || 1;
  return [...map.values()]
    .map((c) => ({ ...c, pointsLost: Math.round((c.pointsLost / n) * 10) / 10 }))
    .sort((a, b) => b.pointsLost - a.pointsLost);
}

const RISK_ORDER: Record<RiskLevel, number> = { critical: 0, high: 1, medium: 2, low: 3 };

/** Highest-risk subjects first, then lowest score. */
export function riskRanking<S extends ScoredSubject>(subjects: S[], limit = 10): S[] {
  return [...subjects]
    .filter((s) => s.evaluation.risk !== 'low')
    .sort((a, b) => RISK_ORDER[a.evaluation.risk] - RISK_ORDER[b.evaluation.risk] || a.evaluation.score - b.evaluation.score)
    .slice(0, limit);
}

/** Share of scored items that are compliant, as a percentage with one decimal. */
export function itemComplianceRate(evaluations: Evaluation[]): { rate: number; compliant: number; total: number } {
  let compliant = 0;
  let total = 0;
  for (const e of evaluations) {
    for (const i of e.items) {
      if (!i.scored) continue;
      total++;
      if (i.status === 'compliant') compliant++;
    }
  }
  return { rate: total ? Math.round((compliant / total) * 1000) / 10 : 100, compliant, total };
}
