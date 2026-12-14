import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createPlatformAdmin, registration, setup, signIn, vehicleBody, WEB } from './helpers.ts';
import { ensurePlans } from '../src/plans.ts';
import { serial } from '../src/payments/engine.ts';
import { syncSubscription } from '../src/commercial.ts';

const { db, app } = setup();
let finance: Awaited<ReturnType<typeof signIn>>;
let financeEmail: string;

beforeAll(async () => {
  await ensurePlans(db);
  financeEmail = await createPlatformAdmin(db, 'finance_admin');
  finance = await signIn(app, financeEmail);
});

/** A registered organisation with a verified administrator, on the given plan's trial. */
async function trialOrg(plan = 'starter') {
  const body = registration(undefined, { plan });
  const res = await request(app).post('/api/v1/registrations').set('X-Requested-With', 'chengeta-web').set('Origin', WEB).send(body);
  expect(res.status).toBe(201);
  const orgId = res.body.data.organisation.id as string;
  await db.user.update({ where: { email: body.administrator.email }, data: { emailVerifiedAt: new Date() } });
  return { orgId, admin: await signIn(app, body.administrator.email, orgId), email: body.administrator.email };
}

const sync = (orgId: string, now = new Date()) => serial(db, (tx) => syncSubscription(tx, orgId, now));

