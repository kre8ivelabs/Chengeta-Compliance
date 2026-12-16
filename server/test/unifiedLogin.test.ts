import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PASSWORD, TEST_TOTP_SECRET, WEB, createOrg, createPlatformAdmin, setup, signIn, totpNow, type Fixture } from './helpers.ts';
import { base32Decode, base32Encode, newRecoveryCodes, otpauthUri, stepAt, totpAt, verifyTotp } from '../src/auth/totp.ts';
import { bootstrapOwner, OwnerCommandError, recoverOwner } from '../src/auth/owner.ts';
import { redactDetail } from '../src/auth/events.ts';
import { platformRoleHas, ELEVATABLE_PERMISSIONS, PLATFORM_ROLES } from '../../src/domain/platformPermissions.ts';

const { app, db, env } = setup();

/** A raw client for the multi-step sign-in. */
function client() {
  const agent = request.agent(app);
  const h = (r: request.Test) => r.set('X-Requested-With', 'chengeta-web').set('Origin', WEB);
  return {
    agent,
    get: (p: string) => h(agent.get(`/api/v1${p}`)),
    post: (p: string, body?: object) => h(agent.post(`/api/v1${p}`)).send(body ?? {}),
    patch: (p: string, body?: object) => h(agent.patch(`/api/v1${p}`)).send(body ?? {}),
    del: (p: string, body?: object) => h(agent.delete(`/api/v1${p}`)).send(body ?? {}),
  };
}
const resetStep = (email: string) => db.mfaFactor.updateMany({ where: { user: { email } }, data: { lastUsedStep: null } });
const idOf = async (email: string) => (await db.user.findUniqueOrThrow({ where: { email } })).id;
const eventsFor = (email: string, type?: string) => db.securityEvent.findMany({ where: { email, ...(type ? { type } : {}) }, orderBy: { at: 'asc' } });

let org: Fixture;
beforeAll(async () => {
  org = await createOrg(db);
});
afterAll(async () => {
  await db.$disconnect();
});

describe('TOTP (RFC 6238)', () => {
  it('matches the RFC test vector and round-trips base32', () => {
    const secret = base32Encode(Buffer.from('12345678901234567890'));
    expect(secret).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(base32Decode(secret).toString()).toBe('12345678901234567890');
    // RFC 6238 appendix B, T = 59 s: 94287082 (8 digits) -> 287082 (6 digits).
    expect(totpAt(secret, stepAt(59_000))).toBe('287082');
    // T = 1111111109 s: 07081804 -> 081804.
    expect(totpAt(secret, stepAt(1_111_111_109_000))).toBe('081804');
  });

  it('accepts one step of drift, refuses replays and malformed codes', () => {
    const now = Date.now();
    const step = stepAt(now);
    expect(verifyTotp(TEST_TOTP_SECRET, totpAt(TEST_TOTP_SECRET, step - 1), now)).toBe(step - 1);
    expect(verifyTotp(TEST_TOTP_SECRET, totpAt(TEST_TOTP_SECRET, step + 1), now)).toBe(step + 1);
    expect(verifyTotp(TEST_TOTP_SECRET, totpAt(TEST_TOTP_SECRET, step - 3), now)).toBeNull();
    expect(verifyTotp(TEST_TOTP_SECRET, totpAt(TEST_TOTP_SECRET, step), now, step)).toBeNull();
    expect(verifyTotp(TEST_TOTP_SECRET, 'abcdef', now)).toBeNull();
    expect(otpauthUri(TEST_TOTP_SECRET, 'a@b.example')).toMatch(/^otpauth:\/\/totp\/CHENGETA%20Compliance%3Aa%40b\.example\?secret=JBSW/);
    const codes = newRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    codes.forEach((c) => expect(c).toMatch(/^[a-z2-7]{5}-[a-z2-7]{5}$/));
  });

  it('redacts secrets from security event details', () => {
    expect(redactDetail({ reason: 'x', password: 'p', nested: { recoveryCode: 'r', totpCode: '1', note: 'ok' } })).toEqual({ reason: 'x', password: '[redacted]', nested: { recoveryCode: '[redacted]', totpCode: '[redacted]', note: 'ok' } });
  });
});

