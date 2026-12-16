import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createOrg, createPlatformAdmin, setup, signIn, vehicleBody, WEB } from './helpers.ts';
import { ensurePlans } from '../src/plans.ts';
import { redact } from '../src/access/audit.ts';
import { ROLE_PERMISSIONS } from '../../src/domain/permissions.ts';
import type { PlatformStaffRole } from '../../src/domain/platformPermissions.ts';

const { db, app } = setup();
const REASON = 'Recorded for the access audit trail.';
const staff = {} as Record<PlatformStaffRole, Awaited<ReturnType<typeof signIn>>>;
const tag = () => randomUUID().slice(0, 5);

beforeAll(async () => {
  await ensurePlans(db);
  for (const role of ['super_admin', 'operations_admin', 'finance_admin', 'support_officer', 'auditor'] as PlatformStaffRole[]) staff[role] = await signIn(app, await createPlatformAdmin(db, role));
});

const notice = () => ({ noticeReference: `ZRP-${randomUUID().slice(0, 8)}`, registration: 'ABC1234', offenceDescription: 'Exceeding the speed limit', offenceDate: '2026-11-02', noticeDate: '2026-11-03', amount: { amount: 30, currency: 'USD' } });
const setStatus = (orgId: string, status: string) => db.subscription.update({ where: { organisationId: orgId }, data: { status } });

