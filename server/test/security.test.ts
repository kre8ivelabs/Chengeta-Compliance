import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createOrg, createPlatformAdmin, PASSWORD, PDF, setup, signIn, vehicleBody, WEB, type Fixture } from './helpers.ts';
import { signDownload } from '../src/security.ts';

const { app, db, env } = setup();
let f: Fixture;
beforeAll(async () => {
  f = await createOrg(db);
});
afterAll(() => db.$disconnect());

describe('audit trail', () => {
  it('is append-only in the database', async () => {
    const c = await signIn(app, f.users.fleet_manager, f.orgId);
    await c.put(`/vehicles/${f.vehicleId}`, { ...vehicleBody('aud1'), fleetNumber: 'F-AUD', registration: 'RAUD' });
    const entry = await db.auditEvent.findFirstOrThrow({ where: { organisationId: f.orgId } });
    await expect(db.auditEvent.update({ where: { id: entry.id }, data: { summary: 'tampered' } })).rejects.toThrow(/append-only/);
    await expect(db.auditEvent.delete({ where: { id: entry.id } })).rejects.toThrow(/append-only/);
    await expect(db.$executeRawUnsafe('TRUNCATE "AuditEvent"')).rejects.toThrow(/append-only/);
    expect((await db.auditEvent.findUniqueOrThrow({ where: { id: entry.id } })).summary).toBe(entry.summary);
  });

  it('has no API route that changes or deletes entries', async () => {
    const c = await signIn(app, f.users.organisation_admin, f.orgId);
    const entry = await db.auditEvent.findFirstOrThrow({ where: { organisationId: f.orgId } });
    for (const res of [await c.del(`/audit/${entry.id}`), await c.patch(`/audit/${entry.id}`, { summary: 'x' }), await c.put(`/audit/${entry.id}`, {})]) expect(res.status).toBe(404);
  });

  it('records who did what, with the role', async () => {
    const c = await signIn(app, f.users.auditor, f.orgId);
    const res = await c.get('/audit');
    const e = res.body.data.find((x: { action: string }) => x.action === 'updated');
    expect(e.actorRole).toBe('Fleet Manager');
    expect(e.vehicleLabel).toContain('F-AUD');
  });
});