describe('platform roles', () => {
  it('gives Platform Developers technical permissions only', () => {
    expect(PLATFORM_ROLES).toContain('developer');
    for (const p of ['platform:health:read', 'platform:technical:read', 'platform:elevation:request'] as const) expect(platformRoleHas('developer', p)).toBe(true);
    for (const p of ['platform:subscriptions:manage', 'platform:billing:read', 'platform:billing:manage', 'platform:pricing:manage', 'platform:users:manage', 'platform:organisations:read', 'platform:support_access:request', 'platform:security:manage', 'platform:config:manage'] as const) {
      expect(platformRoleHas('developer', p)).toBe(false);
    }
    expect(ELEVATABLE_PERMISSIONS).not.toContain('platform:billing:manage');
    expect(ELEVATABLE_PERMISSIONS).not.toContain('platform:users:manage');
  });
});

describe('owner bootstrap (deployment command)', () => {
  const owner = `owner.${Date.now()}@chengeta.example`;
  let link = '';

  it('has no public endpoint that creates a super administrator', async () => {
    const anon = client();
    for (const p of ['/platform/users', '/auth/bootstrap', '/platform/bootstrap', '/auth/register-owner']) {
      const r = await anon.post(p, { email: 'x@y.example', role: 'super_admin' });
      expect([401, 404]).toContain(r.status);
    }
    expect(await db.user.count({ where: { email: 'x@y.example' } })).toBe(0);
  });

  it('provisions the first owner once, records it, and never reuses an existing account', async () => {
    // Earlier test files create super administrators; demote them so this database looks like a fresh deployment.
    await db.user.updateMany({ where: { platformRole: 'super_admin' }, data: { platformRole: 'auditor' } });
    await expect(bootstrapOwner(db, env, { email: org.users.organisation_admin, firstName: 'A', lastName: 'B', operator: 'Test Operator' })).rejects.toThrow(/already exists/);
    await expect(bootstrapOwner(db, env, { email: owner, firstName: 'Ada', lastName: 'Owner', operator: '' })).rejects.toThrow(OwnerCommandError);
    await expect(bootstrapOwner(db, { ...env, MFA_SECRET_KEY: undefined }, { email: owner, firstName: 'Ada', lastName: 'Owner', operator: 'Test Operator' })).rejects.toThrow(/MFA_SECRET_KEY/);

    const first = await bootstrapOwner(db, env, { email: owner, firstName: 'Ada', lastName: 'Owner', operator: 'Test Operator' });
    // Unused link: running it again for the same person reissues the link and invalidates the old one.
    const again = await bootstrapOwner(db, env, { email: owner, firstName: 'Ada', lastName: 'Owner', operator: 'Test Operator' });
    link = again.setPasswordUrl;
    await expect(bootstrapOwner(db, env, { email: `other.${owner}`, firstName: 'Eve', lastName: 'Other', operator: 'Test Operator' })).rejects.toThrow(/already exists/);

    const u = await db.user.findUniqueOrThrow({ where: { email: owner } });
    expect(u).toMatchObject({ platformAdmin: true, platformRole: 'super_admin', status: 'invited' });
    expect(u.passwordHash).not.toMatch(/^scrypt/);
    const oldToken = new URL(first.setPasswordUrl).searchParams.get('token');
    expect((await client().post('/auth/password/reset', { token: oldToken, password: 'owner-password-0123' })).status).toBe(400);

    const audit = await db.platformAuditEvent.findMany({ where: { action: { in: ['owner_bootstrapped', 'owner_bootstrap_reissued'] }, summary: { contains: owner } } });
    expect(audit.map((a) => a.action).sort()).toEqual(['owner_bootstrap_reissued', 'owner_bootstrapped']);
    expect(audit[0]!.actor).toContain('Test Operator');
    expect((await eventsFor(owner, 'owner_bootstrapped'))[0]?.severity).toBe('critical');
  });

  it('makes the owner set a password, then enrol an authenticator before anything else works', async () => {
    const token = new URL(link).searchParams.get('token');
    expect((await client().post('/auth/password/reset', { token, password: 'owner-password-0123' })).status).toBe(204);
    expect((await client().post('/auth/password/reset', { token, password: 'owner-password-0123' })).status).toBe(400);

    const c = client();
    const login = await c.post('/auth/login', { email: owner, password: 'owner-password-0123' });
    expect(login.status).toBe(200);
    expect(login.body.data.mfa.stage).toBe('enrol');
    expect(login.headers['set-cookie']?.[0]).toMatch(/HttpOnly/);
    // A pending session opens nothing.
    expect((await c.get('/auth/session')).body.code).toBe('mfa_required');
    expect((await c.get('/platform/overview')).status).toBe(401);
    expect((await c.get('/organisations/mine')).status).toBe(401);
    expect((await c.post('/auth/mfa/verify', { code: '123456' })).status).toBe(401);

    const setup1 = await c.post('/auth/mfa/totp/setup');
    expect(setup1.status).toBe(201);
    const secret = setup1.body.data.secret as string;
    expect(setup1.body.data.otpauthUri).toContain(encodeURIComponent(owner));
    // The secret is stored only encrypted.
    const stored = await db.mfaFactor.findFirstOrThrow({ where: { user: { email: owner } } });
    expect(stored.secretEnc).not.toContain(secret);
    expect(stored.secretEnc.startsWith('v1.')).toBe(true);

    expect((await c.post('/auth/mfa/totp/confirm', { code: '000000' })).status).toBe(400);
    const ok = await c.post('/auth/mfa/totp/confirm', { code: totpAt(secret, stepAt(Date.now())) });
    expect(ok.status).toBe(200);
    const codes = ok.body.data.recoveryCodes as string[];
    expect(codes).toHaveLength(10);
    expect(ok.body.data.session.user).toMatchObject({ accountType: 'super_admin', workspace: 'platform', mfa: { enrolled: true, required: true }, platformRole: 'super_admin', organisationIds: [] });
    // Recovery codes are stored only as hashes.
    const hashes = await db.mfaRecoveryCode.findMany({ where: { user: { email: owner } } });
    expect(hashes).toHaveLength(10);
    expect(hashes.some((h) => codes.some((cd) => h.codeHash.includes(cd.replace('-', ''))))).toBe(false);

    expect((await c.get('/platform/overview')).status).toBe(200);
    expect((await c.get('/auth/session')).body.data.user.accountType).toBe('super_admin');

    // Second sign-in: code required. A recovery code works once.
    const c2 = client();
    expect((await c2.post('/auth/login', { email: owner, password: 'owner-password-0123' })).body.data.mfa.stage).toBe('verify');
    expect((await c2.post('/auth/mfa/verify', { code: '000000' })).status).toBe(400);
    const rec = await c2.post('/auth/mfa/verify', { recoveryCode: codes[0]!.toUpperCase() });
    expect(rec.status).toBe(200);
    const c3 = client();
    await c3.post('/auth/login', { email: owner, password: 'owner-password-0123' });
    expect((await c3.post('/auth/mfa/verify', { recoveryCode: codes[0] })).status).toBe(400);

    const types = (await eventsFor(owner)).map((e) => e.type);
    for (const t of ['password_reset_completed', 'mfa_challenge_issued', 'mfa_enrolled', 'login_succeeded', 'mfa_failed', 'recovery_code_used']) expect(types).toContain(t);
    // Nothing secret is ever written to the security trail.
    const all = JSON.stringify(await db.securityEvent.findMany({ where: { email: owner } }));
    for (const s of ['owner-password-0123', secret, codes[0]!, codes[0]!.replace('-', '')]) expect(all).not.toContain(s);
    expect(await db.outboundEmail.count({ where: { to: owner, template: 'security_notice' } })).toBeGreaterThan(0);
  });

  it('recovers an owner who lost their authenticator only through the deployment command', async () => {
    const before = client();
    await before.post('/auth/login', { email: owner, password: 'owner-password-0123' });
    const recovery = (await db.mfaRecoveryCode.findMany({ where: { user: { email: owner }, usedAt: null } })).length;
    expect(recovery).toBeGreaterThan(0);

    await expect(recoverOwner(db, env, { email: owner, reason: 'short', operator: 'Test Operator' })).rejects.toThrow(/reason/);
    await expect(recoverOwner(db, env, { email: org.users.organisation_admin, reason: 'Lost authenticator phone', operator: 'Test Operator' })).rejects.toThrow(/No super administrator/);
    const out = await recoverOwner(db, env, { email: owner, reason: 'Lost authenticator phone', operator: 'Test Operator' });

    expect(await db.mfaFactor.count({ where: { user: { email: owner }, disabledAt: null } })).toBe(0);
    expect(await db.mfaRecoveryCode.count({ where: { user: { email: owner } } })).toBe(0);
    expect(await db.session.count({ where: { user: { email: owner }, revokedAt: null } })).toBe(0);
    // The old password no longer works.
    expect((await client().post('/auth/login', { email: owner, password: 'owner-password-0123' })).status).toBe(401);
    const token = new URL(out.setPasswordUrl).searchParams.get('token');
    expect((await client().post('/auth/password/reset', { token, password: 'owner-password-4567' })).status).toBe(204);
    const c = client();
    expect((await c.post('/auth/login', { email: owner, password: 'owner-password-4567' })).body.data.mfa.stage).toBe('enrol');
    expect((await db.platformAuditEvent.findFirst({ where: { action: 'owner_recovered', summary: { contains: owner } } }))?.summary).toContain('Lost authenticator phone');
    expect((await eventsFor(owner, 'owner_recovered'))[0]?.severity).toBe('critical');
  });
});

