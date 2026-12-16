import { Router } from 'express';
import { z } from 'zod';
import type { Db } from '../db.ts';
import type { Prisma } from '../../generated/client.ts';
import { requirePermission, tenantOf } from '../context.ts';
import { writeAudit } from '../audit.ts';
import { conflict, forbidden, HttpError, invalid, notFound } from '../errors.ts';
import { parse, uuid } from '../validation.ts';
import { serial, type Tx } from '../payments/engine.ts';
import {
  balanceOf,
  chargeFor,
  commercialSettings,
  currentSubscription,
  effectiveModules,
  eventDto,
  invoiceDto,
  invoiceReceiptDto,
  issueInvoice,
  loadSubscription,
  planDto,
  settingsDto,
  subEvent,
  subscriptionDto,
  usageOf,
  type SubWithPlan,
} from '../commercial.ts';
import { isPaidStatus, lockOf, planLock } from '../commercial.ts';
import { downgradeBlockers, planRank, subscriptionCharge } from '../../../src/domain/entitlements.ts';
import { trialDaysRemaining } from '../../../src/domain/trial.ts';
import { getOrganisationEntitlements } from '../access/entitlements.ts';
import type { TrialStatus } from '../../../src/types/trial.ts';
import type { BillingOverview, BillingPeriod, CustomTerms, PlanCode } from '../../../src/types/commercial.ts';

const PERIOD = z.enum(['monthly', 'annual']);

/** Ledger A for one organisation: subscription, invoices, receipts and history. */
export async function billingOverview(db: Db, orgId: string): Promise<BillingOverview> {
  const sub = await currentSubscription(db, orgId);
  if (!sub) throw notFound('Subscription');
  const [org, plans, settings, usage, invoices, payments, history] = await Promise.all([
    db.organisation.findUniqueOrThrow({ where: { id: orgId } }),
    db.plan.findMany({ where: { active: true } }),
    commercialSettings(db),
    usageOf(db, orgId),
    db.subscriptionInvoice.findMany({ where: { organisationId: orgId }, orderBy: { issuedAt: 'desc' } }),
    db.invoicePayment.findMany({ where: { organisationId: orgId }, orderBy: { confirmedAt: 'desc' } }),
    db.subscriptionEvent.findMany({ where: { organisationId: orgId }, orderBy: { at: 'desc' }, take: 200 }),
  ]);
  const plan = planDto(sub.plan);
  const outstanding: BillingOverview['outstanding'] = {};
  for (const i of invoices) if (['issued', 'overdue', 'partially_paid', 'payment_reported'].includes(i.status)) outstanding[i.currency as 'USD'] = (outstanding[i.currency as 'USD'] ?? 0) + balanceOf(i);
  const numbers = new Map(invoices.map((i) => [i.id, i.number]));
  const pending = invoices.find((i) => i.kind === 'subscription' && i.periodStart === null && i.status !== 'paid' && i.status !== 'void' && (sub.status === 'trialing' || sub.status === 'expired'));
  return {
    subscription: subscriptionDto(sub),
    plan,
    plans: plans.map(planDto).sort((a, b) => planRank(a.code) - planRank(b.code)),
    settings: settingsDto(settings),
    usage,
    nextCharge: subscriptionCharge(plan, (sub.customTerms as CustomTerms | null) ?? null, sub.billingPeriod as BillingPeriod, usage, settings, lockOf(sub)),
    invoices: invoices.map(invoiceDto),
    creditNotes: [],
    receipts: payments.map((p) => invoiceReceiptDto(p, numbers.get(p.invoiceId) ?? '')),
    history: history.map(eventDto),
    outstanding,
    // No payment provider is connected for CHENGETA invoices on this server: payment is by bank transfer,
    // confirmed by CHENGETA finance.
    paymentOptions: [],
    manualPaymentInstructions: settings.manualPaymentInstructions,
    pendingActivationInvoiceId: pending?.id ?? null,
    modules: effectiveModules(sub),
    accountStatus: org.accountStatus as 'active' | 'suspended',
  };
}

