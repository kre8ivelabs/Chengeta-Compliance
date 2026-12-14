import type { Db } from './db.ts';
import type { AuditEvent as AuditRow } from '../generated/client.ts';
import type { AuditEvent } from '../../src/types/records.ts';

/** Audit rows as the web app reads them, with vehicle and driver labels resolved inside the same organisation. */
export async function auditDtos(db: Db, orgId: string, rows: AuditRow[]): Promise<AuditEvent[]> {
  const vIds = [...new Set(rows.map((r) => r.vehicleId).filter((x): x is string => !!x))];
  const dIds = [...new Set(rows.map((r) => r.driverId).filter((x): x is string => !!x))];
  const [vs, ds] = await Promise.all([
    vIds.length ? db.vehicle.findMany({ where: { organisationId: orgId, id: { in: vIds } }, select: { id: true, fleetNumber: true, registration: true } }) : [],
    dIds.length ? db.driver.findMany({ where: { organisationId: orgId, id: { in: dIds } }, select: { id: true, firstName: true, lastName: true } }) : [],
  ]);
  const vl = new Map(vs.map((v) => [v.id, `${v.fleetNumber} (${v.registration})`]));
  const dl = new Map(ds.map((d) => [d.id, `${d.firstName} ${d.lastName}`]));
  return rows.map((r) => ({
    id: r.id,
    organisationId: r.organisationId,
    entity: r.entity as AuditEvent['entity'],
    entityId: r.entityId,
    vehicleId: r.vehicleId,
    driverId: r.driverId,
    action: r.action as AuditEvent['action'],
    summary: r.summary,
    actor: r.actor,
    actorRole: r.actorRole,
    at: r.at.toISOString(),
    changes: (r.changes ?? undefined) as AuditEvent['changes'],
    vehicleLabel: r.vehicleId ? vl.get(r.vehicleId) : undefined,
    driverLabel: r.driverId ? dl.get(r.driverId) : undefined,
  }));
}