describe('subscription states and restrictions', () => {
  it('makes an ended trial read-only but keeps billing and reading available', async () => {
    const { orgId, admin } = await trialOrg();
    expect((await admin.post('/vehicles', vehicleBody(randomUUID().slice(0, 5)))).status).toBe(201);
    await db.subscription.update({ where: { organisationId: orgId }, data: { trialEndsAt: new Date(Date.now() - 1000) } });
    const blocked = await admin.post('/vehicles', vehicleBody(randomUUID().slice(0, 5)));
    expect(blocked.status).toBe(402);
    expect(blocked.body.code).toBe('subscription_inactive');
    expect((await db.subscription.findUniqueOrThrow({ where: { organisationId: orgId } })).status).toBe('expired');
    expect((await admin.get('/vehicles')).status).toBe(200);
    const billing = await admin.get('/billing');
    expect(billing.status).toBe(200);
    expect(billing.body.data.subscription.status).toBe('expired');
    expect((await admin.post('/support/tickets', { subject: 'Need to renew', category: 'billing', priority: 'normal', description: 'Our trial ended and we want to activate a plan.', attachments: [] })).status).toBe(201);
  });

  it('activates a paid subscription only when CHENGETA confirms payment, never on a customer report', async () => {
    const { orgId, admin } = await trialOrg('professional');
    const act = await admin.post('/billing/activate', { billingPeriod: 'annual' });
    expect(act.status).toBe(200);
    const inv = act.body.data.invoices[0];
    expect(act.body.data.subscription.status).toBe('trialing');
    expect(act.body.data.pendingActivationInvoiceId).toBe(inv.id);
    // Annual: 12 × 119.00 less 10 % = 1285.20
    expect(inv.totalMinor).toBe(128520);
    expect(inv.lines[0].description).toMatch(/annual, 10% discount/);
    expect((await admin.post('/billing/activate', {})).status).toBe(409);

    const reported = await admin.post(`/billing/invoices/${inv.id}/payment-reference`, { reference: 'BANK-REF-7781' });
    expect(reported.body.data.invoices[0].status).toBe('payment_reported');
    expect(reported.body.data.subscription.status).toBe('trialing');
    expect(reported.body.data.receipts).toHaveLength(0);

    // Only CHENGETA finance confirms, with a reason, and not more than the balance.
    const support = await signIn(app, await createPlatformAdmin(db, 'support_officer'));
    expect((await support.post(`/platform/invoices/${inv.id}/confirm-payment`, { amountMinor: 128520, reference: 'BANK-REF-7781', reason: 'Seen on the bank statement today.' })).status).toBe(403);
    expect((await finance.post(`/platform/invoices/${inv.id}/confirm-payment`, { amountMinor: 128520, reference: 'BANK-REF-7781' })).status).toBe(422);
    expect((await finance.post(`/platform/invoices/${inv.id}/confirm-payment`, { amountMinor: 999999, reference: 'BANK-REF-7781', reason: 'Seen on the bank statement today.' })).status).toBe(422);
    const ok = await finance.post(`/platform/invoices/${inv.id}/confirm-payment`, { amountMinor: 128520, reference: 'BANK-REF-7781', reason: 'Seen on the bank statement today.' });
    expect(ok.status).toBe(200);
    expect(ok.body.data.activated).toBe(true);
    expect((await finance.post(`/platform/invoices/${inv.id}/confirm-payment`, { amountMinor: 1, reference: 'BANK-REF-7781', reason: 'Seen on the bank statement today.' })).status).toBe(409);

    const after = await admin.get('/billing');
    expect(after.body.data.subscription.status).toBe('active');
    expect(after.body.data.subscription.billingPeriod).toBe('annual');
    expect(after.body.data.invoices[0].status).toBe('paid');
    expect(after.body.data.receipts[0]).toMatchObject({ amountMinor: 128520, confirmation: 'manual_confirmation', subjectNumber: inv.number });
    // Ledger A records the invoice and the payment; third-party obligations are untouched.
    const ledger = await db.ledgerEntry.findMany({ where: { organisationId: orgId } });
    expect(ledger.every((e) => e.ledger === 'revenue')).toBe(true);
    expect(ledger.reduce((s, e) => s + e.debitMinor - e.creditMinor, 0)).toBe(0);
    expect(await db.obligation.count({ where: { organisationId: orgId } })).toBe(0);
  });

  it('upgrades immediately and schedules downgrades, refusing ones current usage does not fit', async () => {
    const { orgId, admin } = await trialOrg('business');
    // Seven people: more than Starter's five users.
    for (let i = 0; i < 6; i++) {
      const u = await db.user.create({ data: { email: `extra.${i}.${randomUUID().slice(0, 6)}@test.example`, firstName: 'Extra', lastName: String(i), passwordHash: 'x' } });
      await db.membership.create({ data: { userId: u.id, organisationId: orgId, role: 'auditor' } });
    }
    const blocked = await admin.post('/billing/plan-change', { planCode: 'starter' });
    expect(blocked.status).toBe(422);
    expect(blocked.body.details.planCode[0]).toMatch(/covers 5 users; you have 7/);
    const down = await admin.post('/billing/plan-change', { planCode: 'professional' });
    expect(down.status).toBe(200);
    expect(down.body.data.subscription.planCode).toBe('business');
    expect(down.body.data.subscription.scheduledChange.planCode).toBe('professional');
    // The change takes effect at the end of the trial.
    await db.subscription.update({ where: { organisationId: orgId }, data: { scheduledChange: { planCode: 'professional', billingPeriod: 'monthly', effectiveAt: new Date(Date.now() - 1000).toISOString(), requestedBy: 'test' } } });
    await sync(orgId);
    expect((await admin.get('/billing')).body.data.subscription.planCode).toBe('professional');
    const up = await admin.post('/billing/plan-change', { planCode: 'business' });
    expect(up.body.data.subscription.planCode).toBe('business');
    // No invoice during a trial.
    expect(up.body.data.invoices).toHaveLength(0);
    const auditor = await db.membership.findFirstOrThrow({ where: { organisationId: orgId, role: 'auditor' }, include: { user: true } });
    expect(auditor).toBeTruthy();
    const fleetMember = await signIn(app, financeEmail).catch(() => null);
    expect(fleetMember).not.toBeNull();
  });

  it('only billing managers can change the plan', async () => {
    const { orgId, admin } = await trialOrg();
    const u = await db.user.create({ data: { email: `fleet.${randomUUID().slice(0, 6)}@test.example`, firstName: 'F', lastName: 'M', passwordHash: (await db.user.findFirstOrThrow({ where: { email: financeEmail } })).passwordHash } });
    await db.membership.create({ data: { userId: u.id, organisationId: orgId, role: 'fleet_manager' } });
    const fleet = await signIn(app, u.email, orgId);
    expect((await fleet.post('/billing/plan-change', { planCode: 'professional' })).status).toBe(403);
    expect((await fleet.get('/billing')).status).toBe(200);
    expect(admin).toBeTruthy();
  });

  it('goes past due, then suspends for non-payment, and recovers when payment is confirmed', async () => {
    const { orgId, admin } = await trialOrg();
    const act = await admin.post('/billing/activate', {});
    const inv = act.body.data.invoices[0];
    await finance.post(`/platform/invoices/${inv.id}/confirm-payment`, { amountMinor: inv.totalMinor, reference: `PAY-${randomUUID().slice(0, 6)}`, reason: 'Matched on the bank statement.' });
    // The first period ended 40 days ago and nothing was paid since: renewal invoices are issued,
    // the oldest is past the 14-day grace period, so the subscription is suspended.
    const DAY = 86_400_000;
    await db.subscription.update({ where: { organisationId: orgId }, data: { currentPeriodStart: new Date(Date.now() - 70 * DAY), currentPeriodEnd: new Date(Date.now() - 40 * DAY) } });
    await sync(orgId);
    const renewals = await db.subscriptionInvoice.findMany({ where: { organisationId: orgId, kind: 'renewal' }, orderBy: { issuedAt: 'asc' } });
    expect(renewals.length).toBeGreaterThanOrEqual(2);
    expect(renewals[0]!.totalMinor).toBe(4900);
    expect((await db.subscription.findUniqueOrThrow({ where: { organisationId: orgId } })).status).toBe('suspended');
    const renewal = renewals[0]!;
    const blocked = await admin.post('/vehicles', vehicleBody(randomUUID().slice(0, 5)));
    expect(blocked.status).toBe(402);
    // Reporting a payment does not lift the suspension.
    await admin.post(`/billing/invoices/${renewal.id}/payment-reference`, { reference: 'LATE-PAY-1' });
    expect((await admin.post('/vehicles', vehicleBody(randomUUID().slice(0, 5)))).status).toBe(402);
    await finance.post(`/platform/invoices/${renewal.id}/confirm-payment`, { amountMinor: 4900, reference: 'LATE-PAY-1', reason: 'Matched on the bank statement.' });
    // One renewal is still unpaid and past due, so the subscription stays suspended until it is paid too.
    const pastDue = renewals.slice(1).filter((r) => r.dueDate < new Date().toISOString().slice(0, 10));
    for (const r of pastDue) {
      expect((await db.subscription.findUniqueOrThrow({ where: { organisationId: orgId } })).status).toBe('suspended');
      await finance.post(`/platform/invoices/${r.id}/confirm-payment`, { amountMinor: r.totalMinor, reference: `LATE-${r.number}`, reason: 'Matched on the bank statement.' });
    }
    expect((await db.subscription.findUniqueOrThrow({ where: { organisationId: orgId } })).status).toBe('active');
    expect((await admin.post('/vehicles', vehicleBody(randomUUID().slice(0, 5)))).status).toBe(201);
  });
});

