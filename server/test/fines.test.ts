import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decryptSecret } from '../src/secrets.ts';
import { syncAlerts } from '../src/alerts.ts';
import { createOrg, setup, signIn, testEnv, type Fixture } from './helpers.ts';

const KEY = randomBytes(32).toString('base64');
const { db, app } = setup({ PROVIDER_SECRET_KEY: KEY });
type Session = Awaited<ReturnType<typeof signIn>>;
let a: Fixture;
let b: Fixture;
let manager: Session; // compliance_manager: write + verify
let finance: Session; // finance_officer: verify + pay
let admin: Session; // organisation_admin: everything
let auditor: Session;
let other: Session;
let registration: string;

const ikey = () => `test-${randomBytes(12).toString('hex')}`;
let seq = 0;
const notice = (over: Record<string, unknown> = {}) => ({
  noticeReference: `ZRP-${Date.now()}-${++seq}`,
  registration,
  offenceDescription: 'Exceeding the speed limit',
  offenceDate: '2026-11-02',
  noticeDate: '2026-11-03',
  location: 'Harare CBD',
  amount: { amount: 30, currency: 'USD' },
  ...over,
});

async function verifiedNotice(over: Record<string, unknown> = {}) {
  const c = await manager.post('/fines/notices', notice(over));
  expect(c.status).toBe(201);
  const v = await manager.post(`/fines/notices/${c.body.data.id}/verify`, { amountVerified: true });
  expect(v.status).toBe(200);
  return v.body.data as { id: string; noticeReference: string };
}

beforeAll(async () => {
  a = await createOrg(db);
  b = await createOrg(db);
  manager = await signIn(app, a.users.compliance_manager, a.orgId);
  finance = await signIn(app, a.users.finance_officer, a.orgId);
  admin = await signIn(app, a.users.organisation_admin, a.orgId);
  auditor = await signIn(app, a.users.auditor, a.orgId);
  other = await signIn(app, b.users.organisation_admin, b.orgId);
  registration = (await db.vehicle.findUniqueOrThrow({ where: { id: a.vehicleId } })).registration;
});
afterAll(() => db.$disconnect());

describe('traffic fine notices', () => {
  it('records a notice as unverified, matches the vehicle and rejects duplicates', async () => {
    const body = notice();
    const r = await manager.post('/fines/notices', body);
    expect(r.status).toBe(201);
    expect(r.body.data).toMatchObject({ verification: 'unverified', paymentStatus: 'outstanding', vehicleId: a.vehicleId, source: 'manual' });
    expect(r.body.data.paymentBlocker).toMatch(/verif/i);
    const dup = await manager.post('/fines/notices', { ...body, noticeReference: ` ${body.noticeReference.toLowerCase()} ` });
    expect(dup.status).toBe(409);
    expect((await auditor.post('/fines/notices', notice())).status).toBe(403);
  });

  it('imports a CSV with a dry run first and skips duplicates', async () => {
    const ref = `IMP-${Date.now()}`;
    const csv = `notice_reference,registration,offence,offence_date,notice_date,amount,currency\n${ref},${registration},No licence disc,2026-10-01,2026-10-02,20,USD\n${ref},${registration},No licence disc,2026-10-01,2026-10-02,20,USD\n`;
    const dry = await manager.post('/fines/notices/import', { csv, dryRun: true });
    expect(dry.status).toBe(200);
    expect(dry.body.data).toMatchObject({ imported: 0, ready: 1, duplicates: 1 });
    const real = await manager.post('/fines/notices/import', { csv, dryRun: false });
    expect(real.body.data.imported).toBe(1);
    const n = await db.fineNotice.findFirstOrThrow({ where: { organisationId: a.orgId, noticeReference: ref } });
    expect(n.source).toBe('import');
    expect(n.verification).toBe('unverified');
  });

  it('summarises amounts per currency and never adds currencies together', async () => {
    await verifiedNotice({ amount: { amount: 500, currency: 'ZWG' } });
    const r = await manager.get('/fines/summary');
    expect(r.status).toBe(200);
    const money = r.body.data.verifiedOutstanding as Record<string, number>;
    // Each currency stays in its own bucket: the ZWG notice never inflates the USD total.
    const rows = await db.fineNotice.findMany({ where: { organisationId: a.orgId, verification: 'verified', paymentStatus: { notIn: ['paid', 'cancelled'] } } });
    const sum = (c: string) => rows.filter((x) => x.currency === c).reduce((t, x) => t + (x.amountMinor ?? 0), 0) / 100;
    expect(money.ZWG).toBe(sum('ZWG'));
    expect(money.USD).toBe(sum('USD'));
    expect(money.ZWG).toBeGreaterThanOrEqual(500);
  });

  it('exports CSV for users with reports:export and audits it', async () => {
    const r = await manager.get('/fines/export.csv');
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toMatch(/text\/csv/);
    expect(r.text.split('\n')[0]).toMatch(/notice_reference/);
    expect(await db.auditEvent.count({ where: { organisationId: a.orgId, entity: 'fine', action: 'exported' } })).toBeGreaterThan(0);
  });
});

