import { describe, expect, it } from 'vitest';
import type { PlanConfig } from '../../types/commercial';
import type { ApprovalRecord, Beneficiary, FeeScheduleEntry, Obligation, PaymentProvider } from '../../types/payments';
import { DEFAULT_PLANS, annualPrice, capacityMessage, downgradeBlockers, effectiveTerms, formatPlanPrice, priceLockFor, subscriptionCharge } from '../entitlements';
import { approvalBlocker, approvalsRequired, defaultApprovalPolicy } from '../payments/approval';
import { summariseArrears } from '../payments/arrears';
import { ledgerBalances, reversalOf } from '../payments/ledger';
import { assertTransition, canTransition, remainingDue, statusFromAmounts } from '../payments/lifecycle';
import { DEMO_PROVIDER_ID, defaultProviders, modeBlocker, providersFor } from '../payments/providers';
import { basisOf, buildQuotationLines, groupForPayment, partialError, quotationTotals } from '../payments/quotation';
import { paynowHash, signWebhook, verifyPaynowHash, verifyWebhookSignature } from '../payments/webhooks';
import { parseVehicleImport } from '../fleetImport';

const NOW = '2026-12-14T10:00:00.000Z';
const plan = (code: string): PlanConfig => ({ ...DEFAULT_PLANS.find((p) => p.code === code)!, updatedAt: NOW, updatedBy: 'test' });
const settings = { annualDiscountPercent: 10 };

describe('subscription pricing', () => {
  it('charges the monthly plan price within the included vehicles', () => {
    const c = subscriptionCharge(plan('starter'), null, 'monthly', { vehicles: 10, users: 3 }, settings);
    expect(c.priced).toBe(true);
    expect(c.totalMinor).toBe(5900);
    expect(c.lines).toHaveLength(1);
  });
  it('adds additional vehicles at the configured rate', () => {
    const c = subscriptionCharge(plan('starter'), null, 'monthly', { vehicles: 14, users: 3 }, settings);
    expect(c.totalMinor).toBe(5900 + 4 * 350);
    const pro = subscriptionCharge(plan('professional'), null, 'monthly', { vehicles: 32, users: 3 }, settings);
    expect(pro.totalMinor).toBe(14900 + 2 * 300);
    const bus = subscriptionCharge(plan('business'), null, 'monthly', { vehicles: 101, users: 3 }, settings);
    expect(bus.totalMinor).toBe(34900 + 250);
  });
  it('applies the configurable annual discount to the plan price only', () => {
    expect(annualPrice(plan('starter'), 10)).toBe(63720);
    expect(annualPrice(plan('professional'), 10)).toBe(160920);
    expect(annualPrice(plan('business'), 10)).toBe(376920);
    expect(annualPrice(plan('starter'), 0)).toBe(5900 * 12);
    const c = subscriptionCharge(plan('starter'), null, 'annual', { vehicles: 11, users: 1 }, settings);
    expect(c.totalMinor).toBe(63720 + 350 * 12);
  });
  it('does not price a custom-agreement plan without agreed terms', () => {
    const e = plan('enterprise');
    expect(subscriptionCharge(e, null, 'monthly', { vehicles: 500, users: 50 }, settings).priced).toBe(false);
    expect(formatPlanPrice(e, 'monthly', 10)).toBe('Custom agreement');
    const terms = { agreementReference: 'ENT-001', monthlyPriceMinor: 90000, annualPriceMinor: null, includedVehicles: 400, includedUsers: 80, additionalVehicleMinor: 150, discountPercent: 5, agreedBy: 'x', agreedAt: NOW };
    const c = subscriptionCharge(e, terms, 'monthly', { vehicles: 402, users: 10 }, settings);
    expect(c.totalMinor).toBe(Math.round((90000 + 300) * 0.95));
  });
  it('treats users as a hard limit and extra vehicles as chargeable', () => {
    const t = effectiveTerms(plan('starter'), null);
    expect(capacityMessage('Starter', t, { vehicles: 10, users: 5 }, { vehicles: 5 })).toBeNull();
    expect(capacityMessage('Starter', t, { vehicles: 10, users: 5 }, { users: 1 })).toMatch(/up to 5 users/);
    expect(capacityMessage('X', { ...t, additionalVehicleMinor: null }, { vehicles: 10, users: 1 }, { vehicles: 1 })).toMatch(/no more can be added/);
  });
  it('blocks downgrades that would exceed user limits or need an agreement', () => {
    expect(downgradeBlockers(plan('starter'), { vehicles: 50, users: 6 })).toHaveLength(1);
    expect(downgradeBlockers(plan('enterprise'), { vehicles: 1, users: 1 })[0]).toMatch(/custom agreement/);
  });
});

