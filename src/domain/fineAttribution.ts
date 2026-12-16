/**
 * Driver attribution for traffic notices.
 *
 * A notice is linked to the driver who was assigned to the vehicle at the
 * offence date and time, taken from the vehicle assignment history. It is
 * never linked to whoever drives the vehicle today, and no driver is invented
 * when the history does not show exactly one.
 *
 * Pure functions, shared by the API server and the demonstration services.
 */

export type AttributionStatus = 'matched' | 'unassigned' | 'ambiguous' | 'unverified' | 'manual_review';

export type AttributionMethod =
  /** One assignment covered the exact offence time. */
  | 'assignment_at_offence_time'
  /** No offence time; one assignment covered the whole offence day. */
  | 'assignment_covering_offence_day'
  /** A reviewer confirmed the suggested driver. */
  | 'reviewer_confirmed'
  /** A reviewer replaced the driver with another one. */
  | 'reviewer_corrected'
  /** A reviewer assigned a driver after investigation (no usable assignment). */
  | 'reviewer_assigned'
  /** A reviewer recorded that no driver can be identified. */
  | 'reviewer_unassigned'
  /** Driver recorded on a verified notice before automatic matching existed. */
  | 'legacy_verified'
  | 'none';

export type AttributionConfidence = 'confirmed' | 'high' | 'medium' | 'low' | 'none';

export type AssignmentStatus = 'active' | 'ended' | 'void';
/** recorded: dates entered by a person. inferred: start date assumed when history tracking began. */
export type AssignmentEvidence = 'recorded' | 'inferred';

export interface AssignmentLike {
  id: string;
  vehicleId: string;
  driverId: string;
  /** ISO 8601 instant. */
  startsAt: string;
  /** ISO 8601 instant, exclusive. Null while the assignment is open. */
  endsAt: string | null;
  status: AssignmentStatus;
  /** Exclusive assignments may not overlap on the same vehicle. Shared (pool) ones may overlap each other. */
  exclusive: boolean;
  evidence: AssignmentEvidence;
}

export interface AttributionCandidate {
  assignmentId: string;
  driverId: string;
  startsAt: string;
  endsAt: string | null;
}

export interface AttributionResult {
  status: AttributionStatus;
  method: AttributionMethod;
  confidence: AttributionConfidence;
  /** The attributed driver. Set only when status is matched. */
  driverId: string | null;
  /** The single driver the history points to, also when the evidence is not yet sufficient to link them. */
  suggestedDriverId: string | null;
  assignmentId: string | null;
  candidates: AttributionCandidate[];
  /** Plain-language explanation shown to reviewers. */
  reason: string;
  /** The offence instant used, or null when only the date is known. */
  offenceAt: string | null;
}

/**
 * Notices show local time. Zimbabwe keeps Central Africa Time (UTC+02:00) all
 * year, with no daylight saving, so a fixed offset is exact.
 */
export const FINE_LOCAL_OFFSET = '+02:00';
export const FINE_LOCAL_ZONE_LABEL = 'Central Africa Time (UTC+02:00)';

export const ATTRIBUTION_STATUS_LABEL: Record<AttributionStatus, string> = {
  matched: 'Driver matched',
  unassigned: 'No driver assigned',
  ambiguous: 'Several possible drivers',
  unverified: 'Needs verification',
  manual_review: 'Awaiting review',
};

export const ATTRIBUTION_METHOD_LABEL: Record<AttributionMethod, string> = {
  assignment_at_offence_time: 'Assignment at the offence time',
  assignment_covering_offence_day: 'Assignment covering the offence day',
  reviewer_confirmed: 'Confirmed by a reviewer',
  reviewer_corrected: 'Corrected by a reviewer',
  reviewer_assigned: 'Assigned by a reviewer after investigation',
  reviewer_unassigned: 'Reviewer found no identifiable driver',
  legacy_verified: 'Recorded on the verified notice',
  none: 'Not matched',
};

