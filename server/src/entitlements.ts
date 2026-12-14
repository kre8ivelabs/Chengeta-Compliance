import type { Db } from './db.ts';
import { HttpError } from './errors.ts';

/**
 * Plan entitlements, enforced by the API. Limits come from the Plan row that
 * CHENGETA staff configure; nothing here is hard-coded per customer.
 */
export async function activeSubscription(db: Db, orgId: string) {
  return db.subscription.findUnique({ where: { organisationId: orgId }, include: { plan: true } });
}

/** Writes are allowed while trialing or active. An ended trial or cancelled plan makes the account read-only. */
export async function assertWritable(db: Db, orgId: string): Promise<void> {
  const sub = await activeSubscription(db, orgId);
  if (!sub) return;
  const trialOver = sub.status === 'trialing' && sub.trialEndsAt && sub.trialEndsAt < new Date();
  if (trialOver || sub.status === 'cancelled' || sub.status === 'suspended') {
    throw new HttpError(402, 'subscription_inactive', 'Your subscription is not active, so records are read-only. An administrator can renew it under Billing.');
  }
}

export async function assertVehicleCapacity(db: Db, orgId: string, adding = 1): Promise<void> {
  await assertWritable(db, orgId);
  const sub = await activeSubscription(db, orgId);
  const max = sub?.plan.maxVehicles;
  if (max == null) return;
  const count = await db.vehicle.count({ where: { organisationId: orgId } });
  if (count + adding > max) {
    throw new HttpError(402, 'plan_limit', `Your ${sub!.plan.name} plan covers up to ${max} vehicles. An administrator can upgrade under Billing.`);
  }
}

export async function assertUserCapacity(db: Db, orgId: string): Promise<void> {
  await assertWritable(db, orgId);
  const sub = await activeSubscription(db, orgId);
  const max = sub?.plan.maxUsers;
  if (max == null) return;
  const count = await db.membership.count({ where: { organisationId: orgId, status: 'active' } });
  if (count + 1 > max) throw new HttpError(402, 'plan_limit', `Your ${sub!.plan.name} plan covers up to ${max} users.`);
}