describe('documents', () => {
  it('rejects a file whose content does not match its type', async () => {
    const c = await signIn(app, f.users.fleet_manager, f.orgId);
    const fake = await c.upload('/documents').field('category', 'other').attach('file', Buffer.from('<script>alert(1)</script>'), 'invoice.pdf');
    expect(fake.status).toBe(415);
    const exe = await c.upload('/documents').field('category', 'other').attach('file', Buffer.from('MZ....'), 'tool.exe');
    expect(exe.status).toBe(415);
  });

  it('rejects files over the size limit', async () => {
    const small = setup({ MAX_UPLOAD_MB: '1' });
    const c = await signIn(small.app, f.users.fleet_manager, f.orgId);
    const big = Buffer.concat([PDF, Buffer.alloc(1024 * 1024 + 10)]);
    expect((await c.upload('/documents').field('category', 'other').attach('file', big, 'big.pdf')).status).toBe(413);
    await small.db.$disconnect();
  });

  it('stores privately, starts pending, and downloads only through a valid signed link for the same user', async () => {
    const c = await signIn(app, f.users.fleet_manager, f.orgId);
    const up = await c.upload('/documents').field('category', 'licence_disc').field('vehicleId', f.vehicleId).attach('file', PDF, '../../etc/disc.pdf');
    expect(up.status).toBe(201);
    expect(up.body.data.reviewStatus).toBe('pending');
    expect(up.body.data.name).toBe('disc.pdf');
    expect(JSON.stringify(up.body)).not.toMatch(/storageKey|sha256/);

    const link = await c.post(`/documents/${up.body.data.id}/download-url`);
    expect(link.status).toBe(200);
    const path = new URL(link.body.data.url).pathname;
    const ok = await c.agent.get(path);
    expect(ok.status).toBe(200);
    expect(ok.headers['content-type']).toContain('application/pdf');
    expect(ok.headers['cache-control']).toContain('no-store');
    expect(Buffer.from(ok.body).subarray(0, 4).toString()).toBe('%PDF');

    // Without a session, or as another user, the same link is refused.
    expect((await request(app).get(path)).status).toBe(401);
    const other = await signIn(app, f.users.auditor, f.orgId);
    expect((await other.agent.get(path)).status).toBe(403);

    // Tampered and expired links are refused.
    const token = path.split('/').pop()!;
    const tampered = token.slice(0, -2) + (token.endsWith('A') ? 'BB' : 'AA');
    expect((await c.agent.get(`/api/v1/documents/download/${tampered}`)).status).toBe(403);
    const me = await db.user.findUniqueOrThrow({ where: { email: f.users.fleet_manager } });
    const expired = signDownload(env.DOWNLOAD_SIGNING_SECRET, { d: up.body.data.id, o: f.orgId, u: me.id, e: Date.now() - 1000 });
    expect((await c.agent.get(`/api/v1/documents/download/${expired}`)).status).toBe(403);
    const forged = signDownload('another-secret-that-is-long-enough-000000', { d: up.body.data.id, o: f.orgId, u: me.id, e: Date.now() + 60_000 });
    expect((await c.agent.get(`/api/v1/documents/download/${forged}`)).status).toBe(403);
  });

  it('keeps documents that support a current record, and soft-deletes others with a reason', async () => {
    const fm = await signIn(app, f.users.fleet_manager, f.orgId);
    const up = await fm.upload('/documents').field('category', 'licence_disc').field('vehicleId', f.vehicleId).attach('file', PDF, 'support.pdf');
    await fm.post(`/compliance/records/${f.recordId}/correct`, { reference: 'LIC-1', issueDate: '2026-01-01', expiryDate: '2027-06-30', documentIds: [up.body.data.id] });
    const admin = await signIn(app, f.users.organisation_admin, f.orgId);
    expect((await admin.del(`/documents/${up.body.data.id}`, { reason: 'duplicate upload' })).status).toBe(409);
    const loose = await fm.upload('/documents').field('category', 'other').attach('file', PDF, 'loose.pdf');
    expect((await admin.del(`/documents/${loose.body.data.id}`, { reason: 'uploaded in error' })).status).toBe(204);
    const row = await db.document.findUniqueOrThrow({ where: { id: loose.body.data.id } });
    expect(row.deletedAt).not.toBeNull();
    expect((await admin.get('/documents')).body.data.some((d: { id: string }) => d.id === loose.body.data.id)).toBe(false);
  });
});

describe('compliance records', () => {
  it('renewal keeps history and starts pending; verification is explicit', async () => {
    const fm = await signIn(app, f.users.fleet_manager, f.orgId);
    const rec = await fm.post('/compliance/records', { category: 'roadworthiness', vehicleId: f.vehicleId, driverId: null, reference: 'VID-1', issueDate: '2026-01-01', expiryDate: '2026-12-31' });
    const renewed = await fm.post(`/compliance/records/${rec.body.data.id}/renew`, { reference: 'VID-2', issueDate: '2026-12-20', expiryDate: '2027-12-19' });
    expect(renewed.status).toBe(200);
    expect(renewed.body.data.verification).toBe('pending');
    const old = await db.complianceRecord.findUniqueOrThrow({ where: { id: rec.body.data.id } });
    expect(old.current).toBe(false);
    expect(old.supersededById).toBe(renewed.body.data.id);
    expect((await fm.post(`/compliance/records/${old.id}/renew`, { reference: 'X', issueDate: '2027-01-01', expiryDate: '2028-01-01' })).status).toBe(409);
    const cm = await signIn(app, f.users.compliance_manager, f.orgId);
    expect((await cm.post(`/compliance/records/${renewed.body.data.id}/verification`, { decision: 'rejected' })).status).toBe(422);
    const v = await cm.post(`/compliance/records/${renewed.body.data.id}/verification`, { decision: 'verified' });
    expect(v.body.data.verification).toBe('verified');
  });

  it('validates dates and duplicates', async () => {
    const fm = await signIn(app, f.users.fleet_manager, f.orgId);
    const bad = await fm.post('/compliance/records', { category: 'toll_card', vehicleId: f.vehicleId, driverId: null, reference: 'T', issueDate: '2027-01-01', expiryDate: '2026-01-01' });
    expect(bad.status).toBe(422);
    expect(bad.body.details.expiryDate).toBeDefined();
    const dup = await fm.post('/compliance/records', { category: 'vehicle_licence', vehicleId: f.vehicleId, driverId: null, reference: 'L', issueDate: '2026-01-01', expiryDate: '2027-01-01' });
    expect(dup.status).toBe(409);
    const wrong = await fm.post('/compliance/records', { category: 'driver_licence', vehicleId: f.vehicleId, driverId: null, reference: 'L', issueDate: '2026-01-01', expiryDate: '2027-01-01' });
    expect(wrong.status).toBe(422);
  });
});