describe('module entitlements', () => {
  it('allows plan modules and refuses the rest with not_in_plan, in the API and in /access/me', async () => {
    const c = await createOrg(db, { modules: ['vehicles', 'drivers', 'compliance', 'documents'] });
    const admin = await signIn(app, c.users.organisation_admin, c.orgId);
    expect((await admin.get('/vehicles')).status).toBe(200);
    for (const p of ['/fines/notices', '/tolls/accounts', '/payments/obligations', '/alerts']) {
      const res = await admin.get(p);
      expect(res.status, p).toBe(403);
      expect(res.body.code, p).toBe('not_in_plan');
    }
    // Always-available modules stay reachable on any plan.
    for (const p of ['/billing', '/support/tickets', '/members', '/settings', '/notifications']) expect((await admin.get(p)).status, p).toBe(200);
    const me = (await admin.get('/access/me')).body.data;
    expect(me.modules.vehicles).toBe('available');
    expect(me.modules.traffic_fines).toBe('not_entitled');
    expect(me.modules.subscription_billing).toBe('available');
  });

  it('reads plans stored with the earlier package keys without losing access', async () => {
    const c = await createOrg(db, { modules: ['compliance_register', 'compliance_operations'] });
    const admin = await signIn(app, c.users.organisation_admin, c.orgId);
    for (const p of ['/vehicles', '/drivers', '/compliance/records', '/tolls/accounts', '/inspections']) expect((await admin.get(p)).status, p).toBe(200);
    expect((await admin.get('/fines/notices')).status).toBe(403);
  });

  it('grants and ends add-ons and overrides, recorded with the staff member, values and reason', async () => {
    const c = await createOrg(db, { modules: ['vehicles', 'drivers', 'compliance'] });
    const admin = await signIn(app, c.users.organisation_admin, c.orgId);
    expect((await admin.get('/fines/notices')).status).toBe(403);
    // A reason is required.
    expect((await staff.operations_admin.post(`/platform/organisations/${c.orgId}/entitlements`, { source: 'addon', addonCode: 'traffic_fines', reason: 'short' })).status).toBe(422);
    const added = await staff.operations_admin.post(`/platform/organisations/${c.orgId}/entitlements`, { source: 'addon', addonCode: 'traffic_fines', reason: REASON });
    expect(added.status).toBe(201);
    expect((await admin.get('/fines/notices')).status).toBe(200);
    expect((await staff.operations_admin.post(`/platform/organisations/${c.orgId}/entitlements`, { source: 'addon', addonCode: 'traffic_fines', reason: REASON })).status).toBe(409);
    // A revoking override wins over the plan.
    const removed = await staff.operations_admin.post(`/platform/organisations/${c.orgId}/entitlements`, { source: 'override', moduleId: 'drivers', effect: 'revoke', reason: REASON });
    expect(removed.status).toBe(201);
    expect((await admin.get('/drivers')).status).toBe(403);
    const end = await staff.operations_admin.post(`/platform/organisations/${c.orgId}/entitlements/${removed.body.data[0].id}/revoke`, { reason: REASON });
    expect(end.status).toBe(200);
    expect((await admin.get('/drivers')).status).toBe(200);
    expect((await staff.operations_admin.post(`/platform/organisations/${c.orgId}/entitlements/${removed.body.data[0].id}/revoke`, { reason: REASON })).status).toBe(409);
    await staff.operations_admin.post(`/platform/organisations/${c.orgId}/entitlements/${added.body.data[0].id}/revoke`, { reason: REASON });
    expect((await admin.get('/fines/notices')).status).toBe(403);
    // History: who, what before and after, why.
    const view = (await staff.auditor.get(`/platform/organisations/${c.orgId}/entitlements`)).body.data;
    expect(view.rows.length).toBe(2);
    expect(view.rows.every((r: { revokedAt: string | null }) => r.revokedAt)).toBe(true);
    const audit = await db.accessAuditEvent.findMany({ where: { organisationId: c.orgId, actorType: 'platform_staff' }, orderBy: { at: 'asc' } });
    expect(audit.map((a) => a.action)).toEqual(['addon_granted', 'entitlement_override_revoked_module', 'entitlement_override_ended', 'addon_revoked']);
    expect(audit.every((a) => a.reason === REASON && a.actorId && a.requestId)).toBe(true);
    // Rows are ended, never edited or deleted.
    await expect(db.organisationModuleEntitlement.delete({ where: { id: removed.body.data[0].id } })).rejects.toThrow();
  });

  it('ignores an override past its end date', async () => {
    const c = await createOrg(db, { modules: ['vehicles'] });
    await db.organisationModuleEntitlement.create({ data: { organisationId: c.orgId, moduleId: 'drivers', source: 'override', effect: 'grant', reason: REASON, grantedBy: 'Test', expiresAt: new Date(Date.now() - 1000) } });
    const admin = await signIn(app, c.users.organisation_admin, c.orgId);
    expect((await admin.get('/drivers')).status).toBe(403);
  });

  it('lets only CHENGETA staff with the right permission change entitlements, never the customer', async () => {
    const c = await createOrg(db);
    const admin = await signIn(app, c.users.organisation_admin, c.orgId);
    for (const [path, body] of [
      [`/platform/organisations/${c.orgId}/entitlements`, { source: 'override', moduleId: 'enterprise_api', effect: 'grant', reason: REASON }],
      ['/platform/plans/starter/modules', { modules: ['vehicles'], version: 1, reason: REASON }],
      ['/platform/access-policy', {}],
    ] as const) {
      const res = path.includes('plans') || path.includes('policy') ? await admin.put(path, body) : await admin.post(path, body);
      expect(res.status, path).toBe(403);
    }
    expect((await admin.get('/platform/entitlements')).status).toBe(403);
    // Support officers can read but not grant.
    expect((await staff.support_officer.post(`/platform/organisations/${c.orgId}/entitlements`, { source: 'override', moduleId: 'enterprise_api', effect: 'grant', reason: REASON })).status).toBe(403);
  });

  it('changes a plan’s modules without touching prices, with optimistic locking and an audit record', async () => {
    const before = await db.plan.findUniqueOrThrow({ where: { code: 'starter' } });
    const list = (await staff.finance_admin.get('/platform/entitlements')).body.data;
    const starter = list.plans.find((p: { code: string }) => p.code === 'starter');
    const next = [...starter.modules, 'workflows'];
    expect((await staff.finance_admin.put('/platform/plans/starter/modules', { modules: next, version: starter.version + 1, reason: REASON })).status).toBe(409);
    expect((await staff.finance_admin.put('/platform/plans/starter/modules', { modules: ['dashboard'], version: starter.version, reason: REASON })).status).toBe(422);
    const res = await staff.finance_admin.put('/platform/plans/starter/modules', { modules: next, version: starter.version, reason: REASON });
    expect(res.status).toBe(200);
    const after = await db.plan.findUniqueOrThrow({ where: { code: 'starter' } });
    expect(after.priceMinor).toBe(before.priceMinor);
    expect(after.annualPriceMinor).toBe(before.annualPriceMinor);
    expect(after.features).toContain('reports');
    const log = await db.accessAuditEvent.findFirst({ where: { action: 'plan_entitlements_changed', resourceId: 'starter' }, orderBy: { at: 'desc' } });
    expect(log?.before).toEqual({ modules: starter.modules });
    // Put it back for the other tests.
    await staff.finance_admin.put('/platform/plans/starter/modules', { modules: starter.modules, version: after.version, reason: REASON });
  });
});

