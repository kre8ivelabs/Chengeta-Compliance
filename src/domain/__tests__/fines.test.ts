import { describe, expect, it } from 'vitest';
import { fineNoticesCsv, normaliseNoticeReference, paymentBlocker, summariseFines, type FineNoticeLike } from '../fines';
import { DEFAULT_AUTOMATION_RULES, withDefaultRules } from '../alerts';
import { buildAlertCandidates } from '../alertCandidates';
import { createDefaultSettings } from '../settings';

const base = (over: Partial<FineNoticeLike> = {}): FineNoticeLike => ({
  id: 'n1',
  vehicleId: 'v1',
  vehicleLabel: 'F-1 · AAB 1234',
  department: 'Ops',
  branch: 'Harare',
  noticeDate: '2026-11-03',
  offenceDate: '2026-11-02',
  amount: { amount: 20, currency: 'USD' },
  amountVerified: true,
  verification: 'verified',
  paymentStatus: 'outstanding',
  disputeStatus: 'none',
  ...over,
});

describe('paymentBlocker', () => {
  it('allows payment only for a verified, undisputed, unsettled notice', () => {
    expect(paymentBlocker(base())).toBeNull();
    expect(paymentBlocker(base({ verification: 'unverified' }))).toMatch(/Verify/);
    expect(paymentBlocker(base({ disputeStatus: 'open' }))).toMatch(/dispute/);
    expect(paymentBlocker(base({ disputeStatus: 'under_review' }))).toMatch(/dispute/);
    expect(paymentBlocker(base({ paymentStatus: 'paid' }))).toMatch(/already paid/);
    expect(paymentBlocker(base({ paymentStatus: 'pending_payment' }))).toMatch(/in progress/);
    expect(paymentBlocker(base({ paymentStatus: 'failed' }))).toBeNull();
    expect(paymentBlocker(base({ disputeStatus: 'rejected' }))).toBeNull();
  });
});

describe('summariseFines', () => {
  it('keeps currencies apart and leaves unverified amounts out of the verified total', () => {
    const s = summariseFines(
      [
        base({ id: 'a' }),
        base({ id: 'b', amount: { amount: 500, currency: 'ZWG' } }),
        base({ id: 'c', amountVerified: false, amount: { amount: 99, currency: 'USD' } }),
        base({ id: 'd', verification: 'unverified' }),
        base({ id: 'e', paymentStatus: 'paid' }),
        base({ id: 'f', disputeStatus: 'open', vehicleId: null, vehicleLabel: null, department: null }),
      ],
      new Date('2026-12-15T00:00:00Z'),
    );
    // a and f are verified USD 20 each; c and d have no verified amount.
    expect(s.verifiedOutstanding).toEqual({ USD: 40, ZWG: 500 });
    expect(s.outstandingUnverifiedAmount).toBe(2);
    expect(s).toMatchObject({ total: 6, outstanding: 5, paid: 1, disputed: 1, unverified: 1 });
    expect(s.trend).toHaveLength(12);
    expect(s.trend.at(-2)).toMatchObject({ month: '2026-11', notices: 6 });
    expect(s.byVehicle.find((v) => v.vehicleId === null)?.label).toBe('Not matched to a vehicle');
    expect(s.byDepartment.find((d) => d.key === 'No department')?.notices).toBe(1);
  });
});

describe('references and export', () => {
  it('normalises references so spacing and case do not create duplicates', () => {
    expect(normaliseNoticeReference(' zrp-12 34 ')).toBe('ZRP1234');
  });
  it('neutralises spreadsheet formulas in the export', () => {
    const csv = fineNoticesCsv([{ ...base(), noticeReference: '=HYPERLINK("x")', registration: 'AAB1234', offenceDescription: 'Speeding', location: null, source: 'manual', lastVerifiedAt: null, officialReceiptRef: null }]);
    expect(csv.split('\r\n')[1]).toMatch(/^"?'=HYPERLINK/);
  });
});

describe('outstanding fine alerts', () => {
  it('adds the rule for a new alert kind to stored rule lists without overriding choices', () => {
    const stored = DEFAULT_AUTOMATION_RULES.filter((r) => r.kind !== 'outstanding_fine').map((r) => ({ ...r, enabled: false }));
    const merged = withDefaultRules(stored);
    expect(merged.find((r) => r.kind === 'outstanding_fine')).toMatchObject({ enabled: true, escalateAfterDays: 14 });
    expect(merged.filter((r) => r.kind !== 'outstanding_fine').every((r) => r.enabled === false)).toBe(true);
  });
  it('raises one alert per outstanding notice and tells the user to verify unverified ones first', () => {
    const settings = createDefaultSettings({ legalName: 'T', tradingName: 'T', registrationNumber: '', taxNumber: '', industry: 'Other', address: '', city: '', country: 'Zimbabwe', phone: '', email: '' });
    const c = buildAlertCandidates(
      { subjects: [], failedInspections: [], unmatched: [], fines: [{ id: 'n1', noticeReference: 'ZRP-1', vehicleId: 'v1', driverId: null, vehicleLabel: 'F-1', noticeDate: '2026-11-03', verified: false }] },
      settings.policy,
      new Date('2026-12-15T00:00:00Z'),
      (x) => x,
    );
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ kind: 'outstanding_fine', sourceId: 'fine:n1', vehicleId: 'v1' });
    expect(c[0]!.detail).toMatch(/official record/);
  });
});