describe('unified login and workspaces', () => {
  it('resolves every account type from the database and ignores what the browser claims', async () => {
    const admin = client();
    const res = await admin.post('/auth/login', { email: org.users.organisation_admin, password: PASSWORD, role: 'super_admin', platformRole: 'super_admin', accountType: 'super_admin', organisationId: '00000000-0000-0000-0000-000000000000', platformAdmin: true });
    expect(res.status).toBe(200);
    expect(res.body.data.user).toMatchObject({ accountType: 'customer_admin', workspace: 'customer', mfa: { required: false } });
    expect(res.body.data.user.platformRole).toBeUndefined();
    const emp = await client().post('/auth/login', { email: org.users.fleet_manager, password: PASSWORD });
    expect(emp.body.data.user).toMatchObject({ accountType: 'customer_employee', workspace: 'customer' });

    const expected = { super_admin: 'super_admin', operations_admin: 'platform_operations', developer: 'platform_developer', finance_admin: 'platform_finance', support_officer: 'platform_support', auditor: 'platform_auditor' } as const;
    for (const [role, type] of Object.entries(expected)) {
      const email = await createPlatformAdmin(db, role as keyof typeof expected);
      const s = await signIn(app, email);
      const u = (await s.get('/auth/session')).body.data.user;
      expect(u).toMatchObject({ accountType: type, workspace: 'platform', platformRole: role, mfa: { enrolled: true, required: true } });
    }
    // Spoofed headers change nothing.
    const spoof = await admin.get('/platform/overview').set('X-Platform-Role', 'super_admin').set('X-Account-Type', 'super_admin');
    expect(spoof.status).toBe(403);
  });

  it('refuses to sign staff in when the server cannot hold MFA secrets', async () => {
    const noKey = setup({ MFA_SECRET_KEY: '' });
    const email = await createPlatformAdmin(db, 'support_officer', { mfa: false });
    const r = await request(noKey.app).post('/api/v1/auth/login').set('X-Requested-With', 'chengeta-web').set('Origin', WEB).send({ email, password: PASSWORD });
    expect(r.status).toBe(503);
    expect(r.body.code).toBe('mfa_not_configured');
    await noKey.db.$disconnect();
  });
});