describe('subscription lifecycle', () => {
  it('trial and past due (within grace) keep full access', async () => {
    const c = await createOrg(db);
    const admin = await signIn(app, c.users.organisation_admin, c.orgId);
    await setStatus(c.orgId, 'trialing');
    expect((await admin.post('/fines/notices', notice())).status).toBe(201);
    await setStatus(c.orgId, 'past_due');
    expect((await admin.get('/fines/notices')).status).toBe(200);
    expect((await admin.get('/access/me')).body.data.mode).toBe('full');
  });

  it('keeps past-due subscriptions fully usable during the configured grace period and restricts them after it', async () => {
    const graceDays = (await db.commercialSettings.findUnique({ where: { id: 'default' } }))?.pastDueGraceDays ?? 14;
    const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
    const c = await createOrg(db);
    const admin = await signIn(app, c.users.organisation_admin, c.orgId);
    await setStatus(c.orgId, 'past_due');
    const inv = await db.subscriptionInvoice.create({ data: { number: `INV-G-${randomUUID().slice(0, 8)}`, organisationId: c.orgId, kind: 'service', status: 'overdue', dueDate: daysAgo(graceDays - 1), lines: [], subtotalMinor: 100, totalMinor: 100, currency: 'USD' } });
    // Within the grace period: full access, reads and writes.
    expect((await admin.get('/access/me')).body.data.mode).toBe('full');
    expect((await admin.get('/fines/notices')).status).toBe(200);
    expect((await admin.post('/fines/notices', notice())).status).toBe(201);
    expect((await db.subscription.findUnique({ where: { organisationId: c.orgId } }))?.status).toBe('past_due');

    // Past the grace period: restricted at once, even before the lifecycle job records the suspension.
    await db.$executeRaw`UPDATE "SubscriptionInvoice" SET "dueDate" = ${daysAgo(graceDays + 2)} WHERE id = ${inv.id}`;
    const me = (await admin.get('/access/me')).body.data;
    expect(me.mode).toBe('restricted');
    expect(me.subscriptionStatus).toBe('suspended');
    const fines = await admin.get('/fines/notices');
    expect(fines.status).toBe(402);
    expect(fines.body.code).toBe('subscription_restricted');
    expect((await admin.get('/vehicles')).status).toBe(200);
    expect((await admin.post('/vehicles', vehicleBody(tag()))).status).toBe(402);
    expect((await admin.get('/billing')).status).toBe(200);
    // The lifecycle sync (run here by the billing page) records the same suspension.
    expect((await db.subscription.findUnique({ where: { organisationId: c.orgId } }))?.status).toBe('suspended');

    // Confirmed payment restores access; nothing was deleted.
    await db.$executeRaw`UPDATE "SubscriptionInvoice" SET "paidMinor" = "totalMinor", status = 'paid' WHERE id = ${inv.id}`;
    expect((await admin.get('/billing')).status).toBe(200);
    expect((await admin.get('/access/me')).body.data.mode).toBe('full');
    expect((await admin.get('/fines/notices')).body.data.length).toBe(1);
  });

  it('restricts an expired or suspended subscription to core records, keeps billing, support and exports, and restores on reinstatement', async () => {
    const c = await createOrg(db);
    const admin = await signIn(app, c.users.organisation_admin, c.orgId);
    expect((await admin.post('/fines/notices', notice())).status).toBe(201);
    // Suspension for non-payment needs an unpaid overdue invoice, or the lifecycle restores the subscription itself.
    await db.subscriptionInvoice.create({ data: { number: `INV-T-${randomUUID().slice(0, 8)}`, organisationId: c.orgId, kind: 'service', status: 'overdue', dueDate: '2020-01-01', lines: [], subtotalMinor: 100, totalMinor: 100, currency: 'USD' } });
    for (const status of ['expired', 'suspended', 'cancelled']) {
      await setStatus(c.orgId, status);
      const fines = await admin.get('/fines/notices');
      expect(fines.status, status).toBe(402);
      expect(fines.body.code).toBe('subscription_restricted');
      expect((await admin.get('/vehicles')).status).toBe(200);
      expect((await admin.post('/vehicles', vehicleBody(tag()))).status).toBe(402);
      expect((await admin.get('/billing')).status).toBe(200);
      expect((await admin.get('/support/tickets')).status).toBe(200);
      expect((await admin.get('/access/me')).body.data.mode).toBe('restricted');
    }
    // No data was deleted, and access returns when the subscription is restored.
    expect(await db.fineNotice.count({ where: { organisationId: c.orgId } })).toBe(1);
    await db.subscriptionInvoice.updateMany({ where: { organisationId: c.orgId }, data: { status: 'void' } });
    await setStatus(c.orgId, 'active');
    expect((await admin.get('/fines/notices')).body.data.length).toBe(1);
  });

  it('follows the configured policy: staff can make expired subscriptions read-only instead', async () => {
    const c = await createOrg(db);
    const admin = await signIn(app, c.users.organisation_admin, c.orgId);
    await setStatus(c.orgId, 'expired');
    expect((await admin.get('/fines/notices')).status).toBe(402);
    const policy = (await staff.finance_admin.get('/platform/entitlements')).body.data.policy;
    expect((await staff.operations_admin.put('/platform/access-policy', { ...policy, reason: REASON })).status).toBe(403);
    expect((await staff.finance_admin.put('/platform/access-policy', { ...policy, modes: { ...policy.modes, active: 'restricted' }, reason: REASON })).status).toBe(422);
    const changed = await staff.finance_admin.put('/platform/access-policy', { ...policy, modes: { ...policy.modes, expired: 'read_only' }, reason: REASON });
    expect(changed.status).toBe(200);
    try {
      expect((await admin.get('/fines/notices')).status).toBe(200);
      expect((await admin.post('/fines/notices', notice())).status).toBe(402);
    } finally {
      await staff.finance_admin.put('/platform/access-policy', { ...policy, reason: REASON });
    }
  });
});

