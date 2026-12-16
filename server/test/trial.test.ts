import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createPlatformAdmin, PASSWORD, registerAndActivate, registration, setup, signIn, vehicleBody, WEB } from './helpers.ts';
import { ensurePlans } from '../src/plans.ts';
import { serial } from '../src/payments/engine.ts';
import { syncSubscription } from '../src/commercial.ts';
import { runTrialReminders } from '../src/trial.ts';
import { testEnv } from './helpers.ts';

const { db, app } = setup();
const DAY = 86_400_000;
const pub = () => ({
  post: (p: string, body: object) => request(app).post(`/api/v1${p}`).set('X-Requested-With', 'chengeta-web').set('Origin', WEB).send(body),
});
const login = (email: string) => pub().post('/auth/login', { email, password: PASSWORD });
const TEST_POLICY = { maxRegistrationsPerIpPerDay: 0 };
let owner: Awaited<ReturnType<typeof signIn>>;
let operations: Awaited<ReturnType<typeof signIn>>;
let finance: Awaited<ReturnType<typeof signIn>>;

beforeAll(async () => {
  await ensurePlans(db);
  owner = await signIn(app, await createPlatformAdmin(db, 'super_admin'));
  operations = await signIn(app, await createPlatformAdmin(db, 'operations_admin'));
  finance = await signIn(app, await createPlatformAdmin(db, 'finance_admin'));
});

afterEach(async () => {
  await db.commercialSettings.update({ where: { id: 'default' }, data: { trialPolicy: TEST_POLICY } });
});

async function register(over: Parameters<typeof registration>[1] = {}) {
  const body = registration(undefined, over);
  const res = await pub().post('/registrations', body);
  expect(res.status).toBe(201);
  return { body, orgId: res.body.data.organisation.id as string, token: new URL(res.body.data.verification.link).searchParams.get('token')! };
}