describe('platform access control', () => {
  it('blocks customers from every platform route, records it, and never lets them become staff', async () => {
    const admin = await signIn(app, org.users.organisation_admin, org.orgId);
    for (const p of ['/platform/overview', '/platform/organisations', '/platform/invoices', '/platform/users', '/platform/security/events', '/platform/technical', '/platform/audit', '/platform/me']) {
      expect((await admin.get(p)).status, p).toBe(403);
    }
    expect((await admin.post('/platform/users', { email: 'me@x.example', firstName: 'A', lastName: 'B', role: 'super_admin', reason: 'I would like to be the owner' })).status).toBe(403);
    expect((await admin.post('/platform/elevations', { permissions: ['platform:audit:read'], minutes: 30, reason: 'customer trying to elevate' })).status).toBe(403);
    const me = await db.user.findUniqueOrThrow({ where: { email: org.users.organisation_admin } });
    expect((await admin.patch(`/members/${me.id}`, { role: 'super_admin' })).status).toBe(422);
    expect((await eventsFor(org.users.organisation_admin, 'platform_access_denied')).length).toBeGreaterThan(0);
    // The database refuses too, even for code that bypasses the API.
    await expect(db.user.update({ where: { id: me.id }, data: { platformAdmin: true, platformRole: 'super_admin' } })).rejects.toThrow();
    expect((await db.user.findUniqueOrThrow({ where: { id: me.id } })).platformAdmin).toBe(false);
    const staffId = await idOf(await createPlatformAdmin(db, 'auditor'));
    await expect(db.membership.create({ data: { userId: staffId, organisationId: org.orgId, role: 'auditor' } })).rejects.toThrow();
    // Super administrators cannot turn a customer account into staff.
    const sa = await signIn(app, await createPlatformAdmin(db, 'super_admin'));
    expect((await sa.post('/platform/users', { email: org.users.auditor, firstName: 'A', lastName: 'B', role: 'super_admin', reason: 'promoting a customer account' })).status).toBe(409);
  });

  it('keeps Platform Developers to technical areas', async () => {
    const dev = await signIn(app, await createPlatformAdmin(db, 'developer'));
    expect((await dev.get('/platform/technical')).status).toBe(200);
    expect((await dev.get('/platform/technical')).body.data.migrations.some((m: { name: string }) => m.name.endsWith('unified_login_mfa'))).toBe(true);
    expect(JSON.stringify((await dev.get('/platform/technical')).body)).not.toContain(env.MFA_SECRET_KEY!);
    expect((await dev.get('/platform/health')).status).toBe(200);
    for (const p of ['/platform/invoices', '/platform/pricing', '/platform/organisations', '/platform/users', '/platform/security/events', '/platform/support/tickets', '/platform/payments', '/platform/audit']) {
      expect((await dev.get(p)).status, p).toBe(403);
    }
    const orgId = org.orgId;
    expect((await dev.post(`/platform/organisations/${orgId}/subscription`, { action: 'cancel', reason: 'developer cancelling a subscription' })).status).toBe(403);
    expect((await dev.post('/platform/support-access/requests', { organisationId: orgId, reason: 'developer wants customer data' })).status).toBe(403);
    expect((await dev.post('/platform/users', { email: 'd@x.example', firstName: 'A', lastName: 'B', role: 'super_admin', reason: 'developer creating an owner' })).status).toBe(403);
    // Customer data is out of reach without a customer-approved grant.
    expect((await dev.get('/vehicles').set('X-Organisation-Id', orgId)).status).toBe(403);
  });

  it('elevates a developer only through an approved, time-limited, audited request', async () => {
    const devEmail = await createPlatformAdmin(db, 'developer');
    const dev = await signIn(app, devEmail);
    const saEmail = await createPlatformAdmin(db, 'super_admin');
    const sa = await signIn(app, saEmail);
    const ops = await signIn(app, await createPlatformAdmin(db, 'operations_admin'));

    expect((await dev.post('/platform/elevations', { permissions: ['platform:billing:manage'], minutes: 60, reason: 'needs billing for debugging' })).status).toBe(422);
    expect((await dev.post('/platform/elevations', { permissions: ['platform:audit:read'], minutes: 600, reason: 'too long a window requested' })).status).toBe(422);
    expect((await dev.post('/platform/elevations', { permissions: ['platform:audit:read'], minutes: 60, reason: 'short' })).status).toBe(422);
    const req1 = await dev.post('/platform/elevations', { permissions: ['platform:organisations:read'], minutes: 60, reason: 'Investigating a failed subscription job' });
    expect(req1.status).toBe(201);
    expect(req1.body.data.status).toBe('pending');
    const id = req1.body.data.id as string;
    expect((await dev.post('/platform/elevations', { permissions: ['platform:audit:read'], minutes: 30, reason: 'a second request at once' })).status).toBe(409);
    expect((await dev.get('/platform/organisations')).status).toBe(403);
    // Not by the requester, not by roles without security:manage.
    expect((await dev.post(`/platform/elevations/${id}/approve`)).status).toBe(403);
    expect((await ops.post(`/platform/elevations/${id}/approve`)).status).toBe(403);
    // The database refuses self-approval and out-of-list permissions too.
    const devId = await idOf(devEmail);
    await expect(db.platformElevation.update({ where: { id }, data: { decidedById: devId } })).rejects.toThrow();
    await expect(db.platformElevation.create({ data: { userId: devId, permissions: ['platform:users:manage'], minutes: 30, reason: 'direct insert attempt' } })).rejects.toThrow();

    const ok = await sa.post(`/platform/elevations/${id}/approve`, { note: 'Approved for the job investigation' });
    expect(ok.status).toBe(200);
    expect(ok.body.data.status).toBe('approved');
    expect((await dev.get('/platform/organisations')).status).toBe(200);
    expect((await dev.get('/auth/session')).body.data.user.elevatedPermissions).toEqual(['platform:organisations:read']);
    // Still nothing financial.
    expect((await dev.get('/platform/invoices')).status).toBe(403);
    expect((await eventsFor(devEmail, 'elevated_access_used')).length).toBeGreaterThan(0);
    expect((await sa.post(`/platform/elevations/${id}/approve`)).status).toBe(409);

    // Expiry ends it with no action.
    await db.platformElevation.update({ where: { id }, data: { startsAt: new Date(Date.now() - 61 * 60_000), expiresAt: new Date(Date.now() - 60_000) } });
    expect((await dev.get('/platform/organisations')).status).toBe(403);
    expect((await dev.get('/platform/elevations')).body.data[0].status).toBe('expired');

    // Revocation ends it early.
    const req2 = await dev.post('/platform/elevations', { permissions: ['platform:audit:read'], minutes: 30, reason: 'Checking audit metadata for a bug' });
    await sa.post(`/platform/elevations/${req2.body.data.id}/approve`);
    expect((await dev.get('/platform/audit')).status).toBe(200);
    expect((await sa.post(`/platform/elevations/${req2.body.data.id}/revoke`, { reason: 'Investigation finished early' })).status).toBe(200);
    expect((await dev.get('/platform/audit')).status).toBe(403);
    const types = (await eventsFor(devEmail)).map((e) => e.type);
    for (const t of ['elevation_requested', 'elevation_approved', 'elevation_revoked']) expect(types).toContain(t);
    expect(await db.platformAuditEvent.count({ where: { action: 'elevation_approved' } })).toBeGreaterThan(0);
  });
});