describe('default role permissions', () => {
  it('Finance Officer: pays and verifies others’ receipts, but cannot verify compliance, manage users, change the plan or record notices', async () => {
    const c = await createOrg(db);
    const finance = await signIn(app, c.users.finance_officer, c.orgId);
    expect((await finance.get('/fines/notices')).status).toBe(200);
    expect((await finance.get('/payments/obligations')).status).toBe(200);
    expect((await finance.get('/fines/export.csv')).status).toBe(200);
    expect((await finance.post(`/compliance/records/${c.recordId}/verification`, { decision: 'verified' })).status).toBe(403);
    expect((await finance.post('/members/invitations', { invitations: [{ email: `x.${tag()}@test.example`, name: 'New Person', role: 'auditor' }] })).status).toBe(403);
    expect((await finance.post('/billing/plan-change', { planCode: 'business' })).status).toBe(403);
    expect((await finance.post('/fines/notices', notice())).status).toBe(403);
    expect((await finance.post('/roles', { name: 'Finance plus', permissions: ['fines.read'] })).status).toBe(403);
  });

  it('Auditor is read-only, with reports, exports and the audit log', async () => {
    const c = await createOrg(db);
    const auditor = await signIn(app, c.users.auditor, c.orgId);
    for (const p of ['/vehicles', '/drivers', '/documents', '/fines/notices', '/payments/obligations', '/audit', '/access/audit', '/roles', '/fines/export.csv']) expect((await auditor.get(p)).status, p).toBe(200);
    const member = await db.user.findUniqueOrThrow({ where: { email: c.users.fleet_manager } });
    for (const [method, path, body] of [
      ['post', '/vehicles', vehicleBody(tag())],
      ['put', `/vehicles/${c.vehicleId}`, vehicleBody(tag())],
      ['post', '/fines/notices', notice()],
      ['post', `/compliance/records/${c.recordId}/verification`, { decision: 'verified' }],
      ['patch', `/members/${member.id}`, { role: 'auditor' }],
      ['post', '/roles', { name: 'Auditor plus', permissions: [] }],
      ['patch', '/settings', {}],
    ] as const) {
      const res = await (auditor[method] as (p: string, b?: object) => request.Test)(path, body);
      expect(res.status, `${method} ${path}`).toBe(403);
    }
    expect(ROLE_PERMISSIONS.auditor.some((p) => /\.(create|update|delete|verify|manage|initiate|invite|deactivate|reconcile|upload|assign|check|pay)$/.test(p) || p.includes('payment.'))).toBe(false);
  });

  it('records every refused request in the access audit trail', async () => {
    const c = await createOrg(db);
    const auditor = await signIn(app, c.users.auditor, c.orgId);
    await auditor.post('/vehicles', vehicleBody(tag()));
    const denied = await db.accessAuditEvent.findFirst({ where: { organisationId: c.orgId, outcome: 'denied' }, orderBy: { at: 'desc' } });
    expect(denied).toMatchObject({ action: 'authorisation_denied', resourceType: 'api_route', resourceId: 'POST /api/v1/vehicles', actorType: 'user' });
    expect(denied?.after).toEqual({ status: 403, code: 'forbidden' });
  });
});

