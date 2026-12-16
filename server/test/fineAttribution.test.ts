import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createOrg, setup, signIn, type Fixture } from './helpers.ts';

/**
 * Driver-based traffic fines: assignment history, attribution at the offence
 * time, review and correction, requests, bulk payment and isolation.
 */
const { db, app } = setup();
type Session = Awaited<ReturnType<typeof signIn>>;
let a: Fixture;
let b: Fixture;
let admin: Session;
let manager: Session; // compliance_manager: verify + attribution.manage
let fleet: Session; // fleet_manager: drivers.assign + attribution.manage
let ops: Session; // operations_manager: attribution.request only
let finance: Session; // finance_officer: payment only
let auditor: Session;
let otherOrg: Session;

const ikey = () => `test-${randomBytes(12).toString('hex')}`;
const local = (s: string) => new Date(`${s}:00+02:00`).toISOString();
let seq = 0;

async function vehicle(org: Fixture, registration = `T${randomUUID().slice(0, 6)}`.toUpperCase()) {
  return db.vehicle.create({ data: { organisationId: org.orgId, fleetNumber: `F-${randomUUID().slice(0, 6)}`, registration, make: 'Toyota', model: 'Hilux', year: 2022, type: 'Light commercial vehicle', fuelType: 'Diesel', department: 'Sales', branch: 'Bulawayo' } });
}
async function driver(org: Fixture, firstName: string) {
  return db.driver.create({ data: { organisationId: org.orgId, firstName, lastName: `Test${++seq}`, employeeNumber: `E-${randomUUID().slice(0, 8)}`, licenceNumber: `L-${randomUUID().slice(0, 8)}`, licenceClasses: ['4'], department: 'Sales', branch: 'Bulawayo', hireDate: '2020-01-01' } });
}
async function assign(vehicleId: string, driverId: string, startsAt: string, endsAt: string | null, extra: Record<string, unknown> = {}) {
  const r = await fleet.post(`/vehicles/${vehicleId}/assignments`, { driverId, startsAt: local(startsAt), endsAt: endsAt ? local(endsAt) : null, reason: 'From the dispatch log', ...extra });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.data as { id: string };
}
async function notice(registration: string, offenceDate: string, offenceTime: string | null, over: Record<string, unknown> = {}) {
  const r = await manager.post('/fines/notices', { noticeReference: `ZRP-${Date.now()}-${++seq}`, registration, offenceDescription: 'Exceeding the speed limit', offenceDate, offenceTime, noticeDate: offenceDate, amount: { amount: 30, currency: 'USD' }, ...over });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.data as { id: string; attributionStatus: string; driverId: string | null; attribution: { suggestedDriverId: string | null; status: string } };
}
async function verify(id: string) {
  const r = await manager.post(`/fines/notices/${id}/verify`, { amountVerified: true });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body.data as { attributionStatus: string; driverId: string | null; driverName: string | null; attribution: { method: string; reason: string } };
}

beforeAll(async () => {
  a = await createOrg(db);
  b = await createOrg(db);
  admin = await signIn(app, a.users.organisation_admin, a.orgId);
  manager = await signIn(app, a.users.compliance_manager, a.orgId);
  fleet = await signIn(app, a.users.fleet_manager, a.orgId);
  ops = await signIn(app, a.users.operations_manager, a.orgId);
  finance = await signIn(app, a.users.finance_officer, a.orgId);
  auditor = await signIn(app, a.users.auditor, a.orgId);
  otherOrg = await signIn(app, b.users.organisation_admin, b.orgId);
});
afterAll(() => db.$disconnect());