describe('payment lifecycle', () => {
  it('never jumps from draft or approved straight to paid', () => {
    expect(canTransition('draft', 'paid')).toBe(false);
    expect(canTransition('approved', 'paid')).toBe(false);
    expect(() => assertTransition('quoted', 'paid')).toThrow();
    expect(canTransition('pending_payment', 'paid')).toBe(true);
  });
  it('derives status from confirmed amounts', () => {
    expect(statusFromAmounts(1000, 400, 0)).toBe('partially_paid');
    expect(statusFromAmounts(1000, 1000, 0)).toBe('paid');
    expect(statusFromAmounts(1000, 1000, 1000)).toBe('refunded');
    expect(statusFromAmounts(1000, 0, 0)).toBeNull();
    expect(remainingDue(1000, 400, 0)).toBe(600);
  });
});

describe('approval policy', () => {
  const policy = defaultApprovalPolicy(NOW);
  const req = (amountMinor: number, approvals: ApprovalRecord[] = []) => ({ amountMinor, currency: 'USD' as const, requestedByEmail: 'maker@x', approvals });
  it('lets the requester approve small payments only', () => {
    expect(approvalBlocker(policy, req(10_000), { email: 'maker@x', role: 'finance_officer' })).toBeNull();
    expect(approvalBlocker(policy, req(60_000), { email: 'maker@x', role: 'finance_officer' })).toMatch(/Separation of duties/);
    expect(approvalBlocker(policy, req(60_000), { email: 'checker@x', role: 'finance_officer' })).toBeNull();
  });
  it('rejects roles outside the policy and double approvals', () => {
    expect(approvalBlocker(policy, req(100), { email: 'a@x', role: 'fleet_manager' })).toMatch(/role/);
    const done: ApprovalRecord[] = [{ by: 'A', byEmail: 'a@x', role: 'organisation_admin', at: NOW, decision: 'approved', note: '' }];
    expect(approvalBlocker(policy, req(600_000, done), { email: 'a@x', role: 'organisation_admin' })).toMatch(/already approved/);
  });
  it('needs two approvers above the second threshold', () => {
    expect(approvalsRequired(policy, 400_000, 'USD')).toBe(1);
    expect(approvalsRequired(policy, 600_000, 'USD')).toBe(2);
  });
});

const ben = (id: string, settlement: Beneficiary['settlement'], extra: Partial<Beneficiary> = {}): Beneficiary => ({ id, name: id, type: 'authority', settlement, providerId: null, arrangementReference: null, instructions: '', currencies: ['USD', 'ZWG'], active: true, demonstration: false, ...extra });
const obligation = (o: Partial<Obligation>): Obligation => ({
  id: 'o1', organisationId: 'org', vehicleId: 'v1', vehicleLabel: 'HT-001', beneficiaryId: 'zinara', category: 'vehicle_licence', description: 'Licence', reference: 'REF', amountMinor: 10_000, penaltiesMinor: 0,
  currency: 'USD', dueDate: '2026-12-01', source: 'imported_statement', sourceDetail: 'Statement', verification: 'verified', verifiedBy: 'x', verifiedAt: NOW, paidMinor: 0, status: 'outstanding', createdAt: NOW, createdBy: 'x', updatedAt: NOW, ...o,
});

