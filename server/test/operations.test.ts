import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createOrg, setup, signIn, type Fixture } from './helpers.ts';

const { db, app } = setup();
let a: Fixture;
let b: Fixture;
let admin: Awaited<ReturnType<typeof signIn>>;
let auditor: Awaited<ReturnType<typeof signIn>>;
let otherAdmin: Awaited<ReturnType<typeof signIn>>;

beforeAll(async () => {
  a = await createOrg(db);
  b = await createOrg(db);
  admin = await signIn(app, a.users.organisation_admin, a.orgId);
  auditor = await signIn(app, a.users.auditor, a.orgId);
  otherAdmin = await signIn(app, b.users.organisation_admin, b.orgId);
});
afterAll(() => db.$disconnect());

describe('insurance', () => {
  it('keeps a per-organisation directory with no duplicate names', async () => {
    const r = await admin.post('/insurance/insurers', { name: 'Old Mutual Insurance', contactName: 'Desk', phone: '', email: 'claims@example.com', claimsPhone: '', active: true });
    expect(r.status).toBe(201);
    expect((await admin.post('/insurance/insurers', { name: 'old mutual insurance', email: '' })).status).toBe(409);
    expect((await otherAdmin.put(`/insurance/insurers/${r.body.data.id}`, { name: 'Taken over', email: '' })).status).toBe(404);
    expect((await otherAdmin.get('/insurance/insurers')).body.data).toHaveLength(0);
    expect((await auditor.post('/insurance/brokers', { name: 'Broker', email: '' })).status).toBe(403);
  });

  it('records a claim only under a policy held for that vehicle, and follows the claim flow', async () => {
    const policy = await db.complianceRecord.create({ data: { organisationId: a.orgId, vehicleId: a.vehicleId, category: 'insurance', reference: 'POL-1', issuer: 'Insurer', issueDate: '2026-01-01', expiryDate: '2027-01-01' } });
    const foreign = await db.complianceRecord.create({ data: { organisationId: b.orgId, vehicleId: b.vehicleId, category: 'insurance', reference: 'POL-B', issuer: 'Insurer', issueDate: '2026-01-01', expiryDate: '2027-01-01' } });
    const body = { vehicleId: a.vehicleId, driverId: null, policyRecordId: policy.id, type: 'accident', incidentDate: '2026-06-01', location: 'Harare CBD', description: 'Rear-end collision at lights.', amountClaimed: { amount: 1250.5, currency: 'USD' } };
    expect((await admin.post('/insurance/claims', { ...body, policyRecordId: foreign.id })).status).toBe(422);
    expect((await admin.post('/insurance/claims', { ...body, incidentDate: '2025-06-01' })).status).toBe(422);
    const c = await admin.post('/insurance/claims', body);
    expect(c.status).toBe(201);
    expect(c.body.data).toMatchObject({ status: 'reported', policyNumber: 'POL-1', amountClaimed: { amount: 1250.5, currency: 'USD' } });
    expect((await admin.post(`/insurance/claims/${c.body.data.id}/status`, { status: 'settled' })).status).toBe(409);
    const s = await admin.post(`/insurance/claims/${c.body.data.id}/status`, { status: 'submitted', insurerReference: 'INS-77' });
    expect(s.body.data.history).toHaveLength(2);
    expect((await otherAdmin.post(`/insurance/claims/${c.body.data.id}/status`, { status: 'withdrawn', note: 'x' })).status).toBe(404);
  });
});

