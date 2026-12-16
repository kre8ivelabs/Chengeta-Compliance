import type { Request } from 'express';
import type { Db } from './db.ts';
import type { Env } from './env.ts';
import type { FineNotice as NoticeRow, Prisma, VehicleAssignment as AssignmentRow } from '../generated/client.ts';
import { tenantOf } from './context.ts';
import { writeAudit } from './audit.ts';
import { conflict, HttpError } from './errors.ts';
import { notifyFine } from './fineNotify.ts';
import {
  ATTRIBUTION_STATUS_LABEL,
  attributeFine,
  conflictingAssignment,
  isManualAttribution,
  localDateTime,
  offenceInstant,
  type AssignmentLike,
  type AttributionMethod,
  type AttributionResult,
  type AttributionStatus,
} from '../../src/domain/fineAttribution.ts';

type Tx = Prisma.TransactionClient;

export const assignmentLike = (a: AssignmentRow): AssignmentLike => ({
  id: a.id,
  vehicleId: a.vehicleId,
  driverId: a.driverId,
  startsAt: a.startsAt.toISOString(),
  endsAt: a.endsAt?.toISOString() ?? null,
  status: a.status as AssignmentLike['status'],
  exclusive: a.exclusive,
  evidence: a.evidence as AssignmentLike['evidence'],
});

const entry = (req: Request, action: string, note?: string) => ({ at: new Date().toISOString(), actor: tenantOf(req).auth.name, action, ...(note ? { note } : {}) });

/** Serialises assignment changes for one vehicle, so two requests cannot both pass the overlap check. */
async function lockVehicle(tx: Tx, orgId: string, vehicleId: string) {
  await tx.$queryRaw`SELECT id FROM "Vehicle" WHERE id = ${vehicleId} AND "organisationId" = ${orgId} FOR UPDATE`;
}

/** Vehicle.driverId is a cache of the open exclusive assignment. */
async function syncCurrentDriver(tx: Tx, orgId: string, vehicleId: string) {
  const open = await tx.vehicleAssignment.findFirst({ where: { organisationId: orgId, vehicleId, status: 'active', exclusive: true }, orderBy: { startsAt: 'desc' } });
  await tx.vehicle.updateMany({ where: { id: vehicleId, organisationId: orgId }, data: { driverId: open?.driverId ?? null } });
}

/** Maps the exclusion constraint to a readable 409 for writes that race past the check. */
async function guarded<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (/VehicleAssignment_no_overlap|exclusion constraint/i.test(String((e as Error)?.message))) throw conflict('This period overlaps another assignment of the vehicle.');
    throw e;
  }
}

function overlapMessage(a: AssignmentRow) {
  return `This period overlaps the assignment of ${a.driverName} from ${localDateTime(a.startsAt.toISOString())}${a.endsAt ? ` to ${localDateTime(a.endsAt.toISOString())}` : ' (still open)'}. End or correct that assignment first.`;
}

export interface NewAssignment {
  vehicle: { id: string; fleetNumber: string; registration: string; type: string };
  driver: { id: string; firstName: string; lastName: string; status: string };
  startsAt: Date;
  endsAt: Date | null;
  exclusive: boolean;
  reason: string;
  evidence?: 'recorded' | 'inferred';
}

