import { Router } from 'express';
import { z } from 'zod';
import type { Db } from '../db.ts';
import type { Env } from '../env.ts';
import type { Prisma } from '../../generated/client.ts';
import { conflict, notFound } from '../errors.ts';
import { parse, uuid } from '../validation.ts';
import { serial } from '../payments/engine.ts';
import { platformAudit, requirePlatform, requireReason } from '../platform.ts';
import { chargeFor, issueInvoice, subEvent } from '../commercial.ts';
import { securityEvent } from '../auth/events.ts';
import { writeAccessAudit } from '../access/audit.ts';
import { startTrial, trialPolicy } from '../trial.ts';
import { trialDaysRemaining, trialPolicyOf, type TrialRiskFlag, type TrialStage } from '../../../src/domain/trial.ts';
import type { TrialMetrics, TrialOverview, TrialRow } from '../../../src/types/trial.ts';

const DAY = 86_400_000;
const reason = z.string().optional();

/**
 * Control Centre trial management. Reads use platform:organisations:read;
 * changes need platform:subscriptions:manage (conversion invoices
 * platform:billing:manage), a reason, and is recorded
 * in the platform audit trail and the organisation's subscription history.
 * Extending a trial uses the existing subscription action (extend_trial).
 */
export function platformTrialRoutes(db: Db, _env: Env): Router {
  const r = Router();

  async function overview(now = new Date()): Promise<TrialOverview> {
    // Self-registered organisations: those with a recorded email domain (public registration).
    const orgs = await db.organisation.findMany({
      where: { OR: [{ registrationEmailDomain: { not: null } }, { subscription: { trialStartedAt: { not: null } } }] },
      include: { subscription: { include: { plan: true } }, memberships: { where: { role: 'organisation_admin' }, orderBy: { createdAt: 'asc' }, take: 1, include: { user: { select: { firstName: true, lastName: true, email: true, emailVerifiedAt: true } } } } },
      orderBy: { createdAt: 'desc' },
    });
    const rows: TrialRow[] = orgs.map((o) => {
      const s = o.subscription;
      const ended = s?.status === 'trialing' && s.trialEndsAt && s.trialEndsAt <= now;
      const subStatus = ended ? 'expired' : (s?.status ?? null);
      const stage: TrialStage =
        o.accountStatus === 'pending_activation' ? 'pending_verification'
        : o.accountStatus === 'pending_review' ? (o.trialReview === 'declined' ? 'declined' : 'pending_review')
        : !s ? 'other'
        : subStatus === 'trialing' ? 'trialing'
        : subStatus === 'expired' ? 'expired'
        : s.trialStartedAt && (subStatus === 'active' || subStatus === 'past_due') ? 'converted'
        : 'other';
      const admin = o.memberships[0]?.user;
      return {
        organisationId: o.id,
        name: o.name,
        country: o.country,
        industry: o.industry,
        registeredAt: o.createdAt.toISOString(),
        activatedAt: o.activatedAt?.toISOString() ?? null,
        stage,
        accountStatus: o.accountStatus,
        planName: s?.plan.name ?? null,
        subscriptionStatus: subStatus,
        trialStartedAt: s?.trialStartedAt?.toISOString() ?? null,
        trialEndsAt: s?.trialEndsAt?.toISOString() ?? null,
        daysRemaining: stage === 'trialing' ? trialDaysRemaining(s!.trialEndsAt, now) : null,
        administrator: admin ? { name: `${admin.firstName} ${admin.lastName}`, email: admin.email, emailVerified: !!admin.emailVerifiedAt } : null,
        emailDomain: o.registrationEmailDomain,
        riskFlags: o.trialRiskFlags as TrialRiskFlag[],
        review: o.trialReview as TrialRow['review'],
        reviewNote: o.trialReviewNote,
        reviewedBy: o.trialReviewedBy,
        reviewedAt: o.trialReviewedAt?.toISOString() ?? null,
        remindersSent: s?.trialRemindersSent ?? [],
      };
    });
    const started = rows.filter((x) => x.trialStartedAt).length;
    const converted = rows.filter((x) => x.stage === 'converted').length;
    const metrics: TrialMetrics = {
      registrations: rows.length,
      pendingVerification: rows.filter((x) => x.stage === 'pending_verification').length,
      pendingReview: rows.filter((x) => x.stage === 'pending_review').length,
      active: rows.filter((x) => x.stage === 'trialing').length,
      expiringSoon: rows.filter((x) => x.stage === 'trialing' && x.trialEndsAt && new Date(x.trialEndsAt).getTime() - now.getTime() <= 3 * DAY).length,
      expired: rows.filter((x) => x.stage === 'expired').length,
      converted,
      conversionRate: started ? Math.round((converted / started) * 100) : null,
    };
    return { metrics, rows, policy: await trialPolicy(db) };
  }

  r.get('/trials', async (req, res) => {
    requirePlatform(req, 'platform:organisations:read');
    res.json({ data: await overview() });
  });

  /**
   * Decides a flagged registration. Approving starts the trial at once if the
   * administrator has confirmed their email, otherwise when they do.
   * Declining keeps the organisation and its data; it can be approved later.
   */
  r.post('/trials/:id/review', async (req, res) => {
    const a = requirePlatform(req, 'platform:subscriptions:manage');
    const id = parse(uuid, req.params.id);
    const body = parse(z.object({ decision: z.enum(['approve', 'decline']), reason }), req.body);
    const why = requireReason(body.reason);
    await serial(db, async (tx) => {
      const org = await tx.organisation.findUnique({ where: { id }, include: { memberships: { where: { role: 'organisation_admin' }, include: { user: true }, take: 1, orderBy: { createdAt: 'asc' } } } });
      if (!org) throw notFound('Organisation');
      if (org.accountStatus !== 'pending_activation' && org.accountStatus !== 'pending_review') throw conflict('Only a registration that has not started its trial can be reviewed.');
      const now = new Date();
      await tx.organisation.update({ where: { id }, data: { trialReview: body.decision === 'approve' ? 'approved' : 'declined', trialReviewNote: why, trialReviewedBy: a.name, trialReviewedAt: now } });
      let summary = `${body.decision === 'approve' ? 'Approved' : 'Declined'} the trial registration of ${org.name}: ${why}`;
      const admin = org.memberships[0]?.user;
      if (body.decision === 'approve' && org.accountStatus === 'pending_review' && admin?.emailVerifiedAt) {
        const t = await startTrial(tx, id, { id: null, name: `CHENGETA (${a.name})` }, now);
        summary += `. Trial started, ending ${t.endsAt.toISOString().slice(0, 10)}.`;
      } else if (body.decision === 'approve') summary += '. The trial starts when the administrator confirms their email.';
      await platformAudit(tx, a, `trial_review_${body.decision}`, id, summary);
      await securityEvent(tx, req, { type: 'trial_review_decided', severity: 'info', summary, actorId: a.userId, detail: { organisationId: id, decision: body.decision } });
    });
    res.json({ data: await overview() });
  });

  /** Ends an active trial now (for example, confirmed abuse). Data is kept; the access policy for expired trials applies. */
  r.post('/trials/:id/end', async (req, res) => {
    const a = requirePlatform(req, 'platform:subscriptions:manage');
    const id = parse(uuid, req.params.id);
    const why = requireReason(parse(z.object({ reason }), req.body).reason);
    await serial(db, async (tx) => {
      const sub = await tx.subscription.findUnique({ where: { organisationId: id }, include: { organisation: true } });
      if (!sub || sub.status !== 'trialing') throw conflict('Only an active trial can be ended.');
      const now = new Date();
      await tx.subscription.update({ where: { id: sub.id }, data: { status: 'expired', trialEndsAt: now, currentPeriodEnd: now, version: { increment: 1 } } });
      await subEvent(tx, id, `CHENGETA (${a.name})`, 'expired', `Trial ended early by CHENGETA. Reason: ${why}`, now);
      await platformAudit(tx, a, 'trial_ended', id, `Ended the trial of ${sub.organisation.name}: ${why}`);
      await writeAccessAudit(tx, req, { organisationId: id, action: 'subscription_access_changed', resourceType: 'subscription', resourceId: sub.id, before: { status: 'trialing', trialEndsAt: sub.trialEndsAt?.toISOString() ?? null }, after: { status: 'expired', trialEndsAt: now.toISOString() }, reason: why });
    });
    res.json({ data: await overview() });
  });

  /**
   * Starts conversion to a paid subscription on the customer's behalf: issues
   * the activation invoice at current prices. As for a customer request, the
   * subscription becomes active only when CHENGETA confirms payment.
   */
  r.post('/trials/:id/convert', async (req, res) => {
    // Issuing an invoice is a billing action (Platform Finance or the owner).
    const a = requirePlatform(req, 'platform:billing:manage');
    const id = parse(uuid, req.params.id);
    const body = parse(z.object({ billingPeriod: z.enum(['monthly', 'annual']).optional(), reason }), req.body);
    const why = requireReason(body.reason);
    let number = '';
    await serial(db, async (tx) => {
      const sub = await tx.subscription.findUnique({ where: { organisationId: id }, include: { plan: true, organisation: true } });
      if (!sub || (sub.status !== 'trialing' && sub.status !== 'expired')) throw conflict('Only a trial or an ended trial can be converted.');
      const open = await tx.subscriptionInvoice.findFirst({ where: { organisationId: id, kind: 'subscription', periodStart: null, status: { in: ['issued', 'overdue', 'payment_reported', 'partially_paid'] } } });
      if (open) throw conflict(`Activation invoice ${open.number} is already waiting for payment.`);
      const updated = body.billingPeriod && body.billingPeriod !== sub.billingPeriod ? await tx.subscription.update({ where: { id: sub.id }, data: { billingPeriod: body.billingPeriod, version: { increment: 1 } }, include: { plan: true, organisation: true } }) : sub;
      const charge = await chargeFor(tx, updated);
      if (!charge.priced) throw conflict(updated.plan.customAgreement ? `${updated.plan.name} needs recorded custom terms first.` : `The ${updated.plan.name} price is not set, so no invoice can be issued. Set the price under Pricing first.`);
      const inv = await issueInvoice(tx, id, 'subscription', charge, { plan: updated.plan, actor: `CHENGETA (${a.name})`, period: null });
      number = inv.number;
      await subEvent(tx, id, `CHENGETA (${a.name})`, 'activated', `CHENGETA issued activation invoice ${inv.number} (${updated.billingPeriod}). The subscription starts when payment is confirmed. Reason: ${why}`);
      await platformAudit(tx, a, 'trial_convert_requested', id, `Issued activation invoice ${inv.number} for ${sub.organisation.name}: ${why}`);
    });
    res.json({ data: { ...(await overview()), invoiceNumber: number } });
  });

  const policyBody = z.object({
    selfServiceTrials: z.boolean(),
    reviewDisposableEmail: z.boolean(),
    maxTrialsPerEmailDomain: z.number().int().min(0).max(1000),
    domainWindowDays: z.number().int().min(1).max(365),
    maxRegistrationsPerIpPerDay: z.number().int().min(0).max(1000),
    reviewEmailDomains: z.array(z.string().trim().toLowerCase().regex(/^[a-z0-9.-]+\.[a-z]{2,}$/, 'Enter a domain such as example.com.')).max(200),
    reason,
  });

  r.put('/trials/policy', async (req, res) => {
    const a = requirePlatform(req, 'platform:subscriptions:manage');
    const { reason: given, ...next } = parse(policyBody, req.body);
    const why = requireReason(given);
    await serial(db, async (tx) => {
      const before = await tx.commercialSettings.findUnique({ where: { id: 'default' }, select: { trialPolicy: true } });
      await tx.commercialSettings.upsert({ where: { id: 'default' }, create: { id: 'default', trialPolicy: next as unknown as Prisma.InputJsonValue, updatedBy: a.name }, update: { trialPolicy: next as unknown as Prisma.InputJsonValue, updatedBy: a.name, version: { increment: 1 } } });
      await platformAudit(tx, a, 'trial_policy_changed', null, `Changed the trial eligibility rules: ${JSON.stringify({ before: trialPolicyOf(before?.trialPolicy), after: next })}. Reason: ${why}`);
    });
    res.json({ data: await overview() });
  });

  return r;
}

