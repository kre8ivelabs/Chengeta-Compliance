import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createOrg, createPlatformAdmin, PASSWORD, registration, setup, signIn, WEB } from './helpers.ts';
import { ensurePlans } from '../src/plans.ts';

const { db, app } = setup();
const pub = () => ({
  post: (p: string, body: object, key?: string) => {
    const r = request(app).post(`/api/v1${p}`).set('X-Requested-With', 'chengeta-web').set('Origin', WEB);
    if (key) r.set('Idempotency-Key', key);
    return r.send(body);
  },
  get: (p: string) => request(app).get(`/api/v1${p}`).set('X-Requested-With', 'chengeta-web').set('Origin', WEB),
});

beforeAll(async () => {
  await ensurePlans(db);
});

describe('organisation registration', () => {
  it('creates the organisation, administrator and trial, and never a platform account', async () => {
    const body = { ...registration(), platformAdmin: true, platformRole: 'super_admin', administrator: { ...registration().administrator, platformAdmin: true, platformRole: 'super_admin' } };
    const res = await pub().post('/registrations', body);
    expect(res.status).toBe(201);
    expect(res.body.data.verification.emailSent).toBe(false);
    expect(res.body.data.verification.link).toMatch(/\/activate\?token=/);
    const user = await db.user.findUniqueOrThrow({ where: { email: body.administrator.email } });
    expect(user.platformAdmin).toBe(false);
    expect(user.platformRole).toBeNull();
    expect(user.emailVerifiedAt).toBeNull();
    const sub = await db.subscription.findUniqueOrThrow({ where: { organisationId: res.body.data.organisation.id }, include: { plan: true } });
    expect(sub.status).toBe('trialing');
    expect(sub.plan.code).toBe('starter');
    // The email is recorded, not claimed as sent.
    expect(await db.outboundEmail.count({ where: { to: body.administrator.email, status: 'not_sent' } })).toBe(1);

    const admin = await signIn(app, body.administrator.email, res.body.data.organisation.id);
    expect((await admin.get('/platform/overview')).status).toBe(403);
    expect((await admin.get('/vehicles')).status).toBe(200);
    const session = await admin.get('/auth/session');
    expect(session.body.data.user.platformRole).toBeUndefined();
    expect(session.body.data.user.emailVerified).toBe(false);
  });

  it('lets the web app send an Idempotency-Key across origins', async () => {
    const pre = await request(app).options('/api/v1/registrations').set('Origin', WEB).set('Access-Control-Request-Method', 'POST').set('Access-Control-Request-Headers', 'content-type,idempotency-key,x-requested-with');
    expect(pre.status).toBe(204);
    expect(pre.headers['access-control-allow-headers']).toMatch(/Idempotency-Key/);
  });

  it('returns the first result when the same registration is retried with the same key', async () => {
    const body = registration();
    const key = `reg-${randomUUID()}`;
    const first = await pub().post('/registrations', body, key);
    const second = await pub().post('/registrations', body, key);
    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.body.data.replayed).toBe(true);
    expect(second.body.data.organisation.id).toBe(first.body.data.organisation.id);
    expect(await db.organisation.count({ where: { name: body.organisation.legalName } })).toBe(1);
    expect(await db.user.count({ where: { email: body.administrator.email } })).toBe(1);
  });

  it('refuses a second registration of the same administrator, organisation name or registration number', async () => {
    const tag = randomUUID().slice(0, 8);
    const body = registration(tag);
    expect((await pub().post('/registrations', body)).status).toBe(201);
    const sameEmail = await pub().post('/registrations', registration(undefined, { email: body.administrator.email }));
    expect(sameEmail.status).toBe(409);
    expect(sameEmail.body.details['administrator.email']).toBeDefined();
    const sameName = await pub().post('/registrations', registration(undefined, { name: `  ${body.organisation.legalName.toUpperCase()} ` }));
    expect(sameName.status).toBe(409);
    expect(sameName.body.details['organisation.legalName']).toBeDefined();
    const sameReg = await pub().post('/registrations', registration(undefined, { regNo: body.organisation.registrationNumber.toLowerCase() }));
    expect(sameReg.status).toBe(409);
    expect(sameReg.body.details['organisation.registrationNumber']).toBeDefined();
  });

  it('creates exactly one organisation when two identical registrations race', async () => {
    const body = registration();
    const results = await Promise.all([pub().post('/registrations', body, `a-${randomUUID()}`), pub().post('/registrations', body, `b-${randomUUID()}`)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await db.organisation.count({ where: { name: body.organisation.legalName } })).toBe(1);
  });

  it('validates input and refuses custom-agreement plans for a self-service trial', async () => {
    const bad = registration();
    bad.administrator.password = 'short';
    bad.organisation.shortName = 'TOO-LONG';
    const res = await pub().post('/registrations', bad);
    expect(res.status).toBe(422);
    expect(res.body.details['administrator.password']).toBeDefined();
    expect(res.body.details['organisation.shortName']).toBeDefined();
    expect((await pub().post('/registrations', registration(undefined, { plan: 'enterprise' }))).status).toBe(422);
  });
});

