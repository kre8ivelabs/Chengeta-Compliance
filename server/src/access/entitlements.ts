import type { Request } from 'express';
import type { Db } from '../db.ts';
import { HttpError } from '../errors.ts';
import { balanceOf, loadSubscription } from '../commercial.ts';
import { featureRefusal, lifecyclePolicyOf, moduleRefusal, resolveEntitlements, type Entitlements, type FeatureId, type LifecyclePolicy } from '../../../src/domain/access.ts';
import { MODULE_IDS, type ModuleId } from '../../../src/domain/modules.ts';
import type { SubscriptionStatus } from '../../../src/types/commercial.ts';

/**
 * The entitlement service: the one place that answers "may this organisation
 * use this module now?". Every route, background job and (later) the
 * Enterprise API asks it; none re-implements the rules. The pure rules live in
 * src/domain/access.ts so the web app and the demonstration services agree.
 */
export interface OrganisationEntitlements extends Entitlements {
  organisationId: string;
  plan: { code: string; name: string } | null;
  policy: LifecyclePolicy;
}

type Reader = Pick<Db, 'subscription' | 'subscriptionInvoice' | 'organisationModuleEntitlement' | 'organisation' | 'commercialSettings'>;

const DAY = 86_400_000;

/**
 * Status as of now, even before the lifecycle job records it: a trial whose end
 * has passed counts as expired, and an active or past-due subscription with an
 * unpaid invoice due before the grace period (CommercialSettings.pastDueGraceDays)
 * counts as suspended, exactly as syncSubscription will record it.
 */
function statusNow(sub: { status: string; trialEndsAt: Date | null } | null, now: Date, beyondGrace: boolean): SubscriptionStatus | null {
  if (!sub) return null;
  if (sub.status === 'trialing' && sub.trialEndsAt && sub.trialEndsAt <= now) return 'expired';
  if ((sub.status === 'active' || sub.status === 'past_due') && beyondGrace) return 'suspended';
  return sub.status as SubscriptionStatus;
}

/** Whether an unpaid invoice was due before the grace period. Same rule as syncSubscription. */
async function unpaidBeyondGrace(db: Reader, organisationId: string, graceDays: number, now: Date): Promise<boolean> {
  const graceLimit = new Date(now.getTime() - graceDays * DAY).toISOString().slice(0, 10);
  const invoices = await db.subscriptionInvoice.findMany({
    where: { organisationId, status: { in: ['overdue', 'payment_reported', 'partially_paid', 'issued'] }, dueDate: { lt: graceLimit } },
    select: { totalMinor: true, paidMinor: true, creditedMinor: true },
  });
  return invoices.some((i) => balanceOf(i) > 0);
}

export async function getOrganisationEntitlements(db: Reader, organisationId: string, now = new Date()): Promise<OrganisationEntitlements> {
  const [sub, rows, org, settings] = await Promise.all([
    loadSubscription(db as Db, organisationId),
    db.organisationModuleEntitlement.findMany({ where: { organisationId, revokedAt: null } }),
    db.organisation.findUnique({ where: { id: organisationId }, select: { accountStatus: true } }),
    db.commercialSettings.findUnique({ where: { id: 'default' }, select: { accessPolicy: true, pastDueGraceDays: true } }),
  ]);
  const policy = lifecyclePolicyOf(settings?.accessPolicy);
  const beyondGrace = !!sub && (sub.status === 'active' || sub.status === 'past_due') && (await unpaidBeyondGrace(db, organisationId, settings?.pastDueGraceDays ?? 14, now));
  const resolved = resolveEntitlements({
    // An organisation without a subscription record predates subscriptions: it keeps every module, as before.
    planModules: sub ? sub.plan.features : MODULE_IDS,
    planFeatures: sub ? sub.plan.planFeatures : 'all',
    adjustments: rows.map((r) => ({ moduleId: r.moduleId, source: r.source as 'addon' | 'override', effect: r.effect as 'grant' | 'revoke', expiresAt: r.expiresAt, revokedAt: r.revokedAt })),
    status: statusNow(sub, now, beyondGrace),
    accountSuspended: org?.accountStatus === 'suspended',
    policy,
    now,
  });
  if (!sub) return { ...resolved, organisationId, plan: null, policy };
  return { ...resolved, organisationId, plan: { code: sub.plan.code, name: sub.plan.name }, policy };
}

/** Per-request memo, so one request reads the entitlements once. */
const memo = new WeakMap<Request, Promise<OrganisationEntitlements>>();
export function entitlementsFor(db: Db, req: Request, organisationId: string): Promise<OrganisationEntitlements> {
  let p = memo.get(req);
  if (!p) memo.set(req, (p = getOrganisationEntitlements(db, organisationId)));
  return p;
}

export async function hasModuleAccess(db: Reader, organisationId: string, module: ModuleId, operation: 'read' | 'write' | 'export' = 'read'): Promise<boolean> {
  return !moduleRefusal(await getOrganisationEntitlements(db, organisationId), module, operation);
}

export async function hasFeatureAccess(db: Reader, organisationId: string, feature: FeatureId, operation: 'read' | 'write' | 'export' = 'read'): Promise<boolean> {
  const e = await getOrganisationEntitlements(db, organisationId);
  return !featureRefusal(e, feature, operation, e.plan?.name);
}

export async function getAvailableModules(db: Reader, organisationId: string): Promise<ModuleId[]> {
  return (await getOrganisationEntitlements(db, organisationId)).available;
}

export async function getOrganisationPlan(db: Reader, organisationId: string) {
  return (await getOrganisationEntitlements(db, organisationId)).plan;
}

export async function getEntitlementRestrictions(db: Reader, organisationId: string): Promise<string[]> {
  return (await getOrganisationEntitlements(db, organisationId)).restrictions;
}

/** Throws 403 not_in_plan or 402 subscription_restricted / subscription_inactive when the operation is not allowed. */
/** Throws 403 not_in_plan when the plan does not include the feature (after the module checks). */
export function validateFeatureAccess(e: OrganisationEntitlements, feature: FeatureId, operation: 'read' | 'write' | 'export'): void {
  const refusal = featureRefusal(e, feature, operation, e.plan?.name);
  if (refusal) throw new HttpError(refusal.status, refusal.code, refusal.message);
}

export function validateSubscriptionAccess(e: OrganisationEntitlements, module: ModuleId, operation: 'read' | 'write' | 'export'): void {
  const refusal = moduleRefusal(e, module, operation, e.plan?.name);
  if (refusal) throw new HttpError(refusal.status, refusal.code, refusal.message);
}
