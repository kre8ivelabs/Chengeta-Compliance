import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createOrg, createPlatformAdmin, setup, signIn, type Fixture } from './helpers.ts';
import { signWebhook } from '../../src/domain/payments/webhooks.ts';
import { loadEnv } from '../src/env.ts';

const SECRET = 'test-simulator-signing-secret-0123456789abcdef';
const { app, db } = setup({ PAYMENT_SIMULATOR_ENABLED: 'true', PAYMENT_SIMULATOR_WEBHOOK_SECRET: SECRET });
const SPLIT = `ben-split-${randomUUID().slice(0, 6)}`;
const DIRECT = `ben-direct-${randomUUID().slice(0, 6)}`;
let a: Fixture;
let b: Fixture;

type Client = Awaited<ReturnType<typeof signIn>>;
let maker: Client; // compliance manager: records and requests
let checker: Client; // finance officer: verifies and approves
let admin: Client;
let auditor: Client;

const key = () => `k-${randomUUID()}`;
const now = () => Math.floor(Date.now() / 1000);

async function webhook(body: object, opts: { secret?: string; at?: number } = {}) {
  const raw = JSON.stringify(body);
  const header = await signWebhook(opts.secret ?? SECRET, raw, opts.at ?? now());
  return request(app).post('/api/v1/webhooks/payments/demo-simulator').set('Content-Type', 'application/json').set('Chengeta-Signature', header).send(raw);
}

/** Records and verifies an obligation, raises its request, approves it. Returns the request. */
async function approvedRequest(opts: { beneficiaryId?: string; amountMinor?: number; currency?: 'USD' | 'ZWG' } = {}) {
  const o = await maker.post('/payments/obligations', {
    beneficiaryId: opts.beneficiaryId ?? SPLIT,
    category: 'insurance_premium',
    description: 'Third-party cover',
    reference: `POL-${randomUUID().slice(0, 8)}`,
    amountMinor: opts.amountMinor ?? 20_000,
    currency: opts.currency ?? 'USD',
    dueDate: '2027-01-31',
    source: 'manual_entry',
    sourceDetail: 'Insurer renewal notice',
  });
  expect(o.status).toBe(201);
  expect((await checker.post(`/payments/obligations/${o.body.data.id}/verification`, { decision: 'verified', note: 'Checked against the insurer notice' })).status).toBe(200);
  const r = await maker.post('/payments/requests', { obligationIds: [o.body.data.id] });
  expect(r.status).toBe(201);
  const req = r.body.data.requests[0];
  const d = await checker.post(`/payments/requests/${req.id}/decision`, { decision: 'approved', note: '' });
  expect(d.status).toBe(200);
  return { request: d.body.data, obligationId: o.body.data.id as string };
}

async function start(requestId: string, k = key(), body: object = { providerId: 'demo-simulator', channel: 'ecocash' }) {
  return maker.post(`/payments/requests/${requestId}/transactions`, body).set('Idempotency-Key', k);
}

beforeAll(async () => {
  a = await createOrg(db);
  b = await createOrg(db);
  await db.beneficiary.create({ data: { id: SPLIT, name: 'Test Insurer', type: 'insurer', settlement: 'provider_split', providerId: 'demo-simulator', arrangementReference: 'ARR-TEST-1', currencies: ['USD', 'ZWG'] } });
  await db.beneficiary.create({ data: { id: DIRECT, name: 'Test Authority', type: 'authority', settlement: 'beneficiary_channel', instructions: 'Pay at the authority portal.', currencies: ['USD', 'ZWG'] } });
  maker = await signIn(app, a.users.compliance_manager, a.orgId);
  checker = await signIn(app, a.users.finance_officer, a.orgId);
  admin = await signIn(app, a.users.organisation_admin, a.orgId);
  auditor = await signIn(app, a.users.auditor, a.orgId);
});
afterAll(() => db.$disconnect());