/** Methods decided by a person. Automatic re-matching never overrides them. */
export const MANUAL_METHODS: readonly AttributionMethod[] = ['reviewer_confirmed', 'reviewer_corrected', 'reviewer_assigned', 'reviewer_unassigned', 'legacy_verified'];
export const isManualAttribution = (m: AttributionMethod) => MANUAL_METHODS.includes(m);

/** Attribution states a reviewer should look at. */
export const NEEDS_REVIEW: readonly AttributionStatus[] = ['ambiguous', 'manual_review'];

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
export const isOffenceTime = (s: string) => TIME.test(s);

/** The offence instant for a local date and HH:MM time, as an ISO string. */
export function offenceInstant(date: string, time: string | null | undefined): string | null {
  if (!time || !TIME.test(time) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const d = new Date(`${date}T${time}:00${FINE_LOCAL_OFFSET}`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** The local offence day as a half-open instant range. */
export function offenceDay(date: string): { from: number; to: number } {
  const from = new Date(`${date}T00:00:00${FINE_LOCAL_OFFSET}`).getTime();
  return { from, to: from + 86_400_000 };
}

const ms = (s: string) => new Date(s).getTime();
const endMs = (a: Pick<AssignmentLike, 'endsAt'>) => (a.endsAt ? ms(a.endsAt) : Number.POSITIVE_INFINITY);

/** Local date and time for messages. */
export function localDateTime(iso: string): string {
  const d = new Date(ms(iso) + 2 * 3_600_000);
  return `${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 16)}`;
}

/** Whether two assignment periods overlap (half-open ranges). */
export function periodsOverlap(a: Pick<AssignmentLike, 'startsAt' | 'endsAt'>, b: Pick<AssignmentLike, 'startsAt' | 'endsAt'>): boolean {
  return ms(a.startsAt) < endMs(b) && ms(b.startsAt) < endMs(a);
}

/**
 * The assignment, if any, that a new or changed assignment would overlap in a
 * way the rules forbid: an exclusive assignment overlaps nothing, and a shared
 * one overlaps no exclusive one. Void assignments are ignored.
 */
export function conflictingAssignment(candidate: Pick<AssignmentLike, 'id' | 'vehicleId' | 'startsAt' | 'endsAt' | 'exclusive'>, existing: readonly AssignmentLike[]): AssignmentLike | null {
  return (
    existing.find(
      (a) => a.id !== candidate.id && a.vehicleId === candidate.vehicleId && a.status !== 'void' && (candidate.exclusive || a.exclusive) && periodsOverlap(candidate, a),
    ) ?? null
  );
}

export interface AttributionInput {
  vehicleId: string | null;
  /** Shown in messages, e.g. "FL-012 · AEZ 1234". */
  vehicleLabel?: string | null;
  offenceDate: string;
  offenceTime?: string | null;
  /** Whether the notice has been checked on the official portal. */
  noticeVerified: boolean;
  /** Assignment history. Other vehicles' rows are ignored. */
  assignments: readonly AssignmentLike[];
}

const result = (r: Omit<AttributionResult, 'candidates' | 'assignmentId' | 'suggestedDriverId' | 'driverId'> & Partial<AttributionResult>): AttributionResult => ({
  driverId: null,
  suggestedDriverId: null,
  assignmentId: null,
  candidates: [],
  ...r,
});

/**
 * Works out which driver a notice belongs to.
 *
 * 1. The registration must match a vehicle of this organisation.
 * 2. The assignments valid at the offence time (or, without a time, on the
 *    offence day) are found. Void assignments never count.
 * 3. None: unassigned. More than one driver: ambiguous.
 * 4. One driver: linked only when the notice is verified, the assignment
 *    dates were recorded by a person, and (without a time) the assignment
 *    covered the whole day. Otherwise the driver is only suggested.
 */
export function attributeFine(input: AttributionInput): AttributionResult {
  const offenceAt = offenceInstant(input.offenceDate, input.offenceTime);
  const vehicle = input.vehicleLabel || 'the vehicle';
  if (!input.vehicleId) {
    return result({ status: 'unverified', method: 'none', confidence: 'none', offenceAt, reason: "The registration on the notice does not match a vehicle in this organisation's fleet. Check the registration and the vehicle register." });
  }
  const history = input.assignments.filter((a) => a.vehicleId === input.vehicleId && a.status !== 'void');
  const day = offenceDay(input.offenceDate);
  const at = offenceAt ? ms(offenceAt) : null;
  const relevant = history.filter((a) => (at !== null ? ms(a.startsAt) <= at && at < endMs(a) : ms(a.startsAt) < day.to && endMs(a) > day.from));
  const when = offenceAt ? `at ${localDateTime(offenceAt)}` : `on ${input.offenceDate}`;

  if (!relevant.length) {
    const point = at ?? day.from;
    const before = history.filter((a) => endMs(a) <= point).sort((a, b) => endMs(b) - endMs(a))[0];
    const after = history.filter((a) => ms(a.startsAt) > point).sort((a, b) => ms(a.startsAt) - ms(b.startsAt))[0];
    const hints = [
      before?.endsAt ? `the previous assignment ended ${localDateTime(before.endsAt)}` : null,
      after ? `the next assignment started ${localDateTime(after.startsAt)}` : null,
    ].filter(Boolean);
    return result({
      status: 'unassigned',
      method: 'none',
      confidence: 'none',
      offenceAt,
      reason: `No driver was assigned to ${vehicle} ${when}${hints.length ? ` (${hints.join('; ')})` : ''}. Identify the driver from trip, gate or dispatch records before assigning one.`,
    });
  }

  const candidates = relevant
    .sort((a, b) => ms(a.startsAt) - ms(b.startsAt))
    .map((a) => ({ assignmentId: a.id, driverId: a.driverId, startsAt: a.startsAt, endsAt: a.endsAt }));
  const drivers = [...new Set(relevant.map((a) => a.driverId))];
  if (drivers.length > 1) {
    return result({
      status: 'ambiguous',
      method: 'none',
      confidence: 'low',
      offenceAt,
      candidates,
      reason: `${drivers.length} drivers were assigned to ${vehicle} ${when}.${offenceAt ? ' The vehicle is shared.' : ' Add the offence time from the notice to narrow it down.'} Choose the driver after checking the records.`,
    });
  }

  const driverId = drivers[0]!;
  const primary = relevant.find((a) => a.evidence === 'recorded') ?? relevant[0]!;
  const suggestion = { suggestedDriverId: driverId, assignmentId: primary.id, candidates, offenceAt };
  if (relevant.some((a) => a.evidence === 'inferred')) {
    return result({
      ...suggestion,
      status: 'manual_review',
      method: 'none',
      confidence: 'low',
      reason: `The assignment of this driver to ${vehicle} was carried over when assignment history began, so its start date is assumed. Confirm the assignment dates or confirm the driver.`,
    });
  }
  const coversDay = !offenceAt && relevant.some((a) => ms(a.startsAt) <= day.from && endMs(a) >= day.to);
  if (!offenceAt && !coversDay) {
    return result({
      ...suggestion,
      status: 'manual_review',
      method: 'none',
      confidence: 'low',
      reason: `The assignment of ${vehicle} started or ended during ${input.offenceDate}, and the notice has no offence time. Add the time from the notice or confirm the driver.`,
    });
  }
  if (!input.noticeVerified) {
    return result({
      ...suggestion,
      status: 'unverified',
      method: 'none',
      confidence: offenceAt ? 'high' : 'medium',
      reason: `The assignment history points to one driver ${when}. Verify the notice on the official portal to link it to them.`,
    });
  }
  return result({
    ...suggestion,
    status: 'matched',
    driverId,
    method: offenceAt ? 'assignment_at_offence_time' : 'assignment_covering_offence_day',
    confidence: offenceAt ? 'high' : 'medium',
    reason: offenceAt ? `One driver was assigned to ${vehicle} ${when}.` : `One driver was assigned to ${vehicle} for the whole of ${input.offenceDate}; the notice has no offence time.`,
  });
}

/** Drivers with at least this many notices in the period are listed as repeat offenders. */
export const REPEAT_OFFENDER_THRESHOLD = 3;
export const REPEAT_OFFENDER_MONTHS = 12;