describe('tolls', () => {
  let accountId: string;
  it('records accounts with no balance and never as connected', async () => {
    const r = await admin.post('/tolls/accounts', { provider: 'ICEcash', accountReference: 'ICE-001', label: 'Main fleet card' });
    expect(r.status).toBe(201);
    expect(r.body.data.connection).toBe('not_connected');
    expect(r.body.data).not.toHaveProperty('balance');
    accountId = r.body.data.id;
    expect((await admin.post('/tolls/accounts', { provider: 'ICEcash', accountReference: 'ice-001', label: 'Again' })).status).toBe(409);
  });

  it('suggests a vehicle match, rejects duplicate references and imports only after a dry run is confirmed', async () => {
    const veh = await db.vehicle.findUniqueOrThrow({ where: { id: a.vehicleId } });
    const manual = await admin.post('/tolls/transactions', { accountId, reference: 'TX-1', date: '2026-11-01', location: 'Skyline plaza', registration: veh.registration, cardNumber: null, category: 'toll', amount: { amount: 2, currency: 'USD' } });
    expect(manual.status).toBe(201);
    expect(manual.body.data).toMatchObject({ vehicleId: a.vehicleId, reconciliation: 'unmatched', source: 'manual' });
    expect((await admin.post('/tolls/transactions', { accountId, reference: 'tx-1', date: '2026-11-01', location: 'Skyline', registration: null, cardNumber: null, category: 'toll', amount: { amount: 2, currency: 'USD' } })).status).toBe(409);

    const csv = ['reference,date,location,registration,card_number,category,amount,currency', 'TX-2,2026-11-02,Skyline,,,toll,3,USD', 'TX-2,2026-11-02,Skyline,,,toll,3,USD', 'TX-1,2026-11-01,Skyline,,,toll,2,USD', 'TX-3,not-a-date,Skyline,,,toll,3,USD'].join('\n');
    const dry = await admin.post('/tolls/transactions/import', { accountId, csv, dryRun: true });
    expect(dry.body.data).toMatchObject({ imported: 1, duplicates: 2, invalid: 1, batchId: null });
    expect(await db.tollTransaction.count({ where: { accountId } })).toBe(1);
    const real = await admin.post('/tolls/transactions/import', { accountId, csv, dryRun: false });
    expect(real.body.data.batchId).toBeTruthy();
    expect(await db.tollTransaction.count({ where: { accountId } })).toBe(2);
    // Replaying the same file imports nothing.
    expect((await admin.post('/tolls/transactions/import', { accountId, csv, dryRun: false })).body.data.imported).toBe(0);
  });

  it('requires a vehicle to match and a note to dispute; ids from another organisation are not found', async () => {
    const rows = (await admin.get('/tolls/transactions')).body.data as { id: string; reference: string }[];
    const tx2 = rows.find((r) => r.reference === 'TX-2')!;
    expect((await admin.post('/tolls/transactions/reconcile', { ids: [tx2.id], status: 'matched' })).status).toBe(422);
    expect((await admin.post('/tolls/transactions/reconcile', { ids: [tx2.id], status: 'disputed' })).status).toBe(422);
    expect((await admin.post('/tolls/transactions/reconcile', { ids: [tx2.id], status: 'matched', vehicleId: a.vehicleId })).body.data).toBe(1);
    expect((await otherAdmin.post('/tolls/transactions/reconcile', { ids: [tx2.id], status: 'excluded', note: 'not ours' })).status).toBe(404);
    expect((await otherAdmin.get('/tolls/transactions')).body.data).toHaveLength(0);
  });
});

describe('VID inspections', () => {
  it('captures a pass as a roadworthiness record that still needs verification', async () => {
    const book = await admin.post('/inspections', { vehicleId: a.vehicleId, scheduledDate: '2026-12-01', station: 'Belvedere', bookingReference: 'VID-1' });
    expect(book.status).toBe(201);
    expect((await admin.post('/inspections', { vehicleId: a.vehicleId, scheduledDate: '2026-12-02', station: 'Belvedere', bookingReference: 'VID-2' })).status).toBe(409);
    expect((await admin.post(`/inspections/${book.body.data.id}/outcome`, { result: 'pass', completedDate: '2026-12-01', defects: [] })).status).toBe(422);
    const done = await admin.post(`/inspections/${book.body.data.id}/outcome`, { result: 'pass', completedDate: '2026-12-01', certificateReference: 'CERT-9', certificateExpiryDate: '2027-12-01', defects: [] });
    expect(done.status).toBe(200);
    const rec = await db.complianceRecord.findUniqueOrThrow({ where: { id: done.body.data.certificateRecordId } });
    expect(rec).toMatchObject({ category: 'roadworthiness', verification: 'pending', current: true, reference: 'CERT-9' });
  });

  it('needs defects for a failure and tracks corrective actions', async () => {
    const book = await admin.post('/inspections', { vehicleId: a.vehicleId, scheduledDate: '2026-12-05', station: 'Belvedere', bookingReference: 'VID-3' });
    expect((await admin.post(`/inspections/${book.body.data.id}/outcome`, { result: 'fail', completedDate: '2026-12-05', defects: [] })).status).toBe(422);
    const fail = await admin.post(`/inspections/${book.body.data.id}/outcome`, { result: 'fail', completedDate: '2026-12-05', defects: [{ description: 'Brake pads worn', dueDate: '2026-12-20', assignee: null }] });
    expect(fail.body.data.openActions).toBe(1);
    const action = fail.body.data.defects[0].id;
    expect((await otherAdmin.post(`/inspections/${book.body.data.id}/actions/${action}/complete`, { note: 'x' })).status).toBe(404);
    const ok = await admin.post(`/inspections/${book.body.data.id}/actions/${action}/complete`, { note: 'Replaced' });
    expect(ok.body.data.openActions).toBe(0);
    expect((await admin.post(`/inspections/${book.body.data.id}/actions/${action}/complete`, { note: '' })).status).toBe(409);
  });
});

