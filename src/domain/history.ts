/**
 * Point-in-time view of compliance records, used to calculate past scores
 * from the recorded history rather than from estimates.
 *
 * Renewals never overwrite a record: the old record is marked as superseded
 * and keeps its dates and verification. A record was "in effect" on a date
 * when it had been issued and the record that replaced it had not.
 */
import type { VerificationStatus } from '../types/compliance';

export interface HistoricRecord {
  id: string;
  issueDate: string;
  createdAt: string;
  current: boolean;
  supersededById?: string;
  verification: VerificationStatus;
  verifiedAt?: string;
}

const day = (iso: string) => iso.slice(0, 10);

/** Records in effect at the end of `asOf` (YYYY-MM-DD). */
export function recordsInEffect<R extends HistoricRecord>(records: R[], asOf: string): R[] {
  const byId = new Map(records.map((r) => [r.id, r]));
  return records.filter((r) => {
    if (day(r.issueDate) > asOf || day(r.createdAt) > asOf) return false;
    if (!r.supersededById) return true;
    const next = byId.get(r.supersededById);
    // Replaced only once its successor was issued and captured.
    return !next || day(next.issueDate) > asOf || day(next.createdAt) > asOf;
  });
}

/** Verification as it stood on `asOf`: a record verified later was still pending then. */
export function verificationAsOf(r: HistoricRecord, asOf: string): VerificationStatus {
  if (r.verification === 'pending') return 'pending';
  return r.verifiedAt && day(r.verifiedAt) <= asOf ? r.verification : 'pending';
}

/** Last day of each of the `months` calendar months ending with `today`'s month; the final point is today. */
export function monthEnds(today: string, months: number): string[] {
  const [y, m] = today.split('-').map(Number) as [number, number];
  const out: string[] = [];
  for (let i = months - 1; i >= 1; i--) {
    const d = new Date(Date.UTC(y, m - 1 - i + 1, 0));
    out.push(d.toISOString().slice(0, 10));
  }
  out.push(today);
  return out;
}