/** Records an assignment, current or historical. Refuses overlaps; never rewrites other rows. */
export async function recordAssignment(tx: Tx, req: Request, n: NewAssignment): Promise<AssignmentRow> {
  const t = tenantOf(req);
  if (n.vehicle.type === 'Trailer') throw new HttpError(422, 'invalid_assignment', 'Trailers are not assigned to drivers.');
  if (n.startsAt.getTime() > Date.now() + 60_000) throw new HttpError(422, 'validation_failed', 'An assignment cannot start in the future.', { startsAt: ['Must not be in the future.'] });
  if (n.endsAt && n.endsAt <= n.startsAt) throw new HttpError(422, 'validation_failed', 'The end must be after the start.', { endsAt: ['Must be after the start.'] });
  if (n.endsAt && n.endsAt.getTime() > Date.now() + 60_000) throw new HttpError(422, 'validation_failed', 'An assignment cannot end in the future. Leave the end empty for a current assignment.', { endsAt: ['Must not be in the future.'] });
  if (!n.endsAt && n.driver.status !== 'active') throw new HttpError(422, 'invalid_assignment', 'Only active drivers can be given a current assignment.');
  await lockVehicle(tx, t.orgId, n.vehicle.id);
  const existing = await tx.vehicleAssignment.findMany({ where: { organisationId: t.orgId, vehicleId: n.vehicle.id, status: { not: 'void' } } });
  const clash = conflictingAssignment(
    { id: '', vehicleId: n.vehicle.id, startsAt: n.startsAt.toISOString(), endsAt: n.endsAt?.toISOString() ?? null, exclusive: n.exclusive },
    existing.map(assignmentLike),
  );
  if (clash) throw conflict(overlapMessage(existing.find((x) => x.id === clash.id)!));
  const row = await guarded(() =>
    tx.vehicleAssignment.create({
      data: {
        organisationId: t.orgId,
        vehicleId: n.vehicle.id,
        driverId: n.driver.id,
        startsAt: n.startsAt,
        endsAt: n.endsAt,
        status: n.endsAt ? 'ended' : 'active',
        exclusive: n.exclusive,
        evidence: n.evidence ?? 'recorded',
        vehicleLabel: `${n.vehicle.fleetNumber} · ${n.vehicle.registration}`,
        driverName: `${n.driver.firstName} ${n.driver.lastName}`,
        reason: n.reason,
        assignedBy: t.auth.name,
        assignedById: t.auth.userId,
        endedBy: n.endsAt ? t.auth.name : null,
        endedById: n.endsAt ? t.auth.userId : null,
        history: [entry(req, n.endsAt ? 'recorded_historical' : 'started', n.reason || undefined)],
      },
    }),
  );
  await syncCurrentDriver(tx, t.orgId, n.vehicle.id);
  const period = `${localDateTime(row.startsAt.toISOString())}${row.endsAt ? ` to ${localDateTime(row.endsAt.toISOString())}` : ''}`;
  await writeAudit(tx, req, { entity: 'vehicle', entityId: n.vehicle.id, vehicleId: n.vehicle.id, driverId: n.driver.id, action: 'assigned', summary: `${row.endsAt ? 'recorded a past driver assignment' : 'assigned a driver'} (${period}) to` });
  return row;
}

/** Ends an open assignment at the given time. */
export async function endAssignment(tx: Tx, req: Request, a: AssignmentRow, at: Date, reason: string): Promise<AssignmentRow> {
  const t = tenantOf(req);
  if (a.status !== 'active') throw conflict('This assignment has already ended.');
  if (at <= a.startsAt) throw new HttpError(422, 'validation_failed', 'The end must be after the start of the assignment.', { endsAt: ['Must be after the start.'] });
  if (at.getTime() > Date.now() + 60_000) throw new HttpError(422, 'validation_failed', 'An assignment cannot end in the future.', { endsAt: ['Must not be in the future.'] });
  await lockVehicle(tx, t.orgId, a.vehicleId);
  const history = [...((a.history as unknown[]) ?? []), entry(req, 'ended', reason || undefined)];
  const row = await tx.vehicleAssignment.update({ where: { id: a.id }, data: { status: 'ended', endsAt: at, endedBy: t.auth.name, endedById: t.auth.userId, endReason: reason || null, history: history as Prisma.InputJsonValue } });
  await syncCurrentDriver(tx, t.orgId, a.vehicleId);
  await writeAudit(tx, req, { entity: 'vehicle', entityId: a.vehicleId, vehicleId: a.vehicleId, driverId: a.driverId, action: 'unassigned', summary: `ended the driver assignment (from ${localDateTime(a.startsAt.toISOString())} to ${localDateTime(at.toISOString())}) of` });
  return row;
}

