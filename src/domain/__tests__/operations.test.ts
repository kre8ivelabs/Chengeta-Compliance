import { describe, expect, it } from 'vitest';
import { buildAlertCandidates, type CandidateRecord, type CandidateSubject } from '../alertCandidates';
import { DEFAULT_AUTOMATION_RULES, reconcileAlerts } from '../alerts';
import { DEFAULT_POLICY, vehicleRequirementLevels } from '../compliance/policy';
import { evaluate } from '../compliance/evaluate';
import { csvToObjects, parseCsv, toCsv } from '../csv';
import { buildMatchIndex, matchVehicle, validateTollRow } from '../tolls';
import { CLAIM_FLOW } from '../claims';

const TODAY = new Date('2026-06-01T08:00:00Z');
const day = (n: number) => new Date(Date.UTC(2026, 5, 1 + n)).toISOString().slice(0, 10);
const rec = (id: string, category: CandidateRecord['category'], days: number, extra: Partial<CandidateRecord> = {}): CandidateRecord => ({
  id,
  category,
  expiryDate: day(days),
  verification: 'verified',
  documentCount: 1,
  reference: id.toUpperCase(),
  details: {},
  ...extra,
});
const subject = (records: CandidateRecord[]): CandidateSubject => ({
  vehicleId: 'v1',
  driverId: null,
  label: 'HT-001',
  items: evaluate(records, vehicleRequirementLevels(DEFAULT_POLICY, 'Passenger vehicle', undefined), DEFAULT_POLICY, TODAY).items,
});
const build = (records: CandidateRecord[]) => buildAlertCandidates({ subjects: [subject(records)], failedInspections: [], unmatched: [] }, DEFAULT_POLICY, TODAY, (c) => c);

describe('buildAlertCandidates', () => {
  it('raises a missing-requirement alert for each absent mandatory record', () => {
    const c = build([rec('r1', 'vehicle_licence', 200), rec('r2', 'insurance', 200)]);
    expect(c.filter((x) => x.kind === 'missing_requirement').map((x) => x.category)).toEqual(['roadworthiness']);
  });
  it('raises one renewal alert per record at the right stage, including after expiry', () => {
    const c = build([rec('r1', 'vehicle_licence', 25), rec('r2', 'insurance', -3), rec('r3', 'roadworthiness', 200)]);
    const renewals = c.filter((x) => x.kind === 'renewal_due');
    expect(renewals.map((x) => [x.sourceId, x.stage])).toEqual([
      ['r1', 30],
      ['r2', 'after_expiry'],
    ]);
  });
  it('flags pending, rejected, undocumented and unpaid records separately', () => {
    const c = build([
      rec('r1', 'vehicle_licence', 200, { verification: 'pending' }),
      rec('r2', 'insurance', 200, { verification: 'rejected', rejectionReason: 'Illegible' }),
      rec('r3', 'roadworthiness', 200, { documentCount: 0, details: { paymentStatus: 'outstanding' } }),
    ]);
    expect(c.map((x) => x.kind).sort()).toEqual(['missing_document', 'outstanding_payment', 'pending_verification', 'rejected_document']);
  });
  it('produces a single alert per toll account for unmatched transactions', () => {
    const c = buildAlertCandidates({ subjects: [], failedInspections: [], unmatched: [{ accountId: 'a1', accountLabel: 'ICEcash', count: 40, oldestDate: day(-20) }] }, DEFAULT_POLICY, TODAY, (x) => x);
    expect(c).toHaveLength(1);
    expect(c[0]?.sourceId).toBe('account:a1');
  });
  it('does not duplicate alerts when a record moves to a later stage', () => {
    const rules = DEFAULT_AUTOMATION_RULES;
    const ctx = (now: Date) => ({ organisationId: 'o', now, newId: () => Math.random().toString(36), assigneeFor: () => null });
    const first = reconcileAlerts([], build([rec('r1', 'vehicle_licence', 25), rec('r2', 'insurance', 200), rec('r3', 'roadworthiness', 200)]), rules, ctx(TODAY));
    const later = buildAlertCandidates({ subjects: [subject([rec('r1', 'vehicle_licence', 5), rec('r2', 'insurance', 200), rec('r3', 'roadworthiness', 200)])], failedInspections: [], unmatched: [] }, DEFAULT_POLICY, TODAY, (c) => c);
    const second = reconcileAlerts(first.alerts, later, rules, ctx(TODAY));
    expect(second.alerts.filter((a) => a.sourceId === 'r1')).toHaveLength(1);
    expect(second.alerts.find((a) => a.sourceId === 'r1')?.stage).toBe(7);
  });
  it('auto-resolves the renewal alert when the record is renewed (new id, old one superseded)', () => {
    const ctx = { organisationId: 'o', now: TODAY, newId: () => Math.random().toString(36), assigneeFor: () => null };
    const first = reconcileAlerts([], build([rec('r1', 'vehicle_licence', 10), rec('r2', 'insurance', 200), rec('r3', 'roadworthiness', 200)]), DEFAULT_AUTOMATION_RULES, ctx);
    const renewed = reconcileAlerts(first.alerts, build([rec('r9', 'vehicle_licence', 375), rec('r2', 'insurance', 200), rec('r3', 'roadworthiness', 200)]), DEFAULT_AUTOMATION_RULES, ctx);
    const old = renewed.alerts.find((a) => a.sourceId === 'r1');
    expect(old?.status).toBe('resolved');
    expect(old?.history.map((h) => h.action)).toEqual(['created', 'auto_resolved']);
  });
});