describe('quotations', () => {
  const bens = [ben('zinara', 'beneficiary_channel'), ben('insurer', 'provider_split', { providerId: DEMO_PROVIDER_ID, arrangementReference: 'ARR-1' })];
  const vehicles = [{ id: 'v1', label: 'HT-001', type: 'Truck' }, { id: 'v2', label: 'HT-002', type: 'Truck' }];
  const obligations = [
    obligation({ id: 'o1' }),
    obligation({ id: 'o2', vehicleId: 'v2', category: 'insurance_premium', beneficiaryId: 'insurer', amountMinor: 20_000, penaltiesMinor: 1_000 }),
    obligation({ id: 'o3', vehicleId: 'v2', category: 'road_user_charge', currency: 'ZWG', amountMinor: 500_000, source: 'manual_entry', verification: 'unverified' }),
  ];
  const fees: FeeScheduleEntry[] = [{ id: 'f1', organisationId: 'org', category: 'vehicle_licence', vehicleType: null, beneficiaryId: 'zinara', description: 'Licence fee', amountMinor: 9_000, currency: 'USD', sourceNote: 'Fee notice', enteredBy: 'x', enteredAt: NOW }];

  it('marks only verified provider or statement amounts as official', () => {
    expect(basisOf('imported_statement', 'verified')).toBe('official');
    expect(basisOf('manual_entry', 'unverified')).toBe('estimate');
    expect(basisOf('chengeta_estimate', 'verified')).toBe('estimate');
  });
  it('consolidates several vehicles and categories and keeps currencies apart', () => {
    const lines = buildQuotationLines({ vehicleIds: 'all', categories: 'all', includeEstimates: false }, obligations, fees, vehicles, bens);
    expect(lines).toHaveLength(3);
    const totals = quotationTotals(lines);
    expect(totals.USD).toEqual({ officialMinor: 31_000, estimateMinor: 0, payMinor: 31_000 });
    expect(totals.ZWG).toEqual({ officialMinor: 0, estimateMinor: 500_000, payMinor: 0 });
  });
  it('adds estimates only from the fee schedule and never invents amounts', () => {
    const lines = buildQuotationLines({ vehicleIds: ['v2'], categories: ['vehicle_licence', 'permit_fee'], includeEstimates: true }, obligations, fees, vehicles, bens);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ basis: 'estimate', source: 'chengeta_estimate', amountMinor: 9_000, vehicleId: 'v2' });
  });
  it('splits payable lines by beneficiary and currency and excludes estimates', () => {
    const lines = buildQuotationLines({ vehicleIds: 'all', categories: 'all', includeEstimates: true }, obligations, fees, vehicles, bens);
    const { groups, excluded } = groupForPayment({ lines });
    expect(groups.map((g) => `${g.beneficiaryId}:${g.currency}:${g.amountMinor}`).sort()).toEqual(['insurer:USD:21000', 'zinara:USD:10000']);
    expect(excluded.length).toBeGreaterThanOrEqual(1);
  });
  it('validates partial settlement', () => {
    const line = { amountMinor: 10_000, penaltiesMinor: 0, basis: 'official' as const };
    expect(partialError(line, 5_000, true)).toBeNull();
    expect(partialError(line, 5_000, false)).toMatch(/not enabled/);
    expect(partialError(line, 20_000, true)).toMatch(/more than/);
  });
  it('reduces principal first when part of an obligation is paid', () => {
    const [l] = buildQuotationLines({ vehicleIds: 'all', categories: ['insurance_premium'], includeEstimates: false }, [obligation({ amountMinor: 10_000, penaltiesMinor: 2_000, paidMinor: 4_000, status: 'part_paid', category: 'insurance_premium' })], [], vehicles, bens);
    expect(l).toMatchObject({ amountMinor: 6_000, penaltiesMinor: 2_000, payMinor: 8_000 });
  });
});

describe('arrears register', () => {
  it('reports verified and unverified balances separately per currency', () => {
    const s = summariseArrears(
      [obligation({}), obligation({ id: 'b', verification: 'unverified', amountMinor: 3_000 }), obligation({ id: 'c', currency: 'ZWG', amountMinor: 7_000, dueDate: '2027-01-01' }), obligation({ id: 'd', status: 'settled' })],
      { vehicle: (id) => id ?? 'Org', category: (c) => c, beneficiary: (b) => b },
      '2026-12-14',
    );
    expect(s.totals.USD).toMatchObject({ verifiedMinor: 10_000, unverifiedMinor: 3_000, overdueMinor: 13_000, count: 2 });
    expect(s.totals.ZWG).toMatchObject({ verifiedMinor: 7_000, overdueMinor: 0 });
  });
});

describe('providers and settlement routing', () => {
  const providers: PaymentProvider[] = defaultProviders(NOW);
  it('starts every real provider as not configured and blocks live without evidence', () => {
    expect(providers.filter((p) => p.id !== DEMO_PROVIDER_ID).every((p) => p.mode === 'not_configured')).toBe(true);
    const paynow = providers.find((p) => p.id === 'paynow')!;
    expect(modeBlocker(paynow, 'live')).toMatch(/signed merchant agreement/);
    expect(modeBlocker({ ...paynow, agreementSignedAt: NOW, credentialsConfigured: true, certificationCompletedAt: NOW, liveTestPassedAt: NOW }, 'live')).toBeNull();
  });
  it('offers no provider for an authority without a settlement arrangement', () => {
    expect(providersFor(ben('zinara', 'beneficiary_channel'), providers, 'USD', true)).toHaveLength(0);
    expect(providersFor(ben('insurer', 'provider_split', { providerId: DEMO_PROVIDER_ID }), providers, 'USD', true)).toHaveLength(0);
    expect(providersFor(ben('insurer', 'provider_split', { providerId: DEMO_PROVIDER_ID, arrangementReference: 'A' }), providers, 'USD', true)).toHaveLength(1);
    expect(providersFor(ben('chengeta', 'chengeta_collection'), providers, 'USD', false)).toHaveLength(0);
  });
});