describe('obligations and verification', () => {
  it('records amounts as unverified; the recorder cannot verify their own entry', async () => {
    const o = await checker.post('/payments/obligations', { beneficiaryId: DIRECT, category: 'vehicle_licence', description: 'Licence renewal', reference: `LIC-${randomUUID().slice(0, 6)}`, amountMinor: 5_000, currency: 'USD', dueDate: '2027-02-01', source: 'manual_entry', sourceDetail: 'Authority statement' });
    expect(o.status).toBe(201);
    expect(o.body.data.verification).toBe('unverified');
    const self = await checker.post(`/payments/obligations/${o.body.data.id}/verification`, { decision: 'verified', note: 'Looks right' });
    expect(self.status).toBe(403);
    expect(self.body.message).toMatch(/Separation of duties/);
  });

  it('refuses CHENGETA estimates as a source and duplicate references', async () => {
    const base = { beneficiaryId: DIRECT, category: 'vehicle_licence', description: 'Licence', reference: 'DUP-1', amountMinor: 100, currency: 'USD', dueDate: '2027-02-01', sourceDetail: 'Statement' };
    expect((await maker.post('/payments/obligations', { ...base, source: 'chengeta_estimate' })).status).toBe(422);
    expect((await maker.post('/payments/obligations', { ...base, source: 'manual_entry' })).status).toBe(201);
    expect((await maker.post('/payments/obligations', { ...base, source: 'manual_entry' })).status).toBe(409);
  });

  it('never makes unverified amounts payable', async () => {
    const o = await maker.post('/payments/obligations', { beneficiaryId: SPLIT, category: 'insurance_premium', description: 'Cover', reference: `U-${randomUUID().slice(0, 6)}`, amountMinor: 1_000, currency: 'USD', dueDate: '2027-02-01', source: 'manual_entry', sourceDetail: 'Quote' });
    const r = await maker.post('/payments/requests', { obligationIds: [o.body.data.id] });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('nothing_payable');
  });

  it('raises one request per beneficiary and currency, never mixing USD and ZWG, and never twice', async () => {
    const ids: string[] = [];
    for (const currency of ['USD', 'ZWG', 'USD'] as const) {
      const o = await maker.post('/payments/obligations', { beneficiaryId: SPLIT, category: 'insurance_premium', description: 'Cover', reference: `M-${randomUUID().slice(0, 6)}`, amountMinor: 1_000, currency, dueDate: '2027-02-01', source: 'manual_entry', sourceDetail: 'Quote' });
      await checker.post(`/payments/obligations/${o.body.data.id}/verification`, { decision: 'verified', note: 'Checked' });
      ids.push(o.body.data.id);
    }
    const r = await maker.post('/payments/requests', { obligationIds: ids });
    expect(r.status).toBe(201);
    const reqs = r.body.data.requests as { currency: string; amountMinor: number }[];
    expect(reqs.map((x) => `${x.currency}:${x.amountMinor}`).sort()).toEqual(['USD:2000', 'ZWG:1000']);
    const again = await maker.post('/payments/requests', { obligationIds: ids });
    expect(again.status).toBe(409);
  });
});