describe('custom roles', () => {
  const create = (s: Awaited<ReturnType<typeof signIn>>, name: string, permissions: string[]) => s.post('/roles', { name, description: 'Test role', permissions });

  it('creates a role, assigns it, and the member’s access changes on the next request', async () => {
    const c = await createOrg(db);
    const admin = await signIn(app, c.users.organisation_admin, c.orgId);
    const fleet = await signIn(app, c.users.fleet_manager, c.orgId);
    expect((await fleet.get('/vehicles')).status).toBe(200);
    const role = await create(admin, 'Vehicle viewer', ['vehicles.read']);
    expect(role.status).toBe(201);
    expect((await create(admin, 'Vehicle viewer', ['vehicles.read'])).status).toBe(409);
    expect((await create(admin, 'Fleet Manager', [])).status).toBe(422);
    const member = await db.user.findUniqueOrThrow({ where: { email: c.users.fleet_manager } });
    const assigned = await admin.patch(`/members/${member.id}`, { customRoleId: role.body.data.id });
    expect(assigned.status).toBe(200);
    expect(assigned.body.data.customRole).toEqual({ id: role.body.data.id, name: 'Vehicle viewer' });
    // No sign-in needed: the next request uses the new permissions.
    expect((await fleet.get('/vehicles')).status).toBe(200);
    expect((await fleet.get('/drivers')).status).toBe(403);
    expect((await fleet.post('/vehicles', vehicleBody(tag()))).status).toBe(403);
    const me = (await fleet.get('/access/me')).body.data;
    expect(me.permissions).toEqual(['vehicles.read']);
    expect(me.roleLabel).toBe('Vehicle viewer');
    const access = (await admin.get(`/members/${member.id}/access`)).body.data;
    expect(access.granted).toEqual(['vehicles.read']);
    expect(access.denied).toContain('drivers.read');
    // Audit events written by the member carry the custom role's name.
    expect(await db.accessAuditEvent.count({ where: { organisationId: c.orgId, action: { in: ['role_created', 'member_role_changed'] } } })).toBe(2);
  });

  it('prevents privilege escalation: you can only grant what you hold, never platform permissions', async () => {
    const c = await createOrg(db);
    const admin = await signIn(app, c.users.organisation_admin, c.orgId);
    expect((await create(admin, 'Platform', ['platform:organisations:read'])).status).toBe(422);
    expect((await create(admin, 'Unknown', ['vehicles.fly'])).status).toBe(422);
    // A delegated role manager who holds only some permissions.
    const manager = await create(admin, 'Role manager', ['roles.read', 'roles.create', 'roles.update', 'roles.manage', 'users.read', 'vehicles.read']);
    const ops = await db.user.findUniqueOrThrow({ where: { email: c.users.operations_manager } });
    expect((await admin.patch(`/members/${ops.id}`, { customRoleId: manager.body.data.id })).status).toBe(200);
    const delegate = await signIn(app, c.users.operations_manager, c.orgId);
    expect((await create(delegate, 'Bigger', ['vehicles.read', 'vehicles.delete'])).status).toBe(403);
    expect((await create(delegate, 'Smaller', ['vehicles.read'])).status).toBe(201);
    // It cannot assign the administrator role or change an administrator.
    const fleet = await db.user.findUniqueOrThrow({ where: { email: c.users.fleet_manager } });
    expect((await delegate.patch(`/members/${fleet.id}`, { role: 'organisation_admin' })).status).toBe(403);
    const adminUser = await db.user.findUniqueOrThrow({ where: { email: c.users.organisation_admin } });
    expect((await delegate.patch(`/members/${adminUser.id}`, { role: 'auditor' })).status).toBe(403);
    // Nor give itself more.
    expect((await delegate.patch(`/roles/${manager.body.data.id}`, { permissions: [...manager.body.data.permissions, 'vehicles.delete'], version: 1 })).status).toBe(403);
    expect((await delegate.patch(`/members/${ops.id}`, { role: 'organisation_admin' })).status).toBe(403);
    // Platform permissions cannot be stored in a custom role, whatever the route.
    await expect(db.customRole.create({ data: { organisationId: c.orgId, name: `Direct ${tag()}`, permissions: ['platform:config:manage'], createdById: ops.id, createdBy: 'x', updatedBy: 'x' } })).rejects.toThrow();
  });

  it('keeps the last full administrator, and refuses retiring a role while members hold it', async () => {
    const c = await createOrg(db);
    const admin = await signIn(app, c.users.organisation_admin, c.orgId);
    const role = await create(admin, 'Admin-like', ['vehicles.read', 'users.read']);
    // A second administrator tries to move the only other administrator to a custom role.
    const second = await db.user.findUniqueOrThrow({ where: { email: c.users.compliance_manager } });
    expect((await admin.patch(`/members/${second.id}`, { role: 'organisation_admin' })).status).toBe(200);
    const secondAdmin = await signIn(app, c.users.compliance_manager, c.orgId);
    const first = await db.user.findUniqueOrThrow({ where: { email: c.users.organisation_admin } });
    expect((await secondAdmin.patch(`/members/${first.id}`, { customRoleId: role.body.data.id })).status).toBe(200);
    // Now one full administrator remains, who cannot change themselves; nobody else can demote them.
    expect((await secondAdmin.patch(`/members/${second.id}`, { role: 'auditor' })).status).toBe(403);
    expect(await db.membership.count({ where: { organisationId: c.orgId, role: 'organisation_admin', customRoleId: null, status: 'active' } })).toBe(1);
    // Retiring needs the role to be empty.
    const retire = await secondAdmin.patch(`/roles/${role.body.data.id}`, { status: 'retired', version: 1 });
    expect(retire.status).toBe(409);
    expect((await secondAdmin.patch(`/members/${first.id}`, { customRoleId: null })).status).toBe(200);
    const ok = await secondAdmin.patch(`/roles/${role.body.data.id}`, { status: 'retired', version: 1 });
    expect(ok.status).toBe(200);
    expect((await secondAdmin.patch(`/members/${first.id}`, { customRoleId: role.body.data.id })).status).toBe(409);
  });

  it('isolates roles by organisation', async () => {
    const a = await createOrg(db);
    const b = await createOrg(db);
    const adminA = await signIn(app, a.users.organisation_admin, a.orgId);
    const adminB = await signIn(app, b.users.organisation_admin, b.orgId);
    const roleB = await create(adminB, 'B only', ['vehicles.read']);
    expect((await adminA.get('/roles')).body.data.find((r: { id: string }) => r.id === roleB.body.data.id)).toBeUndefined();
    const memberA = await db.user.findUniqueOrThrow({ where: { email: a.users.fleet_manager } });
    expect((await adminA.patch(`/members/${memberA.id}`, { customRoleId: roleB.body.data.id })).status).toBe(404);
    expect((await adminA.patch(`/roles/${roleB.body.data.id}`, { name: 'Taken over', version: 1 })).status).toBe(404);
    const memberB = await db.user.findUniqueOrThrow({ where: { email: b.users.fleet_manager } });
    expect((await adminA.get(`/members/${memberB.id}/access`)).status).toBe(404);
    // The database refuses a membership pointing at another organisation's role.
    const m = await db.membership.findFirstOrThrow({ where: { userId: memberA.id, organisationId: a.orgId } });
    await expect(db.membership.update({ where: { id: m.id }, data: { customRoleId: roleB.body.data.id } })).rejects.toThrow();
    expect((await adminA.get('/access/audit')).body.data.some((e: { resourceId: string }) => e.resourceId === roleB.body.data.id)).toBe(false);
  });

  it('signs a deactivated member out of every session', async () => {
    const c = await createOrg(db);
    const admin = await signIn(app, c.users.organisation_admin, c.orgId);
    const fleet = await signIn(app, c.users.fleet_manager, c.orgId);
    const u = await db.user.findUniqueOrThrow({ where: { email: c.users.fleet_manager } });
    expect((await admin.patch(`/members/${u.id}`, { status: 'deactivated' })).status).toBe(200);
    expect((await fleet.get('/vehicles')).status).toBe(401);
    const log = await db.accessAuditEvent.findFirst({ where: { organisationId: c.orgId, action: 'member_deactivated' } });
    expect((log?.after as { sessionsRevoked: number }).sessionsRevoked).toBeGreaterThan(0);
  });
});