describe('trial abuse review', () => {
  it('holds a disposable-email registration for review; staff approve or decline with a reason, and nothing is lost', async () => {
    const tag = randomUUID().slice(0, 8);
    const { body, orgId, token } = await register({ email: `admin.${tag}@mailinator.com` });
    const org = await db.organisation.findUniqueOrThrow({ where: { id: orgId } });
    expect(org.trialRiskFlags).toEqual(['disposable_email']);
    expect(org.trialReview).toBe('pending');
    expect(await db.securityEvent.count({ where: { type: 'trial_registration_flagged', email: body.administrator.email } })).toBe(1);

    // Email confirmed, but the trial waits for review.
    const act = await pub().post('/auth/activate', { token });
    expect(act.status).toBe(200);
    expect(act.body.data.organisation.status).toBe('pending_review');
    expect(await db.subscription.findUnique({ where: { organisationId: orgId } })).toBeNull();
    const refused = await login(body.administrator.email);
    expect(refused.status).toBe(403);
    expect(refused.body.code).toBe('trial_under_review');

    // The queue shows it; a reason is required; support staff cannot decide.
    const list = await operations.get('/platform/trials');
    expect(list.status).toBe(200);
    const row = list.body.data.rows.find((r: { organisationId: string }) => r.organisationId === orgId);
    expect(row).toMatchObject({ stage: 'pending_review', riskFlags: ['disposable_email'], administrator: { email: body.administrator.email, emailVerified: true } });
    expect(list.body.data.metrics.pendingReview).toBeGreaterThanOrEqual(1);
    const support = await signIn(app, await createPlatformAdmin(db, 'support_officer'));
    expect((await support.post(`/platform/trials/${orgId}/review`, { decision: 'approve', reason: 'Looks fine to me.' })).status).toBe(403);
    expect((await operations.post(`/platform/trials/${orgId}/review`, { decision: 'approve' })).status).toBe(422);

    // Declined: still kept, still refused, and can be approved later.
    expect((await operations.post(`/platform/trials/${orgId}/review`, { decision: 'decline', reason: 'Could not confirm the business; asked for documents.' })).status).toBe(200);
    expect((await login(body.administrator.email)).body.code).toBe('trial_under_review');
    expect(await db.organisation.count({ where: { id: orgId } })).toBe(1);
    const approved = await operations.post(`/platform/trials/${orgId}/review`, { decision: 'approve', reason: 'Company registration documents received and checked.' });
    expect(approved.status).toBe(200);
    const sub = await db.subscription.findUniqueOrThrow({ where: { organisationId: orgId } });
    expect(sub.status).toBe('trialing');
    expect(sub.trialEndsAt!.getTime() - sub.trialStartedAt!.getTime()).toBe(14 * DAY);
    expect((await login(body.administrator.email)).status).toBe(200);
    expect(await db.platformAuditEvent.count({ where: { organisationId: orgId, action: { in: ['trial_review_decline', 'trial_review_approve', 'trial_started'] } } })).toBe(3);
    // Reviewing again is refused: the trial has started.
    expect((await operations.post(`/platform/trials/${orgId}/review`, { decision: 'decline', reason: 'Second thoughts after the trial started.' })).status).toBe(409);
  });

  it('reviews repeated trials from one email domain, but not a busy network address on its own', async () => {
    // Every test request comes from one address: set the network limit just above what this run has already registered.
    const ip = (await db.organisation.findFirstOrThrow({ where: { registrationIp: { not: null } }, orderBy: { createdAt: 'desc' } })).registrationIp!;
    const sofar = await db.organisation.count({ where: { registrationIp: ip, createdAt: { gt: new Date(Date.now() - DAY) } } });
    await db.commercialSettings.update({ where: { id: 'default' }, data: { trialPolicy: { maxTrialsPerEmailDomain: 2, maxRegistrationsPerIpPerDay: sofar + 1 } } });
    const domain = `${randomUUID().slice(0, 8)}.test.example`;
    const first = await register({ email: `a@${domain}` });
    // Same network address again: one signal only, below twice the limit, so no review.
    const second = await register({ email: `b@${domain}` });
    const s2 = await db.organisation.findUniqueOrThrow({ where: { id: second.orgId } });
    expect(s2.trialRiskFlags).toEqual(['network_registration_count']);
    expect(s2.trialReview).toBe('none');
    // Third from the same domain within the window: reviewed.
    const third = await register({ email: `c@${domain}` });
    const t = await db.organisation.findUniqueOrThrow({ where: { id: third.orgId } });
    expect(t.trialRiskFlags).toContain('domain_trial_count');
    expect(t.trialReview).toBe('pending');
    expect((await db.organisation.findUniqueOrThrow({ where: { id: first.orgId } })).trialReview).toBe('none');
  });

  it('changes the eligibility rules only with permission and a reason, and records them', async () => {
    const rules = { selfServiceTrials: false, reviewDisposableEmail: true, maxTrialsPerEmailDomain: 3, domainWindowDays: 90, maxRegistrationsPerIpPerDay: 0, reviewEmailDomains: ['example.org'] };
    expect((await finance.put('/platform/trials/policy', { ...rules, reason: 'Pausing self-service trials.' })).status).toBe(403);
    expect((await operations.put('/platform/trials/policy', rules)).status).toBe(422);
    const ok = await operations.put('/platform/trials/policy', { ...rules, reason: 'Pausing self-service trials during the launch week.' });
    expect(ok.status).toBe(200);
    expect(ok.body.data.policy.selfServiceTrials).toBe(false);
    expect(await db.platformAuditEvent.count({ where: { action: 'trial_policy_changed' } })).toBeGreaterThanOrEqual(1);
    // With self-service off, every registration is reviewed.
    const { orgId } = await register();
    expect((await db.organisation.findUniqueOrThrow({ where: { id: orgId } })).trialRiskFlags).toEqual(['self_service_off']);
  });
});