/** Prorated difference for the rest of the current paid period when upgrading. */
async function upgradeLines(tx: Tx, before: SubWithPlan, after: SubWithPlan) {
  const settings = await commercialSettings(tx);
  const usage = await usageOf(tx, before.organisationId);
  const custom = (before.customTerms as CustomTerms | null) ?? null;
  const a = subscriptionCharge(planDto(before.plan), custom, before.billingPeriod as BillingPeriod, usage, settings, lockOf(before));
  const b = subscriptionCharge(planDto(after.plan), custom, after.billingPeriod as BillingPeriod, usage, settings);
  if (!a.priced || !b.priced || !before.currentPeriodEnd) return { lines: [], priced: a.priced && b.priced };
  const start = before.currentPeriodStart.getTime();
  const end = before.currentPeriodEnd.getTime();
  const share = Math.max(0, Math.min(1, (end - Date.now()) / (end - start)));
  const amount = Math.round((b.totalMinor - a.totalMinor) * share);
  if (amount <= 0) return { lines: [], priced: true };
  return { lines: [{ description: `Upgrade from ${before.plan.name} to ${after.plan.name} for the rest of the period (${Math.round(share * 100)}% remaining)`, quantity: 1, unitMinor: amount, amountMinor: amount }], priced: true };
}