describe('vehicle assignment history', () => {
  it('keeps the previous driver when the vehicle changes hands', async () => {
    const v = await vehicle(a);
    const d1 = await driver(a, 'Rudo');
    const d2 = await driver(a, 'Farai');
    expect((await fleet.put(`/vehicles/${v.id}/driver`, { driverId: d1.id })).status).toBe(204);
    expect((await fleet.put(`/vehicles/${v.id}/driver`, { driverId: d2.id })).status).toBe(204);
    const h = await fleet.get(`/vehicles/${v.id}/assignments`);
    expect(h.status).toBe(200);
    expect(h.body.data).toHaveLength(2);
    const [current, previous] = h.body.data;
    expect(current).toMatchObject({ driverId: d2.id, status: 'active', endsAt: null });
    expect(previous).toMatchObject({ driverId: d1.id, status: 'ended' });
    expect((await db.vehicle.findUniqueOrThrow({ where: { id: v.id } })).driverId).toBe(d2.id);
    // The driver's own history shows the vehicle they used to drive.
    const mine = await fleet.get(`/drivers/${d1.id}/assignments`);
    expect(mine.body.data.map((x: { vehicleId: string }) => x.vehicleId)).toEqual([v.id]);
    // Unassigning ends the open period and keeps it.
    expect((await fleet.del(`/vehicles/${v.id}/driver`)).status).toBe(204);
    const after = await fleet.get(`/vehicles/${v.id}/assignments`);
    expect(after.body.data.every((x: { status: string }) => x.status === 'ended')).toBe(true);
    expect((await db.vehicle.findUniqueOrThrow({ where: { id: v.id } })).driverId).toBeNull();
  });

  it('refuses overlapping exclusive assignments, in the API and in the database', async () => {
    const v = await vehicle(a);
    const d1 = await driver(a, 'Tatenda');
    const d2 = await driver(a, 'Nyasha');
    await assign(v.id, d1.id, '2026-01-01T08:00', '2026-03-01T08:00');
    const clash = await fleet.post(`/vehicles/${v.id}/assignments`, { driverId: d2.id, startsAt: local('2026-02-01T08:00'), endsAt: local('2026-04-01T08:00'), reason: 'Overlap' });
    expect(clash.status).toBe(409);
    expect(clash.body.message).toMatch(/overlaps the assignment of Tatenda/);
    // Back to back is fine.
    await assign(v.id, d2.id, '2026-03-01T08:00', '2026-04-01T08:00');
    // A write that bypasses the API still cannot overlap.
    await expect(
      db.vehicleAssignment.create({ data: { organisationId: a.orgId, vehicleId: v.id, driverId: d2.id, startsAt: new Date(local('2026-01-15T08:00')), endsAt: new Date(local('2026-01-20T08:00')), status: 'ended', vehicleLabel: 'x', driverName: 'x', assignedBy: 'x' } }),
    ).rejects.toThrow(/no_overlap|exclusion/i);
    // Shared (pool) assignments may overlap each other, never an exclusive one.
    await assign(v.id, d1.id, '2026-05-01T08:00', '2026-06-01T08:00', { exclusive: false });
    await assign(v.id, d2.id, '2026-05-10T08:00', '2026-06-01T08:00', { exclusive: false });
    expect((await fleet.post(`/vehicles/${v.id}/assignments`, { driverId: d2.id, startsAt: local('2026-05-15T08:00'), endsAt: local('2026-05-16T08:00'), reason: 'Exclusive over shared' })).status).toBe(409);
  });

  it('never deletes or moves history; mistakes are voided with a reason', async () => {
    const v = await vehicle(a);
    const d1 = await driver(a, 'Chipo');
    const asg = await assign(v.id, d1.id, '2026-01-01T08:00', '2026-02-01T08:00');
    await expect(db.vehicleAssignment.delete({ where: { id: asg.id } })).rejects.toThrow(/cannot be deleted/);
    await expect(db.vehicleAssignment.update({ where: { id: asg.id }, data: { driverId: a.driverId } })).rejects.toThrow(/cannot be changed/);
    expect((await fleet.post(`/vehicles/${v.id}/assignments/${asg.id}/void`, { reason: 'short' })).status).toBe(422);
    const voided = await fleet.post(`/vehicles/${v.id}/assignments/${asg.id}/void`, { reason: 'Entered against the wrong vehicle.' });
    expect(voided.status).toBe(200);
    expect(voided.body.data.status).toBe('void');
    expect(await db.vehicleAssignment.count({ where: { id: asg.id } })).toBe(1);
    await expect(db.vehicleAssignment.update({ where: { id: asg.id }, data: { status: 'ended' } })).rejects.toThrow(/voided/);
  });

  it('rejects future, inverted and trailer assignments', async () => {
    const v = await vehicle(a);
    const d = await driver(a, 'Kuda');
    expect((await fleet.post(`/vehicles/${v.id}/assignments`, { driverId: d.id, startsAt: new Date(Date.now() + 86_400_000).toISOString(), reason: 'Future' })).status).toBe(422);
    expect((await fleet.post(`/vehicles/${v.id}/assignments`, { driverId: d.id, startsAt: local('2026-03-01T08:00'), endsAt: local('2026-02-01T08:00'), reason: 'Inverted' })).status).toBe(422);
    const trailer = await db.vehicle.create({ data: { organisationId: a.orgId, fleetNumber: `TR-${randomUUID().slice(0, 6)}`, registration: `TR${randomUUID().slice(0, 5)}`.toUpperCase(), make: 'Henred', model: 'Flatbed', year: 2019, type: 'Trailer', fuelType: 'None', department: 'Ops' } });
    expect((await fleet.post(`/vehicles/${trailer.id}/assignments`, { driverId: d.id, startsAt: local('2026-01-01T08:00'), reason: 'Trailer' })).status).toBe(422);
  });

  it('ends open assignments when a driver leaves, keeping them', async () => {
    const v = await vehicle(a);
    const d = await driver(a, 'Tapiwa');
    await fleet.put(`/vehicles/${v.id}/driver`, { driverId: d.id });
    const u = await fleet.put(`/drivers/${d.id}`, { firstName: d.firstName, lastName: d.lastName, employeeNumber: d.employeeNumber, licenceNumber: d.licenceNumber, licenceClasses: d.licenceClasses, department: d.department, branch: d.branch, hireDate: d.hireDate, status: 'inactive' });
    expect(u.status, JSON.stringify(u.body)).toBe(200);
    const h = await fleet.get(`/drivers/${d.id}/assignments`);
    expect(h.body.data[0]).toMatchObject({ status: 'ended', endReason: 'Driver marked inactive.' });
    expect((await db.vehicle.findUniqueOrThrow({ where: { id: v.id } })).driverId).toBeNull();
  });

  it('needs drivers.assign to change history', async () => {
    const v = await vehicle(a);
    const d = await driver(a, 'Ruvimbo');
    for (const s of [auditor, finance, manager]) {
      expect((await s.post(`/vehicles/${v.id}/assignments`, { driverId: d.id, startsAt: local('2026-01-01T08:00'), reason: 'Not allowed' })).status).toBe(403);
    }
    expect((await auditor.get(`/vehicles/${v.id}/assignments`)).status).toBe(200);
  });
});