describe('approvals (maker-checker)', () => {
  it('stops the requester approving their own payment above the limit; another approver can', async () => {
    const o = await checker.post('/payments/obligations', { beneficiaryId: SPLIT, category: 'insurance_premium', description: 'Fleet cover', reference: `BIG-${randomUUID().slice(0, 6)}`, amountMinor: 90_000, currency: 'USD', dueDate: '2027-02-01', source: 'manual_entry', sourceDetail: 'Insurer quote' });
    await admin.post(`/payments/obligations/${o.body.data.id}/verification`, { decision: 'verified', note: 'Checked' });
    const r = await checker.post('/payments/requests', { obligationIds: [o.body.data.id] });
    const id = r.body.data.requests[0].id;
    const own = await checker.post(`/payments/requests/${id}/decision`, { decision: 'approved', note: '' });
    expect(own.status).toBe(403);
    expect(own.body.message).toMatch(/Separation of duties/);
    expect((await auditor.post(`/payments/requests/${id}/decision`, { decision: 'approved', note: '' })).status).toBe(403);
    const ok = await admin.post(`/payments/requests/${id}/decision`, { decision: 'approved', note: '' });
    expect(ok.status).toBe(200);
    expect(ok.body.data.status).toBe('pending_payment');
  });

  it('cannot start a payment before approval', async () => {
    const o = await maker.post('/payments/obligations', { beneficiaryId: SPLIT, category: 'insurance_premium', description: 'Cover', reference: `NA-${randomUUID().slice(0, 6)}`, amountMinor: 1_000, currency: 'USD', dueDate: '2027-02-01', source: 'manual_entry', sourceDetail: 'Quote' });
    await checker.post(`/payments/obligations/${o.body.data.id}/verification`, { decision: 'verified', note: 'Checked' });
    const r = await maker.post('/payments/requests', { obligationIds: [o.body.data.id] });
    const res = await start(r.body.data.requests[0].id);
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/approval/);
  });
});

