/**
 * Demonstration vehicle assignment history. Mirrors the API in
 * server/src/routes/fleet.ts and server/src/attribution.ts over in-browser
 * data: periods are never deleted, a change of driver ends one period and
 * starts the next, and mistakes are voided with a reason.
 *
 * The starting history is DEMONSTRATION DATA: fictitious drivers and dates.
 */
import { conflictingAssignment, localDateTime, type AssignmentLike } from '@/domain/fineAttribution';
import { ApiError } from '@/services/api/errors';
import type { AssignmentInput, Vehicle, VehicleAssignmentView } from '@/types/fleet';
import { mockDelay } from './delay';
import { currentActor, getDataset, newId, recordAudit, requirePermission } from './db';

const DEMO = 'Demonstration data';
const DAY = 86_400_000;
const stores = new Map<string, VehicleAssignmentView[]>();
const listeners = new Set<(orgId: string, vehicleId: string) => void>();

const fail = (status: number, code: string, message: string, details?: Record<string, string[]>): never => {
  throw new ApiError(status, { code, message, ...(details ? { details } : {}) });
};

/** The fines demonstration re-matches a vehicle's notices when its history changes. */
export function onAssignmentsChanged(cb: (orgId: string, vehicleId: string) => void): void {
  listeners.add(cb);
}

const label = (v: Pick<Vehicle, 'fleetNumber' | 'registration'>) => `${v.fleetNumber} · ${v.registration}`;

function seed(orgId: string): VehicleAssignmentView[] {
  const ds = getDataset(orgId);
  const now = Date.now();
  const out: VehicleAssignmentView[] = [];
  const active = ds.drivers.filter((d) => d.status === 'active');
  const nameOf = (id: string) => {
    const d = ds.drivers.find((x) => x.id === id);
    return d ? `${d.firstName} ${d.lastName}` : 'Driver';
  };
  ds.vehicles.forEach((v, i) => {
    if (!v.driverId) return;
    // Current driver since 75 days ago; every other vehicle had a different driver before that.
    const changeover = new Date(now - 75 * DAY);
    changeover.setUTCHours(6, 0, 0, 0);
    const at = new Date(now - 76 * DAY).toISOString();
    out.push({ id: newId('asg'), vehicleId: v.id, vehicleLabel: label(v), driverId: v.driverId, driverName: nameOf(v.driverId), startsAt: changeover.toISOString(), endsAt: null, status: 'active', exclusive: true, evidence: 'recorded', reason: 'Fictitious assignment for demonstration.', assignedBy: DEMO, endedBy: null, endReason: null, createdAt: at, history: [{ at, actor: DEMO, action: 'started' }] });
    const previous = i % 2 === 0 ? active.find((d) => d.id !== v.driverId && !ds.vehicles.some((x) => x.driverId === d.id)) ?? active.find((d) => d.id !== v.driverId) : undefined;
    if (previous) {
      const start = new Date(now - 320 * DAY);
      start.setUTCHours(6, 0, 0, 0);
      out.push({ id: newId('asg'), vehicleId: v.id, vehicleLabel: label(v), driverId: previous.id, driverName: nameOf(previous.id), startsAt: start.toISOString(), endsAt: changeover.toISOString(), status: 'ended', exclusive: true, evidence: 'recorded', reason: 'Fictitious earlier assignment for demonstration.', assignedBy: DEMO, endedBy: DEMO, endReason: 'Driver moved to another vehicle.', createdAt: start.toISOString(), history: [{ at: start.toISOString(), actor: DEMO, action: 'started' }, { at: changeover.toISOString(), actor: DEMO, action: 'ended' }] });
    }
  });
  return out;
}

export function assignmentStore(orgId: string): VehicleAssignmentView[] {
  let s = stores.get(orgId);
  if (!s) {
    s = seed(orgId);
    stores.set(orgId, s);
  }
  return s;
}

export const toLike = (a: VehicleAssignmentView): AssignmentLike => ({ id: a.id, vehicleId: a.vehicleId, driverId: a.driverId, startsAt: a.startsAt, endsAt: a.endsAt, status: a.status, exclusive: a.exclusive, evidence: a.evidence });
export const assignmentLikes = (orgId: string, vehicleId: string | null): AssignmentLike[] => (vehicleId ? assignmentStore(orgId).filter((a) => a.vehicleId === vehicleId).map(toLike) : []);

const entry = (action: string, note?: string) => ({ at: new Date().toISOString(), actor: currentActor().name, action, ...(note ? { note } : {}) });

function sync(orgId: string, vehicleId: string) {
  const ds = getDataset(orgId);
  const v = ds.vehicles.find((x) => x.id === vehicleId);
  if (!v) return;
  const open = assignmentStore(orgId).find((a) => a.vehicleId === vehicleId && a.status === 'active' && a.exclusive);
  v.driverId = open?.driverId ?? null;
  v.updatedAt = new Date().toISOString();
  for (const cb of listeners) cb(orgId, vehicleId);
}

