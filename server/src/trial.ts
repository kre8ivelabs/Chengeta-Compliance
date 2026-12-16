import type { Db } from './db.ts';
import type { Env } from './env.ts';
import type { Prisma } from '../generated/client.ts';
import { serial, type Tx } from './payments/engine.ts';
import { HttpError, conflict } from './errors.ts';
import { subEvent } from './commercial.ts';
import { channelProviders } from './email.ts';
import { assessTrialRisk, emailDomainOf, trialEndFor, trialPolicyOf, trialReminderDue, TRIAL_EXPIRED_NOTICE, type TrialPolicy, type TrialRiskFlag } from '../../src/domain/trial.ts';

/**
 * The free-trial engine. It reuses the subscription engine: a trial is an
 * ordinary Subscription in status "trialing" whose end the server computes;
 * expiry, upgrade and restoration follow syncSubscription and the access
 * policy like any other subscription. Nothing here charges money.
 */

const DAY = 86_400_000;

export async function trialPolicy(db: Db | Tx): Promise<TrialPolicy> {
  const s = await db.commercialSettings.findUnique({ where: { id: 'default' }, select: { trialPolicy: true } });
  return trialPolicyOf(s?.trialPolicy);
}

/** Abuse signals for a new registration. Called before the organisation is created. */
export async function registrationSignals(db: Db | Tx, adminEmail: string, ip: string | null, now = new Date()) {
  const policy = await trialPolicy(db);
  const domain = emailDomainOf(adminEmail);
  const since = new Date(now.getTime() - policy.domainWindowDays * DAY);
  const [domainTrials, networkRegistrations] = await Promise.all([
    db.organisation.count({ where: { registrationEmailDomain: domain, createdAt: { gt: since } } }),
    ip ? db.organisation.count({ where: { registrationIp: ip, createdAt: { gt: new Date(now.getTime() - DAY) } } }) : Promise.resolve(0),
  ]);
  return { domain, ...assessTrialRisk(policy, { adminEmail, domainTrials, networkRegistrations }) };
}

/** The plan a trial runs on: the plan chosen at registration if it still offers a self-service trial. */
async function trialPlan(tx: Tx, code: string | null) {
  const plan = code ? await tx.plan.findUnique({ where: { code } }) : null;
  if (!plan || !plan.active || plan.customAgreement || plan.trialDays <= 0) throw conflict('The plan chosen at registration no longer offers a free trial. Contact CHENGETA to choose another plan.');
  return plan;
}

/**
 * Starts the trial for a pending organisation. Exactly one trial per
 * organisation: the guarded update only matches an organisation that is
 * still waiting, so a repeated or concurrent call cannot start a second one.
 */
export async function startTrial(tx: Tx, orgId: string, actor: { id: string | null; name: string }, now = new Date()) {
  const org = await tx.organisation.findUniqueOrThrow({ where: { id: orgId } });
  if (await tx.subscription.findUnique({ where: { organisationId: orgId } })) throw conflict('This organisation already has a subscription. A trial is offered once.');
  const plan = await trialPlan(tx, org.requestedPlanCode);
  const claimed = await tx.organisation.updateMany({ where: { id: orgId, accountStatus: { in: ['pending_activation', 'pending_review'] } }, data: { accountStatus: 'active', activatedAt: now } });
  if (claimed.count !== 1) throw conflict('This organisation is already active.');
  const ends = trialEndFor(now, plan.trialDays);
  const sub = await tx.subscription.create({ data: { organisationId: orgId, planId: plan.id, status: 'trialing', trialStartedAt: now, trialEndsAt: ends, currentPeriodStart: now, currentPeriodEnd: ends } });
  await subEvent(tx, orgId, actor.name, 'trial_started', `${plan.name} free trial started: ${plan.trialDays} days, ending ${ends.toISOString().slice(0, 16).replace('T', ' ')} UTC. No payment details were taken.`, now);
  await tx.auditEvent.create({ data: { organisationId: orgId, entity: 'subscription', entityId: sub.id, action: 'trial_started', summary: `started the ${plan.name} free trial (${plan.trialDays} days).`, actorId: actor.id, actor: actor.name, actorRole: actor.id ? 'Organisation Administrator' : 'System' } });
  await tx.platformAuditEvent.create({ data: { actorId: actor.id ?? 'system', actor: actor.name, action: 'trial_started', organisationId: orgId, summary: `${org.name}: ${plan.name} trial started, ending ${ends.toISOString().slice(0, 10)}.` } });
  return { planName: plan.name, planCode: plan.code, days: plan.trialDays, startsAt: now, endsAt: ends };
}

/**
 * Called when an administrator confirms their email. Activates the
 * organisations they registered: the trial starts, unless the registration
 * was flagged, in which case it waits for CHENGETA review.
 */
