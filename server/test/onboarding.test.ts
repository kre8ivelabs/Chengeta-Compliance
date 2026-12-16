import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createOrg, createPlatformAdmin, PASSWORD, registerAndActivate, registration, setup, signIn, WEB } from './helpers.ts';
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
  it('creates the organisation and administrator, never a platform account, and starts no trial before verification', async () => {
    const body = { ...registration(), platformAdmin: true, platformRole: 'super_admin', administrator: { ...registration().administrator, platformAdmin: true, platformRole: 'super_admin' } };
    const res = await pub().post('/registrations', body);
    expect(res.status).toBe(201);
    expect(res.body.data.verification.emailSent).toBe(false);
    expect(res.body.data.verification.link).toMatch(/\/register\/verify\?token=/);
    expect(res.body.data.activation).toEqual({ status: 'pending_verification', trialDays: 14 });
    const orgId = res.body.data.organisation.id as string;
    const user = await db.user.findUniqueOrThrow({ where: { email: body.administrator.email } });
    expect(user.platformAdmin).toBe(false);
    expect(user.platformRole).toBeNull();
    expect(user.emailVerifiedAt).toBeNull();
    // Submitting the form does not start a trial.
    expect(await db.subscription.findUnique({ where: { organisationId: orgId } })).toBeNull();
    expect((await db.organisation.findUniqueOrThrow({ where: { id: orgId } })).accountStatus).toBe('pending_activation');
    // The email is recorded, not claimed as sent.
    expect(await db.outboundEmail.count({ where: { to: body.administrator.email, status: 'not_sent' } })).toBe(1);

    // No session before the email is confirmed.
    const early = await request(app).post('/api/v1/auth/login').set('X-Requested-With', 'chengeta-web').set('Origin', WEB).send({ email: body.administrator.email, password: PASSWORD });
    expect(early.status).toBe(403);
    expect(early.body.code).toBe('activation_required');
    expect(early.headers['set-cookie']).toBeUndefined();

    // Confirming the email activates the organisation and starts exactly a 14-day trial, computed by the server.
    const token = new URL(res.body.data.verification.link).searchParams.get('token')!;
    const before = Date.now();
    const act = await pub().post('/auth/activate', { token });
    expect(act.status).toBe(200);
    expect(act.body.data.organisation).toMatchObject({ id: orgId, status: 'trial_started', trial: { planName: 'Essential', days: 14 } });
    const sub = await db.subscription.findUniqueOrThrow({ where: { organisationId: orgId }, include: { plan: true } });
    expect(sub.status).toBe('trialing');
    expect(sub.plan.code).toBe('starter');
    expect(sub.trialStartedAt!.getTime()).toBeGreaterThanOrEqual(before - 5);
    expect(sub.trialEndsAt!.getTime() - sub.trialStartedAt!.getTime()).toBe(14 * 86_400_000);
    expect((await db.organisation.findUniqueOrThrow({ where: { id: orgId } })).accountStatus).toBe('active');

    const admin = await signIn(app, body.administrator.email, orgId);
    expect((await admin.get('/platform/overview')).status).toBe(403);
    expect((await admin.get('/vehicles')).status).toBe(200);
    const session = await admin.get('/auth/session');
    expect(session.body.data.user.platformRole).toBeUndefined();
    expect(session.body.data.user.emailVerified).toBe(true);
    expect(session.body.data.user.role).toBe('organisation_admin');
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

  it('activation links are single-use and expire, and a new link can be requested without revealing accounts', async () => {
    const { body, orgId, link } = await registered();
    const token = new URL(link).searchParams.get('token')!;
    const userId = (await db.user.findUniqueOrThrow({ where: { email: body.administrator.email } })).id;
    // A new link at most every two minutes: move the first one back in time.
    await db.emailToken.updateMany({ where: { userId }, data: { createdAt: new Date(Date.now() - 300_000) } });
    expect((await pub().post('/auth/verification/resend', { email: body.administrator.email })).body.data.link).not.toBeNull();
    // Too soon for another one.
    expect((await pub().post('/auth/verification/resend', { email: body.administrator.email })).body.data.link).toBeNull();
    await db.emailToken.updateMany({ where: { userId }, data: { createdAt: new Date(Date.now() - 300_000) } });
    const resend = await pub().post('/auth/verification/resend', { email: body.administrator.email });
    expect(resend.status).toBe(202);
    expect(resend.body.data.emailSent).toBe(false);
    const fresh = new URL(resend.body.data.link).searchParams.get('token')!;
    expect((await pub().post('/auth/activate', { token })).status).toBe(400);
    // Unknown accounts get the same answer and no link.
    const unknown = await pub().post('/auth/verification/resend', { email: `nobody.${randomUUID().slice(0, 6)}@test.example` });
    expect(unknown.status).toBe(202);
    expect(unknown.body.data.link).toBeNull();
    // An expired link is refused and starts nothing.
    await db.emailToken.updateMany({ where: { usedAt: null, userId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const expired = await pub().post('/auth/activate', { token: fresh });
    expect(expired.status).toBe(400);
    expect(expired.body.code).toBe('invalid_token');
    expect(await db.subscription.findUnique({ where: { organisationId: orgId } })).toBeNull();
    // An expired link does not hold back a new one, even within two minutes of it.
    // A new link works once; the second use and a repeat activation start nothing more.
    const again = await pub().post('/auth/verification/resend', { email: body.administrator.email });
    const t2 = new URL(again.body.data.link).searchParams.get('token')!;
    const [one, two] = await Promise.all([pub().post('/auth/activate', { token: t2 }), pub().post('/auth/activate', { token: t2 })]);
    expect([one.status, two.status].sort()).toEqual([200, 400]);
    expect(await db.subscription.count({ where: { organisationId: orgId } })).toBe(1);
    expect(await db.subscriptionEvent.count({ where: { organisationId: orgId, type: 'trial_started' } })).toBe(1);
    // Verified now: invitations are allowed.
    const admin = await signIn(app, body.administrator.email, orgId);
    const invite = { invitations: [{ email: `fleet.${randomUUID().slice(0, 6)}@test.example`, name: 'Farai Fleet', role: 'fleet_manager' }] };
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

  it('lets only one of two simultaneous requests use a reset link', async () => {
    const f = await createOrg(db);
    const res = await pub().post('/auth/password/forgot', { email: f.users.auditor });
    const token = new URL(res.body.data.link).searchParams.get('token')!;
    const [a, b] = await Promise.all([
      pub().post('/auth/password/reset', { token, password: 'first-racing-password' }),
      pub().post('/auth/password/reset', { token, password: 'second-racing-password' }),
    ]);
    expect([a.status, b.status].sort()).toEqual([204, 400]);
    const completed = await db.securityEvent.count({ where: { type: 'password_reset_completed', email: f.users.auditor } });
    expect(completed).toBe(1);
  });
});

describe('onboarding progress', () => {
  it('saves and resumes onboarding steps', async () => {
    const { body, orgId } = await registerAndActivate(app);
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