/** Marks an assignment as entered in error. It stays in the history and no longer counts for matching. */
export async function voidAssignment(tx: Tx, req: Request, a: AssignmentRow, reason: string): Promise<AssignmentRow> {
  const t = tenantOf(req);
  if (a.status === 'void') throw conflict('This assignment is already void.');
  await lockVehicle(tx, t.orgId, a.vehicleId);
  const history = [...((a.history as unknown[]) ?? []), entry(req, 'voided', reason)];
  const row = await tx.vehicleAssignment.update({ where: { id: a.id }, data: { status: 'void', history: history as Prisma.InputJsonValue } });
  await syncCurrentDriver(tx, t.orgId, a.vehicleId);
  await writeAudit(tx, req, { entity: 'vehicle', entityId: a.vehicleId, vehicleId: a.vehicleId, driverId: a.driverId, action: 'status_changed', summary: `voided a driver assignment (entered in error: ${reason}) on` });
  return row;
}

/** Confirms the dates of an assignment whose start was inferred when history began. */
export async function confirmAssignmentStart(tx: Tx, req: Request, a: AssignmentRow, startsAt: Date, reason: string): Promise<AssignmentRow> {
  const t = tenantOf(req);
  if (a.evidence !== 'inferred') throw conflict('Only a carried-over assignment can have its start confirmed. Void it and record a new one instead.');
  if (a.status === 'void') throw conflict('This assignment is void.');
  if (startsAt.getTime() > Date.now() + 60_000) throw new HttpError(422, 'validation_failed', 'An assignment cannot start in the future.', { startsAt: ['Must not be in the future.'] });
  if (a.endsAt && startsAt >= a.endsAt) throw new HttpError(422, 'validation_failed', 'The start must be before the end.', { startsAt: ['Must be before the end.'] });
  await lockVehicle(tx, t.orgId, a.vehicleId);
  const others = await tx.vehicleAssignment.findMany({ where: { organisationId: t.orgId, vehicleId: a.vehicleId, status: { not: 'void' }, id: { not: a.id } } });
  const clash = conflictingAssignment({ id: a.id, vehicleId: a.vehicleId, startsAt: startsAt.toISOString(), endsAt: a.endsAt?.toISOString() ?? null, exclusive: a.exclusive }, others.map(assignmentLike));
  if (clash) throw conflict(overlapMessage(others.find((x) => x.id === clash.id)!));
  const history = [...((a.history as unknown[]) ?? []), entry(req, 'start_confirmed', `Start confirmed as ${localDateTime(startsAt.toISOString())} (was ${localDateTime(a.startsAt.toISOString())}, assumed). ${reason}`)];
  const row = await guarded(() => tx.vehicleAssignment.update({ where: { id: a.id }, data: { startsAt, evidence: 'recorded', history: history as Prisma.InputJsonValue } }));
  await writeAudit(tx, req, {
    entity: 'vehicle',
    entityId: a.vehicleId,
    vehicleId: a.vehicleId,
    driverId: a.driverId,
    action: 'updated',
    summary: 'confirmed the start date of a carried-over driver assignment on',
    changes: [{ field: 'assignment start', from: a.startsAt.toISOString(), to: startsAt.toISOString() }],
  });
  return row;
}

/** Replaces the current driver of a vehicle: ends the open exclusive assignment now and starts a new one. */
export async function changeCurrentDriver(tx: Tx, req: Request, vehicle: NewAssignment['vehicle'], driver: NewAssignment['driver'] | null, reason = ''): Promise<void> {
  const t = tenantOf(req);
  await lockVehicle(tx, t.orgId, vehicle.id);
  const open = await tx.vehicleAssignment.findFirst({ where: { organisationId: t.orgId, vehicleId: vehicle.id, status: 'active', exclusive: true } });
  if (open && driver && open.driverId === driver.id) return;
  const now = new Date();
  if (open) await endAssignment(tx, req, open, now > open.startsAt ? now : new Date(open.startsAt.getTime() + 1000), reason || (driver ? 'Driver changed.' : 'Driver unassigned.'));
  if (driver) await recordAssignment(tx, req, { vehicle, driver, startsAt: open && now <= open.startsAt ? new Date(open.startsAt.getTime() + 1000) : now, endsAt: null, exclusive: true, reason });
  else await syncCurrentDriver(tx, t.orgId, vehicle.id);
}

// ---------------------------------------------------------------- attribution

export interface AttributionActor {
  name: string;
  userId: string | null;
}