describe('ledgers', () => {
  it('corrects by reversal and keeps currencies apart', () => {
    const e1 = { id: '1', ledger: 'revenue' as const, organisationId: 'o', at: NOW, type: 'invoice_issued', reference: 'INV-1', description: 'Plan', debitMinor: 4900, creditMinor: 0, currency: 'USD' as const, relatedId: null, correctsEntryId: null, createdBy: 'x' };
    const e2 = { ...e1, id: '2', currency: 'ZWG' as const, debitMinor: 100 };
    const rev = { ...reversalOf(e1, NOW, 'x', 'issued in error'), id: '3', correctsEntryId: '1' };
    const b = ledgerBalances([e1, e2, rev]);
    expect(b.revenue).toEqual({ USD: 0, ZWG: 100 });
    expect(rev.creditMinor).toBe(4900);
  });
});

describe('webhook signatures', () => {
  it('accepts a valid signature and rejects tampering and replays', async () => {
    const body = JSON.stringify({ eventId: 'e1', status: 'succeeded' });
    const header = await signWebhook('secret', body, 1000);
    expect(await verifyWebhookSignature('secret', body, header, 1100)).toEqual({ valid: true });
    expect((await verifyWebhookSignature('secret', body.replace('succeeded', 'failed'), header, 1100)).valid).toBe(false);
    expect((await verifyWebhookSignature('other', body, header, 1100)).valid).toBe(false);
    expect((await verifyWebhookSignature('secret', body, header, 5000)).valid).toBe(false);
    expect((await verifyWebhookSignature('secret', body, null, 1000)).valid).toBe(false);
  });
  it('verifies a Paynow-style hash', async () => {
    const fields: [string, string][] = [['reference', 'CHG-1'], ['amount', '10.00'], ['status', 'Paid']];
    const hash = await paynowHash(fields, 'key');
    expect(await verifyPaynowHash([...fields, ['hash', hash]], 'key')).toBe(true);
    expect(await verifyPaynowHash([...fields, ['hash', hash]], 'wrong')).toBe(false);
  });
});

describe('fleet import', () => {
  it('flags duplicates inside the file and against the register', () => {
    const csv = 'fleet_number,registration,make,model,year,vehicle_type,department\nHT-1,ABC 1234,Volvo,FH,2020,Truck,Ops\nHT-2,ABC 1234,Volvo,FH,2020,Truck,Ops\nHT-3,XYZ 9999,Volvo,FH,2020,Truck,Ops';
    const r = parseVehicleImport(csv, [{ fleetNumber: 'HT-3', registration: 'QQQ 1111' } as never], { enabledTypes: ['Truck'], currentYear: 2026 });
    expect(r.counts).toMatchObject({ valid: 1, duplicate: 2 });
  });
});

describe('agreed prices', () => {
  it('a locked subscription keeps its agreed price after a catalogue change; agreements still take precedence', () => {
    const lock = priceLockFor(plan('professional'), 'Price agreed at activation (INV-1)', new Date(NOW));
    const repriced = { ...plan('professional'), monthlyPriceMinor: 19900, additionalVehicleMinor: 400, version: 3 };
    const usage = { vehicles: 32, users: 3 };
    expect(subscriptionCharge(repriced, null, 'monthly', usage, settings).totalMinor).toBe(19900 + 2 * 400);
    const locked = subscriptionCharge(repriced, null, 'monthly', usage, settings, lock);
    expect(locked.totalMinor).toBe(14900 + 2 * 300);
    expect(locked.lines[0]!.description).toMatch(/agreed price \(pricing version \d+\)/);
    // The annual price comes from the locked monthly price, less the discount once.
    expect(subscriptionCharge(repriced, null, 'annual', { vehicles: 1, users: 1 }, settings, lock).totalMinor).toBe(160920);
    // Custom terms win over a lock.
    const terms = { agreementReference: 'ENT-9', monthlyPriceMinor: 12000, annualPriceMinor: null, includedVehicles: 30, includedUsers: 15, additionalVehicleMinor: 200, discountPercent: 0, agreedBy: 'x', agreedAt: NOW };
    expect(effectiveTerms(repriced, terms, lock).monthlyPriceMinor).toBe(12000);
  });
});
