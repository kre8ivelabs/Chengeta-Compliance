import { Router } from 'express';
import { z } from 'zod';
import type { Db } from '../db.ts';
import type { Env } from '../env.ts';
import type { Prisma } from '../../generated/client.ts';
import { authOf } from '../context.ts';
import { conflict, forbidden, HttpError, invalid, notFound } from '../errors.ts';
import { newToken, sha256 } from '../security.ts';
import { parse, uuid } from '../validation.ts';
import { nextNumber, serial } from '../payments/engine.ts';
import { platformAudit, requirePlatform, requireReason } from '../platform.ts';
import { balanceOf, commercialSettings, effectiveModules, invoiceDto, isPaidStatus, planDto, planLock, postLedgerCredit, settingsDto, subEvent, syncSubscription, usageOf } from '../commercial.ts';
import { loadSettings } from '../evaluation.ts';
import { loadTickets, STAFF_TRANSITIONS, TICKET_STATUS_LABEL, ticketEvent } from '../support.ts';
import { queueEmail } from '../email.ts';
import { requireRecentAuth } from '../middleware/auth.ts';
import { securityEvent } from '../auth/events.ts';
import { addPeriod, ALL_MODULES } from '../../../src/domain/entitlements.ts';
import { LEGACY_MODULE_MAP, isModuleId, normaliseModules } from '../../../src/domain/modules.ts';
import { writeAccessAudit } from '../access/audit.ts';
import { getOrganisationEntitlements } from '../access/entitlements.ts';
import { TIERED_FEATURES, type FeatureId } from '../../../src/domain/access.ts';
import { runTrialReminders } from '../trial.ts';
import { PLATFORM_ROLE_LABEL, PLATFORM_ROLE_PERMISSIONS, PLATFORM_ROLES, isPlatformStaffRole, platformRoleHas } from '../../../src/domain/platformPermissions.ts';
import type { BillingPeriod, ModuleKey, PlatformAuditEntry, PlatformOrganisationRow, PlatformOverview, SupportAccessRequest, SupportGrant, SystemHealthCheck, TicketStatus } from '../../../src/types/commercial.ts';

const DAY = 86_400_000;
const reason = z.string();
/** A module id; ids used before the module catalogue are accepted and expanded (src/domain/modules.ts). */
const MODULE = z.string().max(40).refine((m) => isModuleId(m) || m in LEGACY_MODULE_MAP, 'Unknown module.');
const MODULES_IN = z.array(MODULE).max(40).transform((ms) => normaliseModules(ms));
const minorOrNull = z.number().int().min(0).max(100_000_000).nullable();
const countOrNull = z.number().int().min(1).max(1_000_000).nullable();

/**
 * CHENGETA platform administration. Every route checks a platform permission
 * (src/domain/platformPermissions.ts). Nothing here returns customer records,
 * documents or files: those are reached only through a customer-granted,
 * time-limited support grant on the tenant routes.
 */