export async function vehicleAssignments(db: Db | Tx, orgId: string, vehicleIds: string[]): Promise<AssignmentLike[]> {
  if (!vehicleIds.length) return [];
  const rows = await db.vehicleAssignment.findMany({ where: { organisationId: orgId, vehicleId: { in: vehicleIds }, status: { not: 'void' } } });
  return rows.map(assignmentLike);
}

async function vehicleLabel(db: Db | Tx, orgId: string, vehicleId: string | null) {
  if (!vehicleId) return null;
  const v = await db.vehicle.findFirst({ where: { id: vehicleId, organisationId: orgId }, select: { fleetNumber: true, registration: true } });
  return v ? `${v.fleetNumber} · ${v.registration}` : null;
}

export async function evaluateNotice(db: Db | Tx, n: Pick<NoticeRow, 'organisationId' | 'vehicleId' | 'offenceDate' | 'offenceTime' | 'verification'>): Promise<AttributionResult> {
  return attributeFine({
    vehicleId: n.vehicleId,
    vehicleLabel: await vehicleLabel(db, n.organisationId, n.vehicleId),
    offenceDate: n.offenceDate,
    offenceTime: n.offenceTime,
    noticeVerified: n.verification === 'verified',
    assignments: await vehicleAssignments(db, n.organisationId, n.vehicleId ? [n.vehicleId] : []),
  });
}

async function driverName(db: Db | Tx, orgId: string, id: string | null) {
  if (!id) return null;
  const d = await db.driver.findFirst({ where: { id, organisationId: orgId }, select: { firstName: true, lastName: true } });
  return d ? `${d.firstName} ${d.lastName}` : null;
}

export type AttributionEventKind = 'automatic' | 'confirmed' | 'corrected' | 'assigned' | 'unassigned' | 'reset' | 'request_submitted' | 'request_accepted' | 'request_rejected' | 'request_withdrawn';

export interface AttributionChange {
  status: AttributionStatus;
  method: AttributionMethod;
  confidence: AttributionResult['confidence'];
  driverId: string | null;
  suggestedDriverId: string | null;
  assignmentId: string | null;
  candidates: AttributionResult['candidates'];
  reason: string;
}

/**
 * Writes an attribution to a notice and appends it to the attribution log.
 * Nothing is written when nothing changed. The original notice, earlier log
 * entries and the audit trail are never altered.
 */