describe('fine attribution at the offence time', () => {
  it('attributes a historical fine to the driver at the time, not the current driver', async () => {
    const v = await vehicle(a);
    const past = await driver(a, 'Past');
    const now = await driver(a, 'Current');
    await assign(v.id, past.id, '2026-06-01T08:00', '2026-11-01T12:00');
    await fleet.put(`/vehicles/${v.id}/driver`, { driverId: now.id });
    const n = await notice(v.registration, '2026-10-15', '09:30');
    // Unverified: suggested only, not linked.
    expect(n).toMatchObject({ attributionStatus: 'unverified', driverId: null });
    expect(n.attribution.suggestedDriverId).toBe(past.id);
    const vf = await verify(n.id);
    expect(vf).toMatchObject({ attributionStatus: 'matched', driverId: past.id });
    expect(vf.attribution.method).toBe('assignment_at_offence_time');
    const events = await db.fineAttributionEvent.findMany({ where: { noticeId: n.id }, orderBy: { at: 'asc' } });
    expect(events.map((e) => e.toStatus)).toEqual(['unverified', 'matched']);
    // A "driver attributed" notification was raised.
    expect(await db.notificationAttempt.count({ where: { subjectId: n.id, alertTitle: { contains: 'attributed to' } } })).toBeGreaterThan(0);
  });

  it('splits a handover day by the offence time and reviews it without a time', async () => {
    const v = await vehicle(a);
    const d1 = await driver(a, 'Morning');
    const d2 = await driver(a, 'Afternoon');
    await assign(v.id, d1.id, '2026-09-01T06:00', '2026-09-10T13:00');
    await assign(v.id, d2.id, '2026-09-10T13:00', '2026-09-30T18:00');
    expect((await verify((await notice(v.registration, '2026-09-10', '12:59')).id)).driverId).toBe(d1.id);
    expect((await verify((await notice(v.registration, '2026-09-10', '13:00')).id)).driverId).toBe(d2.id);
    const noTime = await verify((await notice(v.registration, '2026-09-10', null)).id);
    expect(noTime).toMatchObject({ attributionStatus: 'ambiguous', driverId: null });
  });

  it('leaves fines before the first assignment and after termination unassigned', async () => {
    const v = await vehicle(a);
    const d = await driver(a, 'Window');
    await assign(v.id, d.id, '2026-04-01T08:00', '2026-05-01T08:00');
    const before = await verify((await notice(v.registration, '2026-03-15', '10:00')).id);
    expect(before).toMatchObject({ attributionStatus: 'unassigned', driverId: null });
    const after = await verify((await notice(v.registration, '2026-05-02', '10:00')).id);
    expect(after).toMatchObject({ attributionStatus: 'unassigned', driverId: null });
    expect(after.attribution.reason).toMatch(/previous assignment ended/);
  });

  it('flags multiple possible drivers on a shared vehicle', async () => {
    const v = await vehicle(a);
    const d1 = await driver(a, 'PoolA');
    const d2 = await driver(a, 'PoolB');
    await assign(v.id, d1.id, '2026-07-01T00:00', '2026-08-01T00:00', { exclusive: false });
    await assign(v.id, d2.id, '2026-07-01T00:00', '2026-08-01T00:00', { exclusive: false });
    const r = await verify((await notice(v.registration, '2026-07-10', '10:00')).id);
    expect(r).toMatchObject({ attributionStatus: 'ambiguous', driverId: null });
  });

  it('needs verification when the registration matches no vehicle, and never invents a driver', async () => {
    const r = await notice('ZZZ 0000', '2026-07-10', '10:00');
    expect(r).toMatchObject({ attributionStatus: 'unverified', driverId: null });
    expect(r.attribution.suggestedDriverId).toBeNull();
  });

  it('matches only within the organisation when two organisations share a registration', async () => {
    const reg = `DUP${randomUUID().slice(0, 4)}`.toUpperCase();
    const va = await vehicle(a, reg);
    const vb = await vehicle(b, reg);
    const da = await driver(a, 'OrgA');
    const db2 = await driver(b, 'OrgB');
    await assign(va.id, da.id, '2026-01-01T00:00', '2026-12-01T00:00');
    const rb = await otherOrg.post(`/vehicles/${vb.id}/assignments`, { driverId: db2.id, startsAt: local('2026-01-01T00:00'), endsAt: local('2026-12-01T00:00'), reason: 'Org B log' });
    expect(rb.status).toBe(201);
    const n = await verify((await notice(reg, '2026-06-01', '10:00')).id);
    expect(n.driverId).toBe(da.id);
    const row = await db.fineNotice.findUniqueOrThrow({ where: { id: (await db.fineNotice.findFirstOrThrow({ where: { organisationId: a.orgId, registration: reg } })).id } });
    expect(row.vehicleId).toBe(va.id);
    // Org B cannot use org A's driver in its own assignment.
    expect((await otherOrg.post(`/vehicles/${vb.id}/assignments`, { driverId: da.id, startsAt: local('2026-12-02T00:00'), reason: 'Cross org' })).status).toBe(404);
  });

  it('re-matches automatically when a past assignment is recorded later', async () => {
    const v = await vehicle(a);
    const d = await driver(a, 'Backfill');
    const n = await notice(v.registration, '2026-02-10', '10:00');
    expect((await verify(n.id)).attributionStatus).toBe('unassigned');
    await assign(v.id, d.id, '2026-02-01T00:00', '2026-03-01T00:00');
    const after = await db.fineNotice.findUniqueOrThrow({ where: { id: n.id } });
    expect(after).toMatchObject({ attributionStatus: 'matched', driverId: d.id });
  });

  it('accepts offence_time in CSV imports', async () => {
    const v = await vehicle(a);
    const d = await driver(a, 'Csv');
    await assign(v.id, d.id, '2026-02-01T00:00', '2026-03-01T00:00');
    const ref = `CSV-${Date.now()}`;
    const csv = `notice_reference,registration,offence,offence_date,offence_time,notice_date,amount,currency\n${ref},${v.registration},Speeding,2026-02-10,10:15,2026-02-11,20,USD\n${ref}-B,${v.registration},Speeding,2026-02-10,25:00,2026-02-11,20,USD\n`;
    const r = await manager.post('/fines/notices/import', { csv, dryRun: false });
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ imported: 1, invalid: 1 });
    const row = await db.fineNotice.findFirstOrThrow({ where: { organisationId: a.orgId, noticeReference: ref } });
    expect(row).toMatchObject({ offenceTime: '10:15', attributionStatus: 'unverified', suggestedDriverId: d.id, driverId: null });
  });
});