function overlap(a: VehicleAssignmentView): never {
  return fail(409, 'conflict', `This period overlaps the assignment of ${a.driverName} from ${localDateTime(a.startsAt)}${a.endsAt ? ` to ${localDateTime(a.endsAt)}` : ' (still open)'}. End or correct that assignment first.`);
}

function record(orgId: string, vehicleId: string, input: AssignmentInput): VehicleAssignmentView {
  const ds = getDataset(orgId);
  const v = ds.vehicles.find((x) => x.id === vehicleId) ?? fail(404, 'not_found', 'Vehicle was not found.');
  const d = ds.drivers.find((x) => x.id === input.driverId) ?? fail(404, 'not_found', 'Driver was not found.');
  if (v.type === 'Trailer') fail(422, 'invalid_assignment', 'Trailers are not assigned to drivers.');
  const start = new Date(input.startsAt);
  const end = input.endsAt ? new Date(input.endsAt) : null;
  if (Number.isNaN(start.getTime())) fail(422, 'validation_failed', 'Enter the start date and time.', { startsAt: ['Required.'] });
  if (start.getTime() > Date.now() + 60_000) fail(422, 'validation_failed', 'An assignment cannot start in the future.', { startsAt: ['Must not be in the future.'] });
  if (end && end <= start) fail(422, 'validation_failed', 'The end must be after the start.', { endsAt: ['Must be after the start.'] });
  if (end && end.getTime() > Date.now() + 60_000) fail(422, 'validation_failed', 'An assignment cannot end in the future. Leave the end empty for a current assignment.', { endsAt: ['Must not be in the future.'] });
  if (!end && d.status !== 'active') fail(422, 'invalid_assignment', 'Only active drivers can be given a current assignment.');
  const exclusive = input.exclusive ?? true;
  const store = assignmentStore(orgId);
  const clash = conflictingAssignment({ id: '', vehicleId, startsAt: start.toISOString(), endsAt: end?.toISOString() ?? null, exclusive }, store.map(toLike));
  if (clash) overlap(store.find((x) => x.id === clash.id)!);
  const actor = currentActor().name;
  const row: VehicleAssignmentView = { id: newId('asg'), vehicleId, vehicleLabel: label(v), driverId: d.id, driverName: `${d.firstName} ${d.lastName}`, startsAt: start.toISOString(), endsAt: end?.toISOString() ?? null, status: end ? 'ended' : 'active', exclusive, evidence: 'recorded', reason: input.reason, assignedBy: actor, endedBy: end ? actor : null, endReason: null, createdAt: new Date().toISOString(), history: [entry(end ? 'recorded_historical' : 'started', input.reason || undefined)] };
  store.unshift(row);
  recordAudit(orgId, { entity: 'vehicle', entityId: vehicleId, vehicleId, driverId: d.id, action: 'assigned', summary: `${end ? 'recorded a past driver assignment' : 'assigned a driver'} (${localDateTime(row.startsAt)}${row.endsAt ? ` to ${localDateTime(row.endsAt)}` : ''}) to` });
  sync(orgId, vehicleId);
  return row;
}

function end(orgId: string, a: VehicleAssignmentView, at: Date, reason: string): VehicleAssignmentView {
  if (a.status !== 'active') fail(409, 'conflict', 'This assignment has already ended.');
  if (at.getTime() <= new Date(a.startsAt).getTime()) fail(422, 'validation_failed', 'The end must be after the start of the assignment.', { endsAt: ['Must be after the start.'] });
  if (at.getTime() > Date.now() + 60_000) fail(422, 'validation_failed', 'An assignment cannot end in the future.', { endsAt: ['Must not be in the future.'] });
  Object.assign(a, { status: 'ended', endsAt: at.toISOString(), endedBy: currentActor().name, endReason: reason || null });
  a.history.push(entry('ended', reason || undefined));
  recordAudit(orgId, { entity: 'vehicle', entityId: a.vehicleId, vehicleId: a.vehicleId, driverId: a.driverId, action: 'unassigned', summary: `ended the driver assignment (from ${localDateTime(a.startsAt)} to ${localDateTime(a.endsAt!)}) of` });
  sync(orgId, a.vehicleId);
  return a;
}