describe('trial access and management', () => {
  it('refuses trial management to customers and to staff without the permission, including extensions', async () => {
    const { orgId, body } = await registerAndActivate(app);
    const admin = await signIn(app, body.administrator.email, orgId);
    expect((await admin.get('/platform/trials')).status).toBe(403);
    expect((await admin.post(`/platform/organisations/${orgId}/subscription`, { action: 'extend_trial', days: 30, reason: 'We need more time please.' })).status).toBe(403);
    const developer = await signIn(app, await createPlatformAdmin(db, 'developer'));
    expect((await developer.get('/platform/trials')).status).toBe(403);
    expect((await developer.post(`/platform/organisations/${orgId}/subscription`, { action: 'extend_trial', days: 30, reason: 'Testing an extension.' })).status).toBe(403);
    expect((await finance.post(`/platform/organisations/${orgId}/subscription`, { action: 'extend_trial', days: 30, reason: 'Customer asked for more time.' })).status).toBe(403);
    expect((await operations.post(`/platform/trials/${orgId}/end`, {})).status).toBe(422);
    // The status shortcut cannot activate a registration that has not started its trial.
    const pending = await register();
    expect((await owner.post(`/platform/organisations/${pending.orgId}/status`, { status: 'active', reason: 'Activating by hand.' })).status).toBe(409);
    expect(await db.subscription.findUnique({ where: { organisationId: pending.orgId } })).toBeNull();
  });

  it('shows every member the server-computed trial, and extends it with a reason and fresh reminders', async () => {
    const { orgId, body } = await registerAndActivate(app);
    const admin = await signIn(app, body.administrator.email, orgId);
    const t = await admin.get('/trial');
    expect(t.status).toBe(200);
    expect(t.body.data).toMatchObject({ status: 'trialing', planName: 'Essential', daysRemaining: 14 });
    expect(new Date(t.body.data.endsAt).getTime() - new Date(t.body.data.startedAt).getTime()).toBe(14 * DAY);
    expect(t.body.data.modules).toContain('vehicles');
    // The starter trial does not include every Enterprise module.
    expect(t.body.data.modules).not.toContain('finance');

    await db.subscription.update({ where: { organisationId: orgId }, data: { trialRemindersSent: [7] } });
    const ext = await operations.post(`/platform/organisations/${orgId}/subscription`, { action: 'extend_trial', days: 7, reason: 'Customer is importing a large fleet.' });
    expect(ext.status).toBe(200);
    const sub = await db.subscription.findUniqueOrThrow({ where: { organisationId: orgId } });
    expect(sub.trialEndsAt!.getTime() - sub.trialStartedAt!.getTime()).toBe(21 * DAY);
    expect(sub.trialRemindersSent).toEqual([]);
    expect(await db.platformAuditEvent.count({ where: { organisationId: orgId, action: 'subscription_extend_trial' } })).toBe(1);
  });

  it('records each reminder once (7, 3, 1 days and expiry), in-app delivered and email not sent without a provider', async () => {
    const { orgId } = await registerAndActivate(app);
    const sub = await db.subscription.findUniqueOrThrow({ where: { organisationId: orgId } });
    const end = sub.trialEndsAt!;
    const at = (msBefore: number) => new Date(end.getTime() - msBefore);
    const env = testEnv();
    const attempts = () => db.notificationAttempt.findMany({ where: { organisationId: orgId, subjectType: 'trial' }, orderBy: { at: 'asc' } });

    await runTrialReminders(db, env, at(10 * DAY));
    expect(await attempts()).toHaveLength(0);
    await runTrialReminders(db, env, at(7 * DAY - 1000));
    await runTrialReminders(db, env, at(7 * DAY - 2000));
    let rows = await attempts();
    expect(rows.map((r) => `${r.alertTitle}|${r.channel}|${r.status}`)).toEqual(['Free trial ends in 7 days|in_app|delivered', 'Free trial ends in 7 days|email|not_sent_provider_not_configured']);
    // Missed the 3-day point: only the nearest reminder (1 day) is sent, never a late one.
    await runTrialReminders(db, env, at(DAY - 1000));
    rows = await attempts();
    expect(rows.filter((r) => r.channel === 'in_app').map((r) => r.alertTitle)).toEqual(['Free trial ends in 7 days', 'Free trial ends in 1 day']);
    expect((await db.subscription.findUniqueOrThrow({ where: { organisationId: orgId } })).trialRemindersSent.sort()).toEqual([1, 3, 7]);
    // Expiry: recorded by the lifecycle, then one expiry notice.
    await serial(db, (tx) => syncSubscription(tx, orgId, new Date(end.getTime() + 1000)));
    await runTrialReminders(db, env, new Date(end.getTime() + 2000));
    await runTrialReminders(db, env, new Date(end.getTime() + 3000));
    rows = await attempts();
    expect(rows.filter((r) => r.channel === 'in_app').map((r) => r.alertTitle)).toEqual(['Free trial ends in 7 days', 'Free trial ends in 1 day', 'Free trial ended']);
    expect(rows.some((r) => r.channel === 'email' && r.status !== 'not_sent_provider_not_configured')).toBe(false);
  });

  it('after expiry keeps data, billing and support; conversion is invoiced and restores access only when payment is confirmed', async () => {
    const { orgId, body } = await registerAndActivate(app, registration(undefined, { plan: 'professional' }));
    const admin = await signIn(app, body.administrator.email, orgId);
    expect((await admin.post('/vehicles', vehicleBody(randomUUID().slice(0, 5)))).status).toBe(201);
    // CHENGETA ends the trial early, with a reason.
    expect((await operations.post(`/platform/trials/${orgId}/end`, { reason: 'Confirmed duplicate of an earlier trial.' })).status).toBe(200);
    expect((await admin.post('/vehicles', vehicleBody(randomUUID().slice(0, 5)))).status).toBe(402);
    expect((await admin.get('/vehicles')).body.data.length).toBe(1);
    expect((await admin.get('/billing')).status).toBe(200);
    expect((await admin.get('/trial')).body.data).toMatchObject({ status: 'expired', daysRemaining: 0 });
    expect((await operations.post(`/platform/trials/${orgId}/end`, { reason: 'Ending it a second time.' })).status).toBe(409);

    // Conversion: Platform Finance issues the activation invoice; nothing changes until payment is confirmed.
    expect((await operations.post(`/platform/trials/${orgId}/convert`, { reason: 'Customer asked to convert.' })).status).toBe(403);
    const conv = await finance.post(`/platform/trials/${orgId}/convert`, { billingPeriod: 'monthly', reason: 'Customer asked to convert by phone.' });
    expect(conv.status).toBe(200);
    const inv = await db.subscriptionInvoice.findFirstOrThrow({ where: { organisationId: orgId, number: conv.body.data.invoiceNumber } });
    expect((await db.subscription.findUniqueOrThrow({ where: { organisationId: orgId } })).status).toBe('expired');
    expect((await finance.post(`/platform/invoices/${inv.id}/confirm-payment`, { amountMinor: inv.totalMinor, reference: 'BANK-TRIAL-1', reason: 'Seen on the bank statement today.' })).status).toBe(200);
    expect((await db.subscription.findUniqueOrThrow({ where: { organisationId: orgId } })).status).toBe('active');
    expect((await admin.post('/vehicles', vehicleBody(randomUUID().slice(0, 5)))).status).toBe(201);
    const list = await owner.get('/platform/trials');
    expect(list.body.data.rows.find((r: { organisationId: string }) => r.organisationId === orgId).stage).toBe('converted');
    expect(list.body.data.metrics.converted).toBeGreaterThanOrEqual(1);
  });

  it('never gives a second trial to the same organisation or administrator', async () => {
    const { body, orgId } = await registerAndActivate(app);
    // Same administrator or organisation registering again is refused (existing duplicate rules).
    expect((await pub().post('/registrations', registration(undefined, { email: body.administrator.email }))).status).toBe(409);
    expect((await pub().post('/registrations', registration(undefined, { name: body.organisation.legalName }))).status).toBe(409);
    // Approving a registration that already has its trial is refused.
    expect((await operations.post(`/platform/trials/${orgId}/review`, { decision: 'approve', reason: 'Trying to restart the trial.' })).status).toBe(409);
    expect(await db.subscriptionEvent.count({ where: { organisationId: orgId, type: 'trial_started' } })).toBe(1);
  });
});