describe('review, correction and requests', () => {
  it('confirms, corrects and resets with reasons, keeping the notice and every earlier entry', async () => {
    const v = await vehicle(a);
    const d1 = await driver(a, 'Suggested');
    const d2 = await driver(a, 'Actual');
    await assign(v.id, d1.id, '2026-03-01T08:00', '2026-03-10T12:00');
    const n = await notice(v.registration, '2026-03-05', null, { noticeDate: '2026-03-06' });
    await verify(n.id);
    expect((await manager.post(`/fines/notices/${n.id}/attribution`, { action: 'correct', driverId: d2.id, reason: '' })).status).toBe(422);
    const c = await manager.post(`/fines/notices/${n.id}/attribution`, { action: 'correct', driverId: d2.id, reason: 'Gate log shows Actual took the vehicle that day.' });
    expect(c.status, JSON.stringify(c.body)).toBe(200);
    expect(c.body.data).toMatchObject({ driverId: d2.id, attributionStatus: 'matched' });
    expect(c.body.data.attribution.method).toBe('reviewer_corrected');
    expect(c.body.data.attributionEvents.length).toBeGreaterThanOrEqual(3);
    expect(c.body.data.attributionEvents[0]).toMatchObject({ kind: 'corrected', fromDriverId: d1.id, toDriverId: d2.id });
    // The original notice details are untouched.
    const row = await db.fineNotice.findUniqueOrThrow({ where: { id: n.id } });
    expect(row).toMatchObject({ registration: v.registration, offenceDate: '2026-03-05', paymentStatus: 'outstanding' });
    // History cannot be rewritten.
    const ev = await db.fineAttributionEvent.findFirstOrThrow({ where: { noticeId: n.id } });
    await expect(db.fineAttributionEvent.update({ where: { id: ev.id }, data: { reason: 'x' } })).rejects.toThrow(/append-only/);
    await expect(db.fineAttributionEvent.delete({ where: { id: ev.id } })).rejects.toThrow(/append-only/);
    // Audited.
    expect(await db.auditEvent.count({ where: { organisationId: a.orgId, entityId: n.id, summary: { contains: 'changed the driver' } } })).toBe(1);
    // A reviewer's decision is not overridden by automatic re-matching.
    await fleet.post(`/vehicles/${v.id}/assignments`, { driverId: d1.id, startsAt: local('2026-03-10T12:00'), endsAt: local('2026-03-11T12:00'), reason: 'More history' });
    expect((await db.fineNotice.findUniqueOrThrow({ where: { id: n.id } })).driverId).toBe(d2.id);
    // Changing the offence time on the notice sets the decision aside for review.
    const p = await manager.patch(`/fines/notices/${n.id}`, { noticeReference: row.noticeReference, registration: v.registration, offenceDescription: row.offenceDescription, offenceDate: '2026-03-05', offenceTime: '09:00', noticeDate: '2026-03-06', amount: { amount: 30, currency: 'USD' } });
    expect(p.status).toBe(200);
    expect(p.body.data).toMatchObject({ driverId: null, attributionStatus: 'unverified' });
    expect(p.body.data.attribution.suggestedDriverId).toBe(d1.id);
  });

  it('assigns an unassigned fine after investigation and records no-driver decisions', async () => {
    const v = await vehicle(a);
    const d = await driver(a, 'Investigated');
    const n = await notice(v.registration, '2026-01-20', '10:00');
    await verify(n.id);
    expect((await manager.post(`/fines/notices/${n.id}/attribution`, { action: 'confirm', reason: 'Nothing to confirm' })).status).toBe(409);
    const asg = await manager.post(`/fines/notices/${n.id}/attribution`, { action: 'assign', driverId: d.id, reason: 'Trip sheet 4471 names this driver.' });
    expect(asg.body.data.attribution.method).toBe('reviewer_assigned');
    const un = await manager.post(`/fines/notices/${n.id}/attribution`, { action: 'unassign', reason: 'Trip sheet was for another day.' });
    expect(un.body.data).toMatchObject({ driverId: null, attributionStatus: 'unassigned' });
  });

  it('restricts attribution decisions to authorised roles', async () => {
    const v = await vehicle(a);
    const d = await driver(a, 'Roles');
    const n = await notice(v.registration, '2026-01-20', '10:00');
    for (const s of [auditor, finance, ops]) expect((await s.post(`/fines/notices/${n.id}/attribution`, { action: 'assign', driverId: d.id, reason: 'Not allowed here' })).status).toBe(403);
    expect((await fleet.post(`/fines/notices/${n.id}/attribution`, { action: 'assign', driverId: d.id, reason: 'Fleet manager may decide' })).status).toBe(200);
    expect((await admin.post(`/fines/notices/${n.id}/attribution`, { action: 'rematch', reason: 'Admin may reset' })).status).toBe(200);
    // Re-running matching for all notices needs the same permission.
    expect((await ops.post('/fines/attribution/rematch', {})).status).toBe(403);
    const all = await manager.post('/fines/attribution/rematch', {});
    expect(all.status).toBe(200);
    expect(all.body.data.checked).toBeGreaterThan(0);
  });

  it('lets a permitted user request a correction that someone else decides', async () => {
    const v = await vehicle(a);
    const d1 = await driver(a, 'Named');
    const d2 = await driver(a, 'Proposed');
    await assign(v.id, d1.id, '2026-03-01T08:00', '2026-04-01T08:00');
    const n = await notice(v.registration, '2026-03-05', '10:00');
    await verify(n.id);
    expect((await auditor.post(`/fines/notices/${n.id}/attribution-requests`, { kind: 'correction', proposedDriverId: d2.id, reason: 'I was not driving that day.' })).status).toBe(403);
    const rq = await ops.post(`/fines/notices/${n.id}/attribution-requests`, { kind: 'correction', proposedDriverId: d2.id, reason: 'Proposed swapped shifts with Named that morning.' });
    expect(rq.status, JSON.stringify(rq.body)).toBe(201);
    expect(rq.body.data).toMatchObject({ status: 'open', mine: true });
    expect((await ops.post(`/fines/notices/${n.id}/attribution-requests`, { kind: 'correction', proposedDriverId: d2.id, reason: 'Second identical request.' })).status).toBe(409);
    // Requesters cannot decide; reviewers can.
    expect((await ops.post(`/fines/attribution-requests/${rq.body.data.id}/decision`, { decision: 'accepted', reason: 'Self approval' })).status).toBe(403);
    const dec = await manager.post(`/fines/attribution-requests/${rq.body.data.id}/decision`, { decision: 'accepted', reason: 'Shift roster confirms the swap.' });
    expect(dec.status, JSON.stringify(dec.body)).toBe(200);
    expect(dec.body.data).toMatchObject({ driverId: d2.id });
    expect(dec.body.data.attributionRequests[0]).toMatchObject({ status: 'accepted', resolvedBy: expect.any(String) });
    expect((await manager.post(`/fines/attribution-requests/${rq.body.data.id}/decision`, { decision: 'rejected', reason: 'Again' })).status).toBe(409);
    const list = await auditor.get('/fines/attribution-requests?status=accepted');
    expect(list.body.data.some((x: { id: string }) => x.id === rq.body.data.id)).toBe(true);
  });

  it('lets only the requester withdraw an open request', async () => {
    const v = await vehicle(a);
    const n = await notice(v.registration, '2026-03-05', '10:00');
    const rq = await ops.post(`/fines/notices/${n.id}/attribution-requests`, { kind: 'identification', reason: 'Please identify who had the vehicle.' });
    expect((await fleet.post(`/fines/attribution-requests/${rq.body.data.id}/withdraw`, {})).status).toBe(403);
    expect((await ops.post(`/fines/attribution-requests/${rq.body.data.id}/withdraw`, {})).status).toBe(204);
  });

  it('keeps disputes working alongside attribution', async () => {
    const v = await vehicle(a);
    const d = await driver(a, 'Disputer');
    await assign(v.id, d.id, '2026-03-01T08:00', '2026-04-01T08:00');
    const n = await notice(v.registration, '2026-03-05', '10:00');
    await verify(n.id);
    const disp = await manager.post(`/fines/notices/${n.id}/disputes`, { reason: 'The camera reading is disputed by the driver.' });
    expect(disp.status).toBe(201);
    const df = await manager.get(`/fines/drivers/${d.id}`);
    expect(df.body.data.summary).toMatchObject({ total: 1, disputed: 1, outstanding: 1 });
  });
});