describe('csv', () => {
  it('parses quoted fields, escaped quotes and CRLF', () => {
    expect(parseCsv('a,b\r\n"x, y","he said ""hi"""\r\n')).toEqual([
      ['a', 'b'],
      ['x, y', 'he said "hi"'],
    ]);
  });
  it('normalises headers', () => {
    expect(csvToObjects('Card Number,Amount\nTC-1,5').rows[0]).toEqual({ card_number: 'TC-1', amount: '5' });
  });
  it('neutralises spreadsheet formulas on export', () => {
    expect(toCsv(['a'], [['=SUM(A1)'], ['-5']])).toBe("a\r\n'=SUM(A1)\r\n-5");
  });
});

describe('toll import and matching', () => {
  const ok = { reference: 'ICX1', date: '2026-05-30', location: 'Norton', registration: 'AAB 1234', card_number: '', category: 'toll', amount: '10', currency: 'USD' };
  it('accepts a valid row', () => {
    expect(validateTollRow(ok, 'acc', TODAY).input?.amount).toEqual({ amount: 10, currency: 'USD' });
  });
  it('rejects bad dates, amounts, currencies and future dates', () => {
    expect(validateTollRow({ ...ok, date: '30/05/2026' }, 'acc', TODAY).messages[0]).toMatch(/YYYY-MM-DD/);
    expect(validateTollRow({ ...ok, amount: '-1' }, 'acc', TODAY).messages[0]).toMatch(/greater than zero/);
    expect(validateTollRow({ ...ok, currency: 'EUR' }, 'acc', TODAY).messages[0]).toMatch(/USD, ZWG/);
    expect(validateTollRow({ ...ok, date: '2026-07-01' }, 'acc', TODAY).messages[0]).toMatch(/future/);
  });
  it('matches by card first, then registration, ignoring spacing', () => {
    const idx = buildMatchIndex([{ id: 'v1', registration: 'AAB 1234' }, { id: 'v2', registration: 'ACD 9999' }], [{ vehicleId: 'v2', reference: 'TC-2026-1' }]);
    expect(matchVehicle({ registration: 'aab1234', cardNumber: null }, idx)).toBe('v1');
    expect(matchVehicle({ registration: 'AAB 1234', cardNumber: 'TC 2026 1' }, idx)).toBe('v2');
    expect(matchVehicle({ registration: 'ZZZ 0000', cardNumber: null }, idx)).toBeNull();
  });
});

describe('claim flow', () => {
  it('closed and withdrawn claims are final', () => {
    expect(CLAIM_FLOW.closed).toEqual([]);
    expect(CLAIM_FLOW.withdrawn).toEqual([]);
    expect(CLAIM_FLOW.reported).not.toContain('settled');
  });
});