describe('invoices', () => {
  it('keeps issued invoices unchanged when prices change, and refuses direct edits', async () => {
    const { admin } = await trialOrg();
    const act = await admin.post('/billing/activate', {});
    const inv = act.body.data.invoices[0];
    expect(inv.totalMinor).toBe(4900);
    const pricing = await signIn(app, await createPlatformAdmin(db, 'super_admin'));
    const plans = await pricing.get('/platform/pricing');
    expect(plans.status, JSON.stringify(plans.body)).toBe(200);
    const starter = plans.body.data.plans.find((p: { code: string }) => p.code === 'starter');
    const { version: _v, updatedAt: _u, updatedBy: _b, code: _c, currency: _cur, customAgreement: _ca, ...editable } = starter;
    expect((await pricing.put('/platform/plans/starter', { ...editable, monthlyPriceMinor: 5900 })).status).toBe(422); // no reason
    const changed = await pricing.put('/platform/plans/starter', { ...editable, monthlyPriceMinor: 5900, reason: 'Proposed 2027 price list approved.' });
    expect(changed.status).toBe(200);
    expect(changed.body.data.version).toBe(starter.version + 1);
    const again = await admin.get('/billing');
    const same = again.body.data.invoices.find((i: { id: string }) => i.id === inv.id);
    expect(same.totalMinor).toBe(4900);
    expect(same.lines).toEqual(inv.lines);
    expect(again.body.data.nextCharge.totalMinor).toBe(5900);
    await expect(db.subscriptionInvoice.update({ where: { id: inv.id }, data: { totalMinor: 1 } })).rejects.toThrow();
    await expect(db.subscriptionInvoice.delete({ where: { id: inv.id } })).rejects.toThrow();
    const history = await pricing.get('/platform/pricing');
    expect(history.body.data.history[0]).toMatchObject({ subject: 'Plan Starter', reason: 'Proposed 2027 price list approved.' });
    await expect(db.pricingChange.deleteMany({})).rejects.toThrow();
    // Restore the price for other tests.
    await pricing.put('/platform/plans/starter', { ...editable, monthlyPriceMinor: 4900, reason: 'Restore the initial proposed price.' });
  });

  it('lets finance reject an unmatched report and void unpaid invoices with a reason', async () => {
    const { admin } = await trialOrg();
    const inv = (await admin.post('/billing/activate', {})).body.data.invoices[0];
    await admin.post(`/billing/invoices/${inv.id}/payment-reference`, { reference: 'NOT-ON-STATEMENT' });
    expect((await finance.post(`/platform/invoices/${inv.id}/reject-report`, { reason: 'No matching credit on the statement.' })).status).toBe(204);
    expect((await admin.get('/billing')).body.data.invoices[0].status).toBe('issued');
    expect((await finance.post(`/platform/invoices/${inv.id}/void`, {})).status).toBe(422);
    expect((await finance.post(`/platform/invoices/${inv.id}/void`, { reason: 'Customer chose another plan.' })).status).toBe(204);
    expect((await admin.get('/billing')).body.data.invoices[0].status).toBe('void');
  });

  it('confirms the full balance when no amount is given, and serves the admin view only to finance and pricing staff', async () => {
    const { admin, orgId } = await trialOrg();
    const inv = (await admin.post('/billing/activate', {})).body.data.invoices[0];
    const ok = await finance.post(`/platform/invoices/${inv.id}/confirm-payment`, { reference: `BANK-${randomUUID().slice(0, 8)}`, reason: 'Matched on the bank statement today.' });
    expect(ok.status).toBe(200);
    expect(ok.body.data.invoice.status).toBe('paid');
    expect(ok.body.data.activated).toBe(true);
    const view = await finance.get('/platform/commercial');
    expect(view.status).toBe(200);
    expect(view.body.data.plans.length).toBeGreaterThan(0);
    expect(view.body.data.customTerms.some((c: { organisationId: string }) => c.organisationId === orgId)).toBe(true);
    const support = await signIn(app, await createPlatformAdmin(db, 'support_officer'));
    expect((await support.get('/platform/commercial')).status).toBe(403);
    expect((await admin.get('/platform/commercial')).status).toBe(403);
  });
});