describe('public plan catalogue', () => {
  it('shows live plans without prices until they are published, and never internal fields', async () => {
    const res = await request(app).get('/api/v1/public/plans');
    expect(res.status).toBe(200);
    const plans = res.body.data as { code: string; monthlyPriceMinor: number | null; pricesPublished: boolean; trialDays: number; selfServiceTrial: boolean }[];
    // Other test files add plans of their own; the standard four must be listed, in order.
    expect(plans.map((p) => p.code).filter((c) => ['starter', 'professional', 'business', 'enterprise'].includes(c))).toEqual(['starter', 'professional', 'business', 'enterprise']);
    expect(plans.every((p) => p.monthlyPriceMinor === null && !p.pricesPublished)).toBe(true);
    expect(plans.find((p) => p.code === 'starter')).toMatchObject({ trialDays: 14, selfServiceTrial: true });
    expect(plans.find((p) => p.code === 'enterprise')).toMatchObject({ trialDays: 0, selfServiceTrial: false });
    expect(Object.keys(res.body.data[0])).not.toContain('version');
    expect(Object.keys(res.body.data[0])).not.toContain('updatedBy');

    const published = setup({ PUBLIC_PRICES_PUBLISHED: 'true' });
    const priced = await request(published.app).get('/api/v1/public/plans');
    const starter = priced.body.data.find((p: { code: string }) => p.code === 'starter');
    const stored = await db.plan.findUniqueOrThrow({ where: { code: 'starter' } });
    expect(starter.monthlyPriceMinor).toBe(stored.priceMinor);
    expect(priced.body.data.find((p: { code: string }) => p.code === 'enterprise').monthlyPriceMinor).toBeNull();
    await published.db.$disconnect();
  });
});
