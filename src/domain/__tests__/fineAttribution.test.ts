import { describe, expect, it } from 'vitest';
import { attributeFine, conflictingAssignment, offenceInstant, type AssignmentLike } from '../fineAttribution';
import { summariseFines, type FineNoticeLike } from '../fines';

const at = (local: string) => new Date(`${local}:00+02:00`).toISOString();
let seq = 0;
const asg = (driverId: string, from: string, to: string | null, over: Partial<AssignmentLike> = {}): AssignmentLike => ({
  id: `a${++seq}`,
  vehicleId: 'v1',
  driverId,
  startsAt: at(from),
  endsAt: to ? at(to) : null,
  status: 'active',
  exclusive: true,
  evidence: 'recorded',
  ...over,
});

const base = { vehicleId: 'v1', vehicleLabel: 'FL-1 · AEZ 1234', noticeVerified: true };

describe('attributeFine', () => {
  // Driver A drove v1 until 1 Nov 12:00, then driver B took over.
  const history = [asg('A', '2026-06-01T08:00', '2026-11-01T12:00'), asg('B', '2026-11-01T12:00', null)];

  it('uses the driver assigned at the offence time, not the current driver', () => {
    const r = attributeFine({ ...base, offenceDate: '2026-10-15', offenceTime: '09:30', assignments: history });
    expect(r).toMatchObject({ status: 'matched', driverId: 'A', method: 'assignment_at_offence_time', confidence: 'high', assignmentId: history[0]!.id });
    const later = attributeFine({ ...base, offenceDate: '2026-11-05', offenceTime: '09:30', assignments: history });
    expect(later).toMatchObject({ status: 'matched', driverId: 'B' });
  });

  it('handles a driver change on the offence day by the exact time', () => {
    expect(attributeFine({ ...base, offenceDate: '2026-11-01', offenceTime: '11:59', assignments: history }).driverId).toBe('A');
    // The end is exclusive: at 12:00 the vehicle belongs to the next assignment.
    expect(attributeFine({ ...base, offenceDate: '2026-11-01', offenceTime: '12:00', assignments: history }).driverId).toBe('B');
    const noTime = attributeFine({ ...base, offenceDate: '2026-11-01', assignments: history });
    expect(noTime).toMatchObject({ status: 'ambiguous', driverId: null, suggestedDriverId: null });
    expect(noTime.candidates.map((c) => c.driverId)).toEqual(['A', 'B']);
  });

  it('is unassigned before the first assignment and after the last one ended', () => {
    const before = attributeFine({ ...base, offenceDate: '2026-05-20', offenceTime: '10:00', assignments: history });
    expect(before).toMatchObject({ status: 'unassigned', driverId: null, suggestedDriverId: null });
    expect(before.reason).toMatch(/next assignment started 2026-06-01 08:00/);
    const ended = [asg('C', '2026-01-01T08:00', '2026-03-31T17:00')];
    const after = attributeFine({ ...base, offenceDate: '2026-04-02', offenceTime: '10:00', assignments: ended });
    expect(after).toMatchObject({ status: 'unassigned', driverId: null });
    expect(after.reason).toMatch(/previous assignment ended 2026-03-31 17:00/);
  });

  it('is unassigned when the vehicle has no history at all', () => {
    expect(attributeFine({ ...base, offenceDate: '2026-04-02', assignments: [] })).toMatchObject({ status: 'unassigned', driverId: null });
  });

  it('flags several possible drivers on a shared vehicle', () => {
    const shared = [asg('A', '2026-01-01T00:00', null, { exclusive: false }), asg('B', '2026-01-01T00:00', null, { exclusive: false })];
    const r = attributeFine({ ...base, offenceDate: '2026-04-02', offenceTime: '10:00', assignments: shared });
    expect(r.status).toBe('ambiguous');
    expect(r.candidates).toHaveLength(2);
  });

  it('only suggests the driver while the notice is unverified', () => {
    const r = attributeFine({ ...base, noticeVerified: false, offenceDate: '2026-10-15', offenceTime: '09:30', assignments: history });
    expect(r).toMatchObject({ status: 'unverified', driverId: null, suggestedDriverId: 'A' });
  });

  it('needs verification when the registration matches no vehicle', () => {
    expect(attributeFine({ ...base, vehicleId: null, offenceDate: '2026-10-15', assignments: history })).toMatchObject({ status: 'unverified', driverId: null, suggestedDriverId: null });
  });

  it('matches a date-only notice only when one assignment covers the whole day', () => {
    expect(attributeFine({ ...base, offenceDate: '2026-10-15', assignments: history })).toMatchObject({ status: 'matched', driverId: 'A', method: 'assignment_covering_offence_day', confidence: 'medium' });
    const partial = [asg('A', '2026-10-15T13:00', null)];
    expect(attributeFine({ ...base, offenceDate: '2026-10-15', assignments: partial })).toMatchObject({ status: 'manual_review', driverId: null, suggestedDriverId: 'A' });
  });

  it('sends inferred (carried-over) assignments to review', () => {
    const inferred = [asg('A', '2026-01-01T00:00', null, { evidence: 'inferred' })];
    expect(attributeFine({ ...base, offenceDate: '2026-10-15', offenceTime: '09:00', assignments: inferred })).toMatchObject({ status: 'manual_review', driverId: null, suggestedDriverId: 'A' });
  });

  it('ignores void assignments and other vehicles', () => {
    const rows = [asg('X', '2026-01-01T00:00', null, { status: 'void' }), asg('Y', '2026-01-01T00:00', null, { vehicleId: 'v2' })];
    expect(attributeFine({ ...base, offenceDate: '2026-10-15', offenceTime: '09:00', assignments: rows }).status).toBe('unassigned');
  });

  it('reads offence times in Central Africa Time', () => {
    expect(offenceInstant('2026-10-15', '09:30')).toBe('2026-10-15T07:30:00.000Z');
    expect(offenceInstant('2026-10-15', '25:00')).toBeNull();
    expect(offenceInstant('2026-10-15', null)).toBeNull();
  });
});