describe('alerts and notifications', () => {
  it('reconciles idempotently from stored data and keeps alerts per organisation', async () => {
    const first = await admin.get('/alerts?status=active');
    expect(first.status).toBe(200);
    expect(first.body.data.length).toBeGreaterThan(0);
    // A failed inspection is on the queue (re-inspection not passed yet).
    expect(first.body.data.some((x: { kind: string }) => x.kind === 'failed_inspection')).toBe(true);
    const again = await admin.get('/alerts?status=active');
    expect(again.body.data.map((x: { id: string }) => x.id).sort()).toEqual(first.body.data.map((x: { id: string }) => x.id).sort());
    expect(await db.alert.count({ where: { organisationId: a.orgId } })).toBe(first.body.data.length + (await db.alert.count({ where: { organisationId: a.orgId, status: 'resolved' } })));
    const id = first.body.data[0].id;
    expect((await otherAdmin.get(`/alerts/${id}`)).status).toBe(404);
    expect((await auditor.post(`/alerts/${id}/acknowledge`)).status).toBe(403);
  });

  it('acknowledges, assigns only members, and needs a note to resolve', async () => {
    const list = (await admin.get('/alerts?status=active')).body.data as { id: string; status: string }[];
    const open = list.find((x) => x.status === 'open')!;
    expect((await admin.post(`/alerts/${open.id}/acknowledge`)).body.data.status).toBe('acknowledged');
    const stranger = await db.user.findFirstOrThrow({ where: { email: b.users.fleet_manager } });
    expect((await admin.patch(`/alerts/${open.id}`, { assigneeId: stranger.id })).status).toBe(422);
    expect((await admin.patch(`/alerts/${open.id}`, { status: 'resolved' })).status).toBe(422);
    const done = await admin.patch(`/alerts/${open.id}`, { status: 'resolved', note: 'Renewed at the office.' });
    expect(done.body.data.status).toBe('resolved');
    expect(await db.auditEvent.count({ where: { organisationId: a.orgId, entity: 'alert', entityId: open.id } })).toBe(2);
  });

  it('never logs email, SMS or WhatsApp as delivered without a provider', async () => {
    const log = (await admin.get('/notifications/log')).body.data as { channel: string; status: string }[];
    expect(log.length).toBeGreaterThan(0);
    expect(log.filter((l) => l.channel !== 'in_app').every((l) => l.status !== 'delivered')).toBe(true);
    const mine = await admin.get('/notifications');
    expect(mine.status).toBe(200);
    await admin.post('/notifications/read-all');
    expect(((await admin.get('/notifications')).body.data as { read: boolean }[]).every((n) => n.read)).toBe(true);
  });

  it('summarises active alerts', async () => {
    const s = await admin.get('/alerts/summary');
    expect(s.status).toBe(200);
    expect(s.body.data.active).toBeGreaterThan(0);
    expect(s.body.data.byStage.at(-1).stage).toBe('after_expiry');
  });
});

describe('plan modules', () => {
  it('refuses compliance operations outside the plan', async () => {
    const c = await createOrg(db, { modules: ['compliance_register', 'documents'] });
    const u = await signIn(app, c.users.organisation_admin, c.orgId);
    expect((await u.get('/tolls/accounts')).status).toBe(403);
    expect((await u.get('/alerts')).status).toBe(403);
  });
});