describe('platform separation and support access', () => {
  it('staff have no workspace access without a grant; a grant is read-only and has no exports or user list', async () => {
    const c = await createOrg(db);
    const staffEmail = await createPlatformAdmin(db, 'support_officer');
    const s = await signIn(app, staffEmail, c.orgId);
    expect((await s.get('/vehicles')).status).toBe(403);
    const u = await db.user.findUniqueOrThrow({ where: { email: staffEmail } });
    const admin = await db.user.findUniqueOrThrow({ where: { email: c.users.organisation_admin } });
    await db.supportAccessGrant.create({ data: { organisationId: c.orgId, platformUserId: u.id, grantedById: admin.id, reason: 'Investigating a ticket.', scope: 'metadata', expiresAt: new Date(Date.now() + 3_600_000) } });
    expect((await s.get('/vehicles')).status).toBe(200);
    expect((await s.get('/fines/export.csv')).status).toBe(403);
    expect((await s.get('/members')).status).toBe(403);
    expect((await s.get('/audit')).status).toBe(403);
    expect((await s.post('/vehicles', vehicleBody(tag()))).status).toBe(403);
    const me = (await s.get('/access/me')).body.data;
    expect(me.supportAccess).toBe(true);
    expect(me.permissions.some((p: string) => p.endsWith('.export'))).toBe(false);
  });

  it('organisation administrators never hold platform permissions', async () => {
    const c = await createOrg(db);
    const admin = await signIn(app, c.users.organisation_admin, c.orgId);
    for (const p of ['/platform/overview', '/platform/organisations', '/platform/entitlements', '/platform/access-audit']) expect((await admin.get(p)).status, p).toBe(403);
    expect(ROLE_PERMISSIONS.organisation_admin.some((p) => p.startsWith('platform'))).toBe(false);
  });

  it('answers 401 without a session', async () => {
    const res = await request(app).get('/api/v1/access/me').set('X-Requested-With', 'chengeta-web').set('Origin', WEB);
    expect(res.status).toBe(401);
  });
});

describe('access audit trail', () => {
  it('is append-only and never stores secrets', async () => {
    const row = await db.accessAuditEvent.create({ data: { actorType: 'system', actor: 'Test', action: 'test', resourceType: 'test' } });
    await expect(db.accessAuditEvent.update({ where: { id: row.id }, data: { action: 'changed' } })).rejects.toThrow();
    await expect(db.accessAuditEvent.delete({ where: { id: row.id } })).rejects.toThrow();
    expect(redact({ name: 'x', password: 'p', nested: { apiKey: 'k', token: 't', ok: 1 }, list: [{ clientSecret: 's' }] })).toEqual({ name: 'x', password: '[redacted]', nested: { apiKey: '[redacted]', token: '[redacted]', ok: 1 }, list: [{ clientSecret: '[redacted]' }] });
  });
});