/** Ends the open exclusive period now and starts the new driver's, as the server does. */
export function changeCurrentDriver(orgId: string, vehicleId: string, driverId: string | null, reason = ''): void {
  const open = assignmentStore(orgId).find((a) => a.vehicleId === vehicleId && a.status === 'active' && a.exclusive);
  if (open && open.driverId === driverId) return;
  const now = new Date(Math.max(Date.now(), open ? new Date(open.startsAt).getTime() + 1000 : 0));
  if (open) end(orgId, open, now, reason || (driverId ? 'Driver changed.' : 'Driver unassigned.'));
  if (driverId) record(orgId, vehicleId, { driverId, startsAt: now.toISOString(), endsAt: null, exclusive: true, reason });
  else sync(orgId, vehicleId);
}

/** A driver who leaves stops driving now; earlier periods stay. */
export function endDriverAssignments(orgId: string, driverId: string, reason: string): void {
  for (const a of assignmentStore(orgId).filter((x) => x.driverId === driverId && x.status === 'active')) end(orgId, a, new Date(Math.max(Date.now(), new Date(a.startsAt).getTime() + 1000)), reason);
}

function find(orgId: string, vehicleId: string, id: string) {
  return assignmentStore(orgId).find((a) => a.id === id && a.vehicleId === vehicleId) ?? fail(404, 'not_found', 'Assignment was not found.');
}
const sorted = (rows: VehicleAssignmentView[]) => structuredClone(rows).sort((a, b) => b.startsAt.localeCompare(a.startsAt));

export const mockAssignmentService = {
  async forVehicle(orgId: string, vehicleId: string): Promise<VehicleAssignmentView[]> {
    if (!getDataset(orgId).vehicles.some((v) => v.id === vehicleId)) fail(404, 'not_found', 'Vehicle was not found.');
    return mockDelay(sorted(assignmentStore(orgId).filter((a) => a.vehicleId === vehicleId)), 150);
  },
  async forDriver(orgId: string, driverId: string): Promise<VehicleAssignmentView[]> {
    if (!getDataset(orgId).drivers.some((d) => d.id === driverId)) fail(404, 'not_found', 'Driver was not found.');
    return mockDelay(sorted(assignmentStore(orgId).filter((a) => a.driverId === driverId)), 150);
  },
  async record(orgId: string, vehicleId: string, input: AssignmentInput): Promise<VehicleAssignmentView> {
    requirePermission('drivers.assign');
    if ((input.reason?.trim() ?? '').length < 3) fail(422, 'validation_failed', 'Say where the dates come from (at least 3 characters).', { reason: ['At least 3 characters.'] });
    return mockDelay(structuredClone(record(orgId, vehicleId, { ...input, reason: input.reason.trim() })), 250);
  },
  async end(orgId: string, vehicleId: string, id: string, body: { endsAt?: string | null; reason: string }): Promise<VehicleAssignmentView> {
    requirePermission('drivers.assign');
    return mockDelay(structuredClone(end(orgId, find(orgId, vehicleId, id), body.endsAt ? new Date(body.endsAt) : new Date(), body.reason.trim())), 250);
  },
  async void(orgId: string, vehicleId: string, id: string, reason: string): Promise<VehicleAssignmentView> {
    requirePermission('drivers.assign');
    if (reason.trim().length < 10) fail(422, 'validation_failed', 'Explain why the assignment was entered in error (at least 10 characters).', { reason: ['At least 10 characters.'] });
    const a = find(orgId, vehicleId, id);
    if (a.status === 'void') fail(409, 'conflict', 'This assignment is already void.');
    a.status = 'void';
    a.history.push(entry('voided', reason.trim()));
    recordAudit(orgId, { entity: 'vehicle', entityId: vehicleId, vehicleId, driverId: a.driverId, action: 'status_changed', summary: `voided a driver assignment (entered in error: ${reason.trim()}) on` });
    sync(orgId, vehicleId);
    return mockDelay(structuredClone(a), 250);
  },
  async confirmStart(orgId: string, vehicleId: string, id: string, body: { startsAt: string; reason: string }): Promise<VehicleAssignmentView> {
    requirePermission('drivers.assign');
    const a = find(orgId, vehicleId, id);
    if (a.evidence !== 'inferred') fail(409, 'conflict', 'Only a carried-over assignment can have its start confirmed. Void it and record a new one instead.');
    const start = new Date(body.startsAt);
    if (start.getTime() > Date.now()) fail(422, 'validation_failed', 'An assignment cannot start in the future.');
    const clash = conflictingAssignment({ id: a.id, vehicleId, startsAt: start.toISOString(), endsAt: a.endsAt, exclusive: a.exclusive }, assignmentStore(orgId).map(toLike));
    if (clash) overlap(assignmentStore(orgId).find((x) => x.id === clash.id)!);
    a.history.push(entry('start_confirmed', `Start confirmed as ${localDateTime(start.toISOString())}. ${body.reason}`));
    Object.assign(a, { startsAt: start.toISOString(), evidence: 'recorded' });
    sync(orgId, vehicleId);
    return mockDelay(structuredClone(a), 250);
  },
};
