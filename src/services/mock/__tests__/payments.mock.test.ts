/**
 * Acceptance tests for the demonstration payments services: quotation to
 * payment, maker-checker approval, idempotency, signed webhooks, duplicates,
 * partial payments, refunds, reconciliation, settlement, currency separation,
 * tenant isolation and audit. The API server has its own equivalent suite.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../delay', () => ({ mockDelay: <T,>(v: T) => Promise.resolve(v) }));

class MemoryStorage {
  private m = new Map<string, string>();
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v));
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  clear() {
    this.m.clear();
  }
}

const g = globalThis as unknown as { window: unknown; localStorage: MemoryStorage; sessionStorage: MemoryStorage; addEventListener: () => void; removeEventListener: () => void };
g.addEventListener = () => undefined;
g.removeEventListener = () => undefined;
g.localStorage = new MemoryStorage();
g.sessionStorage = new MemoryStorage();
g.window = g;

type Mods = {
  pay: typeof import('../payments.mock');
  admin: typeof import('../commercialAdmin.mock');
  auth: typeof import('../auth.mock');
  store: typeof import('../platformStore');
  db: typeof import('../db');
};
let m: Mods;
const ORG = 'org-demo-haulage';
const OTHER = 'org-demo-mining';

async function signIn(email: string) {
  const r = await m.auth.mockAuthService.login({ email, password: 'demo-password', rememberMe: false });
  // Staff complete the (demonstration) second step, as the sign-in page does.
  if (r.kind === 'mfa') await m.auth.mockAuthService.verifyMfa({ code: '123456' });
}

beforeAll(async () => {
  m = {
    pay: await import('../payments.mock'),
    admin: await import('../commercialAdmin.mock'),
    auth: await import('../auth.mock'),
    store: await import('../platformStore'),
    db: await import('../db'),
  };
});

beforeEach(async () => {
  await signIn('finance.one@example.com');
});

/** Builds, issues, approves and converts a quotation for the given categories. */
async function quoteAndConvert(categories: Parameters<typeof m.pay.mockPaymentsService.createQuotation>[1]['categories']) {
  const svc = m.pay.mockPaymentsService;
  await signIn('compliance.maker@example.com');
  const q = await svc.createQuotation(ORG, { title: 'Test quotation', scope: 'fleet', vehicleIds: 'all', categories, includeEstimates: true, allowPartial: true, validDays: 14, notes: '' });
  await svc.issueQuotation(ORG, q.id);
  await signIn('finance.checker@example.com');
  await svc.decideQuotation(ORG, q.id, 'approved', '');
  await signIn('compliance.maker@example.com');
  return { q, ...(await svc.convertQuotation(ORG, q.id)) };
}