describe('driver fines and bulk payment', () => {
  it('summarises a driver’s fines with currencies apart and suggestions kept separate', async () => {
    const v = await vehicle(a);
    const d = await driver(a, 'Summary');
    await assign(v.id, d.id, '2026-01-01T00:00', '2026-12-01T00:00');
    const usd = await notice(v.registration, '2026-02-01', '10:00');
    const zwg = await notice(v.registration, '2026-02-02', '10:00', { amount: { amount: 500, currency: 'ZWG' } });
    await notice(v.registration, '2026-02-03', '10:00'); // unverified: suggestion only
    await verify(usd.id);
    await verify(zwg.id);
    const r = await finance.get(`/fines/drivers/${d.id}`);
    expect(r.status).toBe(200);
    expect(r.body.data.summary).toMatchObject({ total: 2, outstanding: 2, suggested: 1, unverified: 1, verifiedOutstanding: { USD: 30, ZWG: 500 } });
    expect(r.body.data.vehicles[0]).toMatchObject({ vehicleId: v.id, notices: 2 });
    const list = await finance.get(`/fines/notices?driverId=${d.id}`);
    expect(list.body.data).toHaveLength(2);
    const sum = await finance.get('/fines/summary');
    expect(sum.body.data.byDriver.find((x: { driverId: string }) => x.driverId === d.id)).toMatchObject({ notices: 2, verifiedOutstanding: { USD: 30, ZWG: 500 } });
    expect(sum.body.data.attribution).toEqual(expect.objectContaining({ matched: expect.any(Number), unassigned: expect.any(Number) }));
  });

  it('opens handoffs for eligible notices only and never marks anything paid', async () => {
    const v = await vehicle(a);
    const d = await driver(a, 'Bulk');
    await assign(v.id, d.id, '2026-01-01T00:00', '2026-12-01T00:00');
    const ok1 = await notice(v.registration, '2026-03-01', '10:00');
    const ok2 = await notice(v.registration, '2026-03-02', '10:00', { amount: { amount: 200, currency: 'ZWG' } });
    const unverified = await notice(v.registration, '2026-03-03', '10:00');
    await verify(ok1.id);
    await verify(ok2.id);
    const key = ikey();
    expect((await manager.post('/fines/payments/bulk', { noticeIds: [ok1.id] }).set('Idempotency-Key', key)).status).toBe(403);
    const r = await finance.post('/fines/payments/bulk', { noticeIds: [ok1.id, ok2.id, unverified.id] }).set('Idempotency-Key', key);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data.started).toHaveLength(2);
    expect(r.body.data.blocked).toEqual([expect.objectContaining({ noticeId: unverified.id, reason: expect.stringMatching(/Verify/) })]);
    expect(r.body.data.totals).toEqual({ USD: 30, ZWG: 200 });
    const statuses = await db.fineNotice.findMany({ where: { id: { in: [ok1.id, ok2.id, unverified.id] } }, select: { id: true, paymentStatus: true } });
    expect(statuses.find((x) => x.id === ok1.id)!.paymentStatus).toBe('pending_payment');
    expect(statuses.find((x) => x.id === unverified.id)!.paymentStatus).toBe('outstanding');
    expect(statuses.some((x) => x.paymentStatus === 'paid')).toBe(false);
    // Same key: replayed, no second attempt.
    const again = await finance.post('/fines/payments/bulk', { noticeIds: [ok1.id, ok2.id] }).set('Idempotency-Key', key);
    expect(again.body.data.started.every((x: { replayed: boolean }) => x.replayed)).toBe(true);
    expect(await db.finePaymentAttempt.count({ where: { noticeId: { in: [ok1.id, ok2.id] } } })).toBe(2);
    // A new key cannot start a second payment either.
    const other = await finance.post('/fines/payments/bulk', { noticeIds: [ok1.id] }).set('Idempotency-Key', ikey());
    expect(other.body.data.blocked[0].reason).toMatch(/in progress/);
    // Correcting the driver does not touch the payment state.
    const d2 = await driver(a, 'BulkOther');
    await manager.post(`/fines/notices/${ok1.id}/attribution`, { action: 'correct', driverId: d2.id, reason: 'Corrected after the handoff.' });
    expect((await db.fineNotice.findUniqueOrThrow({ where: { id: ok1.id } })).paymentStatus).toBe('pending_payment');
    // Paid only after a second person verifies the receipt.
    const rec = await finance.post(`/fines/notices/${ok1.id}/receipts`, { receiptNumber: `RC-${Date.now()}`, amount: { amount: 30, currency: 'USD' }, paidAt: '2026-11-10', attemptId: r.body.data.started[0].attemptId });
    expect(rec.status).toBe(201);
    expect((await finance.post(`/fines/receipts/${rec.body.data.id}/verification`, { decision: 'verified' })).status).toBe(403);
    expect((await manager.post(`/fines/receipts/${rec.body.data.id}/verification`, { decision: 'verified' })).status).toBe(200);
    expect((await db.fineNotice.findUniqueOrThrow({ where: { id: ok1.id } })).paymentStatus).toBe('paid');
  });

  it('rejects foreign, empty and oversized selections', async () => {
    const foreign = await db.fineNotice.create({ data: { organisationId: b.orgId, noticeReference: `B-${Date.now()}`, referenceKey: `B${Date.now()}`, registration: 'B 1', offenceDescription: 'x', offenceDate: '2026-01-01', noticeDate: '2026-01-02', recordedBy: 'test' } });
    const mine = await notice('ZZZ 1', '2026-01-01', null);
    expect((await finance.post('/fines/payments/bulk', { noticeIds: [mine.id, foreign.id] }).set('Idempotency-Key', ikey())).status).toBe(404);
    expect((await finance.post('/fines/payments/bulk', { noticeIds: [] }).set('Idempotency-Key', ikey())).status).toBe(422);
    expect((await finance.post('/fines/payments/bulk', { noticeIds: Array.from({ length: 101 }, () => randomUUID()) }).set('Idempotency-Key', ikey())).status).toBe(422);
    expect((await finance.post('/fines/payments/bulk', { noticeIds: [mine.id] })).status).toBe(422);
  });
});