describe('payment attempts', () => {
  it('requires an Idempotency-Key, and the same key returns the same transaction', async () => {
    const { request: r } = await approvedRequest();
    expect((await maker.post(`/payments/requests/${r.id}/transactions`, { providerId: 'demo-simulator', channel: 'ecocash' })).status).toBe(422);
    const k = key();
    const first = await start(r.id, k);
    expect(first.status).toBe(201);
    const second = await start(r.id, k);
    expect(second.status).toBe(200);
    expect(second.body.data.id).toBe(first.body.data.id);
    expect(second.body.replayed).toBe(true);
    // A different key while the first attempt is in flight is a duplicate attempt.
    const other = await start(r.id);
    expect(other.status).toBe(409);
    expect(other.body.code).toBe('duplicate_attempt');
  });

  it('handles the same key sent twice at once as one payment', async () => {
    const { request: r } = await approvedRequest();
    const k = key();
    const [x, y] = await Promise.all([start(r.id, k), start(r.id, k)]);
    expect([x.status, y.status].sort()).toEqual([200, 201]);
    expect(x.body.data.id).toBe(y.body.data.id);
    expect(await db.paymentTransaction.count({ where: { paymentRequestId: r.id } })).toBe(1);
  });

  it('does not mark anything paid until a signed notification arrives', async () => {
    const { request: r } = await approvedRequest();
    const t = (await start(r.id)).body.data;
    expect(t.checkoutUrl).toContain('/payments/checkout?txn=');
    await maker.post(`/payments/transactions/${t.id}/status-lookup`);
    const after = (await maker.get('/payments/requests')).body.data.find((x: { id: string }) => x.id === r.id);
    expect(after.status).toBe('pending_payment');
    expect(after.paidMinor).toBe(0);
    expect(await db.paymentReceipt.count({ where: { subjectId: r.id } })).toBe(0);
  });

  it('rejects forged and stale notifications, applies a valid one once, and ignores replays', async () => {
    const { request: r, obligationId } = await approvedRequest({ amountMinor: 30_000 });
    const t = (await start(r.id)).body.data;
    const event = { eventId: `evt-${randomUUID()}`, transactionId: t.id, status: 'succeeded' };

    const forged = await webhook(event, { secret: 'not-the-real-secret-0123456789abcdefgh' });
    expect(forged.status).toBe(401);
    const stale = await webhook(event, { at: now() - 3600 });
    expect(stale.status).toBe(401);
    expect((await db.paymentRequest.findUniqueOrThrow({ where: { id: r.id } })).paidMinor).toBe(0);

    const ok = await webhook(event);
    expect(ok.body.outcome).toBe('applied');
    const replay = await webhook(event);
    expect(replay.body.outcome).toBe('duplicate');

    const req = await db.paymentRequest.findUniqueOrThrow({ where: { id: r.id } });
    expect(req.status).toBe('paid');
    expect(req.paidMinor).toBe(30_000);
    expect(await db.paymentReceipt.count({ where: { subjectId: r.id } })).toBe(1);
    expect((await db.obligation.findUniqueOrThrow({ where: { id: obligationId } })).status).toBe('settled');
    const logged = await db.webhookEvent.findMany({ where: { eventId: event.eventId } });
    expect(logged.map((e) => e.outcome).sort()).toEqual(['applied', 'duplicate', 'rejected', 'rejected']);
    const ledger = (await maker.get('/payments/ledger?ledger=obligations')).body.data.entries.filter((e: { relatedId: string }) => e.relatedId === t.id);
    expect(ledger).toHaveLength(1);
    expect(ledger[0].creditMinor).toBe(30_000);
  });

  it('records a partial payment, then a failed attempt, then completes', async () => {
    const { request: r } = await approvedRequest({ amountMinor: 10_000 });
    const t1 = (await start(r.id)).body.data;
    await webhook({ eventId: `p-${randomUUID()}`, transactionId: t1.id, status: 'partial', amountMinor: 4_000 });
    let req = await db.paymentRequest.findUniqueOrThrow({ where: { id: r.id } });
    expect([req.status, req.paidMinor]).toEqual(['partially_paid', 4_000]);
    const t2 = (await start(r.id)).body.data;
    expect(t2.amountMinor).toBe(6_000);
    await webhook({ eventId: `f-${randomUUID()}`, transactionId: t2.id, status: 'failed', reason: 'Insufficient funds' });
    req = await db.paymentRequest.findUniqueOrThrow({ where: { id: r.id } });
    expect([req.status, req.paidMinor]).toEqual(['partially_paid', 4_000]);
    const tooMuch = await start(r.id, key(), { providerId: 'demo-simulator', channel: 'ecocash', amountMinor: 7_000 });
    expect(tooMuch.status).toBe(422);
    const t3 = (await start(r.id)).body.data;
    await webhook({ eventId: `s-${randomUUID()}`, transactionId: t3.id, status: 'succeeded' });
    req = await db.paymentRequest.findUniqueOrThrow({ where: { id: r.id } });
    expect([req.status, req.paidMinor]).toEqual(['paid', 10_000]);
    expect(await db.paymentReceipt.count({ where: { subjectId: r.id } })).toBe(2);
  });

  it('refuses providers whose integration is not built', async () => {
    const { request: r } = await approvedRequest();
    const res = await start(r.id, key(), { providerId: 'paynow', channel: 'ecocash' });
    expect(res.status).toBe(503);
    expect(res.body.code).toBe('provider_not_implemented');
  });
});

