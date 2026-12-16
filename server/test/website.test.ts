import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createOrg, createPlatformAdmin, registration, setup, signIn, WEB } from './helpers.ts';
import { ensurePlans } from '../src/plans.ts';
import { TIERED_FEATURES } from '../../src/domain/access.ts';
import { TERMS_VERSION } from '../../src/domain/trial.ts';

/**
 * Public website milestone: the shared pricing source, plan features on the
 * server, agreed-price locks, terms acceptance at registration and the website
 * enquiry form.
 */
const hidden = setup();
const published = setup({ PUBLIC_PRICES_PUBLISHED: 'true', ENQUIRY_RATE_LIMIT_PER_HOUR: '3' });
const notify = setup({ ENQUIRY_NOTIFY_EMAIL: 'sales-inbox@chengeta.example' });
const { db } = hidden;

const pub = (app: typeof hidden.app) => ({
  get: (p: string) => request(app).get(`/api/v1${p}`).set('X-Requested-With', 'chengeta-web').set('Origin', WEB),
  post: (p: string, body: object, headers: Record<string, string> = {}) => request(app).post(`/api/v1${p}`).set('X-Requested-With', 'chengeta-web').set('Origin', WEB).set(headers).send(body),
});

const enquiry = (over: Record<string, unknown> = {}) => ({
  type: 'enterprise_sales',
  fullName: 'Tariro Moyo',
  organisation: 'Example Logistics',
  email: `tariro.${randomUUID().slice(0, 6)}@example.co.zw`,
  phone: '+263 77 000 0000',
  message: 'We run 220 vehicles across three depots and want a quotation.',
  ...over,
});

beforeAll(async () => {
  await ensurePlans(db);
});

describe('public plan catalogue (one pricing source for the website and billing)', () => {
  it('hides prices until they are published, but still lists limits, features and PayMyFines availability', async () => {
    const res = await pub(hidden.app).get('/public/plans');
    expect(res.status).toBe(200);
    const plans = res.body.data as Record<string, unknown>[];
    expect(plans.map((p) => p.code)).toEqual(['starter', 'professional', 'business', 'enterprise']);
    for (const p of plans) {
      expect(p.monthlyPriceMinor ?? null).toBeNull();
      expect(p.annualPriceMinor ?? null).toBeNull();
      expect(p.onboardingFeeMinor ?? null).toBeNull();
      expect(p.zwg ?? null).toBeNull();
    }
    const byCode = Object.fromEntries(plans.map((p) => [p.code, p]));
    expect(byCode.starter.name).toBe('Essential');
    expect(byCode.starter.features).toEqual([]);
    for (const c of ['professional', 'business', 'enterprise']) expect(byCode[c].features).toEqual(expect.arrayContaining([...TIERED_FEATURES]));
  });

  it('publishes the approved USD prices with the annual price derived once from the 10% discount; ZWG stays unpublished', async () => {
    const res = await pub(published.app).get('/public/plans');
    const byCode = Object.fromEntries((res.body.data as Record<string, unknown>[]).map((p) => [p.code, p]));
    expect(byCode.starter).toMatchObject({ currency: 'USD', monthlyPriceMinor: 5900, annualPriceMinor: 63720, additionalVehicleMinor: 350, onboardingFeeMinor: 9900, annualDiscountPercent: 10, zwg: null });
    expect(byCode.professional).toMatchObject({ monthlyPriceMinor: 14900, annualPriceMinor: 160920, additionalVehicleMinor: 300, onboardingFeeMinor: 24900 });
    expect(byCode.business).toMatchObject({ monthlyPriceMinor: 34900, annualPriceMinor: 376920, additionalVehicleMinor: 250, onboardingFeeMinor: 49900 });
    expect(byCode.starter).toMatchObject({ includedVehicles: 10, includedUsers: 5 });
    expect(byCode.professional).toMatchObject({ includedVehicles: 30, includedUsers: 15 });
    expect(byCode.business).toMatchObject({ includedVehicles: 100, includedUsers: 30 });
    // Enterprise is a quotation: never a published price.
    expect(byCode.enterprise.customAgreement).toBe(true);
    expect(byCode.enterprise.monthlyPriceMinor ?? null).toBeNull();
  });
});

describe('plan features are enforced by the API, not only hidden in the app', () => {
  it('refuses driver attribution and bulk payment on Essential, and allows them on Professional', async () => {
    const f = await createOrg(db);
    const admin = await signIn(hidden.app, f.users.organisation_admin, f.orgId);
    const starter = await db.plan.findUniqueOrThrow({ where: { code: 'starter' } });
    const professional = await db.plan.findUniqueOrThrow({ where: { code: 'professional' } });

    await db.subscription.update({ where: { organisationId: f.orgId }, data: { planId: starter.id } });
    const byDriver = await admin.get(`/fines/drivers/${f.driverId}`);
    expect(byDriver.status).toBe(403);
    expect(byDriver.body.message).toMatch(/Professional|plan/i);
    expect((await admin.post('/fines/payments/bulk', { noticeIds: ['x'] }).set('Idempotency-Key', randomUUID())).status).toBe(403);
    expect((await admin.post('/fines/attribution/rematch', {})).status).toBe(403);
    // The fines register itself is part of Essential.
    expect((await admin.get('/fines/notices')).status).toBe(200);
    const profile = await admin.get('/access/me');
    expect(profile.status).toBe(200);
    expect(profile.body.data.features).not.toContain('fine_driver_attribution');

    await db.subscription.update({ where: { organisationId: f.orgId }, data: { planId: professional.id } });
    expect((await admin.get(`/fines/drivers/${f.driverId}`)).status).toBe(200);
  });
});