export function billingRoutes(db: Db): Router {
  const r = Router();
  const manager = (req: Parameters<typeof requirePermission>[0], permission: 'subscription.manage' | 'subscription.invoices.pay' = 'subscription.manage') => {
    const t = requirePermission(req, permission);
    if (t.support) throw forbidden('Support access is read-only.');
    return t;
  };
  const accountActive = async (orgId: string) => {
    const org = await db.organisation.findUniqueOrThrow({ where: { id: orgId } });
    if (org.accountStatus === 'suspended') throw new HttpError(402, 'account_suspended', 'This account is suspended by CHENGETA. Contact CHENGETA support.');
  };

  r.get('/billing', async (req, res) => {
    const { orgId } = tenantOf(req);
    res.json({ data: await billingOverview(db, orgId) });
  });

  /**
   * Upgrades apply now (with a prorated invoice when a paid period is running).
   * Downgrades and billing-period changes wait for the end of the period and
   * are refused while usage exceeds the smaller plan.
   */
  r.post('/billing/plan-change', async (req, res) => {
    const t = manager(req);
    const body = parse(z.object({ planCode: z.enum(['starter', 'professional', 'business', 'enterprise']), billingPeriod: PERIOD.optional() }), req.body);
    await accountActive(t.orgId);
    await serial(db, async (tx) => {
      const sub = await tx.subscription.findUnique({ where: { organisationId: t.orgId }, include: { plan: true } });
      if (!sub) throw notFound('Subscription');
      const to = await tx.plan.findUnique({ where: { code: body.planCode } });
      if (!to?.active) throw invalid('Choose an available plan.', { planCode: ['Choose an available plan.'] });
      const period = (body.billingPeriod ?? sub.billingPeriod) as BillingPeriod;
      if (to.id === sub.planId && period === sub.billingPeriod) throw invalid(`You are already on ${to.name}, billed ${period === 'monthly' ? 'monthly' : 'annually'}.`);
      if (['suspended', 'cancelled'].includes(sub.status)) throw conflict('Plan changes need an active subscription or trial. Contact CHENGETA support.');
      if (to.customAgreement && !sub.customTerms) throw conflict(`${to.name} is arranged under a custom agreement. Raise a billing ticket under Help & Support and CHENGETA will contact you.`);
      const usage = await usageOf(tx, t.orgId);
      if (planRank(to.code as PlanCode) > planRank(sub.plan.code as PlanCode)) {
        const after = await tx.subscription.update({
          where: { id: sub.id },
          data: { planId: to.id, ...(isPaidStatus(sub.status) && !to.customAgreement ? { priceLock: planLock(to, `Upgraded to ${to.name} by ${t.auth.name}.`) } : {}), scheduledChange: (period !== sub.billingPeriod ? { planCode: to.code, billingPeriod: period, effectiveAt: (sub.currentPeriodEnd ?? new Date()).toISOString(), requestedBy: t.auth.name } : null) as Prisma.InputJsonValue, version: { increment: 1 } },
          include: { plan: true },
        });
        let note = '';
        if (sub.status === 'active' || sub.status === 'past_due') {
          const adj = await upgradeLines(tx, sub, after);
          if (adj.lines.length) {
            const inv = await issueInvoice(tx, t.orgId, 'subscription', adj, { period: [new Date(), sub.currentPeriodEnd ?? new Date()], plan: to, actor: t.auth.name });
            note = ` Invoice ${inv.number} issued for the rest of the period.`;
          }
        }
        await subEvent(tx, t.orgId, t.auth.name, 'upgraded', `Upgraded from ${sub.plan.name} to ${to.name}.${note}`);
        await writeAudit(tx, req, { entity: 'subscription', entityId: t.orgId, action: 'subscription_changed', summary: `upgraded the subscription from ${sub.plan.name} to ${to.name}.${note}` });
      } else {
        const blockers = to.id === sub.planId ? [] : downgradeBlockers(planDto(to), usage);
        if (blockers.length) throw invalid(`You cannot move to ${to.name} yet.`, { planCode: blockers });
        const effectiveAt = (sub.status === 'trialing' && sub.trialEndsAt ? sub.trialEndsAt : (sub.currentPeriodEnd ?? new Date())).toISOString();
        await tx.subscription.update({ where: { id: sub.id }, data: { scheduledChange: { planCode: to.code, billingPeriod: period, effectiveAt, requestedBy: t.auth.name }, version: { increment: 1 } } });
        const what = to.id === sub.planId ? `billing ${period === 'annual' ? 'annually' : 'monthly'}` : `${to.name}${period !== sub.billingPeriod ? ` (${period})` : ''}`;
        await subEvent(tx, t.orgId, t.auth.name, to.id === sub.planId ? 'period_changed' : 'downgrade_scheduled', `Change to ${what} scheduled for ${effectiveAt.slice(0, 10)}.`);
        await writeAudit(tx, req, { entity: 'subscription', entityId: t.orgId, action: 'subscription_changed', summary: `scheduled a change to ${what} at the end of the period.` });
      }
    });
    res.json({ data: await billingOverview(db, t.orgId) });
  });

  r.delete('/billing/plan-change', async (req, res) => {
    const t = manager(req);
    await serial(db, async (tx) => {
      const sub = await tx.subscription.findUniqueOrThrow({ where: { organisationId: t.orgId } });
      const change = sub.scheduledChange as { planCode: string } | null;
      if (!change) throw conflict('No plan change is scheduled.');
      await tx.subscription.update({ where: { id: sub.id }, data: { scheduledChange: null as unknown as Prisma.InputJsonValue, version: { increment: 1 } } });
      await subEvent(tx, t.orgId, t.auth.name, 'downgrade_cancelled', `Cancelled the scheduled change to ${change.planCode}.`);
      await writeAudit(tx, req, { entity: 'subscription', entityId: t.orgId, action: 'subscription_changed', summary: 'cancelled the scheduled plan change.' });
    });
    res.json({ data: await billingOverview(db, t.orgId) });
  });

  /**
   * Requests activation of a paid subscription: issues the first invoice at
   * current prices. The subscription becomes active only when CHENGETA
   * confirms payment of that invoice.
   */
  /**
   * The organisation's trial, for every member (the trial banner). Dates and
   * days remaining are computed here; the browser only displays them.
   */
  r.get('/trial', async (req, res) => {
    const t = tenantOf(req);
    const sub = await currentSubscription(db, t.orgId);
    const e = await getOrganisationEntitlements(db, t.orgId);
    const status: TrialStatus['status'] = sub?.trialStartedAt && (sub.status === 'trialing' || sub.status === 'expired') ? sub.status : 'none';
    const data: TrialStatus = {
      status,
      planName: sub?.plan.name ?? '',
      startedAt: sub?.trialStartedAt?.toISOString() ?? null,
      endsAt: status === 'none' ? null : (sub?.trialEndsAt?.toISOString() ?? null),
      daysRemaining: status === 'trialing' ? trialDaysRemaining(sub!.trialEndsAt) : 0,
      modules: e.entitled,
    };
    res.json({ data });
  });

  r.post('/billing/activate', async (req, res) => {
    const t = manager(req);
    const body = parse(z.object({ billingPeriod: PERIOD.optional() }), req.body ?? {});
    await accountActive(t.orgId);
    const me = await db.user.findUniqueOrThrow({ where: { id: t.auth.userId } });
    if (!me.emailVerifiedAt) throw new HttpError(403, 'email_not_verified', 'Confirm your email address before activating a paid subscription.');
    await currentSubscription(db, t.orgId);
    await serial(db, async (tx) => {
      const sub = await tx.subscription.findUniqueOrThrow({ where: { organisationId: t.orgId }, include: { plan: true } });
      if (sub.status !== 'trialing' && sub.status !== 'expired') throw conflict('Only a trial or an ended trial can be activated.');
      const open = await tx.subscriptionInvoice.findFirst({ where: { organisationId: t.orgId, kind: 'subscription', periodStart: null, status: { in: ['issued', 'overdue', 'payment_reported', 'partially_paid'] } } });
      if (open) throw conflict(`Activation invoice ${open.number} is already waiting for payment.`);
      const updated = body.billingPeriod && body.billingPeriod !== sub.billingPeriod ? await tx.subscription.update({ where: { id: sub.id }, data: { billingPeriod: body.billingPeriod, version: { increment: 1 } }, include: { plan: true } }) : sub;
      const charge = await chargeFor(tx, updated);
      if (!charge.priced) throw conflict(updated.plan.customAgreement ? `${updated.plan.name} needs a signed agreement before activation. CHENGETA records the agreed terms, then you can activate.` : `CHENGETA has not set the ${updated.plan.name} price yet, so the subscription cannot be activated.`);
      const inv = await issueInvoice(tx, t.orgId, 'subscription', charge, { plan: updated.plan, actor: t.auth.name, period: null });
      await subEvent(tx, t.orgId, t.auth.name, 'activated', `Activation requested (${updated.billingPeriod}). Invoice ${inv.number} issued; the subscription starts when CHENGETA confirms payment.`);
      await writeAudit(tx, req, { entity: 'subscription', entityId: t.orgId, action: 'subscription_changed', summary: `requested activation of the ${updated.plan.name} subscription; invoice ${inv.number} issued.` });
    });
    res.json({ data: await billingOverview(db, t.orgId) });
  });

  r.post('/billing/cancellation', async (req, res) => {
    const t = manager(req);
    const { cancel } = parse(z.object({ cancel: z.boolean() }), req.body);
    await serial(db, async (tx) => {
      const sub = await tx.subscription.findUniqueOrThrow({ where: { organisationId: t.orgId } });
      if (sub.status !== 'active' && sub.status !== 'past_due') throw conflict('Only an active subscription can be cancelled.');
      if (sub.cancelAtPeriodEnd === cancel) throw conflict(cancel ? 'Cancellation is already scheduled.' : 'No cancellation is scheduled.');
      await tx.subscription.update({ where: { id: sub.id }, data: { cancelAtPeriodEnd: cancel, version: { increment: 1 } } });
      await subEvent(tx, t.orgId, t.auth.name, cancel ? 'cancellation_scheduled' : 'cancellation_withdrawn', cancel ? 'Cancellation scheduled for the end of the period.' : 'Scheduled cancellation withdrawn.');
      await writeAudit(tx, req, { entity: 'subscription', entityId: t.orgId, action: 'subscription_changed', summary: cancel ? 'scheduled the subscription to end at the close of the period.' : 'withdrew the scheduled cancellation.' });
    });
    res.json({ data: await billingOverview(db, t.orgId) });
  });

  /**
   * Records the reference of a bank transfer made outside the platform. It
   * never marks the invoice paid: CHENGETA finance confirms receipt first.
   */
  r.post('/billing/invoices/:id/payment-reference', async (req, res) => {
    const t = manager(req, 'subscription.invoices.pay');
    const id = parse(uuid, req.params.id);
    const { reference } = parse(z.object({ reference: z.string().trim().min(4, 'Enter the payment reference from your bank (4–60 characters).').max(60) }), req.body);
    await serial(db, async (tx) => {
      const inv = await tx.subscriptionInvoice.findFirst({ where: { id, organisationId: t.orgId } });
      if (!inv) throw notFound('Invoice');
      if (!['issued', 'overdue', 'partially_paid'].includes(inv.status)) throw conflict('This invoice is not awaiting payment.');
      await tx.subscriptionInvoice.update({ where: { id }, data: { status: 'payment_reported', paymentReference: reference, paymentReportedAt: new Date(), paymentReportedBy: t.auth.name } });
      await writeAudit(tx, req, { entity: 'invoice', entityId: id, action: 'payment_recorded', summary: `reported a bank transfer for invoice ${inv.number} with reference ${reference}. Awaiting confirmation by CHENGETA.` });
    });
    res.json({ data: await billingOverview(db, t.orgId) });
  });

  return r;
}

export { loadSubscription };