describe('direct payments to beneficiaries', () => {
  it('sends the customer to the beneficiary’s own channel, and needs a second person to confirm', async () => {
    const { request: r, obligationId } = await approvedRequest({ beneficiaryId: DIRECT, amountMinor: 2_500 });
    const viaProvider = await start(r.id);
    expect(viaProvider.status).toBe(409);
    expect(viaProvider.body.code).toBe('channel_unavailable');
    const rec = await maker.post(`/payments/requests/${r.id}/direct-payments`, { amountMinor: 2_500, beneficiaryReceipt: `RCPT-${randomUUID().slice(0, 6)}`, paidOn: '2026-12-10' }).set('Idempotency-Key', key());
    expect(rec.status).toBe(201);
    expect(rec.body.data.status).toBe('processing');
    // The maker also has payments:approve? No: the compliance manager cannot confirm; an admin who did not record it can.
    expect((await maker.post(`/payments/transactions/${rec.body.data.id}/confirmation`, { decision: 'confirmed', note: 'Seen' })).status).toBe(403);
    const ok = await admin.post(`/payments/transactions/${rec.body.data.id}/confirmation`, { decision: 'confirmed', note: 'Authority receipt sighted' });
    expect(ok.status).toBe(200);
    expect(ok.body.data.status).toBe('succeeded');
    expect((await db.paymentRequest.findUniqueOrThrow({ where: { id: r.id } })).status).toBe('paid');
    expect((await db.obligation.findUniqueOrThrow({ where: { id: obligationId } })).status).toBe('settled');
  });

  it('stops the person who recorded a direct payment from confirming it', async () => {
    const { request: r } = await approvedRequest({ beneficiaryId: DIRECT, amountMinor: 1_500 });
    const rec = await checker.post(`/payments/requests/${r.id}/direct-payments`, { amountMinor: 1_500, beneficiaryReceipt: `R-${randomUUID().slice(0, 6)}`, paidOn: '2026-12-10' }).set('Idempotency-Key', key());
    const self = await checker.post(`/payments/transactions/${rec.body.data.id}/confirmation`, { decision: 'confirmed', note: 'Mine' });
    expect(self.status).toBe(403);
  });
});

describe('refunds', () => {
  it('needs a different approver, then reopens the obligation and records ledger D', async () => {
    const { request: r, obligationId } = await approvedRequest({ amountMinor: 8_000 });
    const t = (await start(r.id)).body.data;
    await webhook({ eventId: `r-${randomUUID()}`, transactionId: t.id, status: 'succeeded' });
    const ref = await admin.post(`/payments/requests/${r.id}/refunds`, { amountMinor: 3_000, reason: 'Policy cancelled early' });
    expect(ref.status).toBe(201);
    expect((await maker.post(`/payments/requests/${r.id}/refunds`, { amountMinor: 6_000, reason: 'Too much' })).status).toBe(422);
    expect((await admin.post(`/payments/refunds/${ref.body.data.id}/decision`, { decision: 'approved', note: '' })).status).toBe(403);
    const other = await signIn(app, (await addAdmin(a.orgId)), a.orgId);
    expect((await other.post(`/payments/refunds/${ref.body.data.id}/decision`, { decision: 'approved', note: 'OK' })).status).toBe(200);
    expect((await other.post(`/payments/refunds/${ref.body.data.id}/complete`, { note: 'Insurer refund ref 991' })).status).toBe(200);
    const req = await db.paymentRequest.findUniqueOrThrow({ where: { id: r.id } });
    expect([req.status, req.refundedMinor]).toEqual(['partially_paid', 3_000]);
    const o = await db.obligation.findUniqueOrThrow({ where: { id: obligationId } });
    expect([o.status, o.paidMinor]).toEqual(['part_paid', 5_000]);
    expect(await db.ledgerEntry.count({ where: { ledger: 'refunds_adjustments', relatedId: ref.body.data.id } })).toBe(1);
  });
});

async function addAdmin(orgId: string) {
  const u = await db.user.findFirstOrThrow({ where: { memberships: { some: { organisationId: orgId, role: 'organisation_admin' } } } });
  const email = `second-admin.${randomUUID().slice(0, 6)}@test.example`;
  const created = await db.user.create({ data: { email, firstName: 'Second', lastName: 'Admin', passwordHash: u.passwordHash } });
  await db.membership.create({ data: { userId: created.id, organisationId: orgId, role: 'organisation_admin' } });
  return email;
}

