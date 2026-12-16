import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { createOrg, createPlatformAdmin, PDF, setup, signIn, type Fixture } from './helpers.ts';
import { ensurePlans } from '../src/plans.ts';
import type { PlatformStaffRole } from '../../src/domain/platformPermissions.ts';

const { db, app } = setup();
const staff = {} as Record<PlatformStaffRole, Awaited<ReturnType<typeof signIn>>>;
const staffEmail = {} as Record<PlatformStaffRole, string>;
const REASON = 'Recorded for the platform audit trail.';

beforeAll(async () => {
  await ensurePlans(db);
  for (const role of ['super_admin', 'operations_admin', 'finance_admin', 'support_officer', 'auditor'] as PlatformStaffRole[]) {
    staffEmail[role] = await createPlatformAdmin(db, role);
    staff[role] = await signIn(app, staffEmail[role]);
  }
});

const ticketBody = { subject: 'Cannot upload a licence', category: 'technical', priority: 'normal', description: 'The upload of our vehicle licence fails with an error every time.', attachments: [{ name: 'screenshot.png', sizeBytes: 2000, mimeType: 'image/png' }] };

describe('support tickets', () => {
  it('isolates tickets by organisation', async () => {
    const a = await createOrg(db);
    const b = await createOrg(db);
    const userA = await signIn(app, a.users.fleet_manager, a.orgId);
    const userB = await signIn(app, b.users.fleet_manager, b.orgId);
    const created = await userA.post('/support/tickets', ticketBody);
    expect(created.status).toBe(201);
    expect(created.body.data.number).toMatch(/^SUP-\d{5}$/);
    const id = created.body.data.id;
    expect((await userB.get('/support/tickets')).body.data.find((t: { id: string }) => t.id === id)).toBeUndefined();
    expect((await userB.get(`/support/tickets/${id}`)).status).toBe(404);
    expect((await userB.post(`/support/tickets/${id}/comments`, { text: 'hello' })).status).toBe(404);
    expect((await userB.post(`/support/tickets/${id}/close`)).status).toBe(404);
    expect((await userB.withOrg(a.orgId).get('/support/tickets')).status).toBe(403);
    // Attachments that claim another organisation's document are refused.
    const docB = await db.document.create({ data: { organisationId: b.orgId, name: 'b.pdf', category: 'other', mimeType: 'application/pdf', sizeBytes: 10, sha256: 'x', storageKey: `k-${randomUUID()}`, uploadedBy: 'B' } });
    const stolen = await userA.post('/support/tickets', { ...ticketBody, attachments: [{ documentId: docB.id, name: 'b.pdf', sizeBytes: 10, mimeType: 'application/pdf' }] });
    expect(stolen.status).toBe(422);
  });

  it('runs the support workflow and never shows internal notes to the customer', async () => {
    const f = await createOrg(db);
    const customer = await signIn(app, f.users.compliance_manager, f.orgId);
    const t = (await customer.post('/support/tickets', ticketBody)).body.data;
    const officer = staff.support_officer;
    const officerId = (await db.user.findUniqueOrThrow({ where: { email: staffEmail.support_officer } })).id;
    const auditorId = (await db.user.findUniqueOrThrow({ where: { email: staffEmail.auditor } })).id;

    // Platform auditors read but cannot act.
    expect((await staff.auditor.get('/platform/support/tickets')).status).toBe(200);
    expect((await staff.auditor.patch(`/platform/support/tickets/${t.id}`, { status: 'in_progress' })).status).toBe(403);
    expect((await staff.finance_admin.get('/platform/support/tickets')).status).toBe(403);

    expect((await officer.patch(`/platform/support/tickets/${t.id}`, { assigneeId: auditorId })).status).toBe(422);
    const assigned = await officer.patch(`/platform/support/tickets/${t.id}`, { assigneeId: officerId, priority: 'high' });
    expect(assigned.body.data).toMatchObject({ status: 'assigned', priority: 'high', assigneeId: officerId });
    const mine = await officer.get('/platform/support/tickets?assigned=me');
    expect(mine.body.data.some((x: { id: string }) => x.id === t.id)).toBe(true);

    await officer.post(`/platform/support/tickets/${t.id}/comments`, { text: 'Internal: customer is on an old browser build.', internal: true });
    const reply = await officer.post(`/platform/support/tickets/${t.id}/comments`, { text: 'Which browser are you using?', awaitCustomer: true });
    expect(reply.body.data.status).toBe('waiting_for_customer');
    expect(reply.body.data.firstResponseAt).toBeTruthy();
    expect(reply.body.data.comments.some((c: { internal?: boolean }) => c.internal)).toBe(true);

    const seen = await customer.get(`/support/tickets/${t.id}`);
    expect(seen.body.data.comments.map((c: { text: string }) => c.text)).toEqual([ticketBody.description, 'Which browser are you using?']);
    expect(JSON.stringify(seen.body.data)).not.toMatch(/old browser build/);
    expect(JSON.stringify((await customer.get('/support/tickets')).body.data)).not.toMatch(/old browser build/);

    const answered = await customer.post(`/support/tickets/${t.id}/comments`, { text: 'Chrome, latest version.' });
    expect(answered.body.data.status).toBe('in_progress');

    expect((await officer.patch(`/platform/support/tickets/${t.id}`, { status: 'escalated' })).status).toBe(422);
    const esc = await officer.patch(`/platform/support/tickets/${t.id}`, { status: 'escalated', note: 'Needs engineering: upload service error.' });
    expect(esc.body.data.status).toBe('escalated');
    expect(JSON.stringify((await customer.get(`/support/tickets/${t.id}`)).body.data)).not.toMatch(/Needs engineering/);

    expect((await officer.patch(`/platform/support/tickets/${t.id}`, { status: 'resolved' })).status).toBe(422);
    const resolved = await officer.patch(`/platform/support/tickets/${t.id}`, { status: 'resolved', resolution: 'Fixed a file-type check in the upload service.' });
    expect(resolved.body.data.status).toBe('resolved');
    expect(resolved.body.data.resolvedAt).toBeTruthy();

    // The customer can reopen a recently resolved ticket, with a reason.
    expect((await customer.post(`/support/tickets/${t.id}/comments`, { text: 'Still broken' })).status).toBe(409);
    const reopened = await customer.post(`/support/tickets/${t.id}/reopen`, { reason: 'It fails again for PDF files.' });
    expect(reopened.body.data.status).toBe('in_progress');
    await customer.post(`/support/tickets/${t.id}/close`);
    expect((await customer.post(`/support/tickets/${t.id}/reopen`, { reason: 'Again please' })).status).toBe(409);
    expect((await officer.patch(`/platform/support/tickets/${t.id}`, { status: 'in_progress' })).status).toBe(409);

    // Resolved too long ago: no reopening.
    const old = (await customer.post('/support/tickets', ticketBody)).body.data;
    await officer.patch(`/platform/support/tickets/${old.id}`, { status: 'resolved', resolution: 'Answered by phone call today.' });
    await db.supportTicket.update({ where: { id: old.id }, data: { resolvedAt: new Date(Date.now() - 30 * 86_400_000) } });
    expect((await customer.post(`/support/tickets/${old.id}/reopen`, { reason: 'Still failing please.' })).status).toBe(409);

    // History is append-only.
    await expect(db.ticketMessage.updateMany({ where: { ticketId: t.id }, data: { text: 'changed' } })).rejects.toThrow();
  });
});

