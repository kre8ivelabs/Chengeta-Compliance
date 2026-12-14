import { describe, expect, it } from 'vitest';
import { DEFAULT_POLICY, driverRequirementLevels, vehicleRequirementLevels } from '../compliance/policy';
import { daysUntil, recordStatus, reminderStage } from '../compliance/status';
import { evaluate, type EvaluableRecord } from '../compliance/evaluate';

const TODAY = new Date('2026-06-01T10:00:00Z');
const inDays = (n: number) => new Date(Date.UTC(2026, 5, 1 + n)).toISOString().slice(0, 10);
const rec = (category: EvaluableRecord['category'], days: number, verification: EvaluableRecord['verification'] = 'verified', documentCount = 1): EvaluableRecord => ({
  id: `${category}-${days}`,
  category,
  expiryDate: inDays(days),
  verification,
  documentCount,
});

describe('recordStatus', () => {
  const w = DEFAULT_POLICY.expiringWindowDays;
  it('treats expiry as overriding every verification state', () => {
    expect(recordStatus(-1, 'verified', w)).toBe('overdue');
    expect(recordStatus(-1, 'pending', w)).toBe('overdue');
    expect(recordStatus(-1, 'rejected', w)).toBe('overdue');
  });
  it('never treats an unverified upload as compliant', () => {
    expect(recordStatus(200, 'pending', w)).toBe('pending');
    expect(recordStatus(200, 'rejected', w)).toBe('rejected');
    expect(recordStatus(200, 'verified', w)).toBe('compliant');
  });
  it('flags expiry inside the window', () => {
    expect(recordStatus(w, 'verified', w)).toBe('expiring');
    expect(recordStatus(w + 1, 'verified', w)).toBe('compliant');
    expect(recordStatus(0, 'verified', w)).toBe('expiring');
  });
});

describe('daysUntil', () => {
  it('counts whole days from UTC midnight', () => {
    expect(daysUntil(inDays(0), TODAY)).toBe(0);
    expect(daysUntil(inDays(30), TODAY)).toBe(30);
    expect(daysUntil(inDays(-3), TODAY)).toBe(-3);
  });
});

describe('reminderStage', () => {
  const stages = DEFAULT_POLICY.reminderDays;
  it('maps days remaining to the nearest configured stage', () => {
    expect(reminderStage(120, stages)).toBeNull();
    expect(reminderStage(90, stages)).toBe(90);
    expect(reminderStage(61, stages)).toBe(90);
    expect(reminderStage(45, stages)).toBe(60);
    expect(reminderStage(8, stages)).toBe(14);
    expect(reminderStage(3, stages)).toBe(7);
    expect(reminderStage(0, stages)).toBe(0);
    expect(reminderStage(-1, stages)).toBe('after_expiry');
  });
});

describe('evaluate', () => {
  const truck = vehicleRequirementLevels(DEFAULT_POLICY, 'Truck', undefined);
  const fullTruck = () => [rec('vehicle_licence', 200), rec('insurance', 200), rec('roadworthiness', 200), rec('road_user_charge', 200), rec('permit', 200)];

  it('scores a fully verified, valid vehicle at 100 with low risk', () => {
    const e = evaluate(fullTruck(), truck, DEFAULT_POLICY, TODAY);
    expect(e.score).toBe(100);
    expect(e.status).toBe('compliant');
    expect(e.risk).toBe('low');
  });

  it('counts a missing mandatory record against the score and status', () => {
    const records = fullTruck().filter((r) => r.category !== 'permit');
    const e = evaluate(records, truck, DEFAULT_POLICY, TODAY);
    expect(e.score).toBeLessThan(100);
    expect(e.status).toBe('missing');
    expect(e.risk).toBe('critical');
    expect(e.counts.missing).toBe(1);
    expect(e.items.find((i) => i.category === 'permit')).toMatchObject({ status: 'missing', scored: true, score: 0 });
  });

  it('does not score optional requirements that are not held', () => {
    expect(truck.toll_card).toBe('optional');
    const e = evaluate(fullTruck(), truck, DEFAULT_POLICY, TODAY);
    expect(e.items.find((i) => i.category === 'toll_card')).toMatchObject({ scored: false });
  });

  it('scores optional requirements once held', () => {
    const e = evaluate([...fullTruck(), rec('toll_card', -5)], truck, DEFAULT_POLICY, TODAY);
    expect(e.items.find((i) => i.category === 'toll_card')).toMatchObject({ scored: true, status: 'overdue' });
    expect(e.status).toBe('overdue');
  });

  it('honours per-vehicle not-applicable overrides', () => {
    const levels = vehicleRequirementLevels(DEFAULT_POLICY, 'Truck', { permit: 'not_applicable' });
    const records = fullTruck().filter((r) => r.category !== 'permit');
    const e = evaluate(records, levels, DEFAULT_POLICY, TODAY);
    expect(e.score).toBe(100);
    expect(e.status).toBe('compliant');
  });

  it('distinguishes pending verification and rejection from compliance', () => {
    const records = fullTruck().map((r) => (r.category === 'insurance' ? { ...r, verification: 'pending' as const } : r));
    const pending = evaluate(records, truck, DEFAULT_POLICY, TODAY);
    expect(pending.status).toBe('pending');
    expect(pending.score).toBeLessThan(100);
    const rejected = evaluate(
      fullTruck().map((r) => (r.category === 'insurance' ? { ...r, verification: 'rejected' as const } : r)),
      truck,
      DEFAULT_POLICY,
      TODAY,
    );
    expect(rejected.status).toBe('rejected');
    expect(rejected.score).toBeLessThan(pending.score);
  });

  it('uses the worst record when several are current for one category', () => {
    const e = evaluate([...fullTruck(), { ...rec('permit', -2), id: 'permit-2' }], truck, DEFAULT_POLICY, TODAY);
    expect(e.items.find((i) => i.category === 'permit')?.status).toBe('overdue');
  });

  it('applies category weights', () => {
    // Insurance (weight 1.5) expired costs more than a permit (weight 1) expired.
    const ins = evaluate(fullTruck().map((r) => (r.category === 'insurance' ? rec('insurance', -1) : r)), truck, DEFAULT_POLICY, TODAY);
    const per = evaluate(fullTruck().map((r) => (r.category === 'permit' ? rec('permit', -1) : r)), truck, DEFAULT_POLICY, TODAY);
    expect(ins.score).toBeLessThan(per.score);
  });

  it('explains every scored item', () => {
    const e = evaluate(fullTruck().slice(0, 3), truck, DEFAULT_POLICY, TODAY);
    for (const i of e.items.filter((x) => x.scored && x.status !== 'compliant')) expect(i.reasons.length).toBeGreaterThan(0);
    expect(e.riskReasons.length).toBeGreaterThan(0);
  });
});

describe('driver requirements', () => {
  it('makes certificates mandatory for professional licence classes', () => {
    expect(driverRequirementLevels(DEFAULT_POLICY, ['4'], undefined).medical_certificate).toBe('optional');
    expect(driverRequirementLevels(DEFAULT_POLICY, ['2'], undefined).medical_certificate).toBe('required');
    expect(driverRequirementLevels(DEFAULT_POLICY, ['1', '4'], undefined).defensive_driving).toBe('required');
  });
});