describe('ledger, isolation and configuration', () => {
  it('keeps the ledger append-only at the database level', async () => {
    const e = await db.ledgerEntry.findFirstOrThrow();
    await expect(db.ledgerEntry.update({ where: { id: e.id }, data: { description: 'edited' } })).rejects.toThrow(/append-only/);
    await expect(db.ledgerEntry.delete({ where: { id: e.id } })).rejects.toThrow(/append-only/);
  });

  it('rejects mixed or unknown currencies at the database level', async () => {
    await expect(db.ledgerEntry.create({ data: { ledger: 'obligations', organisationId: a.orgId, type: 'x', reference: 'x', description: 'x', debitMinor: 1, currency: 'EUR', createdBy: 'test' } })).rejects.toThrow();
  });

  it('keeps balances per currency', async () => {
    const res = await maker.get('/payments/ledger');
    for (const perCurrency of Object.values(res.body.data.balances as Record<string, Record<string, number>>)) {
      expect(Object.keys(perCurrency).every((c) => c === 'USD' || c === 'ZWG')).toBe(true);
    }
  });

  it('hides one organisation’s payments from another, by URL or id', async () => {
    const { request: r } = await approvedRequest();
    const t = (await start(r.id)).body.data;
    const other = await signIn(app, b.users.organisation_admin, b.orgId);
    expect((await other.get('/payments/requests')).body.data).toEqual([]);
    expect((await other.post(`/payments/requests/${r.id}/decision`, { decision: 'rejected', note: 'nope' })).status).toBe(404);
    expect((await other.post(`/payments/transactions/${t.id}/status-lookup`)).status).toBe(404);
    expect((await other.post(`/payments/requests/${r.id}/transactions`, { providerId: 'demo-simulator', channel: 'ecocash' }).set('Idempotency-Key', key())).status).toBe(404);
    expect((await other.withOrg(a.orgId).get('/payments/requests')).status).toBe(403);
  });

  it('writes an audit entry for each money action', async () => {
    const actions = (await db.auditEvent.findMany({ where: { organisationId: a.orgId, entity: { in: ['payment', 'obligation', 'refund'] } }, select: { action: true } })).map((x) => x.action);
    for (const act of ['created', 'verified', 'approved', 'payment_initiated', 'payment_confirmed', 'refund_requested']) expect(actions).toContain(act);
  });

  it('lets only CHENGETA staff change providers, and refuses live mode without evidence or an integration', async () => {
    expect((await admin.put('/platform/payment-providers/paynow', { mode: 'live', agreementSignedAt: null, certificationCompletedAt: null, liveTestPassedAt: null, feePercent: null, feeFixedMinor: null })).status).toBe(403);
    const staff = await signIn(app, await createPlatformAdmin(db));
    const noEvidence = await staff.put('/platform/payment-providers/paynow', { mode: 'live', agreementSignedAt: null, certificationCompletedAt: null, liveTestPassedAt: null, feePercent: null, feeFixedMinor: null });
    expect(noEvidence.status).toBe(422);
    expect(noEvidence.body.message).toMatch(/Live payments need/);
    const listed = await staff.get('/platform/payments');
    expect(listed.status).toBe(200);
    expect(JSON.stringify(listed.body)).not.toMatch(/INTEGRATION_KEY|API_KEY|secret/i);
    const split = await staff.put('/platform/beneficiaries/ben-bad-split', { name: 'Bad', type: 'insurer', settlement: 'provider_split', providerId: 'demo-simulator', arrangementReference: null, currencies: ['USD'] });
    expect(split.status).toBe(422);
    const collect = await staff.put('/platform/beneficiaries/ben-bad-collect', { name: 'Bad', type: 'insurer', settlement: 'chengeta_collection', currencies: ['USD'] });
    expect(collect.status).toBe(422);
  });

  it('refuses the simulator in production configuration', () => {
    expect(() => loadEnv({ NODE_ENV: 'production', DATABASE_URL: 'postgresql://x/y', WEB_ORIGIN: 'https://app.example.org', PUBLIC_API_URL: 'https://api.example.org/api/v1', DOWNLOAD_SIGNING_SECRET: 'a-long-random-production-value-9f8e7d6c5b4a', PAYMENT_SIMULATOR_ENABLED: 'true', PAYMENT_SIMULATOR_WEBHOOK_SECRET: SECRET })).toThrow(/production/);
  });
});