describe('MFA and session security', () => {
  it('never treats a staff session without a verified second factor as signed in', async () => {
    const email = await createPlatformAdmin(db, 'super_admin');
    const c = client();
    expect((await c.post('/auth/login', { email, password: PASSWORD })).body.data.mfa.stage).toBe('verify');
    expect((await c.get('/platform/overview')).status).toBe(401);
    // Even a session row marked "full" by other means is refused without mfaVerifiedAt.
    const s = await db.session.findFirstOrThrow({ where: { user: { email } }, orderBy: { createdAt: 'desc' } });
    await db.session.update({ where: { id: s.id }, data: { stage: 'full' } });
    expect((await c.get('/platform/overview')).status).toBe(401);
  });

  it('ends the challenge after too many wrong codes and refuses replayed codes', async () => {
    const email = await createPlatformAdmin(db, 'finance_admin');
    const c = client();
    await c.post('/auth/login', { email, password: PASSWORD });
    for (let i = 0; i < env.MFA_MAX_ATTEMPTS - 1; i++) expect((await c.post('/auth/mfa/verify', { code: '000000' })).status).toBe(400);
    const last = await c.post('/auth/mfa/verify', { code: '000000' });
    expect(last.status).toBe(401);
    expect(last.body.code).toBe('mfa_locked');
    expect((await c.post('/auth/mfa/verify', { code: totpNow() })).status).toBe(401);
    expect((await eventsFor(email, 'mfa_lockout'))[0]?.severity).toBe('high');

    await resetStep(email);
    const a = client();
    await a.post('/auth/login', { email, password: PASSWORD });
    const code = totpNow();
    expect((await a.post('/auth/mfa/verify', { code })).status).toBe(200);
    const b = client();
    await b.post('/auth/login', { email, password: PASSWORD });
    expect((await b.post('/auth/mfa/verify', { code })).status).toBe(400);
  });

  it('rate-limits code checks per client address', async () => {
    const limited = setup({ MFA_RATE_LIMIT_PER_MINUTE: '3' });
    const email = await createPlatformAdmin(db, 'auditor');
    const agent = request.agent(limited.app);
    const h = (r: request.Test) => r.set('X-Requested-With', 'chengeta-web').set('Origin', WEB);
    await h(agent.post('/api/v1/auth/login')).send({ email, password: PASSWORD });
    const codes = [];
    for (let i = 0; i < 4; i++) codes.push((await h(agent.post('/api/v1/auth/mfa/verify')).send({ code: '000000' })).status);
    expect(codes).toEqual([400, 400, 400, 429]);
    await limited.db.$disconnect();
  });

  it('protects two-step verification from being removed by staff, and lets customers opt in', async () => {
    const staff = await signIn(app, await createPlatformAdmin(db, 'super_admin'));
    expect((await staff.del('/auth/mfa/totp')).status).toBe(403);
    expect((await staff.get('/auth/mfa')).body.data).toMatchObject({ required: true, totp: { enrolled: true }, webauthn: { available: false } });

    const email = org.users.compliance_manager;
    const cust = await signIn(app, email, org.orgId);
    expect((await cust.get('/auth/mfa')).body.data).toMatchObject({ required: false, totp: { enrolled: false } });
    const setup1 = await cust.post('/auth/mfa/totp/setup');
    expect(setup1.status).toBe(201);
    const secret = setup1.body.data.secret as string;
    expect((await cust.post('/auth/mfa/totp/confirm', { code: totpAt(secret, stepAt(Date.now())) })).status).toBe(200);
    // A customer with a factor now gets the code step too.
    const again = client();
    expect((await again.post('/auth/login', { email, password: PASSWORD })).body.data.mfa.stage).toBe('verify');
    expect((await again.post('/auth/mfa/verify', { code: totpAt(secret, stepAt(Date.now()) + 1) })).status).toBe(200);
    // Turning it off needs a fresh password-and-code confirmation.
    await db.session.updateMany({ where: { user: { email } }, data: { reauthAt: new Date(Date.now() - 60 * 60_000) } });
    const off = await cust.del('/auth/mfa/totp');
    expect(off.status).toBe(403);
    expect(off.body.code).toBe('reauth_required');
    expect((await cust.post('/auth/reauth', { password: PASSWORD })).status).toBe(400);
    await db.mfaFactor.updateMany({ where: { user: { email } }, data: { lastUsedStep: null } });
    expect((await cust.post('/auth/reauth', { password: PASSWORD, code: totpAt(secret, stepAt(Date.now())) })).status).toBe(200);
    expect((await cust.del('/auth/mfa/totp')).status).toBe(204);
    expect((await eventsFor(email, 'mfa_disabled'))[0]?.severity).toBe('high');
    expect((await client().post('/auth/login', { email, password: PASSWORD })).body.data.user).toBeDefined();
  });

  it('asks staff to re-authenticate before sensitive actions', async () => {
    const email = await createPlatformAdmin(db, 'super_admin');
    const sa = await signIn(app, email);
    await db.session.updateMany({ where: { user: { email } }, data: { reauthAt: new Date(Date.now() - 30 * 60_000) } });
    const body = { email: `new.${Date.now()}@chengeta.example`, firstName: 'New', lastName: 'Dev', role: 'developer', reason: 'Hiring a platform developer' };
    const denied = await sa.post('/platform/users', body);
    expect(denied.status).toBe(403);
    expect(denied.body.code).toBe('reauth_required');
    expect((await sa.post('/auth/reauth', { password: 'wrong-password', code: totpNow() })).status).toBe(400);
    await resetStep(email);
    expect((await sa.post('/auth/reauth', { password: PASSWORD, code: totpNow() })).status).toBe(200);
    expect((await sa.post('/platform/users', body)).status).toBe(201);
    expect((await eventsFor(body.email, 'staff_account_created'))[0]?.severity).toBe('high');
    const types = (await eventsFor(email)).map((e) => e.type);
    expect(types).toContain('reauth_failed');
    expect(types).toContain('reauth_succeeded');
  });

  it('lists and revokes sessions, and suspension ends access at once', async () => {
    const email = await createPlatformAdmin(db, 'support_officer');
    const one = await signIn(app, email);
    const two = await signIn(app, email);
    const list = (await one.get('/auth/sessions')).body.data as { id: string; current: boolean }[];
    expect(list.length).toBeGreaterThanOrEqual(2);
    expect(list.filter((s) => s.current)).toHaveLength(1);
    expect((await one.post('/auth/sessions/revoke-others')).body.data.revoked).toBeGreaterThanOrEqual(1);
    expect((await two.get('/auth/session')).status).toBe(401);
    expect((await one.get('/auth/session')).status).toBe(200);

    const saEmail = await createPlatformAdmin(db, 'super_admin');
    const sa = await signIn(app, saEmail);
    const id = await idOf(email);
    expect((await sa.post(`/platform/security/staff/${id}/revoke-sessions`, { reason: 'Laptop reported stolen' })).body.data.revoked).toBeGreaterThanOrEqual(1);
    expect((await one.get('/auth/session')).status).toBe(401);

    const three = await signIn(app, email);
    expect((await sa.patch(`/platform/users/${id}`, { status: 'deactivated', reason: 'Left the company today' })).status).toBe(204);
    expect((await three.get('/auth/session')).status).toBe(401);
    expect((await client().post('/auth/login', { email, password: PASSWORD })).status).toBe(401);
    expect((await eventsFor(email, 'account_status_changed'))[0]?.severity).toBe('high');
    expect((await eventsFor(email, 'login_failed')).at(-1)?.detail).toEqual({ reason: 'account_deactivated' });
  });

  it('ends idle staff sessions and resets a lost authenticator through a super administrator', async () => {
    const email = await createPlatformAdmin(db, 'auditor');
    const s = await signIn(app, email);
    await db.session.updateMany({ where: { user: { email }, revokedAt: null }, data: { lastSeenAt: new Date(Date.now() - (env.STAFF_IDLE_MINUTES + 1) * 60_000) } });
    expect((await s.get('/auth/session')).status).toBe(401);
    expect(await eventsFor(email, 'session_idle_expired')).toHaveLength(1);

    const sa = await signIn(app, await createPlatformAdmin(db, 'super_admin'));
    const id = await idOf(email);
    expect((await sa.post(`/platform/security/staff/${id}/reset-mfa`, { reason: 'short' })).status).toBe(422);
    expect((await sa.post(`/platform/security/staff/${id}/reset-mfa`, { reason: 'Phone lost, identity confirmed by video call' })).status).toBe(204);
    expect((await client().post('/auth/login', { email, password: PASSWORD })).body.data.mfa.stage).toBe('enrol');
    const staff = (await sa.get('/platform/security/staff')).body.data as { email: string; mfaEnrolled: boolean }[];
    expect(staff.find((r) => r.email === email)?.mfaEnrolled).toBe(false);
    expect((await eventsFor(email, 'mfa_reset'))[0]?.severity).toBe('critical');
  });

  it('notes new devices and keeps the security trail append-only and readable only by permitted staff', async () => {
    const email = org.users.finance_officer;
    await request(app).post('/api/v1/auth/login').set('X-Requested-With', 'chengeta-web').set('Origin', WEB).set('User-Agent', 'Browser A').send({ email, password: PASSWORD });
    await request(app).post('/api/v1/auth/login').set('X-Requested-With', 'chengeta-web').set('Origin', WEB).set('User-Agent', 'Browser B').send({ email, password: PASSWORD });
    expect((await eventsFor(email, 'new_device_sign_in')).length).toBeGreaterThan(0);
    await request(app).post('/api/v1/auth/login').set('X-Requested-With', 'chengeta-web').set('Origin', WEB).send({ email, password: 'not-the-password' });
    const failed = (await eventsFor(email, 'login_failed')).at(-1)!;
    expect(JSON.stringify(failed)).not.toContain('not-the-password');

    const ev = await db.securityEvent.findFirstOrThrow({ where: { email } });
    await expect(db.securityEvent.update({ where: { id: ev.id }, data: { summary: 'tampered' } })).rejects.toThrow(/append-only/);
    await expect(db.securityEvent.delete({ where: { id: ev.id } })).rejects.toThrow(/append-only/);

    const auditor = await signIn(app, await createPlatformAdmin(db, 'auditor'));
    expect((await auditor.get('/platform/security/events')).status).toBe(200);
    expect((await auditor.get('/platform/security/staff')).status).toBe(200);
    expect((await auditor.post(`/platform/security/staff/${ev.userId}/revoke-sessions`, { reason: 'auditor should not do this' })).status).toBe(403);
    const ops = await signIn(app, await createPlatformAdmin(db, 'operations_admin'));
    expect((await ops.get('/platform/security/events')).status).toBe(403);

    // Customer role changes are security events too.
    const admin = await signIn(app, org.users.organisation_admin, org.orgId);
    const m = await db.membership.findFirstOrThrow({ where: { organisationId: org.orgId, user: { email: org.users.auditor } } });
    expect((await admin.patch(`/members/${m.userId}`, { role: 'operations_manager' })).status).toBe(200);
    expect(await db.securityEvent.count({ where: { type: 'role_changed', summary: { contains: org.orgId } } })).toBeGreaterThan(0);
  });
});