describe('time-limited support access', () => {
  it('gives no access without a grant, read-only access with one, and none after expiry', async () => {
    const f = await createOrg(db);
    await db.organisationSettings.upsert({ where: { organisationId: f.orgId }, create: { organisationId: f.orgId, data: { ...(await import('../src/evaluation.ts').then((m) => m.loadSettings(db, f.orgId))), allowSupportAccessRequests: true } as object }, update: {} });
    const officer = staff.support_officer;
    const asOrg = officer.withOrg(f.orgId);
    expect((await asOrg.get('/vehicles')).status).toBe(403);

    expect((await officer.post('/platform/support-access/requests', { organisationId: f.orgId, reason: 'short' })).status).toBe(422);
    expect((await staff.finance_admin.post('/platform/support-access/requests', { organisationId: f.orgId, reason: REASON })).status).toBe(403);
    const asked = await officer.post('/platform/support-access/requests', { organisationId: f.orgId, reason: 'Investigate ticket about licence uploads.' });
    expect(asked.status).toBe(201);
    expect((await asOrg.get('/vehicles')).status).toBe(403);

    // Only the organisation administrator decides.
    const fleet = await signIn(app, f.users.fleet_manager, f.orgId);
    expect((await fleet.post(`/support-access/requests/${asked.body.data.id}/grant`, { hours: 1, scope: 'metadata' })).status).toBe(403);
    const admin = await signIn(app, f.users.organisation_admin, f.orgId);
    expect((await admin.post(`/support-access/requests/${asked.body.data.id}/grant`, { hours: 100, scope: 'metadata' })).status).toBe(422);
    expect((await admin.post(`/support-access/requests/${asked.body.data.id}/grant`, { hours: 1, scope: 'metadata' })).status).toBe(204);
    expect((await admin.post(`/support-access/requests/${asked.body.data.id}/grant`, { hours: 1, scope: 'metadata' })).status).toBe(409);

    expect((await asOrg.get('/vehicles')).status).toBe(200);
    // Read-only, and documents are outside a records-only grant.
    const write = await officer.agent.post('/api/v1/vehicles').set('X-Requested-With', 'chengeta-web').set('Origin', 'http://localhost:5173').set('X-Organisation-Id', f.orgId).send({});
    expect(write.status).toBe(403);
    const upload = await admin.upload('/documents').field('category', 'other').field('name', 'x.pdf').attach('file', PDF, { filename: 'x.pdf', contentType: 'application/pdf' });
    expect(upload.status, JSON.stringify(upload.body)).toBe(201);
    const link = await officer.agent.post(`/api/v1/documents/${upload.body.data.id}/download-url`).set('X-Requested-With', 'chengeta-web').set('Origin', 'http://localhost:5173').set('X-Organisation-Id', f.orgId).send({});
    expect(link.status).toBe(403);
    // Other staff have no access through someone else's grant.
    expect((await staff.super_admin.withOrg(f.orgId).get('/vehicles')).status).toBe(403);
    // The customer sees each use in their audit trail.
    expect(await db.auditEvent.count({ where: { organisationId: f.orgId, action: 'support_access_used' } })).toBeGreaterThan(0);

    await db.supportAccessGrant.updateMany({ where: { organisationId: f.orgId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await asOrg.get('/vehicles')).status).toBe(403);
  });
});

describe('platform administration permissions', () => {
  let f: Fixture;
  beforeAll(async () => {
    f = await createOrg(db);
  });

  it('keeps customers out of platform administration', async () => {
    const admin = await signIn(app, f.users.organisation_admin, f.orgId);
    for (const p of ['/platform/overview', '/platform/organisations', '/platform/invoices', '/platform/support/tickets', '/platform/audit', '/platform/users', '/platform/health', '/platform/payments']) {
      expect((await admin.get(p)).status, p).toBe(403);
    }
  });

  it('applies each platform role’s permissions on the server', async () => {
    const matrix: [string, string, PlatformStaffRole[]][] = [
      ['get', '/platform/overview', ['super_admin', 'operations_admin', 'finance_admin', 'support_officer', 'auditor']],
      ['get', '/platform/invoices', ['super_admin', 'operations_admin', 'finance_admin', 'auditor']],
      ['get', '/platform/audit', ['super_admin', 'operations_admin', 'finance_admin', 'auditor']],
      ['get', '/platform/users', ['super_admin']],
      ['get', '/platform/support/tickets', ['super_admin', 'operations_admin', 'support_officer', 'auditor']],
      ['get', '/platform/health', ['super_admin', 'operations_admin', 'finance_admin', 'support_officer', 'auditor']],
    ];
    for (const [, path, allowed] of matrix) {
      for (const role of Object.keys(staff) as PlatformStaffRole[]) {
        const status = (await staff[role].get(path)).status;
        expect(status, `${role} ${path}`).toBe(allowed.includes(role) ? 200 : 403);
      }
    }
  });

  it('suspends an organisation only with a reason, which makes it read-only', async () => {
    const target = await createOrg(db);
    expect((await staff.support_officer.post(`/platform/organisations/${target.orgId}/status`, { status: 'suspended', reason: REASON })).status).toBe(403);
    expect((await staff.operations_admin.post(`/platform/organisations/${target.orgId}/status`, { status: 'suspended' })).status).toBe(422);
    const ok = await staff.operations_admin.post(`/platform/organisations/${target.orgId}/status`, { status: 'suspended', reason: 'Requested by the customer’s director.' });
    expect(ok.status).toBe(200);
    expect(ok.body.data.accountStatus).toBe('suspended');
    const fleet = await signIn(app, target.users.fleet_manager, target.orgId);
    const w = await fleet.post('/vehicles', { fleetNumber: 'S-1', registration: 'SUSP1', make: 'A', model: 'B', year: 2020, type: 'Truck', fuelType: 'Diesel', department: 'Ops' });
    expect(w.status).toBe(402);
    expect(w.body.code).toBe('account_suspended');
    expect((await fleet.get('/vehicles')).status).toBe(200);
    const log = await staff.auditor.get(`/platform/audit?organisationId=${target.orgId}`);
    expect(log.body.data[0]).toMatchObject({ action: 'organisation_suspended' });
    expect(log.body.data[0].summary).toMatch(/director/);
    await staff.operations_admin.post(`/platform/organisations/${target.orgId}/status`, { status: 'active', reason: 'Customer confirmed the account may resume.' });
    // The platform audit trail is append-only.
    await expect(db.platformAuditEvent.updateMany({ data: { summary: 'x' } })).rejects.toThrow();
  });

  it('shows organisation metadata but never customer records', async () => {
    const res = await staff.operations_admin.get(`/platform/organisations/${f.orgId}`);
    expect(res.status).toBe(200);
    const text = JSON.stringify(res.body.data);
    const v = await db.vehicle.findUniqueOrThrow({ where: { id: f.vehicleId } });
    expect(text).not.toContain(v.registration);
    expect(res.body.data.usage.vehicles).toBe(1);
    // The support officer sees no member list.
    expect((await staff.support_officer.get(`/platform/organisations/${f.orgId}`)).body.data.members).toEqual([]);
  });

  it('manages module entitlements, which the API then enforces', async () => {
    const target = await createOrg(db);
    const res = await staff.operations_admin.post(`/platform/organisations/${target.orgId}/subscription`, { action: 'set_modules', add: [], remove: ['compliance_register'], reason: 'Testing module removal for this account.' });
    expect(res.status).toBe(200);
    const sub = await db.subscription.findUniqueOrThrow({ where: { organisationId: target.orgId }, include: { plan: true } });
    const { effectiveModules } = await import('../src/commercial.ts');
    expect(effectiveModules(sub)).not.toContain('compliance_register');
    const member = await signIn(app, target.users.fleet_manager, target.orgId);
    const blocked = await member.get('/vehicles');
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe('not_in_plan');
    expect((await member.get('/documents')).status).toBe(200);
    expect((await staff.finance_admin.post(`/platform/organisations/${target.orgId}/subscription`, { action: 'extend_trial', days: 5, reason: REASON })).status).toBe(403);
  });

  it('lets only super administrators manage staff accounts, with one-time password links', async () => {
    const email = `newstaff.${randomUUID().slice(0, 6)}@chengeta.example`;
    expect((await staff.operations_admin.post('/platform/users', { email, firstName: 'N', lastName: 'S', role: 'auditor', reason: REASON })).status).toBe(403);
    const created = await staff.super_admin.post('/platform/users', { email, firstName: 'New', lastName: 'Staff', role: 'auditor', reason: 'New internal auditor joined.' });
    expect(created.status).toBe(201);
    const token = new URL(created.body.data.setPasswordUrl).searchParams.get('token')!;
    const { default: request } = await import('supertest');
    const set = await request(app).post('/api/v1/auth/password/reset').set('X-Requested-With', 'chengeta-web').set('Origin', 'http://localhost:5173').send({ token, password: 'integration-test-password' });
    expect(set.status).toBe(204);
    const newbie = await signIn(app, email);
    expect((await newbie.get('/platform/audit')).status).toBe(200);
    expect((await newbie.post(`/platform/organisations/${f.orgId}/status`, { status: 'suspended', reason: REASON })).status).toBe(403);
    const me = await db.user.findUniqueOrThrow({ where: { email: staffEmail.super_admin } });
    expect((await staff.super_admin.patch(`/platform/users/${me.id}`, { role: 'auditor', reason: REASON })).status).toBe(403);
    const u = await db.user.findUniqueOrThrow({ where: { email } });
    expect((await staff.super_admin.patch(`/platform/users/${u.id}`, { status: 'deactivated', reason: 'Left the company this week.' })).status).toBe(204);
    expect((await newbie.get('/platform/audit')).status).toBe(401);
  });
});

describe('cross-tenant access attempts', () => {
  it('blocks a user of organisation A from organisation B’s data by header, id or query', async () => {
    const a = await createOrg(db);
    const b = await createOrg(db);
    const userA = await signIn(app, a.users.organisation_admin, a.orgId);
    const asB = userA.withOrg(b.orgId);
    for (const p of ['/vehicles', '/drivers', `/vehicles/${b.vehicleId}`, `/drivers/${b.driverId}`, '/compliance/records', '/documents', '/billing', '/support/tickets', '/imports', '/members', '/audit', '/payments/obligations', '/onboarding', '/settings']) {
      expect((await asB.get(p)).status, p).toBe(403);
    }
    // Using A's own organisation header with B's record ids.
    expect((await userA.get(`/vehicles/${b.vehicleId}`)).status).toBe(404);
    expect((await userA.get(`/drivers/${b.driverId}`)).status).toBe(404);
    expect((await userA.put(`/vehicles/${b.vehicleId}`, { fleetNumber: 'X', registration: 'X', make: 'X', model: 'X', year: 2020, type: 'Truck', fuelType: 'Diesel', department: 'X' })).status).toBe(404);
    const userB = await signIn(app, b.users.organisation_admin, b.orgId);
    await db.user.update({ where: { email: b.users.organisation_admin }, data: { emailVerifiedAt: new Date() } });
    const ticketB = (await userB.post('/support/tickets', ticketBody)).body.data;
    expect((await userA.get(`/support/tickets/${ticketB.id}`)).status).toBe(404);
    const memberB = await db.user.findUniqueOrThrow({ where: { email: b.users.fleet_manager } });
    expect((await userA.patch(`/members/${memberB.id}`, { role: 'auditor' })).status).toBe(404);
    const invB = await db.subscriptionInvoice.create({ data: { number: `INV-T-${randomUUID().slice(0, 8)}`, organisationId: b.orgId, kind: 'service', dueDate: '2030-01-01', lines: [], subtotalMinor: 100, totalMinor: 100, currency: 'USD' } });
    expect((await userA.post(`/billing/invoices/${invB.id}/payment-reference`, { reference: 'STEAL-123' })).status).toBe(404);
    expect((await db.subscriptionInvoice.findUniqueOrThrow({ where: { id: invB.id } })).status).toBe('issued');
    // A forged or malformed organisation id gets the same answer as a real one.
    expect((await userA.withOrg(randomUUID()).get('/vehicles')).status).toBe(403);
    expect((await userA.withOrg('not-a-uuid').get('/vehicles')).status).toBe(403);
  });
});