describe('email verification and invitations', () => {
  async function registered() {
    const body = registration();
    const res = await pub().post('/registrations', body);
    return { body, orgId: res.body.data.organisation.id as string, link: res.body.data.verification.link as string };
  }

  it('requires a verified administrator before invitations, and activation links are single-use', async () => {
    const { body, orgId, link } = await registered();
    const admin = await signIn(app, body.administrator.email, orgId);
    const invite = { invitations: [{ email: `fleet.${randomUUID().slice(0, 6)}@test.example`, name: 'Farai Fleet', role: 'fleet_manager' }] };
    expect((await admin.post('/members/invitations', invite)).body.code).toBe('email_not_verified');
    const token = new URL(link).searchParams.get('token')!;
    expect((await pub().post('/auth/activate', { token })).status).toBe(204);
    expect((await pub().post('/auth/activate', { token })).status).toBe(400);
    expect((await admin.get('/auth/session')).body.data.user.emailVerified).toBe(true);
    expect((await admin.post('/members/invitations', invite)).status).toBe(201);
  });

  it('activates an invited user through a one-time link', async () => {
    const f = await createOrg(db);
    const admin = await signIn(app, f.users.organisation_admin, f.orgId);
    const email = `new.${randomUUID().slice(0, 6)}@test.example`;
    const res = await admin.post('/members/invitations', { invitations: [{ email, name: 'Nyasha New', role: 'compliance_manager' }] });
    expect(res.status).toBe(201);
    expect(res.body.data.emailSent).toBe(false);
    const token = new URL(res.body.data.links[0].url).searchParams.get('token')!;
    // Invited accounts cannot sign in before accepting.
    expect((await request(app).post('/api/v1/auth/login').set('X-Requested-With', 'chengeta-web').set('Origin', WEB).send({ email, password: PASSWORD })).status).toBe(401);
    const details = await pub().get(`/auth/invitations/${token}`);
    expect(details.body.data).toMatchObject({ email, role: 'compliance_manager' });
    expect((await pub().post(`/auth/invitations/${token}/accept`, { firstName: 'Nyasha', lastName: 'New', password: PASSWORD })).status).toBe(204);
    expect((await pub().post(`/auth/invitations/${token}/accept`, { firstName: 'Nyasha', lastName: 'New', password: PASSWORD })).status).toBe(404);
    const member = await signIn(app, email, f.orgId);
    expect((await member.get('/vehicles')).status).toBe(200);
    expect((await db.membership.findFirstOrThrow({ where: { organisationId: f.orgId, user: { email } } })).role).toBe('compliance_manager');
  });

  it('rejects expired and withdrawn invitations', async () => {
    const f = await createOrg(db);
    const admin = await signIn(app, f.users.organisation_admin, f.orgId);
    const a = await admin.post('/members/invitations', { invitations: [{ email: `exp.${randomUUID().slice(0, 6)}@test.example`, name: 'Expired Person', role: 'auditor' }] });
    const tokenA = new URL(a.body.data.links[0].url).searchParams.get('token')!;
    await db.invitation.updateMany({ where: { organisationId: f.orgId, email: a.body.data.invited[0].email }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await pub().get(`/auth/invitations/${tokenA}`)).status).toBe(410);
    expect((await pub().post(`/auth/invitations/${tokenA}/accept`, { firstName: 'E', lastName: 'P', password: PASSWORD })).status).toBe(410);

    const b = await admin.post('/members/invitations', { invitations: [{ email: `rev.${randomUUID().slice(0, 6)}@test.example`, name: 'Revoked Person', role: 'auditor' }] });
    const tokenB = new URL(b.body.data.links[0].url).searchParams.get('token')!;
    const list = await admin.get('/members/invitations');
    const inv = list.body.data.find((i: { email: string }) => i.email === b.body.data.invited[0].email);
    expect((await admin.post(`/members/invitations/${inv.id}/revoke`)).status).toBe(204);
    expect((await pub().get(`/auth/invitations/${tokenB}`)).status).toBe(404);

    // Withdrawing an invited member from the users list also cancels the link.
    const c = await admin.post('/members/invitations', { invitations: [{ email: `wd.${randomUUID().slice(0, 6)}@test.example`, name: 'Withdrawn Person', role: 'auditor' }] });
    const tokenC = new URL(c.body.data.links[0].url).searchParams.get('token')!;
    expect((await admin.patch(`/members/${c.body.data.invited[0].id}`, { status: 'deactivated' })).status).toBe(200);
    expect((await pub().post(`/auth/invitations/${tokenC}/accept`, { firstName: 'W', lastName: 'P', password: PASSWORD })).status).toBe(404);
  });

  it('enforces who may invite, user limits and staff separation', async () => {
    const f = await createOrg(db, { maxUsers: 7 });
    const fleet = await signIn(app, f.users.fleet_manager, f.orgId);
    expect((await fleet.post('/members/invitations', { invitations: [{ email: 'x@test.example', name: 'X Person', role: 'auditor' }] })).status).toBe(403);
    const admin = await signIn(app, f.users.organisation_admin, f.orgId);
    const two = [1, 2].map((n) => ({ email: `cap${n}.${randomUUID().slice(0, 6)}@test.example`, name: `Cap ${n}`, role: 'auditor' }));
    const over = await admin.post('/members/invitations', { invitations: two });
    expect(over.status).toBe(402);
    expect(over.body.code).toBe('plan_limit');
    const staff = await createPlatformAdmin(db, 'support_officer');
    expect((await admin.post('/members/invitations', { invitations: [{ email: staff, name: 'Staff Person', role: 'auditor' }] })).status).toBe(422);
  });

  it('protects the last administrator and the caller’s own membership', async () => {
    const f = await createOrg(db);
    const admin = await signIn(app, f.users.organisation_admin, f.orgId);
    const me = await db.user.findUniqueOrThrow({ where: { email: f.users.organisation_admin } });
    expect((await admin.patch(`/members/${me.id}`, { role: 'auditor' })).status).toBe(403);
    const fleetUser = await db.user.findUniqueOrThrow({ where: { email: f.users.fleet_manager } });
    const changed = await admin.patch(`/members/${fleetUser.id}`, { role: 'operations_manager' });
    expect(changed.status).toBe(200);
    expect(changed.body.data.role).toBe('operations_manager');
    expect((await admin.patch(`/members/${fleetUser.id}`, { status: 'deactivated' })).status).toBe(200);
    // A deactivated member loses access on the next request.
    const gone = await signIn(app, f.users.fleet_manager, f.orgId).catch(() => null);
    expect(gone === null || (await gone.get('/vehicles')).status === 403).toBe(true);
  });

  it('resets a password with a one-time link and ends existing sessions', async () => {
    const f = await createOrg(db);
    const user = await signIn(app, f.users.auditor, f.orgId);
    const res = await pub().post('/auth/password/forgot', { email: f.users.auditor });
    expect(res.status).toBe(202);
    expect(res.body.data.emailSent).toBe(false);
    const unknown = await pub().post('/auth/password/forgot', { email: `nobody.${randomUUID()}@test.example` });
    expect(unknown.status).toBe(202);
    const token = new URL(res.body.data.link).searchParams.get('token')!;
    expect((await pub().post('/auth/password/reset', { token, password: 'a-brand-new-password' })).status).toBe(204);
    expect((await pub().post('/auth/password/reset', { token, password: 'another-new-password' })).status).toBe(400);
    expect((await user.get('/vehicles')).status).toBe(401);
  });
});

describe('onboarding progress', () => {
  it('saves and resumes onboarding steps', async () => {
    const body = registration();
    const reg = await pub().post('/registrations', body);
    const orgId = reg.body.data.organisation.id;
    const admin = await signIn(app, body.administrator.email, orgId);
    const start = await admin.get('/onboarding');
    expect(start.body.data.state.completedSteps).toEqual([1, 2, 3, 4, 5, 6]);
    await admin.post('/onboarding/steps/7', { outcome: 'skipped' });
    await admin.post('/onboarding/steps/9', { outcome: 'done' });
    // A new session (resume later) sees the same progress.
    const again = await signIn(app, body.administrator.email, orgId);
    const resumed = await again.get('/onboarding');
    expect(resumed.body.data.state.completedSteps).toEqual([1, 2, 3, 4, 5, 6, 9]);
    expect(resumed.body.data.state.skippedSteps).toEqual([7]);
    expect((await admin.post('/onboarding/steps/3', { outcome: 'done' })).status).toBe(422);
    const done = await admin.post('/onboarding/steps/11', { outcome: 'done' });
    expect(done.body.data.state.completedAt).toBeTruthy();
  });
});
