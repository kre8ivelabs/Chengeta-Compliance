import type { Db } from './db.ts';
import { assertCapacity, assertWritable as writable, loadSubscription } from './commercial.ts';

/**
 * Plan entitlements, enforced by the API. Limits come from the Plan row (and
 * any custom terms) that CHENGETA staff configure. See src/commercial.ts.
 */
export async function activeSubscription(db: Db, orgId: string) {
  return loadSubscription(db, orgId);
}

export async function assertWritable(db: Db, orgId: string): Promise<void> {
  await writable(db, orgId);
}

export async function assertVehicleCapacity(db: Db, orgId: string, adding = 1): Promise<void> {
  await assertCapacity(db, orgId, { vehicles: adding });
}

export async function assertUserCapacity(db: Db, orgId: string, adding = 1): Promise<void> {
  await assertCapacity(db, orgId, { users: adding });
}