describe('agreed prices', () => {
  it('a catalogue change does not reprice a paying customer, and new subscribers get the new price', async () => {
    const owner = await signIn(hidden.app, await createPlatformAdmin(db, 'super_admin'));
    const f = await createOrg(db);
    const admin = await signIn(hidden.app, f.users.organisation_admin, f.orgId);
    const plans = await owner.get('/platform/pricing');
    const business = (plans.body.data.plans as { code: string }[]).find((p) => p.code === 'business') as Record<string, unknown>;
    // The customer moves to Business through the Control Centre while active: the price is agreed then.
    const moved = await owner.post(`/platform/organisations/${f.orgId}/subscription`, { action: 'change_plan', planCode: 'business', reason: 'Customer requested Business plan.' });
    expect(moved.status).toBe(200);
    const lock = (await db.subscription.findUniqueOrThrow({ where: { organisationId: f.orgId } })).priceLock as { monthlyPriceMinor: number };
    expect(lock.monthlyPriceMinor).toBe(34900);

    const put = (monthly: number) =>
      owner.put('/platform/plans/business', {
        name: business.name,
        description: business.description,
        monthlyPriceMinor: monthly,
        annualPriceMinor: null,
        includedVehicles: business.includedVehicles,
        includedUsers: business.includedUsers,
        additionalVehicleMinor: business.additionalVehicleMinor,
        modules: business.modules,
        restrictions: business.restrictions,
        trialDays: business.trialDays,
        active: true,
        reason: 'Test of a catalogue price change.',
      });
    try {
      expect((await put(39900)).status).toBe(200);
      const bill = await admin.get('/billing');
      expect(bill.status).toBe(200);
      expect(bill.body.data.nextCharge.lines[0].unitMinor).toBe(34900);
      expect(bill.body.data.nextCharge.lines[0].description).toMatch(/agreed price/);
      // The website shows the new catalogue price.
      const site = await pub(published.app).get('/public/plans');
      expect((site.body.data as { code: string; monthlyPriceMinor: number }[]).find((p) => p.code === 'business')!.monthlyPriceMinor).toBe(39900);
    } finally {
      expect((await put(34900)).status).toBe(200);
    }
  });

  it('records a plan-feature change in the access audit and rejects unknown features', async () => {
    const owner = await signIn(hidden.app, await createPlatformAdmin(db, 'super_admin'));
    const plans = await owner.get('/platform/pricing');
    const starter = (plans.body.data.plans as { code: string }[]).find((p) => p.code === 'starter') as Record<string, unknown>;
    const body = (features: string[]) => ({
      name: starter.name,
      description: starter.description,
      monthlyPriceMinor: starter.monthlyPriceMinor,
      annualPriceMinor: null,
      includedVehicles: starter.includedVehicles,
      includedUsers: starter.includedUsers,
      additionalVehicleMinor: starter.additionalVehicleMinor,
      modules: starter.modules,
      restrictions: starter.restrictions,
      trialDays: starter.trialDays,
      active: true,
      features,
      reason: 'Test of a plan feature change.',
    });
    expect((await owner.put('/platform/plans/starter', body(['not_a_feature']))).status).toBe(422);
    try {
      const ok = await owner.put('/platform/plans/starter', body(['fine_portal_handoff']));
      expect(ok.status).toBe(200);
      expect(ok.body.data.features).toEqual(['fine_portal_handoff']);
      const audit = await db.accessAuditEvent.findFirst({ where: { action: 'plan_entitlements_changed', resourceId: 'starter' }, orderBy: { at: 'desc' } });
      expect(JSON.stringify(audit?.after)).toContain('fine_portal_handoff');
    } finally {
      expect((await owner.put('/platform/plans/starter', body([]))).status).toBe(200);
    }
  });
});

describe('registration terms', () => {
  it('requires acceptance of the terms and records the accepted version', async () => {
    const without = { ...registration(), acceptedTerms: false };
    const refused = await pub(hidden.app).post('/registrations', without);
    expect(refused.status).toBe(422);

    const body = registration();
    const res = await pub(hidden.app).post('/registrations', body);
    expect(res.status).toBe(201);
    const u = await db.user.findUniqueOrThrow({ where: { email: body.administrator.email } });
    expect(u.termsVersion).toBe(TERMS_VERSION);
    expect(u.termsAcceptedAt).not.toBeNull();
    // Registration never creates platform staff.
    expect(u.platformAdmin).toBe(false);
    expect(u.platformRole).toBeNull();
  });

  it('ignores attempts to register as platform staff', async () => {
    const body = { ...registration(), platformAdmin: true, platformRole: 'super_admin', administrator: { ...registration().administrator, platformAdmin: true, platformRole: 'super_admin' } };
    const res = await pub(hidden.app).post('/registrations', body);
    expect([201, 422]).toContain(res.status);
    const u = await db.user.findUnique({ where: { email: body.administrator.email } });
    if (u) {
      expect(u.platformAdmin).toBe(false);
      expect(u.platformRole).toBeNull();
    }
  });
});