describe('request security', () => {
  it('rejects state-changing requests without the web app header or from another origin', async () => {
    const agent = request.agent(app);
    await agent.post('/api/v1/auth/login').set('X-Requested-With', 'chengeta-web').send({ email: f.users.fleet_manager, password: PASSWORD });
    const noHeader = await agent.post('/api/v1/vehicles').set('X-Organisation-Id', f.orgId).send(vehicleBody('csrf1'));
    expect(noHeader.status).toBe(403);
    expect(noHeader.body.code).toBe('csrf_rejected');
    const evil = await agent.post('/api/v1/vehicles').set('X-Organisation-Id', f.orgId).set('X-Requested-With', 'chengeta-web').set('Origin', 'https://evil.example').send(vehicleBody('csrf2'));
    expect(evil.status).toBe(403);
  });

  it('sets an httpOnly, SameSite session cookie and never returns the token in the body', async () => {
    const res = await request(app).post('/api/v1/auth/login').set('X-Requested-With', 'chengeta-web').send({ email: f.users.auditor, password: PASSWORD });
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(JSON.stringify(res.body)).not.toMatch(/token/i);
  });

  it('locks an account after repeated failures, with the same message as a wrong password', async () => {
    const email = f.users.finance_officer;
    const attempt = (password: string) => request(app).post('/api/v1/auth/login').set('X-Requested-With', 'chengeta-web').send({ email, password });
    const wrong = await attempt('wrong-password');
    for (let i = 0; i < 2; i++) await attempt('wrong-password');
    const locked = await attempt(PASSWORD);
    expect(locked.status).toBe(401);
    expect(locked.body.message).toBe(wrong.body.message);
    const unknown = await request(app).post('/api/v1/auth/login').set('X-Requested-With', 'chengeta-web').send({ email: 'nobody@test.example', password: 'x' });
    expect(unknown.body).toEqual(wrong.body);
    await db.user.update({ where: { email }, data: { lockedUntil: null } });
  });

  it('rate-limits sign-in attempts per client', async () => {
    const limited = setup({ LOGIN_RATE_LIMIT_PER_MINUTE: '3' });
    const send = () => request(limited.app).post('/api/v1/auth/login').set('X-Requested-With', 'chengeta-web').send({ email: 'nobody@test.example', password: 'x' });
    for (let i = 0; i < 3; i++) expect((await send()).status).toBe(401);
    const res = await send();
    expect(res.status).toBe(429);
    expect(res.headers['retry-after']).toBeDefined();
    await limited.db.$disconnect();
  });

  it('sets security headers and hides the framework', async () => {
    const res = await request(app).get('/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
  });

  it('answers CORS only for the web origin', async () => {
    const ok = await request(app).options('/api/v1/vehicles').set('Origin', WEB);
    expect(ok.headers['access-control-allow-origin']).toBe(WEB);
    const no = await request(app).options('/api/v1/vehicles').set('Origin', 'https://evil.example');
    expect(no.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('logs out by revoking the session server-side', async () => {
    const c = await signIn(app, f.users.auditor, f.orgId);
    expect((await c.post('/auth/logout')).status).toBe(204);
    expect((await c.get('/vehicles')).status).toBe(401);
  });
});

describe('plan entitlements', () => {
  it('enforces the plan vehicle limit on the server', async () => {
    const small = await createOrg(db, { maxVehicles: 2 });
    const c = await signIn(app, small.users.fleet_manager, small.orgId);
    expect((await c.post('/vehicles', vehicleBody('lim1'))).status).toBe(201);
    const over = await c.post('/vehicles', vehicleBody('lim2'));
    expect(over.status).toBe(402);
    expect(over.body.code).toBe('plan_limit');
  });

  it('makes records read-only when the trial has ended', async () => {
    const o = await createOrg(db);
    await db.subscription.update({ where: { organisationId: o.orgId }, data: { status: 'trialing', trialEndsAt: new Date(Date.now() - 1000) } });
    const c = await signIn(app, o.users.fleet_manager, o.orgId);
    expect((await c.get('/vehicles')).status).toBe(200);
    expect((await c.post('/vehicles', vehicleBody('trial'))).body.code).toBe('subscription_inactive');
  });
});

describe('support access', () => {
  it('gives platform administrators nothing without a customer grant', async () => {
    const staff = await createPlatformAdmin(db);
    const c = await signIn(app, staff);
    expect((await c.withOrg(f.orgId).get('/vehicles')).status).toBe(403);
    expect((await c.get('/platform/organisations')).status).toBe(200);
    const customer = await signIn(app, f.users.organisation_admin);
    expect((await customer.get('/platform/organisations')).status).toBe(403);
  });

  it('a grant is read-only, scoped, audited, and revocable', async () => {
    const staffEmail = await createPlatformAdmin(db);
    const admin = await signIn(app, f.users.organisation_admin, f.orgId);
    const fm = await signIn(app, f.users.fleet_manager, f.orgId);
    expect((await fm.post('/support-access/grants', { platformUserEmail: staffEmail, reason: 'Investigating a reported issue', scope: 'metadata', hours: 2 })).status).toBe(403);
    expect((await admin.post('/support-access/grants', { platformUserEmail: f.users.auditor, reason: 'Investigating a reported issue', scope: 'metadata', hours: 2 })).status).toBe(422);
    const grant = await admin.post('/support-access/grants', { platformUserEmail: staffEmail, reason: 'Investigating a reported issue', scope: 'metadata', hours: 2 });
    expect(grant.status).toBe(201);

    const staff = await signIn(app, staffEmail, f.orgId);
    expect((await staff.get('/vehicles')).status).toBe(200);
    expect((await staff.post('/vehicles', vehicleBody('sup'))).status).toBe(403);
    const doc = await db.document.findFirstOrThrow({ where: { organisationId: f.orgId, deletedAt: null } });
    // Read-only, so even requesting a link is refused (it is a POST); files also need the documents scope.
    expect((await staff.post(`/documents/${doc.id}/download-url`)).status).toBe(403);

    const used = await db.auditEvent.findMany({ where: { organisationId: f.orgId, action: 'support_access_used' } });
    expect(used.length).toBeGreaterThanOrEqual(2);
    expect(await db.auditEvent.count({ where: { organisationId: f.orgId, action: 'support_access_granted' } })).toBe(1);

    expect((await admin.post(`/support-access/grants/${grant.body.data.id}/revoke`)).status).toBe(204);
    expect((await staff.get('/vehicles')).status).toBe(403);
  });

  it('document files need the documents scope, and each download is audited', async () => {
    const staffEmail = await createPlatformAdmin(db);
    const admin = await signIn(app, f.users.organisation_admin, f.orgId);
    await admin.post('/support-access/grants', { platformUserEmail: staffEmail, reason: 'Checking a document the customer reported', scope: 'metadata_and_documents', hours: 1 });
    const staff = await signIn(app, staffEmail, f.orgId);
    const doc = await db.document.findFirstOrThrow({ where: { organisationId: f.orgId, deletedAt: null } });
    const link = await staff.post(`/documents/${doc.id}/download-url`);
    expect(link.status).toBe(200);
    expect((await staff.agent.get(new URL(link.body.data.url).pathname)).status).toBe(200);
    const entry = await db.auditEvent.findFirstOrThrow({ where: { organisationId: f.orgId, action: 'document_downloaded', entityId: doc.id }, orderBy: { at: 'desc' } });
    expect(entry.actorRole).toBe('CHENGETA Support (customer-approved access)');
  });
});

describe('health', () => {
  it('reports liveness and database readiness without details', async () => {
    expect((await request(app).get('/health')).body).toEqual({ status: 'ok' });
    const ready = await request(app).get('/health/ready');
    expect(ready.status).toBe(200);
    expect(ready.body.checks.database).toBe('ok');
  });
});
