import type { Request } from 'express';
import type { Db } from './db.ts';
import { actorRoleLabel, tenantOf } from './context.ts';

type Tx = Pick<Db, 'auditEvent'>;

export interface AuditInput {
  entity: string;
  entityId: string;
  action: string;
  /** Starts with a verb; the web app shows "<actor> <summary>". */
  summary: string;
  vehicleId?: string | null;
  driverId?: string | null;
  changes?: { field: string; from: string; to: string }[];
}

/**
 * Appends to the audit trail. The table is append-only at the database level,
 * so this is the only way entries are ever written, and they are never changed.
 */
export async function writeAudit(db: Tx, req: Request, e: AuditInput, orgOverride?: string): Promise<void> {
  const t = tenantOf(req);
  await db.auditEvent.create({
    data: {
      organisationId: orgOverride ?? t.orgId,
      entity: e.entity,
      entityId: e.entityId,
      action: e.action,
      summary: e.summary,
      vehicleId: e.vehicleId ?? null,
      driverId: e.driverId ?? null,
      changes: e.changes ?? undefined,
      actorId: t.auth.userId,
      actor: t.auth.name,
      actorRole: actorRoleLabel(t),
      ip: req.ip ?? null,
      requestId: req.requestId ?? null,
    },
  });
}