export async function applyAttribution(
  tx: Tx,
  env: Env | null,
  req: Request | null,
  actor: AttributionActor,
  n: NoticeRow,
  next: AttributionChange,
  kind: AttributionEventKind,
  opts: { note?: string; evidence?: Record<string, unknown>; notify?: boolean } = {},
): Promise<NoticeRow> {
  const same =
    n.attributionStatus === next.status &&
    n.attributionMethod === next.method &&
    n.driverId === next.driverId &&
    n.suggestedDriverId === next.suggestedDriverId &&
    n.attributionAssignmentId === next.assignmentId &&
    n.attributionReason === next.reason;
  if (same && kind === 'automatic') return n;
  const manual = isManualAttribution(next.method);
  const updated = await tx.fineNotice.update({
    where: { id: n.id },
    data: {
      attributionStatus: next.status,
      attributionMethod: next.method,
      attributionConfidence: next.confidence,
      attributionReason: next.reason,
      attributionAssignmentId: next.assignmentId,
      suggestedDriverId: next.suggestedDriverId,
      attributionCandidates: next.candidates as unknown as Prisma.InputJsonValue,
      driverId: next.driverId,
      driverVerifiedBy: manual && next.driverId ? actor.name : null,
      attributedAt: new Date(),
      attributedBy: actor.name,
    },
  });
  const [fromName, toName] = await Promise.all([driverName(tx, n.organisationId, n.driverId), driverName(tx, n.organisationId, next.driverId)]);
  await tx.fineAttributionEvent.create({
    data: {
      organisationId: n.organisationId,
      noticeId: n.id,
      kind,
      fromStatus: n.attributionStatus,
      toStatus: next.status,
      fromDriverId: n.driverId,
      fromDriverName: fromName,
      toDriverId: next.driverId,
      toDriverName: toName,
      method: next.method,
      assignmentId: next.assignmentId,
      reason: opts.note ? `${opts.note}${next.reason && next.reason !== opts.note ? ` — ${next.reason}` : ''}` : next.reason,
      evidence: { candidates: next.candidates, suggestedDriverId: next.suggestedDriverId, confidence: next.confidence, ...(opts.evidence ?? {}) } as unknown as Prisma.InputJsonValue,
      actor: actor.name,
      actorId: actor.userId,
    },
  });
  if (req && (n.driverId !== next.driverId || n.attributionStatus !== next.status)) {
    const what =
      next.driverId && n.driverId && n.driverId !== next.driverId
        ? `changed the driver of traffic notice ${n.noticeReference} from ${fromName} to ${toName}`
        : next.driverId && n.driverId !== next.driverId
          ? `linked traffic notice ${n.noticeReference} to driver ${toName}`
          : !next.driverId && n.driverId
            ? `removed driver ${fromName} from traffic notice ${n.noticeReference}`
            : `set the driver attribution of traffic notice ${n.noticeReference} to ${ATTRIBUTION_STATUS_LABEL[next.status].toLowerCase()}`;
    await writeAudit(tx, req, {
      entity: 'fine',
      entityId: n.id,
      vehicleId: n.vehicleId,
      driverId: next.driverId ?? n.driverId,
      action: kind === 'corrected' ? 'updated' : 'status_changed',
      summary: `${what} (${kind === 'automatic' ? 'assignment history' : 'reviewer decision'}).`,
      changes: [
        { field: 'driver', from: fromName ?? 'none', to: toName ?? 'none' },
        { field: 'attribution', from: n.attributionStatus, to: next.status },
      ],
    });
  }
  if (env && opts.notify !== false) {
    if (next.driverId && next.driverId !== n.driverId) {
      await notifyFine(tx, env, n.organisationId, updated, kind === 'automatic' ? `Traffic notice ${n.noticeReference} attributed to ${toName}` : `Driver of traffic notice ${n.noticeReference} ${n.driverId ? 'corrected' : 'confirmed'}: ${toName}`, kind === 'automatic' ? 'Driver attributed' : 'Attribution corrected');
    } else if (!next.driverId && n.driverId) {
      await notifyFine(tx, env, n.organisationId, updated, `Driver removed from traffic notice ${n.noticeReference}`, 'Attribution corrected');
    } else if (!next.driverId && (next.status === 'unassigned' || next.status === 'ambiguous' || next.status === 'manual_review') && n.attributionStatus !== next.status && !manual) {
      await notifyFine(tx, env, n.organisationId, updated, `Traffic notice ${n.noticeReference} needs the driver identified`, 'Awaiting driver identification');
    }
  }
  return updated;
}

/**
 * Re-runs matching for a notice unless a person decided its attribution.
 * Used after capture, import, correction, verification and assignment changes.
 */
export async function rematchNotice(tx: Tx, env: Env | null, req: Request | null, actor: AttributionActor, n: NoticeRow, opts: { force?: boolean; notify?: boolean; note?: string } = {}): Promise<NoticeRow> {
  if (!opts.force && isManualAttribution(n.attributionMethod as AttributionMethod)) return n;
  const r = await evaluateNotice(tx, n);
  return applyAttribution(tx, env, req, actor, n, r, opts.force ? 'reset' : 'automatic', { notify: opts.notify, note: opts.note });
}

/** After an assignment change, re-matches the vehicle's automatically attributed notices. */
export async function rematchVehicle(tx: Tx, env: Env | null, req: Request, vehicleId: string): Promise<number> {
  const t = tenantOf(req);
  const notices = await tx.fineNotice.findMany({ where: { organisationId: t.orgId, vehicleId } });
  let changed = 0;
  for (const n of notices) {
    const u = await rematchNotice(tx, env, req, { name: t.auth.name, userId: t.auth.userId }, n, { note: 'Assignment history changed.' });
    if (u !== n) changed++;
  }
  return changed;
}

export const offenceAtFor = (date: string, time: string | null | undefined) => {
  const s = offenceInstant(date, time);
  return s ? new Date(s) : null;
};