describe('official-portal payment handoff', () => {
  it('refuses to start a payment for an unverified notice', async () => {
    const c = await manager.post('/fines/notices', notice());
    const r = await finance.post(`/fines/notices/${c.body.data.id}/payments`, {}).set('Idempotency-Key', ikey());
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('payment_not_allowed');
  });

  it('requires an Idempotency-Key and the pay permission', async () => {
    const n = await verifiedNotice();
    expect((await finance.post(`/fines/notices/${n.id}/payments`, {})).status).toBe(422);
    expect((await manager.post(`/fines/notices/${n.id}/payments`, {}).set('Idempotency-Key', ikey())).status).toBe(403);
  });

  it('replays the same attempt for the same key and blocks a second concurrent attempt', async () => {
    const n = await verifiedNotice();
    const key = ikey();
    const first = await finance.post(`/fines/notices/${n.id}/payments`, {}).set('Idempotency-Key', key);
    expect(first.status).toBe(201);
    expect(first.body.data.officialUrl).toMatch(/^https:\/\/www\.paymyfines\.gov\.zw\//);
    expect(first.body.data.notice.paymentStatus).toBe('pending_payment');
    const again = await finance.post(`/fines/notices/${n.id}/payments`, {}).set('Idempotency-Key', key);
    expect(again.status).toBe(200);
    expect(again.body.data).toMatchObject({ attemptId: first.body.data.attemptId, replayed: true });
    const second = await finance.post(`/fines/notices/${n.id}/payments`, {}).set('Idempotency-Key', ikey());
    expect(second.status).toBe(409);
    expect(await db.finePaymentAttempt.count({ where: { noticeId: n.id } })).toBe(1);
    const otherNotice = await verifiedNotice();
    expect((await finance.post(`/fines/notices/${otherNotice.id}/payments`, {}).set('Idempotency-Key', key)).status).toBe(409);
  });

  it('never marks a notice paid because the portal was opened or the user says they paid', async () => {
    const n = await verifiedNotice();
    const h = await finance.post(`/fines/notices/${n.id}/payments`, {}).set('Idempotency-Key', ikey());
    const s = await finance.post(`/fines/attempts/${h.body.data.attemptId}/status`, { status: 'awaiting_receipt' });
    expect(s.status).toBe(200);
    expect(s.body.data.paymentStatus).toBe('payment_processing');
    expect((await db.fineNotice.findUniqueOrThrow({ where: { id: n.id } })).paymentStatus).not.toBe('paid');
  });

  it('a failed attempt needs a note and returns the notice to failed', async () => {
    const n = await verifiedNotice();
    const h = await finance.post(`/fines/notices/${n.id}/payments`, {}).set('Idempotency-Key', ikey());
    expect((await finance.post(`/fines/attempts/${h.body.data.attemptId}/status`, { status: 'failed' })).status).toBe(422);
    const f = await finance.post(`/fines/attempts/${h.body.data.attemptId}/status`, { status: 'failed', note: 'Card declined on the official portal' });
    expect(f.body.data.paymentStatus).toBe('failed');
  });
});

describe('official receipts (maker-checker)', () => {
  it('the person who recorded a receipt cannot verify it; a second person can, and only then is it paid', async () => {
    const n = await verifiedNotice();
    const h = await finance.post(`/fines/notices/${n.id}/payments`, {}).set('Idempotency-Key', ikey());
    const receiptNumber = `RC-${Date.now()}`;
    const rec = await finance.post(`/fines/notices/${n.id}/receipts`, { receiptNumber, amount: { amount: 30, currency: 'USD' }, paidAt: '2026-11-10', attemptId: h.body.data.attemptId });
    expect(rec.status).toBe(201);
    expect(rec.body.data.status).toBe('pending_verification');
    expect((await db.fineNotice.findUniqueOrThrow({ where: { id: n.id } })).paymentStatus).toBe('payment_processing');
    const self = await finance.post(`/fines/receipts/${rec.body.data.id}/verification`, { decision: 'verified' });
    expect(self.status).toBe(403);
    const ok = await manager.post(`/fines/receipts/${rec.body.data.id}/verification`, { decision: 'verified' });
    expect(ok.status).toBe(200);
    expect(ok.body.data).toMatchObject({ paymentStatus: 'paid', officialReceiptRef: receiptNumber });
    const attempt = await db.finePaymentAttempt.findUniqueOrThrow({ where: { id: h.body.data.attemptId } });
    expect(attempt.status).toBe('confirmed');
    // Paid notices cannot be paid again.
    expect((await finance.post(`/fines/notices/${n.id}/payments`, {}).set('Idempotency-Key', ikey())).status).toBe(409);
  });

  it('refuses a receipt number that already settled another notice, and a future payment date', async () => {
    const n1 = await verifiedNotice();
    const n2 = await verifiedNotice();
    const num = `RC-DUP-${Date.now()}`;
    expect((await finance.post(`/fines/notices/${n1.id}/receipts`, { receiptNumber: num, amount: { amount: 30, currency: 'USD' }, paidAt: '2026-11-10' })).status).toBe(201);
    expect((await finance.post(`/fines/notices/${n2.id}/receipts`, { receiptNumber: num, amount: { amount: 30, currency: 'USD' }, paidAt: '2026-11-10' })).status).toBe(409);
    expect((await finance.post(`/fines/notices/${n2.id}/receipts`, { receiptNumber: `${num}-F`, amount: { amount: 30, currency: 'USD' }, paidAt: '2099-01-01' })).status).toBe(422);
  });

  it('a mismatched amount needs a reason; a rejected receipt returns the notice to outstanding', async () => {
    const n = await verifiedNotice();
    const rec = await finance.post(`/fines/notices/${n.id}/receipts`, { receiptNumber: `RC-M-${Date.now()}`, amount: { amount: 25, currency: 'USD' }, paidAt: '2026-11-10' });
    expect((await manager.post(`/fines/receipts/${rec.body.data.id}/verification`, { decision: 'verified' })).status).toBe(422);
    expect((await manager.post(`/fines/receipts/${rec.body.data.id}/verification`, { decision: 'rejected' })).status).toBe(422);
    const rej = await manager.post(`/fines/receipts/${rec.body.data.id}/verification`, { decision: 'rejected', reason: 'Receipt is for a different notice' });
    expect(rej.body.data.paymentStatus).toBe('outstanding');
  });
});

describe('disputes', () => {
  it('an open dispute blocks payment; an upheld dispute cancels the notice and needs an official reference', async () => {
    const n = await verifiedNotice();
    const d = await manager.post(`/fines/notices/${n.id}/disputes`, { reason: 'The vehicle was in the workshop on that date.' });
    expect(d.status).toBe(201);
    const pay = await finance.post(`/fines/notices/${n.id}/payments`, {}).set('Idempotency-Key', ikey());
    expect(pay.status).toBe(409);
    const id = d.body.data.disputes[0].id;
    // An outcome cannot skip review.
    expect((await manager.post(`/fines/disputes/${id}/status`, { status: 'upheld', note: 'ZRP accepted', officialReference: 'ZRP/HRE/123' })).status).toBe(409);
    expect((await manager.post(`/fines/disputes/${id}/status`, { status: 'under_review', note: 'Submitted to ZRP' })).status).toBe(200);
    expect((await manager.post(`/fines/disputes/${id}/status`, { status: 'upheld', note: 'ZRP accepted' })).status).toBe(422);
    const up = await manager.post(`/fines/disputes/${id}/status`, { status: 'upheld', note: 'ZRP accepted', officialReference: 'ZRP/HRE/123' });
    expect(up.status).toBe(200);
    expect(up.body.data).toMatchObject({ paymentStatus: 'cancelled', disputeStatus: 'upheld' });
  });
});

describe('provider connection', () => {
  it('lists PayMyFines as not connected with no API, and a health check reports unavailable', async () => {
    const r = await admin.get('/fines/providers');
    const p = r.body.data.find((x: { code: string }) => x.code === 'paymyfines');
    expect(p).toMatchObject({ status: 'not_connected', apiAvailable: false, credentialConfigured: false });
    const h = await admin.post('/fines/providers/paymyfines/health', {});
    expect(h.body.data).toMatchObject({ status: 'not_connected', lastHealthStatus: 'unavailable' });
  });

  it('stores credentials encrypted, never returns them, and cannot self-promote beyond Under review', async () => {
    const secret = 'issued-credential-abcdef123456';
    const r = await admin.put('/fines/providers/paymyfines/connection', { requestReview: true, credential: secret, evidence: 'Letter requested from ZRP' });
    expect(r.status).toBe(200);
    expect(r.body.data.status).toBe('under_review');
    expect(r.body.data.credentialConfigured).toBe(true);
    expect(JSON.stringify(r.body)).not.toContain(secret);
    const row = await db.fineProviderConnection.findUniqueOrThrow({ where: { organisationId_providerCode: { organisationId: a.orgId, providerCode: 'paymyfines' } } });
    expect(row.credentialCiphertext).not.toContain(secret);
    expect(decryptSecret(testEnv({ PROVIDER_SECRET_KEY: KEY }), row.credentialCiphertext!)).toBe(secret);
    expect(JSON.stringify((await admin.get('/fines/providers')).body)).not.toContain(secret);
    const again = await admin.put('/fines/providers/paymyfines/connection', { requestReview: true });
    expect(again.body.data.status).toBe('under_review');
    expect((await manager.put('/fines/providers/paymyfines/connection', { requestReview: true })).status).toBe(403);
  });

  it('refuses to store credentials when the server has no secret key', async () => {
    const plain = setup();
    const c = await createOrg(plain.db);
    const s = await signIn(plain.app, c.users.organisation_admin, c.orgId);
    const r = await s.put('/fines/providers/paymyfines/connection', { credential: 'issued-credential-abcdef123456' });
    expect(r.status).toBe(503);
    expect(r.body.code).toBe('secret_store_not_configured');
    await plain.db.$disconnect();
  });
});

describe('notifications, isolation and plan', () => {
  it('never logs email, SMS or WhatsApp as delivered when no provider is configured', async () => {
    const rows = await db.notificationAttempt.findMany({ where: { organisationId: a.orgId, subjectType: 'fine' } });
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows.filter((x) => x.channel !== 'in_app')) expect(r.status).not.toBe('delivered');
  });

  it('another organisation cannot read or act on these notices', async () => {
    const n = await verifiedNotice();
    expect((await other.get(`/fines/notices/${n.id}`)).status).toBe(404);
    expect((await other.post(`/fines/notices/${n.id}/payments`, {}).set('Idempotency-Key', ikey())).status).toBe(404);
    expect((await other.post(`/fines/notices/${n.id}/verify`, { amountVerified: true })).status).toBe(404);
    const list = await other.get('/fines/notices');
    expect(list.body.data.every((x: { organisationId: string }) => x.organisationId === b.orgId)).toBe(true);
    expect((await admin.withOrg(b.orgId).get('/fines/notices')).status).toBe(403);
  });

  it('raises an outstanding-fine alert per open notice, and none when the plan excludes fines', async () => {
    const providers = { in_app: true, email: false, sms: false, whatsapp: false };
    await syncAlerts(db, a.orgId, providers);
    const open = await db.fineNotice.count({ where: { organisationId: a.orgId, paymentStatus: { notIn: ['paid', 'cancelled'] }, disputeStatus: { notIn: ['open', 'under_review', 'upheld'] } } });
    expect(await db.alert.count({ where: { organisationId: a.orgId, kind: 'outstanding_fine', status: { not: 'resolved' } } })).toBe(open);
    const c = await createOrg(db, { modules: ['compliance_register', 'renewals'] });
    await db.fineNotice.create({ data: { organisationId: c.orgId, noticeReference: 'X-1', referenceKey: 'X1', registration: 'AAA1', offenceDescription: 'Speeding', offenceDate: '2026-11-01', noticeDate: '2026-11-02', recordedBy: 'Test', history: [] } });
    await syncAlerts(db, c.orgId, providers);
    expect(await db.alert.count({ where: { organisationId: c.orgId, kind: 'outstanding_fine' } })).toBe(0);
  });

  it('a plan without traffic fines gets 403 on every fines endpoint', async () => {
    const c = await createOrg(db, { modules: ['compliance_register'] });
    const s = await signIn(app, c.users.organisation_admin, c.orgId);
    for (const p of ['/fines/summary', '/fines/notices', '/fines/providers']) expect((await s.get(p)).status).toBe(403);
    expect((await s.post('/fines/notices', notice())).status).toBe(403);
  });
});