export function platformAdminRoutes(db: Db, env: Env): Router {
  const r = Router();

  r.get('/me', (req, res) => {
    const a = authOf(req);
    if (!a.platformAdmin || !isPlatformStaffRole(a.platformRole)) throw forbidden('CHENGETA staff only.');
    res.json({ data: { role: a.platformRole, label: PLATFORM_ROLE_LABEL[a.platformRole], permissions: [...new Set([...PLATFORM_ROLE_PERMISSIONS[a.platformRole], ...a.elevated])] } });
  });

  // ------------------------------------------------------------------ organisations

  async function organisationRows(): Promise<PlatformOrganisationRow[]> {
    const orgs = await db.organisation.findMany({ include: { subscription: { include: { plan: true } }, _count: { select: { vehicles: true } } }, orderBy: { name: 'asc' } });
    const ids = orgs.map((o) => o.id);
    const [users, openTickets, unpaid, lastAudit, settings, drivers, records, documents] = await Promise.all([
      db.membership.groupBy({ by: ['organisationId'], where: { status: { in: ['active', 'invited'] } }, _count: true }),
      db.supportTicket.groupBy({ by: ['organisationId'], where: { status: { notIn: ['resolved', 'closed'] } }, _count: true }),
      db.subscriptionInvoice.groupBy({ by: ['organisationId'], where: { status: { in: ['issued', 'overdue', 'partially_paid', 'payment_reported'] } }, _count: true }),
      db.auditEvent.groupBy({ by: ['organisationId'], _max: { at: true } }),
      db.organisationSettings.findMany({ where: { organisationId: { in: ids } }, select: { organisationId: true, data: true } }),
      db.driver.groupBy({ by: ['organisationId'], _count: true }),
      db.complianceRecord.groupBy({ by: ['organisationId'], _count: true }),
      db.document.groupBy({ by: ['organisationId'], where: { deletedAt: null }, _count: true }),
    ]);
    const count = (rows: { organisationId: string; _count: number }[], id: string) => rows.find((x) => x.organisationId === id)?._count ?? 0;
    return orgs.map((o) => {
      const s = settings.find((x) => x.organisationId === o.id)?.data as { onboarding?: { completedAt: string | null } } | undefined;
      const used: ModuleKey[] = [];
      if (o._count.vehicles) used.push('vehicles');
      if (count(drivers, o.id)) used.push('drivers');
      if (count(records, o.id)) used.push('compliance', 'renewals');
      if (count(documents, o.id)) used.push('documents');
      return {
        id: o.id,
        name: o.name,
        shortName: o.shortName,
        industry: o.industry,
        city: o.city,
        createdAt: o.createdAt.toISOString(),
        accountStatus: o.accountStatus as 'active' | 'suspended',
        planName: o.subscription?.plan.name ?? 'No plan',
        subscriptionStatus: (o.subscription?.status ?? 'cancelled') as PlatformOrganisationRow['subscriptionStatus'],
        trialEndsAt: o.subscription?.trialEndsAt?.toISOString() ?? null,
        vehicles: o._count.vehicles,
        maxVehicles: o.subscription?.plan.maxVehicles ?? null,
        users: count(users, o.id),
        maxUsers: o.subscription?.plan.maxUsers ?? null,
        lastActivityAt: lastAudit.find((x) => x.organisationId === o.id)?._max.at?.toISOString() ?? null,
        modulesUsed: used,
        openTickets: count(openTickets, o.id),
        integrationsConnected: 0,
        integrationsTotal: 0,
        outstandingInvoices: count(unpaid, o.id),
        onboardingComplete: !s?.onboarding || !!s.onboarding.completedAt,
      };
    });
  }

  async function healthChecks(): Promise<SystemHealthCheck[]> {
    const checks: SystemHealthCheck[] = [];
    try {
      await db.$queryRaw`SELECT 1`;
      checks.push({ id: 'database', name: 'Database', status: 'ok', detail: 'PostgreSQL is reachable.' });
    } catch {
      checks.push({ id: 'database', name: 'Database', status: 'degraded', detail: 'PostgreSQL did not answer.' });
    }
    const waiting = await db.outboundEmail.count({ where: { status: 'not_sent' } });
    checks.push({ id: 'email', name: 'Email delivery', status: 'not_configured', detail: `No email provider is connected. ${waiting} message${waiting === 1 ? '' : 's'} recorded but not sent (invitations, verifications, password resets).` });
    const providers = await db.paymentProviderConfig.findMany();
    const live = providers.filter((p) => p.mode === 'live').length;
    checks.push({ id: 'payments', name: 'Payment providers', status: env.PAYMENT_SIMULATOR_ENABLED ? 'demonstration' : live ? 'ok' : 'not_configured', detail: env.PAYMENT_SIMULATOR_ENABLED ? 'Only the payment simulator is enabled. It moves no money.' : live ? `${live} provider(s) in live mode.` : 'No payment provider is live. CHENGETA invoices are paid by bank transfer and confirmed by finance.' });
    checks.push({ id: 'scanning', name: 'Malware scanning of uploads', status: 'not_configured', detail: 'Uploaded files are type- and size-checked; no malware scanner is connected.' });
    const failedWebhooks = await db.webhookEvent.count({ where: { signatureValid: false, receivedAt: { gt: new Date(Date.now() - DAY) } } });
    checks.push({ id: 'webhooks', name: 'Payment notifications (24 h)', status: failedWebhooks ? 'degraded' : 'ok', detail: failedWebhooks ? `${failedWebhooks} notification(s) with an invalid signature were rejected.` : 'No rejected notifications.' });
    return checks;
  }

  r.get('/overview', async (req, res) => {
    const a = requirePlatform(req, 'platform:organisations:read');
    const canBilling = platformRoleHas(a.platformRole, 'platform:billing:read');
    const [organisations, plans, settings, health, tickets, invoices] = await Promise.all([
      organisationRows(),
      db.plan.findMany({ orderBy: { maxVehicles: 'asc' } }),
      commercialSettings(db),
      healthChecks(),
      db.supportTicket.findMany({ select: { status: true, priority: true, resolvedAt: true } }),
      canBilling ? db.subscriptionInvoice.findMany({ orderBy: { issuedAt: 'desc' }, take: 500 }) : Promise.resolve([]),
    ]);
    const monthAgo = new Date(Date.now() - 30 * DAY);
    const subs = await db.subscription.findMany({ include: { plan: true } });
    const adjustments = await db.organisationModuleEntitlement.findMany({ where: { revokedAt: null } });
    const modulesOf = (sub: (typeof subs)[number]) => effectiveModules(sub, adjustments.filter((x) => x.organisationId === sub.organisationId));
    const data: PlatformOverview = {
      organisations,
      plans: plans.map(planDto),
      health,
      moduleAdoption: ALL_MODULES.map((m) => ({ module: m, organisations: subs.filter((s) => modulesOf(s).includes(m)).length })),
      integrationStatus: [],
      supportActivity: {
        open: tickets.filter((t) => !['resolved', 'closed', 'waiting_for_customer'].includes(t.status)).length,
        awaitingCustomer: tickets.filter((t) => t.status === 'waiting_for_customer').length,
        resolvedLast30Days: tickets.filter((t) => t.resolvedAt && t.resolvedAt > monthAgo).length,
        urgent: tickets.filter((t) => t.priority === 'urgent' && !['resolved', 'closed'].includes(t.status)).length,
      },
      invoices: invoices.map(invoiceDto),
      manualPaymentInstructions: settings.manualPaymentInstructions,
    };
    res.json({ data });
  });

  r.get('/organisations', async (req, res) => {
    requirePlatform(req, 'platform:organisations:read');
    res.json({ data: await organisationRows() });
  });

  /** Account metadata for one organisation. No vehicles, drivers, records or documents. */
  r.get('/organisations/:id', async (req, res) => {
    const a = requirePlatform(req, 'platform:organisations:read');
    const id = parse(uuid, req.params.id);
    const org = await db.organisation.findUnique({ where: { id }, include: { subscription: { include: { plan: true } } } });
    if (!org) throw notFound('Organisation');
    const settings = await loadSettings(db, id);
    const [usage, members, events, invoices, tickets, grants] = await Promise.all([
      usageOf(db, id),
      platformRoleHas(a.platformRole, 'platform:organisations:status') ? db.membership.findMany({ where: { organisationId: id }, include: { user: { select: { firstName: true, lastName: true, email: true, lastSignInAt: true, lockedUntil: true, emailVerifiedAt: true } } }, orderBy: { createdAt: 'asc' } }) : Promise.resolve([]),
      db.subscriptionEvent.findMany({ where: { organisationId: id }, orderBy: { at: 'desc' }, take: 50 }),
      platformRoleHas(a.platformRole, 'platform:billing:read') ? db.subscriptionInvoice.findMany({ where: { organisationId: id }, orderBy: { issuedAt: 'desc' } }) : Promise.resolve([]),
      db.supportTicket.count({ where: { organisationId: id, status: { notIn: ['resolved', 'closed'] } } }),
      db.supportAccessGrant.findMany({ where: { organisationId: id }, orderBy: { createdAt: 'desc' }, take: 20 }),
    ]);
    res.json({
      data: {
        id: org.id,
        name: org.name,
        shortName: org.shortName,
        industry: org.industry,
        city: org.city,
        country: org.country,
        registrationNumber: org.registrationNumber,
        accountStatus: org.accountStatus,
        suspendedReason: org.suspendedReason,
        createdAt: org.createdAt.toISOString(),
        contact: { email: settings.business.email, phone: settings.business.phone },
        subscription: org.subscription
          ? { planCode: org.subscription.plan.code, planName: org.subscription.plan.name, status: org.subscription.status, billingPeriod: org.subscription.billingPeriod, trialEndsAt: org.subscription.trialEndsAt?.toISOString() ?? null, currentPeriodEnd: org.subscription.currentPeriodEnd?.toISOString() ?? null, customTerms: org.subscription.customTerms, moduleOverrides: org.subscription.moduleOverrides, modules: (await getOrganisationEntitlements(db, org.id)).entitled }
          : null,
        usage,
        onboardingComplete: !settings.onboarding || !!settings.onboarding.completedAt,
        members: members.map((m) => ({ userId: m.userId, name: `${m.user.firstName} ${m.user.lastName}`, email: m.user.email, role: m.role, status: m.status, emailVerified: !!m.user.emailVerifiedAt, locked: !!m.user.lockedUntil && m.user.lockedUntil > new Date(), lastSignInAt: m.user.lastSignInAt?.toISOString() ?? null })),
        history: events.map((e) => ({ id: e.id, at: e.at.toISOString(), actor: e.actor, type: e.type, summary: e.summary })),
        invoices: invoices.map(invoiceDto),
        openTickets: tickets,
        grants: grants.map((g) => ({ id: g.id, scope: g.scope, expiresAt: g.expiresAt.toISOString(), revokedAt: g.revokedAt?.toISOString() ?? null, createdAt: g.createdAt.toISOString() })),
      },
    });
  });

  r.post('/organisations/:id/status', async (req, res) => {
    const a = requirePlatform(req, 'platform:organisations:status');
    const id = parse(uuid, req.params.id);
    const body = parse(z.object({ status: z.enum(['active', 'suspended']), reason }), req.body);
    const why = requireReason(body.reason);
    await serial(db, async (tx) => {
      const org = await tx.organisation.findUnique({ where: { id } });
      if (!org) throw notFound('Organisation');
      if (org.accountStatus === body.status) throw conflict(`The organisation is already ${body.status}.`);
      // A registration waiting for verification or review is activated only by starting its trial (Trials), never by a status change.
      if (org.accountStatus !== 'active' && org.accountStatus !== 'suspended') throw conflict('This organisation has not been activated yet. Use Trials to review it.');
      await tx.organisation.update({ where: { id }, data: { accountStatus: body.status, suspendedReason: body.status === 'suspended' ? why : null } });
      await platformAudit(tx, a, body.status === 'suspended' ? 'organisation_suspended' : 'organisation_reactivated', id, `${body.status === 'suspended' ? 'Suspended' : 'Reactivated'} ${org.name}: ${why}`);
      await writeAccessAudit(tx, req, { organisationId: id, action: 'subscription_access_changed', resourceType: 'organisation_account', resourceId: id, before: { accountStatus: org.accountStatus }, after: { accountStatus: body.status }, reason: why });
      await tx.auditEvent.create({ data: { organisationId: id, entity: 'organisation', entityId: id, action: body.status === 'suspended' ? 'account_suspended' : 'account_reactivated', summary: `${body.status === 'suspended' ? 'suspended' : 'reactivated'} the account: ${why}`, actorId: a.userId, actor: a.name, actorRole: 'CHENGETA Platform Administration', ip: req.ip ?? null } });
    });
    res.json({ data: (await organisationRows()).find((o) => o.id === id) });
  });

  /** Unlocks a customer user locked out by failed sign-ins. Recorded with a reason. */
  r.post('/organisations/:id/members/:userId/unlock', async (req, res) => {
    const a = requirePlatform(req, 'platform:organisations:status');
    const id = parse(uuid, req.params.id);
    const userId = parse(uuid, req.params.userId);
    const why = requireReason(req.body?.reason);
    const m = await db.membership.findUnique({ where: { userId_organisationId: { userId, organisationId: id } }, include: { user: true } });
    if (!m) throw notFound('Member');
    await db.$transaction(async (tx) => {
      await tx.user.update({ where: { id: userId }, data: { lockedUntil: null, failedLogins: 0 } });
      await platformAudit(tx, a, 'user_unlocked', id, `Unlocked ${m.user.email}: ${why}`);
    });
    res.status(204).end();
  });

  // ------------------------------------------------------------------ subscriptions and entitlements

  const subAction = z.discriminatedUnion('action', [
    z.object({ action: z.literal('extend_trial'), days: z.number().int().min(1).max(90), reason }),
    z.object({ action: z.literal('change_plan'), planCode: z.enum(['starter', 'professional', 'business', 'enterprise']), billingPeriod: z.enum(['monthly', 'annual']).optional(), reason }),
    z.object({
      action: z.literal('set_terms'),
      terms: z
        .object({
          agreementReference: z.string().trim().min(3).max(80),
          monthlyPriceMinor: minorOrNull,
          annualPriceMinor: minorOrNull,
          includedVehicles: countOrNull,
          includedUsers: countOrNull,
          additionalVehicleMinor: minorOrNull,
          discountPercent: z.number().min(0).max(100),
        })
        .nullable(),
      reason,
    }),
    z.object({ action: z.literal('set_modules'), add: MODULES_IN, remove: MODULES_IN, reason }),
    z.object({ action: z.literal('cancel'), reason }),
    z.object({ action: z.literal('reinstate'), reason }),
  ]);

  r.post('/organisations/:id/subscription', async (req, res) => {
    const a = requirePlatform(req, 'platform:subscriptions:manage');
    const id = parse(uuid, req.params.id);
    const body = parse(subAction, req.body);
    const why = requireReason(body.reason);
    await serial(db, async (tx) => {
      const sub = await tx.subscription.findUnique({ where: { organisationId: id }, include: { plan: true, organisation: true } });
      if (!sub) throw notFound('Subscription');
      let summary: string;
      switch (body.action) {
        case 'extend_trial': {
          if (sub.status !== 'trialing' && sub.status !== 'expired') throw conflict('Only a trial can be extended.');
          const base = sub.trialEndsAt && sub.trialEndsAt > new Date() ? sub.trialEndsAt : new Date();
          const ends = new Date(base.getTime() + body.days * DAY);
          // Reminders start again for the new end date.
          await tx.subscription.update({ where: { id: sub.id }, data: { status: 'trialing', trialEndsAt: ends, currentPeriodEnd: ends, trialRemindersSent: [], version: { increment: 1 } } });
          summary = `Extended the trial by ${body.days} days to ${ends.toISOString().slice(0, 10)}`;
          break;
        }
        case 'change_plan': {
          const to = await tx.plan.findUnique({ where: { code: body.planCode } });
          if (!to) throw invalid('Unknown plan.');
          if (to.customAgreement && !sub.customTerms) throw conflict(`Record the custom terms before moving the organisation to ${to.name}.`);
          await tx.subscription.update({ where: { id: sub.id }, data: { planId: to.id, ...(isPaidStatus(sub.status) && !to.customAgreement ? { priceLock: planLock(to, `Plan changed to ${to.name} by CHENGETA (${a.name}).`) } : {}), ...(body.billingPeriod ? { billingPeriod: body.billingPeriod } : {}), scheduledChange: null as unknown as Prisma.InputJsonValue, version: { increment: 1 } } });
          summary = `Changed the plan from ${sub.plan.name} to ${to.name}${body.billingPeriod ? ` (${body.billingPeriod})` : ''}`;
          break;
        }
        case 'set_terms':
          await tx.subscription.update({ where: { id: sub.id }, data: { customTerms: (body.terms ? { ...body.terms, agreedBy: a.name, agreedAt: new Date().toISOString() } : null) as unknown as Prisma.InputJsonValue, version: { increment: 1 } } });
          summary = body.terms ? `Recorded custom terms under agreement ${body.terms.agreementReference}` : 'Removed the custom terms';
          break;
        case 'set_modules': {
          const both = body.add.filter((m) => body.remove.includes(m));
          if (both.length) throw invalid('A module cannot be both added and removed.');
          // The override rows are the record; the JSON column is kept in step for rollback.
          const before = await tx.organisationModuleEntitlement.findMany({ where: { organisationId: id, source: 'override', revokedAt: null } });
          const now = new Date();
          await tx.organisationModuleEntitlement.updateMany({ where: { organisationId: id, source: 'override', revokedAt: null }, data: { revokedAt: now, revokedById: a.userId, revokedBy: a.name, revokeReason: why } });
          for (const [effect, list] of [['grant', body.add], ['revoke', body.remove]] as const) {
            for (const moduleId of list) await tx.organisationModuleEntitlement.create({ data: { organisationId: id, moduleId, source: 'override', effect, reason: why, grantedById: a.userId, grantedBy: a.name } });
          }
          await tx.subscription.update({ where: { id: sub.id }, data: { moduleOverrides: (body.add.length || body.remove.length ? { add: body.add, remove: body.remove, reason: why, by: a.name, at: now.toISOString() } : null) as unknown as Prisma.InputJsonValue, version: { increment: 1 } } });
          await writeAccessAudit(tx, req, { organisationId: id, action: 'entitlement_overrides_set', resourceType: 'organisation_entitlements', resourceId: id, before: before.map((b) => ({ moduleId: b.moduleId, effect: b.effect })), after: [...body.add.map((m) => ({ moduleId: m, effect: 'grant' })), ...body.remove.map((m) => ({ moduleId: m, effect: 'revoke' }))], reason: why });
          summary = `Set module entitlements (added: ${body.add.join(', ') || 'none'}; removed: ${body.remove.join(', ') || 'none'})`;
          break;
        }
        case 'cancel':
          if (sub.status === 'cancelled') throw conflict('The subscription is already cancelled.');
          await tx.subscription.update({ where: { id: sub.id }, data: { status: 'cancelled', version: { increment: 1 } } });
          summary = 'Cancelled the subscription';
          break;
        case 'reinstate': {
          if (!['cancelled', 'expired', 'suspended'].includes(sub.status)) throw conflict('Only a cancelled, expired or suspended subscription can be reinstated.');
          const unpaid = await tx.subscriptionInvoice.count({ where: { organisationId: id, status: { in: ['overdue'] } } });
          if (unpaid) throw conflict('Overdue invoices must be paid (and confirmed) or voided before the subscription is reinstated.');
          const start = new Date();
          await tx.subscription.update({ where: { id: sub.id }, data: { status: 'active', ...(sub.priceLock || sub.plan.customAgreement ? {} : { priceLock: planLock(sub.plan, 'Reinstated at the current price.') }), currentPeriodStart: start, currentPeriodEnd: new Date(addPeriod(start.toISOString(), sub.billingPeriod as BillingPeriod)), cancelAtPeriodEnd: false, version: { increment: 1 } } });
          summary = 'Reinstated the subscription';
          break;
        }
      }
      await subEvent(tx, id, `CHENGETA (${a.name})`, body.action === 'set_terms' || body.action === 'set_modules' ? 'terms_changed' : body.action === 'extend_trial' ? 'trial_started' : body.action === 'cancel' ? 'suspended' : body.action === 'reinstate' ? 'reactivated' : 'upgraded', `${summary}. Reason: ${why}`);
      await platformAudit(tx, a, `subscription_${body.action}`, id, `${summary} for ${sub.organisation.name}: ${why}`);
      if (body.action !== 'set_modules') {
        const after = await tx.subscription.findUniqueOrThrow({ where: { id: sub.id }, include: { plan: true } });
        await writeAccessAudit(tx, req, { organisationId: id, action: 'subscription_access_changed', resourceType: 'subscription', resourceId: sub.id, before: { status: sub.status, plan: sub.plan.code }, after: { status: after.status, plan: after.plan.code, action: body.action }, reason: why });
      }
    });
    res.json({ data: (await organisationRows()).find((o) => o.id === id) });
  });

  /** Moves every subscription along with time (renewals, overdue, expiry). Safe to run repeatedly, e.g. hourly. */
  r.post('/jobs/subscription-cycle', async (req, res) => {
    const a = requirePlatform(req, 'platform:subscriptions:manage');
    const subs = await db.subscription.findMany({ select: { organisationId: true } });
    for (const s of subs) await serial(db, (tx) => syncSubscription(tx, s.organisationId));
    const reminders = await runTrialReminders(db, env);
    await platformAudit(db, a, 'subscription_cycle_run', null, `Ran the subscription cycle for ${subs.length} organisations; ${reminders} trial reminder(s) recorded.`);
    res.json({ data: { organisations: subs.length, trialReminders: reminders } });
  });

  // ------------------------------------------------------------------ pricing

  r.get('/pricing', async (req, res) => {
    const a = authOf(req);
    if (!platformRoleHas(a.platformRole, 'platform:pricing:manage') && !platformRoleHas(a.platformRole, 'platform:billing:read')) throw forbidden('CHENGETA staff only.');
    const [plans, settings, history] = await Promise.all([db.plan.findMany(), commercialSettings(db), db.pricingChange.findMany({ orderBy: { at: 'desc' }, take: 200 })]);
    res.json({ data: { plans: plans.map(planDto), settings: { ...settingsDto(settings), pastDueGraceDays: settings.pastDueGraceDays, manualPaymentInstructions: settings.manualPaymentInstructions }, history: history.map((h) => ({ id: h.id, at: h.at.toISOString(), actor: h.actor, subject: h.subject, version: h.version, changes: h.changes, reason: h.reason })) } });
  });

  /** Everything the pricing and billing administration screens need, in the shape the web app uses. */
  r.get('/commercial', async (req, res) => {
    const a = authOf(req);
    if (!platformRoleHas(a.platformRole, 'platform:pricing:manage') && !platformRoleHas(a.platformRole, 'platform:billing:read')) throw forbidden('CHENGETA staff only.');
    const canBilling = platformRoleHas(a.platformRole, 'platform:billing:read');
    const [plans, settings, history, subs, invoices] = await Promise.all([
      db.plan.findMany({ orderBy: { maxVehicles: 'asc' } }),
      commercialSettings(db),
      db.pricingChange.findMany({ orderBy: { at: 'desc' }, take: 200 }),
      db.subscription.findMany({ include: { plan: true, organisation: { select: { name: true } } } }),
      canBilling ? db.subscriptionInvoice.findMany({ orderBy: { issuedAt: 'desc' }, take: 500 }) : Promise.resolve([]),
    ]);
    res.json({
      data: {
        plans: plans.map(planDto),
        settings: settingsDto(settings),
        pricingChanges: history.map((h) => ({ id: h.id, at: h.at.toISOString(), actor: h.actor, subject: h.subject, version: h.version, changes: h.changes, reason: h.reason })),
        customTerms: subs.map((x) => ({ organisationId: x.organisationId, organisationName: x.organisation.name, planCode: x.plan.code, terms: x.customTerms ?? null })).sort((p, q) => p.organisationName.localeCompare(q.organisationName)),
        invoices: invoices.map(invoiceDto),
        creditNotes: [],
        manualPaymentInstructions: settings.manualPaymentInstructions,
      },
    });
  });

  const planInput = z.object({
    name: z.string().trim().min(2).max(60),
    description: z.string().trim().max(300),
    monthlyPriceMinor: minorOrNull,
    annualPriceMinor: minorOrNull,
    includedVehicles: countOrNull,
    includedUsers: countOrNull,
    additionalVehicleMinor: minorOrNull,
    modules: MODULES_IN.refine((ms) => ms.length > 0, 'Choose at least one module.'),
    restrictions: z.array(z.string().trim().min(1).max(120)).max(10),
    trialDays: z.number().int().min(0).max(90),
    active: z.boolean(),
    /** One-off onboarding fee. Omitted: unchanged. */
    onboardingFeeMinor: minorOrNull.optional(),
    /** Tiered features (Plan.planFeatures). Omitted: unchanged. */
    features: z.array(z.enum(TIERED_FEATURES as unknown as [FeatureId, ...FeatureId[]])).max(20).optional(),
    reason,
  });

  /** Changes a plan. Issued invoices keep their copied lines (a database trigger forbids changing them). */
  r.put('/plans/:code', async (req, res) => {
    const a = requirePlatform(req, 'platform:pricing:manage');
    const body = parse(planInput, req.body);
    const why = requireReason(body.reason);
    const plan = await serial(db, async (tx) => {
      const p = await tx.plan.findUnique({ where: { code: String(req.params.code) } });
      if (!p) throw notFound('Plan');
      if (p.customAgreement && (body.monthlyPriceMinor !== null || body.annualPriceMinor !== null)) throw invalid('Custom-agreement plans are priced per customer under their terms, not on the plan.');
      const next = { name: body.name, description: body.description, priceMinor: body.monthlyPriceMinor, annualPriceMinor: body.annualPriceMinor, maxVehicles: body.includedVehicles, maxUsers: body.includedUsers, additionalVehicleMinor: body.additionalVehicleMinor, features: body.modules, restrictions: body.restrictions, trialDays: body.trialDays, active: body.active, onboardingFeeMinor: body.onboardingFeeMinor === undefined ? p.onboardingFeeMinor : body.onboardingFeeMinor, planFeatures: body.features === undefined ? p.planFeatures : [...new Set(body.features)] };
      const changes = (Object.keys(next) as (keyof typeof next)[]).filter((k) => JSON.stringify(p[k]) !== JSON.stringify(next[k])).map((k) => ({ field: k, from: JSON.stringify(p[k]), to: JSON.stringify(next[k]) }));
      if (!changes.length) throw invalid('Nothing has changed.');
      const updated = await tx.plan.update({ where: { id: p.id }, data: { ...next, currency: p.currency ?? 'USD', version: { increment: 1 }, updatedBy: a.name } });
      await tx.pricingChange.create({ data: { actorId: a.userId, actor: a.name, subject: `Plan ${p.name}`, version: updated.version, changes: changes as unknown as Prisma.InputJsonValue, reason: why } });
      await platformAudit(tx, a, 'pricing_changed', null, `Changed plan ${p.name} (version ${updated.version}): ${changes.map((c) => c.field).join(', ')}. Reason: ${why}`);
      if (changes.some((c) => c.field === 'features' || c.field === 'planFeatures')) await writeAccessAudit(tx, req, { action: 'plan_entitlements_changed', resourceType: 'plan', resourceId: p.code, before: { modules: p.features, planFeatures: p.planFeatures }, after: { modules: next.features, planFeatures: next.planFeatures }, reason: why });
      return updated;
    });
    res.json({ data: planDto(plan) });
  });

  r.put('/commercial-settings', async (req, res) => {
    const a = requirePlatform(req, 'platform:config:manage');
    const body = parse(z.object({ annualDiscountPercent: z.number().int().min(0).max(50), paymentTermsDays: z.number().int().min(0).max(90), pastDueGraceDays: z.number().int().min(0).max(90), manualPaymentInstructions: z.string().trim().max(2000).nullable(), reason }), req.body);
    const why = requireReason(body.reason);
    const s = await serial(db, async (tx) => {
      const cur = await commercialSettings(tx);
      const fields = ['annualDiscountPercent', 'paymentTermsDays', 'pastDueGraceDays', 'manualPaymentInstructions'] as const;
      const changes = fields.filter((f) => cur[f] !== body[f]).map((f) => ({ field: f, from: String(cur[f] ?? ''), to: String(body[f] ?? '') }));
      if (!changes.length) throw invalid('Nothing has changed.');
      const s = await tx.commercialSettings.update({ where: { id: 'default' }, data: { annualDiscountPercent: body.annualDiscountPercent, paymentTermsDays: body.paymentTermsDays, pastDueGraceDays: body.pastDueGraceDays, manualPaymentInstructions: body.manualPaymentInstructions || null, version: { increment: 1 }, updatedBy: a.name } });
      await tx.pricingChange.create({ data: { actorId: a.userId, actor: a.name, subject: 'Commercial settings', version: s.version, changes: changes as unknown as Prisma.InputJsonValue, reason: why } });
      await platformAudit(tx, a, 'commercial_settings_changed', null, `Changed ${changes.map((c) => c.field).join(', ')}. Reason: ${why}`);
      return s;
    });
    res.json({ data: { ...settingsDto(s), pastDueGraceDays: s.pastDueGraceDays, manualPaymentInstructions: s.manualPaymentInstructions } });
  });

  // ------------------------------------------------------------------ invoices and payment verification

  r.get('/invoices', async (req, res) => {
    requirePlatform(req, 'platform:billing:read');
    const q = parse(z.object({ status: z.string().max(30).optional(), organisationId: uuid.optional() }), req.query);
    const rows = await db.subscriptionInvoice.findMany({ where: { ...(q.status ? { status: q.status } : {}), ...(q.organisationId ? { organisationId: q.organisationId } : {}) }, orderBy: { issuedAt: 'desc' }, take: 500 });
    const orgs = await db.organisation.findMany({ where: { id: { in: [...new Set(rows.map((x) => x.organisationId))] } }, select: { id: true, name: true } });
    const names = new Map(orgs.map((o) => [o.id, o.name]));
    res.json({ data: rows.map((i) => ({ ...invoiceDto(i), organisationName: names.get(i.organisationId) ?? '', balanceMinor: balanceOf(i) })) });
  });

  /**
   * Confirms a payment against a CHENGETA invoice after finance has seen the
   * money arrive (bank statement). This is the documented verification step:
   * a customer's reported reference alone never changes the invoice to paid.
   * Confirming the activation invoice starts the paid subscription.
   */
  r.post('/invoices/:id/confirm-payment', async (req, res) => {
    const a = requirePlatform(req, 'platform:billing:manage');
    const id = parse(uuid, req.params.id);
    const body = parse(z.object({ amountMinor: z.number().int().positive().optional(), reference: z.string().trim().min(4).max(80), method: z.enum(['bank_transfer', 'cash_deposit', 'provider_settlement']).default('bank_transfer'), reason }), req.body);
    const why = requireReason(body.reason);
    const out = await serial(db, async (tx) => {
      const inv = await tx.subscriptionInvoice.findUnique({ where: { id } });
      if (!inv) throw notFound('Invoice');
      if (inv.status === 'void') throw conflict('This invoice is void.');
      const balance = balanceOf(inv);
      if (balance <= 0) throw conflict('This invoice has no balance to pay.');
      const amountMinor = body.amountMinor ?? balance;
      if (amountMinor > balance) throw invalid(`The amount is more than the balance (${inv.currency} ${(balance / 100).toFixed(2)}). Record only what was received for this invoice.`, { amountMinor: ['More than the balance due.'] });
      const dup = await tx.invoicePayment.findUnique({ where: { invoiceId_reference: { invoiceId: id, reference: body.reference } } });
      if (dup) throw conflict('A payment with this reference is already recorded for this invoice.');
      const n = await nextNumber(tx, `receipt-chengeta-${new Date().getUTCFullYear()}`);
      const pay = await tx.invoicePayment.create({ data: { receiptNumber: `RCT-C-${new Date().getUTCFullYear()}-${String(n).padStart(5, '0')}`, organisationId: inv.organisationId, invoiceId: id, amountMinor: amountMinor, currency: inv.currency, method: body.method, reference: body.reference, confirmation: 'manual_confirmation', confirmedById: a.userId, confirmedBy: a.name, reason: why } });
      const paid = inv.paidMinor + amountMinor;
      const full = paid + inv.creditedMinor >= inv.totalMinor;
      await tx.subscriptionInvoice.update({ where: { id }, data: { paidMinor: paid, status: full ? 'paid' : 'partially_paid', ...(full ? { paidAt: new Date() } : {}) } });
      await postLedgerCredit(tx, inv.organisationId, inv.number, `Payment ${body.reference} against ${inv.number}`, amountMinor, inv.currency, pay.id, a.name);
      let activated = false;
      const sub = await tx.subscription.findUnique({ where: { organisationId: inv.organisationId }, include: { plan: true } });
      if (full && sub && inv.kind === 'subscription' && inv.periodStart === null && (sub.status === 'trialing' || sub.status === 'expired')) {
        const start = new Date();
        const end = new Date(addPeriod(start.toISOString(), sub.billingPeriod as BillingPeriod));
        await tx.subscription.update({ where: { id: sub.id }, data: { status: 'active', trialEndsAt: null, ...(sub.plan.customAgreement ? {} : { priceLock: planLock(sub.plan, `Price agreed at activation (${inv.number}).`) }), currentPeriodStart: start, currentPeriodEnd: end, version: { increment: 1 } } });
        await subEvent(tx, inv.organisationId, `CHENGETA (${a.name})`, 'activated', `Payment of ${inv.number} confirmed. ${sub.plan.name} subscription active until ${end.toISOString().slice(0, 10)}.`);
        activated = true;
      } else await subEvent(tx, inv.organisationId, `CHENGETA (${a.name})`, 'payment_confirmed', `Payment ${body.reference} of ${inv.currency} ${(amountMinor / 100).toFixed(2)} confirmed against ${inv.number}.`);
      await tx.auditEvent.create({ data: { organisationId: inv.organisationId, entity: 'invoice', entityId: id, action: 'payment_confirmed', summary: `confirmed payment ${body.reference} against invoice ${inv.number}${activated ? '; the subscription is now active' : ''}.`, actorId: a.userId, actor: a.name, actorRole: 'CHENGETA Finance', ip: req.ip ?? null } });
      await platformAudit(tx, a, 'invoice_payment_confirmed', inv.organisationId, `Confirmed ${inv.currency} ${(amountMinor / 100).toFixed(2)} (${body.reference}) against ${inv.number}${activated ? '; subscription activated' : ''}. Reason: ${why}`);
      await syncSubscription(tx, inv.organisationId);
      return { invoice: invoiceDto(await tx.subscriptionInvoice.findUniqueOrThrow({ where: { id } })), receiptNumber: pay.receiptNumber, activated };
    });
    res.json({ data: out });
  });

  /** Rejects a reported reference that finance could not match; the invoice goes back to awaiting payment. */
  r.post('/invoices/:id/reject-report', async (req, res) => {
    const a = requirePlatform(req, 'platform:billing:manage');
    const id = parse(uuid, req.params.id);
    const why = requireReason(req.body?.reason);
    await serial(db, async (tx) => {
      const inv = await tx.subscriptionInvoice.findUnique({ where: { id } });
      if (!inv) throw notFound('Invoice');
      if (inv.status !== 'payment_reported') throw conflict('No reported payment is waiting on this invoice.');
      const overdue = inv.dueDate < new Date().toISOString().slice(0, 10);
      await tx.subscriptionInvoice.update({ where: { id }, data: { status: inv.paidMinor > 0 ? 'partially_paid' : overdue ? 'overdue' : 'issued' } });
      await tx.auditEvent.create({ data: { organisationId: inv.organisationId, entity: 'invoice', entityId: id, action: 'payment_not_matched', summary: `could not match the reported payment ${inv.paymentReference ?? ''} for invoice ${inv.number}: ${why}`, actorId: a.userId, actor: a.name, actorRole: 'CHENGETA Finance', ip: req.ip ?? null } });
      await platformAudit(tx, a, 'invoice_report_rejected', inv.organisationId, `Could not match reported payment on ${inv.number}: ${why}`);
    });
    res.status(204).end();
  });

  r.post('/invoices/:id/void', async (req, res) => {
    const a = requirePlatform(req, 'platform:billing:manage');
    const id = parse(uuid, req.params.id);
    const why = requireReason(req.body?.reason);
    await serial(db, async (tx) => {
      const inv = await tx.subscriptionInvoice.findUnique({ where: { id } });
      if (!inv) throw notFound('Invoice');
      if (inv.status === 'void') throw conflict('This invoice is already void.');
      if (inv.paidMinor > 0) throw conflict('An invoice with confirmed payments cannot be voided; issue a credit note instead.');
      await tx.subscriptionInvoice.update({ where: { id }, data: { status: 'void', voidReason: why } });
      await postLedgerCredit(tx, inv.organisationId, inv.number, `Void ${inv.number}: ${why}`, inv.totalMinor, inv.currency, inv.id, a.name, 'invoice_voided');
      await platformAudit(tx, a, 'invoice_voided', inv.organisationId, `Voided ${inv.number}: ${why}`);
      await syncSubscription(tx, inv.organisationId);
    });
    res.status(204).end();
  });

  // ------------------------------------------------------------------ support

  r.get('/staff', async (req, res) => {
    requirePlatform(req, 'platform:support:read');
    const staff = await db.user.findMany({ where: { platformAdmin: true, status: 'active' }, orderBy: { firstName: 'asc' } });
    res.json({ data: staff.map((u) => ({ id: u.id, name: `${u.firstName} ${u.lastName}`, email: u.email, role: u.platformRole })) });
  });

  r.get('/support/tickets', async (req, res) => {
    const a = requirePlatform(req, 'platform:support:read');
    const q = parse(z.object({ assigned: z.enum(['me', 'unassigned', 'all']).default('all'), status: z.string().max(30).optional() }), req.query);
    const where = { ...(q.assigned === 'me' ? { assigneeId: a.userId } : q.assigned === 'unassigned' ? { assigneeId: null } : {}), ...(q.status ? { status: q.status } : {}) };
    const ids = (await db.supportTicket.findMany({ where, select: { id: true }, take: 500 })).map((t) => t.id);
    res.json({ data: await loadTickets(db, { id: { in: ids } }, 'staff') });
  });

  r.get('/support/tickets/:id', async (req, res) => {
    requirePlatform(req, 'platform:support:read');
    const [t] = await loadTickets(db, { id: parse(uuid, req.params.id) }, 'staff');
    if (!t) throw notFound('Ticket');
    res.json({ data: t });
  });

  const ticketPatch = z
    .object({
      status: z.enum(['open', 'assigned', 'in_progress', 'waiting_for_customer', 'escalated', 'resolved', 'closed']).optional(),
      assigneeId: uuid.nullable().optional(),
      priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(),
      resolution: z.string().trim().max(2000).optional(),
      note: z.string().trim().max(2000).optional(),
    })
    .refine((b) => b.status !== undefined || b.assigneeId !== undefined || b.priority !== undefined, 'Nothing to change.');

  r.patch('/support/tickets/:id', async (req, res) => {
    const a = requirePlatform(req, 'platform:support:manage');
    const id = parse(uuid, req.params.id);
    const body = parse(ticketPatch, req.body);
    await serial(db, async (tx) => {
      const tk = await tx.supportTicket.findUnique({ where: { id } });
      if (!tk) throw notFound('Ticket');
      if (tk.status === 'closed') throw conflict('This ticket is closed.');
      const data: Prisma.SupportTicketUpdateInput = {};
      if (body.assigneeId !== undefined) {
        if (body.assigneeId) {
          const staff = await tx.user.findUnique({ where: { id: body.assigneeId } });
          if (!staff?.platformAdmin || staff.status !== 'active' || !platformRoleHas(staff.platformRole, 'platform:support:manage')) throw invalid('Assign the ticket to an active CHENGETA support officer or administrator.');
          data.assigneeId = staff.id;
          data.assignee = `${staff.firstName} ${staff.lastName}`;
          await ticketEvent(tx, id, a.name, `${tk.assigneeId ? 'Reassigned' : 'Assigned'} to ${staff.firstName} ${staff.lastName}.`);
          if (tk.status === 'open' && !body.status) data.status = 'assigned';
        } else {
          data.assigneeId = null;
          data.assignee = null;
          await ticketEvent(tx, id, a.name, 'Unassigned.', 'internal');
        }
      }
      if (body.priority && body.priority !== tk.priority) {
        data.priority = body.priority;
        await ticketEvent(tx, id, a.name, `Priority set to ${body.priority}.`);
      }
      if (body.status && body.status !== tk.status) {
        const from = tk.status as TicketStatus;
        if (!STAFF_TRANSITIONS[from].includes(body.status)) throw conflict(`A ticket cannot move from ${TICKET_STATUS_LABEL[from]} to ${TICKET_STATUS_LABEL[body.status]}.`);
        if (body.status === 'assigned' && !(data.assigneeId ?? tk.assigneeId)) throw invalid('Choose who the ticket is assigned to.');
        if (body.status === 'resolved') {
          if (!body.resolution || body.resolution.length < 10) throw invalid('Record the resolution (at least 10 characters) before resolving.', { resolution: ['Record the resolution.'] });
          data.resolution = body.resolution;
          data.resolvedAt = new Date();
        }
        if (body.status === 'escalated') {
          if (!body.note || body.note.length < 10) throw invalid('Say why the ticket is escalated (at least 10 characters).', { note: ['Say why.'] });
          data.escalatedAt = new Date();
          await tx.ticketMessage.create({ data: { ticketId: id, organisationId: tk.organisationId, authorId: a.userId, author: a.name, side: 'support', visibility: 'internal', text: `Escalated: ${body.note}` } });
        }
        if (body.status === 'closed') data.closedAt = new Date();
        data.status = body.status;
        await ticketEvent(tx, id, a.name, body.status === 'resolved' ? `Resolved: ${body.resolution}` : `Status changed to ${TICKET_STATUS_LABEL[body.status]}.`);
      }
      await tx.supportTicket.update({ where: { id }, data });
      await platformAudit(tx, a, 'support_ticket_updated', tk.organisationId, `Updated ${tk.number}: ${[body.status && `status ${body.status}`, body.assigneeId !== undefined && 'assignment', body.priority && `priority ${body.priority}`].filter(Boolean).join(', ')}.`);
    });
    res.json({ data: (await loadTickets(db, { id }, 'staff'))[0] });
  });

  /** A reply to the customer, or an internal note (internal: true) that the customer never sees. */
  r.post('/support/tickets/:id/comments', async (req, res) => {
    const a = requirePlatform(req, 'platform:support:manage');
    const id = parse(uuid, req.params.id);
    const body = parse(z.object({ text: z.string().trim().min(1, 'Write a reply.').max(5000), internal: z.boolean().default(false), awaitCustomer: z.boolean().default(false) }), req.body);
    await serial(db, async (tx) => {
      const tk = await tx.supportTicket.findUnique({ where: { id } });
      if (!tk) throw notFound('Ticket');
      if (tk.status === 'closed') throw conflict('This ticket is closed.');
      await tx.ticketMessage.create({ data: { ticketId: id, organisationId: tk.organisationId, authorId: a.userId, author: a.name, side: 'support', visibility: body.internal ? 'internal' : 'public', text: body.text } });
      if (!body.internal) {
        const data: Prisma.SupportTicketUpdateInput = { ...(tk.firstResponseAt ? {} : { firstResponseAt: new Date() }) };
        if (body.awaitCustomer && tk.status !== 'resolved') data.status = 'waiting_for_customer';
        else if (tk.status === 'open' || tk.status === 'assigned') data.status = 'in_progress';
        await tx.supportTicket.update({ where: { id }, data });
        if (data.status) await ticketEvent(tx, id, a.name, `Status changed to ${TICKET_STATUS_LABEL[data.status as TicketStatus]}.`);
      } else await tx.supportTicket.update({ where: { id }, data: { updatedAt: new Date() } });
    });
    res.json({ data: (await loadTickets(db, { id }, 'staff'))[0] });
  });

  // ------------------------------------------------------------------ support access

  r.get('/support-access', async (req, res) => {
    const a = requirePlatform(req, 'platform:support_access:request');
    const [requests, grants] = await Promise.all([
      db.supportAccessRequest.findMany({ where: { platformUserId: a.userId }, orderBy: { createdAt: 'desc' }, take: 100 }),
      db.supportAccessGrant.findMany({ where: { platformUserId: a.userId }, orderBy: { createdAt: 'desc' }, take: 100 }),
    ]);
    const orgs = await db.organisation.findMany({ where: { id: { in: [...new Set([...requests, ...grants].map((x) => x.organisationId))] } }, select: { id: true, name: true } });
    const names = new Map(orgs.map((o) => [o.id, o.name]));
    res.json({
      data: {
        requests: requests.map((q): SupportAccessRequest => ({ id: q.id, organisationId: q.organisationId, organisationName: names.get(q.organisationId) ?? '', requestedBy: q.requestedBy, requestedByEmail: q.requestedEmail, reason: q.reason, at: q.createdAt.toISOString(), status: q.status as SupportAccessRequest['status'], ...(q.decidedBy ? { decidedBy: q.decidedBy } : {}), ...(q.decidedAt ? { decidedAt: q.decidedAt.toISOString() } : {}) })),
        grants: grants.map((g): SupportGrant => ({ id: g.id, organisationId: g.organisationId, organisationName: names.get(g.organisationId) ?? '', platformUser: a.name, platformUserEmail: a.email, reason: g.reason, scope: g.scope as SupportGrant['scope'], grantedBy: '', createdAt: g.createdAt.toISOString(), expiresAt: g.expiresAt.toISOString(), revokedAt: g.revokedAt?.toISOString() ?? null })),
      },
    });
  });

  /** Asks a customer for access. Recorded in their audit trail; nothing is granted until their administrator decides. */
  r.post('/support-access/requests', async (req, res) => {
    const a = requirePlatform(req, 'platform:support_access:request');
    const body = parse(z.object({ organisationId: uuid, reason }), req.body);
    const why = requireReason(body.reason);
    const org = await db.organisation.findUnique({ where: { id: body.organisationId } });
    if (!org) throw notFound('Organisation');
    const settings = await loadSettings(db, org.id);
    if (!settings.allowSupportAccessRequests) throw forbidden('This organisation does not accept support access requests.');
    const pending = await db.supportAccessRequest.findFirst({ where: { organisationId: org.id, platformUserId: a.userId, status: 'pending' } });
    if (pending) throw conflict('You already have a pending request with this organisation.');
    const q = await db.$transaction(async (tx) => {
      const q = await tx.supportAccessRequest.create({ data: { organisationId: org.id, platformUserId: a.userId, requestedBy: a.name, requestedEmail: a.email, reason: why } });
      await tx.auditEvent.create({ data: { organisationId: org.id, entity: 'organisation', entityId: org.id, action: 'support_access_requested', summary: `requested support access: ${why}`, actorId: a.userId, actor: a.name, actorRole: 'CHENGETA Support', ip: req.ip ?? null } });
      await platformAudit(tx, a, 'support_access_requested', org.id, `Requested access to ${org.name}: ${why}`);
      return q;
    });
    const data: SupportAccessRequest = { id: q.id, organisationId: org.id, organisationName: org.name, requestedBy: q.requestedBy, requestedByEmail: q.requestedEmail, reason: q.reason, at: q.createdAt.toISOString(), status: 'pending' };
    res.status(201).json({ data });
  });

  // ------------------------------------------------------------------ audit and health

  r.get('/audit', async (req, res) => {
    requirePlatform(req, 'platform:audit:read');
    const q = parse(z.object({ organisationId: uuid.optional(), action: z.string().max(60).optional() }), req.query);
    const rows = await db.platformAuditEvent.findMany({ where: { ...(q.organisationId ? { organisationId: q.organisationId } : {}), ...(q.action ? { action: q.action } : {}) }, orderBy: { at: 'desc' }, take: 500 });
    res.json({ data: rows.map((e): PlatformAuditEntry => ({ id: e.id, at: e.at.toISOString(), actor: e.actor, action: e.action, organisationId: e.organisationId, summary: e.summary })) });
  });

  r.get('/health', async (req, res) => {
    requirePlatform(req, 'platform:health:read');
    res.json({ data: await healthChecks() });
  });

  // ------------------------------------------------------------------ CHENGETA staff accounts

  r.get('/users', async (req, res) => {
    requirePlatform(req, 'platform:users:manage');
    const users = await db.user.findMany({ where: { platformAdmin: true }, orderBy: { createdAt: 'asc' } });
    res.json({ data: users.map((u) => ({ id: u.id, name: `${u.firstName} ${u.lastName}`, email: u.email, role: u.platformRole, roleLabel: isPlatformStaffRole(u.platformRole) ? PLATFORM_ROLE_LABEL[u.platformRole] : 'No role', status: u.status, lastSignInAt: u.lastSignInAt?.toISOString() ?? null, createdAt: u.createdAt.toISOString() })) });
  });

  /** Creates a CHENGETA staff account. The person sets their password through the returned one-time link. */
  r.post('/users', async (req, res) => {
    const a = requirePlatform(req, 'platform:users:manage');
    requireRecentAuth(req, env);
    const body = parse(z.object({ email: z.email().transform((e) => e.trim().toLowerCase()), firstName: z.string().trim().min(1).max(60), lastName: z.string().trim().min(1).max(60), role: z.enum(PLATFORM_ROLES), reason }), req.body);
    const why = requireReason(body.reason);
    if (await db.user.findUnique({ where: { email: body.email } })) throw conflict('An account with this email already exists. Customer accounts cannot be turned into staff accounts.');
    const token = newToken();
    const out = await serial(db, async (tx) => {
      const u = await tx.user.create({ data: { email: body.email, firstName: body.firstName, lastName: body.lastName, jobTitle: PLATFORM_ROLE_LABEL[body.role], passwordHash: 'invited$no-password', status: 'invited', platformAdmin: true, platformRole: body.role } });
      await tx.emailToken.create({ data: { userId: u.id, purpose: 'set_password', tokenHash: sha256(token), expiresAt: new Date(Date.now() + 3 * DAY) } });
      await queueEmail(tx, env, { to: u.email, template: 'invitation', subject: 'Your CHENGETA staff account', link: '' });
      await platformAudit(tx, a, 'platform_user_created', null, `Created staff account ${u.email} as ${PLATFORM_ROLE_LABEL[body.role]}: ${why}`);
      await securityEvent(tx, req, { type: 'staff_account_created', severity: body.role === 'super_admin' ? 'critical' : 'high', summary: `${a.email} created staff account ${u.email} as ${PLATFORM_ROLE_LABEL[body.role]}. Reason: ${why}`, userId: u.id, email: u.email, actorId: a.userId });
      return { id: u.id, email: u.email, role: body.role, setPasswordUrl: `${env.WEB_ORIGIN}/reset-password?token=${token}`, emailSent: false as const };
    });
    res.status(201).json({ data: out });
  });

  r.patch('/users/:id', async (req, res) => {
    const a = requirePlatform(req, 'platform:users:manage');
    requireRecentAuth(req, env);
    const id = parse(uuid, req.params.id);
    const body = parse(z.object({ role: z.enum(PLATFORM_ROLES).optional(), status: z.enum(['active', 'deactivated']).optional(), reason }).refine((b) => b.role || b.status, 'Nothing to change.'), req.body);
    const why = requireReason(body.reason);
    if (id === a.userId) throw forbidden('You cannot change your own staff account. Ask another super administrator.');
    await serial(db, async (tx) => {
      const u = await tx.user.findUnique({ where: { id } });
      if (!u?.platformAdmin) throw notFound('Staff account');
      if (body.status === 'active' && u.status === 'invited') throw conflict('This person has not set their password yet.');
      const losesSuper = u.platformRole === 'super_admin' && u.status === 'active' && ((body.role && body.role !== 'super_admin') || body.status === 'deactivated');
      if (losesSuper && (await tx.user.count({ where: { platformAdmin: true, platformRole: 'super_admin', status: 'active' } })) <= 1) throw conflict('At least one active super administrator must remain.');
      await tx.user.update({ where: { id }, data: { ...(body.role ? { platformRole: body.role } : {}), ...(body.status ? { status: body.status } : {}) } });
      if (body.status === 'deactivated') await tx.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
      // A role change ends the person's sessions, so the new permissions apply from their next sign-in.
      if (body.role && body.role !== u.platformRole) {
        await tx.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
        await tx.platformElevation.updateMany({ where: { userId: id, status: { in: ['pending', 'approved'] }, revokedAt: null }, data: { status: 'revoked', revokedAt: new Date() } });
        await securityEvent(tx, req, { type: 'role_changed', severity: body.role === 'super_admin' || u.platformRole === 'super_admin' ? 'critical' : 'high', summary: `${a.email} changed ${u.email} from ${isPlatformStaffRole(u.platformRole) ? PLATFORM_ROLE_LABEL[u.platformRole] : 'no role'} to ${PLATFORM_ROLE_LABEL[body.role]}. Reason: ${why}`, userId: id, email: u.email, actorId: a.userId });
      }
      if (body.status && body.status !== u.status) {
        await securityEvent(tx, req, { type: 'account_status_changed', severity: 'high', summary: `${a.email} set staff account ${u.email} to ${body.status}. Reason: ${why}`, userId: id, email: u.email, actorId: a.userId });
      }
      await platformAudit(tx, a, 'platform_user_changed', null, `Changed staff account ${u.email}: ${[body.role && `role ${PLATFORM_ROLE_LABEL[body.role]}`, body.status && `status ${body.status}`].filter(Boolean).join(', ')}. Reason: ${why}`);
    });
    res.status(204).end();
  });

  r.use((_req, _res, next) => next(new HttpError(404, 'not_found', 'This endpoint does not exist.')));
  return r;
}