export async function activateRegisteredOrganisations(tx: Tx, user: { id: string; firstName: string; lastName: string; email: string }, now = new Date()) {
  const pending = await tx.membership.findMany({ where: { userId: user.id, role: 'organisation_admin', organisation: { accountStatus: 'pending_activation' } }, include: { organisation: true } });
  const results: { organisationId: string; status: 'trial_started' | 'pending_review'; trial: Awaited<ReturnType<typeof startTrial>> | null }[] = [];
  for (const m of pending) {
    const org = m.organisation;
    if (org.trialReview === 'pending' || org.trialReview === 'declined') {
      await tx.organisation.update({ where: { id: org.id }, data: { accountStatus: 'pending_review' } });
      await tx.platformAuditEvent.create({ data: { actorId: user.id, actor: `${user.firstName} ${user.lastName}`, action: 'trial_review_waiting', organisationId: org.id, summary: `${org.name}: email confirmed; the trial waits for review (${org.trialRiskFlags.join(', ')}).` } });
      results.push({ organisationId: org.id, status: 'pending_review', trial: null });
      continue;
    }
    const trial = await startTrial(tx, org.id, { id: user.id, name: `${user.firstName} ${user.lastName}` }, now);
    results.push({ organisationId: org.id, status: 'trial_started', trial });
  }
  return results;
}

/** Why a signed-in request for a waiting organisation is refused. */
export function pendingRefusal(status: string): HttpError | null {
  if (status === 'pending_activation') return new HttpError(403, 'activation_required', 'Confirm your email address to activate your organisation and start the free trial. Use the link we sent, or ask for a new one.');
  if (status === 'pending_review') return new HttpError(403, 'trial_under_review', 'Your registration is being reviewed by CHENGETA before the free trial starts. Your details are kept; CHENGETA will contact you.');
  return null;
}

const REMINDER_TEXT = (days: number) =>
  days === TRIAL_EXPIRED_NOTICE
    ? 'Your CHENGETA free trial has ended. Your records are kept; an administrator can choose a plan under Subscription & Billing to restore full access.'
    : `Your CHENGETA free trial ends in ${days} day${days === 1 ? '' : 's'}. An administrator can choose a plan under Subscription & Billing at any time.`;

/**
 * Records a trial reminder for the organisation: in-app always; email, SMS and
 * WhatsApp are logged as not sent until a delivery provider is configured,
 * never claimed as delivered.
 */
async function notifyTrial(tx: Tx, env: Env, orgId: string, subscriptionId: string, days: number) {
  const providers = channelProviders(env);
  const title = days === TRIAL_EXPIRED_NOTICE ? 'Free trial ended' : `Free trial ends in ${days} day${days === 1 ? '' : 's'}`;
  const rows: Prisma.NotificationAttemptCreateManyInput[] = (['in_app', 'email'] as const).map((channel) => {
    const status = channel === 'in_app' ? 'delivered' : providers.email ? 'queued' : 'not_sent_provider_not_configured';
    return {
      organisationId: orgId,
      alertId: null,
      subjectType: 'trial',
      subjectId: subscriptionId,
      alertTitle: title,
      channel,
      recipient: channel === 'in_app' ? 'Organisation alert inbox' : 'Organisation administrators',
      recipientId: null,
      status,
      reason: status === 'delivered' ? `${REMINDER_TEXT(days)} Shown in the CHENGETA alert inbox.` : status === 'queued' ? `${REMINDER_TEXT(days)} Queued for the configured email provider.` : `${REMINDER_TEXT(days)} Not emailed because no email provider is configured.`,
    };
  });
  await tx.notificationAttempt.createMany({ data: rows });
}

/** Sends the trial reminder that is due, if any. Idempotent: each reminder is recorded once. Run by syncSubscription. */
export async function trialReminders(tx: Tx, env: Env, sub: { id: string; organisationId: string; status: string; trialEndsAt: Date | null; trialStartedAt: Date | null; trialRemindersSent: number[] }, now = new Date()) {
  if (!sub.trialStartedAt || !sub.trialEndsAt) return;
  if (sub.status === 'trialing') {
    const due = trialReminderDue(sub.trialEndsAt, sub.trialRemindersSent, now);
    if (!due) return;
    await tx.subscription.update({ where: { id: sub.id }, data: { trialRemindersSent: [...sub.trialRemindersSent, ...due.mark] } });
    await notifyTrial(tx, env, sub.organisationId, sub.id, due.send);
  } else if (sub.status === 'expired' && !sub.trialRemindersSent.includes(TRIAL_EXPIRED_NOTICE)) {
    await tx.subscription.update({ where: { id: sub.id }, data: { trialRemindersSent: [...sub.trialRemindersSent, TRIAL_EXPIRED_NOTICE] } });
    await notifyTrial(tx, env, sub.organisationId, sub.id, TRIAL_EXPIRED_NOTICE);
  }
}

export type { TrialRiskFlag };

/** Runs the reminders for every trial (after the subscription cycle has recorded expiries). */
export async function runTrialReminders(db: Db, env: Env, now = new Date()): Promise<number> {
  const subs = await db.subscription.findMany({ where: { trialStartedAt: { not: null }, status: { in: ['trialing', 'expired'] } }, select: { organisationId: true } });
  let sent = 0;
  for (const s of subs) {
    await serial(db, async (tx) => {
      const sub = await tx.subscription.findUniqueOrThrow({ where: { organisationId: s.organisationId } });
      const before = sub.trialRemindersSent.length;
      await trialReminders(tx, env, sub, now);
      const after = await tx.subscription.findUniqueOrThrow({ where: { id: sub.id }, select: { trialRemindersSent: true } });
      if (after.trialRemindersSent.length !== before) sent++;
    });
  }
  return sent;
}