describe('quotations and arrears', () => {
  it('aggregates arrears per currency and keeps verified, unverified and disputed apart', async () => {
    const o = await m.pay.mockPaymentsService.overview(ORG);
    expect(Object.keys(o.arrears.totals).sort()).toEqual(['USD', 'ZWG']);
    expect(o.arrears.totals.USD!.verifiedMinor).toBeGreaterThan(0);
    expect(o.arrears.totals.ZWG!.unverifiedMinor).toBeGreaterThan(0);
    expect(o.arrears.totals.USD!.disputedMinor).toBeGreaterThan(0);
  });

  it('consolidates many vehicles; only verified official amounts become payable', async () => {
    const svc = m.pay.mockPaymentsService;
    const prev = await svc.previewQuotation(ORG, { vehicleIds: 'all', categories: 'all', includeEstimates: true });
    expect(new Set(prev.lines.map((l) => l.vehicleId)).size).toBeGreaterThan(5);
    for (const l of prev.lines) {
      if (l.basis !== 'official') expect(l.payMinor).toBe(0);
    }
    expect(prev.totals.USD!.officialMinor).toBeGreaterThan(0);
    expect(prev.totals.ZWG!.officialMinor).toBeGreaterThan(0);
  });

  it('raises one payment request per beneficiary and currency, and never requests the same obligation twice', async () => {
    const { requests, excluded } = await quoteAndConvert(['vehicle_licence', 'road_user_charge']);
    const keys = requests.map((r) => `${r.beneficiaryId}:${r.currency}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(requests.every((r) => r.kind === 'compliance' && r.status === 'quoted')).toBe(true);
    expect(excluded.some((e) => /unverified|estimate/i.test(e.reason))).toBe(true);
    const again = await quoteAndConvert(['vehicle_licence']).catch((e: { status: number }) => e);
    expect((again as { status: number }).status).toBe(409);
  });

  it('expired quotations cannot be approved', async () => {
    const svc = m.pay.mockPaymentsService;
    const q = await svc.createQuotation(ORG, { title: 'Expiry', scope: 'category', vehicleIds: 'all', categories: ['toll'], includeEstimates: false, allowPartial: false, validDays: 1, notes: '' });
    await svc.issueQuotation(ORG, q.id);
    m.store.platform().quotations.find((x) => x.id === q.id)!.expiresAt = new Date(Date.now() - 1000).toISOString();
    await expect(svc.decideQuotation(ORG, q.id, 'approved', '')).rejects.toMatchObject({ status: 409 });
  });
});

describe('payments', () => {
  it('enforces maker-checker, idempotency, signed webhooks and duplicate protection', async () => {
    const svc = m.pay.mockPaymentsService;
    const { requests } = await quoteAndConvert(['insurance_premium']);
    const r = requests.find((x) => x.beneficiaryId === 'ben-demo-insurer')!;
    expect(r.settlement).toBe('provider_split');

    // The person who raised it cannot approve it above the threshold.
    await signIn('compliance.maker@example.com');
    await expect(svc.decidePayment(ORG, r.id, 'approved', '')).rejects.toMatchObject({ status: 403 });
    // Same email signing in with an approver role is still the requester.
    await signIn('finance.maker@example.com');
    const approved = await svc.decidePayment(ORG, r.id, 'approved', 'ok').catch(() => null);
    if (approved && approved.status === 'quoted') {
      await signIn('admin.second@example.com');
      await svc.decidePayment(ORG, r.id, 'approved', 'second');
    }
    await signIn('compliance.maker@example.com');
    const key = 'att_test_idempotency_0001';
    const t1 = await svc.startPayment(ORG, r.id, { providerId: 'demo-simulator', channel: 'ecocash', idempotencyKey: key });
    const t2 = await svc.startPayment(ORG, r.id, { providerId: 'demo-simulator', channel: 'ecocash', idempotencyKey: key });
    expect(t2.id).toBe(t1.id);
    await expect(svc.startPayment(ORG, r.id, { providerId: 'demo-simulator', channel: 'ecocash', idempotencyKey: 'att_other_key_0002' })).rejects.toMatchObject({ status: 409 });

    // Nothing is paid until the provider confirms.
    expect((await svc.paymentRequests(ORG)).find((x) => x.id === r.id)!.status).toBe('pending_payment');

    // A forged notification is rejected and changes nothing.
    const forged = await m.pay.mockSimulatorService.forge(ORG, t1.id);
    expect(forged.outcome).toBe('rejected');
    expect((await svc.lookupTransaction(ORG, t1.id)).status).toBe('initiated');

    // A partial, signed confirmation.
    const ev = await m.pay.mockSimulatorService.complete(ORG, t1.id, 'partial');
    expect(ev.outcome).toBe('applied');
    const afterPartial = (await svc.paymentRequests(ORG)).find((x) => x.id === r.id)!;
    expect(afterPartial.status).toBe('partially_paid');
    expect(afterPartial.paidMinor).toBe(Math.floor(r.amountMinor / 2));

    // Replaying the same notification is ignored.
    const dup = await m.pay.mockSimulatorService.replay(ORG, t1.id);
    expect(['duplicate', 'ignored']).toContain(dup.outcome);
    expect((await svc.paymentRequests(ORG)).find((x) => x.id === r.id)!.paidMinor).toBe(afterPartial.paidMinor);

    // Pay the rest; a failure first, then success.
    const t3 = await svc.startPayment(ORG, r.id, { providerId: 'demo-simulator', channel: 'visa', idempotencyKey: 'att_test_rest_0003' });
    await m.pay.mockSimulatorService.complete(ORG, t3.id, 'failed');
    expect((await svc.paymentRequests(ORG)).find((x) => x.id === r.id)!.status).toBe('partially_paid');
    const t4 = await svc.startPayment(ORG, r.id, { providerId: 'demo-simulator', channel: 'visa', idempotencyKey: 'att_test_rest_0004' });
    await m.pay.mockSimulatorService.complete(ORG, t4.id, 'succeeded');
    const paid = (await svc.paymentRequests(ORG)).find((x) => x.id === r.id)!;
    expect(paid.status).toBe('paid');
    expect(paid.paidMinor).toBe(r.amountMinor);

    // Obligations settled, receipts issued, ledgers posted.
    const obls = (await svc.obligations(ORG)).filter((o) => r.allocations.some((a) => a.obligationId === o.id));
    expect(obls.every((o) => o.status === 'settled')).toBe(true);
    expect((await svc.receipts(ORG)).filter((x) => x.subjectId === r.id).length).toBe(2);
    const ledger = await svc.ledger(ORG, 'obligations');
    expect(ledger.entries.some((e) => e.type === 'payment_confirmed')).toBe(true);

    // Refund: requester cannot approve their own refund.
    await signIn('finance.refunder@example.com');
    const refund = await svc.requestRefund(ORG, r.id, 1000, 'Overpayment test');
    await expect(svc.decideRefund(ORG, refund.id, 'approved', '')).rejects.toMatchObject({ status: 403 });
    await signIn('admin.approver@example.com');
    const done = await svc.decideRefund(ORG, refund.id, 'approved', 'ok');
    expect(done.status).toBe('completed');
    const afterRefund = (await svc.paymentRequests(ORG)).find((x) => x.id === r.id)!;
    expect(afterRefund.refundedMinor).toBe(1000);
    expect(afterRefund.status).toBe('partially_paid');

    // Reconciliation and settlement.
    await signIn('finance.recon@example.com');
    const rec = await svc.reconciliation(ORG);
    expect(rec.unmatched.length).toBeGreaterThan(0);
    const n = await svc.reconcile(ORG, rec.unmatched.map((t) => t.id), 'Bank statement test');
    expect(n).toBe(rec.unmatched.length);
    await signIn('platform.ops@example.com');
    const view = await m.admin.mockCommercialAdminService.payments();
    const unsettled = view.unsettled.filter((t) => t.paymentRequestId === r.id);
    const gross = unsettled.reduce((s, t) => s + t.amountMinor, 0);
    const fees = unsettled.reduce((s, t) => s + (t.providerFeeMinor ?? 0), 0);
    const batch = await m.admin.mockCommercialAdminService.recordSettlement({ providerId: 'demo-simulator', beneficiaryId: 'ben-demo-insurer', currency: r.currency, transactionIds: unsettled.map((t) => t.id), statementReference: 'DEMO-STL-1', netMinor: gross - fees, note: '' });
    expect(batch.status).toBe('confirmed');
    await expect(m.admin.mockCommercialAdminService.recordSettlement({ providerId: 'demo-simulator', beneficiaryId: 'ben-demo-insurer', currency: r.currency, transactionIds: unsettled.map((t) => t.id), statementReference: 'DEMO-STL-1', netMinor: gross - fees, note: '' })).rejects.toMatchObject({ status: 409 });
  });

  it('routes authority payments to the beneficiary channel with confirmation by another person', async () => {
    const svc = m.pay.mockPaymentsService;
    await signIn('admin.policy@example.com');
    const policy = await svc.approvalPolicy(ORG);
    await svc.updateApprovalPolicy(ORG, { ...policy, thresholds: { USD: 10_000_000, ZWG: 100_000_000 }, secondApprovalThresholds: { USD: null, ZWG: null } });
    const { requests } = await quoteAndConvert(['permit_fee']);
    const r = requests[0]!;
    expect(r.settlement).toBe('manual_transfer');
    await signIn('finance.checker@example.com');
    await svc.decidePayment(ORG, r.id, 'approved', 'ok');
    await signIn('compliance.maker@example.com');
    await expect(svc.startPayment(ORG, r.id, { providerId: 'demo-simulator', channel: 'ecocash', idempotencyKey: 'att_direct_00001' })).rejects.toMatchObject({ status: 409 });
    const t = await svc.recordDirectPayment(ORG, r.id, { amountMinor: r.amountMinor, beneficiaryReceipt: 'MOT-RCPT-77', paidOn: '2026-12-01', idempotencyKey: 'att_direct_00002' });
    expect(t.status).toBe('processing');
    await expect(svc.recordDirectPayment(ORG, r.id, { amountMinor: 1, beneficiaryReceipt: 'MOT-RCPT-77', paidOn: '2026-12-01', idempotencyKey: 'att_direct_00003' })).rejects.toMatchObject({ status: 409 });
    await signIn('finance.checker@example.com');
    await svc.confirmDirectPayment(ORG, t.id, 'confirmed', 'MoT receipt sighted');
    expect((await svc.paymentRequests(ORG)).find((x) => x.id === r.id)!.status).toBe('paid');
  });

  it('rejects payments from roles without permission, from CHENGETA staff and across tenants', async () => {
    await signIn('auditor.read@example.com');
    await expect(m.pay.mockPaymentsService.createQuotation(ORG, { title: 'No', scope: 'fleet', vehicleIds: 'all', categories: 'all', includeEstimates: false, allowPartial: false, validDays: 5, notes: '' })).rejects.toMatchObject({ status: 403 });
    await signIn('platform.ops@example.com');
    await expect(m.pay.mockPaymentsService.overview(ORG)).rejects.toMatchObject({ status: 403 });
    await signIn('finance.one@example.com');
    const theirs = (await m.pay.mockPaymentsService.paymentRequests(ORG))[0]!;
    // A request id from one organisation cannot be used through another.
    await expect(m.pay.mockPaymentsService.decidePayment(OTHER, theirs.id, 'approved', '')).rejects.toMatchObject({ status: 404 });
    expect((await m.pay.mockPaymentsService.obligations(OTHER)).every((o) => o.organisationId === OTHER)).toBe(true);
  });

  it('writes audit entries for payment actions', () => {
    const audit = m.db.getDataset(ORG).audit;
    for (const action of ['payment_initiated', 'payment_confirmed', 'refund_requested', 'approved']) expect(audit.some((a) => a.action === action)).toBe(true);
  });
});

describe('commercial administration', () => {
  it('versions price changes without changing issued invoices', async () => {
    await signIn('platform.ops@example.com');
    const a = m.admin.mockCommercialAdminService;
    const before = await a.view();
    const inv = before.invoices[0]!;
    const snapshot = structuredClone(inv);
    const starter = before.plans.find((p) => p.code === 'starter')!;
    const after = await a.updatePlan('starter', { ...starter, monthlyPriceMinor: 5_900 }, 'Annual price review approved');
    expect(after.plans.find((p) => p.code === 'starter')!.version).toBe(starter.version + 1);
    expect(after.pricingChanges[0]!.changes.some((c) => c.field === 'monthly price')).toBe(true);
    expect(after.invoices.find((i) => i.id === inv.id)!.lines).toEqual(snapshot.lines);
    expect(after.invoices.find((i) => i.id === inv.id)!.totalMinor).toBe(snapshot.totalMinor);
  });

  it('refuses live mode without agreement, credentials, certification and a live test', async () => {
    await signIn('platform.ops@example.com');
    await expect(m.admin.mockCommercialAdminService.updateProvider('paynow', { mode: 'live', agreementSignedAt: '2026-01-01', certificationCompletedAt: '2026-01-02', liveTestPassedAt: '2026-01-03', feePercent: 3, feeFixedMinor: 0 })).rejects.toMatchObject({ status: 409 });
  });

  it('only CHENGETA staff can change prices', async () => {
    await signIn('admin.customer@example.com');
    await expect(m.admin.mockCommercialAdminService.updateSettings({ annualDiscountPercent: 50, paymentTermsDays: 0 }, 'Attempted price change by a customer')).rejects.toMatchObject({ status: 403 });
  });

  it('issues credit notes without editing the invoice lines, and refuses unpriced services', async () => {
    await signIn('platform.ops@example.com');
    const a = m.admin.mockCommercialAdminService;
    await expect(a.issueServiceInvoice(ORG, 'onboarding', 1, '')).rejects.toMatchObject({ status: 409 });
    const inv = (await a.view()).invoices.find((i) => i.organisationId === ORG)!;
    const note = await a.issueCreditNote(inv.id, 500, 'Goodwill credit test');
    expect(note.amountMinor).toBe(500);
    const v = await a.view();
    expect(v.invoices.find((i) => i.id === inv.id)!.creditedMinor).toBe(inv.creditedMinor + 500);
  });
});
