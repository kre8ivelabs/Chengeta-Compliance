/**
 * Builds the list of alerts that should exist right now from current data.
 * Pure: the mock layer and the backend both feed it and pass the result to
 * reconcileAlerts, which de-duplicates against stored alerts.
 */
import type { ComplianceCategory } from '../types/compliance';
import type { AlertCandidate } from './alerts';
import type { CompliancePolicy } from './compliance/policy';
import type { EvaluableRecord, RequirementResult } from './compliance/evaluate';
import { daysUntil, reminderStage, reminderStageLabel } from './compliance/status';

export interface CandidateRecord extends EvaluableRecord {
  reference: string;
  rejectionReason?: string;
  details: { paymentStatus?: string };
}

export interface CandidateSubject {
  vehicleId: string | null;
  driverId: string | null;
  label: string;
  items: RequirementResult<CandidateRecord>[];
}

export interface CandidateInspection {
  id: string;
  vehicleId: string;
  vehicleLabel: string;
  completedDate: string;
  openActions: number;
  earliestActionDue: string | null;
}

export interface CandidateUnmatched {
  accountId: string;
  accountLabel: string;
  count: number;
  oldestDate: string;
}

/** A traffic notice that is neither paid, cancelled nor under an active dispute. */
export interface CandidateFine {
  id: string;
  noticeReference: string;
  vehicleId: string | null;
  driverId: string | null;
  vehicleLabel: string;
  noticeDate: string;
  verified: boolean;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);

export function buildAlertCandidates(
  input: {
    subjects: CandidateSubject[];
    failedInspections: CandidateInspection[];
    unmatched: CandidateUnmatched[];
    fines?: CandidateFine[];
  },
  policy: CompliancePolicy,
  today: Date,
  labelOf: (c: ComplianceCategory) => string,
): AlertCandidate[] {
  const out: AlertCandidate[] = [];
  const todayIso = iso(today);

  for (const s of input.subjects) {
    const subjectId = s.vehicleId ?? s.driverId ?? 'unknown';
    for (const item of s.items) {
      if (!item.scored) continue;
      const label = labelOf(item.category);
      const base = { category: item.category, vehicleId: s.vehicleId, driverId: s.driverId };
      if (item.status === 'missing') {
        out.push({
          ...base,
          kind: 'missing_requirement',
          sourceId: `${subjectId}:${item.category}`,
          title: `${label} missing for ${s.label}`,
          detail: `${label} is required and nothing is on record.`,
          stage: null,
          dueDate: todayIso,
        });
        continue;
      }
      for (const r of item.records) {
        const days = daysUntil(r.expiryDate, today);
        const stage = reminderStage(days, policy.reminderDays);
        if (stage !== null) {
          out.push({
            ...base,
            kind: 'renewal_due',
            sourceId: r.id,
            title: days < 0 ? `${label} expired for ${s.label}` : `${label} renewal due for ${s.label}`,
            detail: `${r.reference} · ${reminderStageLabel(stage)}`,
            stage,
            dueDate: r.expiryDate,
          });
        }
        if (r.verification === 'pending' && days >= 0) {
          out.push({ ...base, kind: 'pending_verification', sourceId: r.id, title: `${label} awaiting verification for ${s.label}`, detail: `${r.reference} has not been checked against the original document.`, stage: null, dueDate: todayIso });
        }
        if (r.verification === 'rejected') {
          out.push({ ...base, kind: 'rejected_document', sourceId: r.id, title: `${label} rejected for ${s.label}`, detail: r.rejectionReason ?? 'Correct the record and upload a new document.', stage: null, dueDate: todayIso });
        }
        if (r.documentCount === 0) {
          out.push({ ...base, kind: 'missing_document', sourceId: r.id, title: `${label} document missing for ${s.label}`, detail: `${r.reference} has no supporting document.`, stage: null, dueDate: todayIso });
        }
        if (r.details.paymentStatus === 'outstanding' || r.details.paymentStatus === 'part_paid') {
          out.push({ ...base, kind: 'outstanding_payment', sourceId: r.id, title: `${label} payment outstanding for ${s.label}`, detail: `${r.reference} is recorded as ${r.details.paymentStatus === 'part_paid' ? 'part paid' : 'unpaid'}.`, stage: null, dueDate: r.expiryDate });
        }
      }
    }
  }

  for (const i of input.failedInspections) {
    if (i.openActions === 0) continue;
    out.push({
      kind: 'failed_inspection',
      sourceId: i.id,
      category: 'roadworthiness',
      vehicleId: i.vehicleId,
      driverId: null,
      title: `Failed inspection for ${i.vehicleLabel}`,
      detail: `${i.openActions} corrective action${i.openActions === 1 ? '' : 's'} open. Book a re-inspection once repairs are complete.`,
      stage: null,
      dueDate: i.earliestActionDue ?? i.completedDate,
    });
  }

  for (const u of input.unmatched) {
    if (u.count === 0) continue;
    out.push({
      kind: 'unmatched_transaction',
      // One alert per account, so a large import does not flood the queue.
      sourceId: `account:${u.accountId}`,
      category: null,
      vehicleId: null,
      driverId: null,
      title: `${u.count} unmatched toll transaction${u.count === 1 ? '' : 's'} on ${u.accountLabel}`,
      detail: 'Match each transaction to a vehicle, or mark it disputed or excluded.',
      stage: null,
      dueDate: u.oldestDate,
    });
  }

  for (const f of input.fines ?? []) {
    out.push({
      kind: 'outstanding_fine',
      sourceId: `fine:${f.id}`,
      category: null,
      vehicleId: f.vehicleId,
      driverId: f.driverId,
      title: `Traffic notice ${f.noticeReference} outstanding for ${f.vehicleLabel}`,
      detail: f.verified
        ? 'Pay it through the official portal and record the official receipt, or open a dispute.'
        : 'Check the notice against the official record before paying or disputing it.',
      stage: null,
      dueDate: f.noticeDate,
    });
  }
  return out;
}