describe('conflictingAssignment', () => {
  const open = asg('A', '2026-01-01T08:00', null);
  it('forbids overlapping exclusive assignments on one vehicle', () => {
    expect(conflictingAssignment({ id: 'n', vehicleId: 'v1', startsAt: at('2026-05-01T08:00'), endsAt: null, exclusive: true }, [open])).toBe(open);
    expect(conflictingAssignment({ id: 'n', vehicleId: 'v2', startsAt: at('2026-05-01T08:00'), endsAt: null, exclusive: true }, [open])).toBeNull();
    // Back-to-back periods do not overlap.
    const closed = asg('A', '2026-01-01T08:00', '2026-02-01T08:00');
    expect(conflictingAssignment({ id: 'n', vehicleId: 'v1', startsAt: at('2026-02-01T08:00'), endsAt: null, exclusive: true }, [closed])).toBeNull();
  });
  it('lets shared assignments overlap each other but not an exclusive one', () => {
    const s1 = asg('A', '2026-01-01T08:00', null, { exclusive: false });
    expect(conflictingAssignment({ id: 'n', vehicleId: 'v1', startsAt: at('2026-05-01T08:00'), endsAt: null, exclusive: false }, [s1])).toBeNull();
    expect(conflictingAssignment({ id: 'n', vehicleId: 'v1', startsAt: at('2026-05-01T08:00'), endsAt: null, exclusive: false }, [open])).toBe(open);
    expect(conflictingAssignment({ id: 'n', vehicleId: 'v1', startsAt: at('2026-05-01T08:00'), endsAt: null, exclusive: true }, [{ ...open, status: 'void' }])).toBeNull();
  });
});

describe('summariseFines by driver', () => {
  const n = (over: Partial<FineNoticeLike>): FineNoticeLike => ({
    id: Math.random().toString(36),
    vehicleId: 'v1',
    vehicleLabel: 'FL-1',
    department: 'Ops',
    branch: 'Harare',
    noticeDate: '2026-11-03',
    offenceDate: '2026-11-02',
    amount: { amount: 20, currency: 'USD' },
    amountVerified: true,
    verification: 'verified',
    paymentStatus: 'outstanding',
    disputeStatus: 'none',
    driverId: 'A',
    driverName: 'Alice',
    attributionStatus: 'matched',
    ...over,
  });
  it('counts only matched attributions per driver and keeps currencies apart', () => {
    const s = summariseFines(
      [
        n({}),
        n({ amount: { amount: 500, currency: 'ZWG' } }),
        n({ paymentStatus: 'paid' }),
        n({ driverId: null, attributionStatus: 'unassigned' }),
        n({ driverId: null, attributionStatus: 'ambiguous' }),
        n({ driverId: null, attributionStatus: 'unverified', verification: 'unverified' }),
      ],
      new Date('2026-12-01T00:00:00Z'),
    );
    expect(s.byDriver).toHaveLength(1);
    expect(s.byDriver[0]).toMatchObject({ driverId: 'A', notices: 3, outstanding: 2, paid: 1, repeatOffender: true, verifiedOutstanding: { USD: 20, ZWG: 500 } });
    expect(s.attribution).toEqual({ matched: 3, unassigned: 1, awaitingReview: 1, needsVerification: 1 });
  });
});