describe('website enquiries', () => {
  it('stores a valid enquiry, says plainly that no notification is configured, and never claims delivery', async () => {
    const res = await pub(hidden.app).post('/public/enquiries', enquiry());
    expect(res.status).toBe(201);
    expect(res.body.data.reference).toMatch(/^ENQ-\d{4}-\d{5}$/);
    expect(res.body.data.notification).toBe('not_configured');
    const row = await db.enquiry.findUniqueOrThrow({ where: { reference: res.body.data.reference } });
    expect(row.status).toBe('new');
  });

  it('records a notification email (without the message or contact details) when an address is configured', async () => {
    const e = enquiry();
    const res = await pub(notify.app).post('/public/enquiries', e);
    expect(res.status).toBe(201);
    expect(res.body.data.notification).toBe('recorded');
    const mail = await db.outboundEmail.findFirstOrThrow({ where: { template: 'enquiry_notification', subject: { contains: res.body.data.reference } } });
    expect(mail.to).toBe('sales-inbox@chengeta.example');
    expect(JSON.stringify(mail)).not.toContain(e.email);
    expect(JSON.stringify(mail)).not.toContain('220 vehicles');
  });

  it('validates fields and rejects the spam trap', async () => {
    expect((await pub(hidden.app).post('/public/enquiries', enquiry({ email: 'not-an-email' }))).status).toBe(422);
    expect((await pub(hidden.app).post('/public/enquiries', enquiry({ type: 'sales' }))).status).toBe(422);
    expect((await pub(hidden.app).post('/public/enquiries', enquiry({ message: 'hi' }))).status).toBe(422);
    const trap = await pub(hidden.app).post('/public/enquiries', enquiry({ website: 'http://spam.example' }));
    expect(trap.status).toBe(422);
  });

  it('a repeated Idempotency-Key returns the same enquiry; reusing it for someone else is refused', async () => {
    const key = randomUUID();
    const e = enquiry();
    const a = await pub(hidden.app).post('/public/enquiries', e, { 'Idempotency-Key': key });
    const b = await pub(hidden.app).post('/public/enquiries', e, { 'Idempotency-Key': key });
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    expect(b.body.data.reference).toBe(a.body.data.reference);
    expect(await db.enquiry.count({ where: { idempotencyKey: key } })).toBe(1);
    const other = await pub(hidden.app).post('/public/enquiries', enquiry(), { 'Idempotency-Key': key });
    expect(other.status).toBe(409);
  });

  it('limits the number of enquiries from one address', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) statuses.push((await pub(published.app).post('/public/enquiries', enquiry())).status);
    expect(statuses.slice(0, 3)).toEqual([201, 201, 201]);
    expect(statuses[3]).toBe(429);
  });

  it('only CHENGETA support staff list and update enquiries; changes need a note and are audited; customers are refused', async () => {
    const sent = await pub(hidden.app).post('/public/enquiries', enquiry());
    const ref = sent.body.data.reference as string;
    const support = await signIn(hidden.app, await createPlatformAdmin(db, 'support_officer'));
    const auditor = await signIn(hidden.app, await createPlatformAdmin(db, 'auditor'));
    const f = await createOrg(db);
    const customer = await signIn(hidden.app, f.users.organisation_admin, f.orgId);

    const denied = await customer.get('/platform/enquiries');
    expect(denied.status, JSON.stringify(denied.body)).toBe(403);
    expect((await request(hidden.app).get('/api/v1/platform/enquiries').set('X-Requested-With', 'chengeta-web').set('Origin', WEB)).status).toBe(401);

    const list = await support.get('/platform/enquiries?status=new');
    expect(list.status).toBe(200);
    const row = (list.body.data as { id: string; reference: string }[]).find((r) => r.reference === ref)!;
    expect(row).toBeTruthy();

    expect((await auditor.get('/platform/enquiries')).status).toBe(200);
    expect((await auditor.post(`/platform/enquiries/${row.id}`, { status: 'closed', note: 'Closing.' })).status).toBe(403);
    expect((await customer.post(`/platform/enquiries/${row.id}`, { status: 'closed', note: 'Closing.' })).status).toBe(403);
    expect((await support.post(`/platform/enquiries/${row.id}`, { status: 'in_progress', note: '' })).status).toBe(422);

    const upd = await support.post(`/platform/enquiries/${row.id}`, { status: 'in_progress', note: 'Called the customer; demo booked.' });
    expect(upd.status).toBe(200);
    expect(upd.body.data.status).toBe('in_progress');
    expect(upd.body.data.notes).toHaveLength(1);
    expect(await db.platformAuditEvent.count({ where: { action: 'enquiry_updated', summary: { contains: ref } } })).toBe(1);
  });
});