describe('tenant isolation', () => {
  it('never exposes or changes another organisation’s assignments, attributions or driver fines', async () => {
    const v = await vehicle(a);
    const d = await driver(a, 'Private');
    const asg = await assign(v.id, d.id, '2026-01-01T00:00', '2026-02-01T00:00');
    const n = await notice(v.registration, '2026-01-10', '10:00');
    expect((await otherOrg.get(`/vehicles/${v.id}/assignments`)).status).toBe(404);
    expect((await otherOrg.get(`/drivers/${d.id}/assignments`)).status).toBe(404);
    expect((await otherOrg.get(`/fines/drivers/${d.id}`)).status).toBe(404);
    expect((await otherOrg.post(`/vehicles/${v.id}/assignments/${asg.id}/void`, { reason: 'Cross-organisation attempt' })).status).toBe(404);
    expect((await otherOrg.post(`/fines/notices/${n.id}/attribution`, { action: 'unassign', reason: 'Cross-organisation attempt' })).status).toBe(404);
    expect((await otherOrg.post(`/fines/notices/${n.id}/attribution-requests`, { kind: 'identification', reason: 'Cross-organisation attempt' })).status).toBe(404);
    const reqs = await otherOrg.get('/fines/attribution-requests');
    expect(reqs.body.data.every((x: { noticeId: string }) => x.noticeId !== n.id)).toBe(true);
    // Org A cannot attribute its notice to org B's driver.
    expect((await manager.post(`/fines/notices/${n.id}/attribution`, { action: 'assign', driverId: b.driverId, reason: 'Foreign driver id' })).status).toBe(404);
  });
});
