import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createOrg, PDF, setup, signIn, type Fixture } from './helpers.ts';

const { app, db } = setup();
let a: Fixture;
let b: Fixture;

beforeAll(async () => {
  a = await createOrg(db);
  b = await createOrg(db);
});
afterAll(() => db.$disconnect());

describe('tenant isolation', () => {
  it('lists only the caller organisation’s vehicles', async () => {
    const c = await signIn(app, a.users.fleet_manager, a.orgId);
    const res = await c.get('/vehicles');
    expect(res.status).toBe(200);
    expect(res.body.data.map((v: { id: string }) => v.id)).toEqual([a.vehicleId]);
  });

  it('rejects a foreign X-Organisation-Id with 403, identical to a made-up one', async () => {
    const c = await signIn(app, a.users.organisation_admin);
    const foreign = await c.withOrg(b.orgId).get('/vehicles');
    const madeUp = await c.withOrg('00000000-0000-4000-8000-000000000000').get('/vehicles');
    expect(foreign.status).toBe(403);
    expect(madeUp.status).toBe(403);
    expect(foreign.body).toEqual(madeUp.body);
  });

  it('requires an organisation header for tenant routes', async () => {
    const c = await signIn(app, a.users.organisation_admin);
    expect((await c.get('/vehicles')).status).toBe(400);
  });

  it.each([
    ['vehicle', (f: Fixture) => `/vehicles/${f.vehicleId}`],
    ['vehicle records', (f: Fixture) => `/vehicles/${f.vehicleId}/compliance-records`],
    ['vehicle evaluation', (f: Fixture) => `/vehicles/${f.vehicleId}/evaluation`],
    ['vehicle activity', (f: Fixture) => `/vehicles/${f.vehicleId}/activity`],
    ['vehicle documents', (f: Fixture) => `/vehicles/${f.vehicleId}/documents`],
    ['driver', (f: Fixture) => `/drivers/${f.driverId}`],
    ['driver records', (f: Fixture) => `/drivers/${f.driverId}/compliance-records`],
  ])('returns 404 for another organisation’s %s id', async (_n, path) => {
    const c = await signIn(app, a.users.organisation_admin, a.orgId);
    const res = await c.get(path(b));
    expect(res.status).toBe(404);
  });

  it('cannot change another organisation’s records through ids in the body or URL', async () => {
    const c = await signIn(app, a.users.organisation_admin, a.orgId);
    expect((await c.post(`/compliance/records/${b.recordId}/verification`, { decision: 'verified' })).status).toBe(404);
    expect((await c.post(`/compliance/records/${b.recordId}/renew`, { reference: 'X', issueDate: '2027-01-01', expiryDate: '2028-01-01' })).status).toBe(404);
    expect((await c.put(`/vehicles/${a.vehicleId}/driver`, { driverId: b.driverId })).status).toBe(404);
    expect((await c.post('/vehicles/bulk/operational-status', { ids: [a.vehicleId, b.vehicleId], status: 'workshop' })).status).toBe(404);
    const rec = await c.post('/compliance/records', { category: 'insurance', vehicleId: b.vehicleId, driverId: null, reference: 'P', issueDate: '2026-01-01', expiryDate: '2027-01-01' });
    expect(rec.status).toBe(404);
    // Nothing in organisation B changed.
    const bRec = await db.complianceRecord.findUniqueOrThrow({ where: { id: b.recordId } });
    expect(bRec.verification).toBe('pending');
    expect(bRec.current).toBe(true);
    const bVehicle = await db.vehicle.findUniqueOrThrow({ where: { id: b.vehicleId } });
    expect(bVehicle.operationalStatus).toBe('in_operation');
  });

  it('cannot attach an upload to, or link, another organisation’s documents', async () => {
    const cb = await signIn(app, b.users.fleet_manager, b.orgId);
    const up = await cb.upload('/documents').field('category', 'licence_disc').field('vehicleId', b.vehicleId).attach('file', PDF, 'disc.pdf');
    expect(up.status).toBe(201);
    const ca = await signIn(app, a.users.compliance_manager, a.orgId);
    expect((await ca.post(`/documents/${up.body.data.id}/review`, { decision: 'verified' })).status).toBe(404);
    expect((await ca.post(`/documents/${up.body.data.id}/download-url`)).status).toBe(404);
    const link = await ca.post(`/compliance/records/${a.recordId}/correct`, { reference: 'LIC-1', issueDate: '2026-01-01', expiryDate: '2027-06-30', documentIds: [up.body.data.id] });
    expect(link.status).toBe(404);
    expect((await db.document.findUniqueOrThrow({ where: { id: up.body.data.id } })).recordId).toBeNull();
    const fa = await signIn(app, a.users.fleet_manager, a.orgId);
    const wrongVehicle = await fa.upload('/documents').field('category', 'licence_disc').field('vehicleId', b.vehicleId).attach('file', PDF, 'x.pdf');
    expect(wrongVehicle.status).toBe(404);
  });

  it('reads only its own audit trail', async () => {
    const c = await signIn(app, a.users.auditor, a.orgId);
    const res = await c.get('/audit?pageSize=200');
    expect(res.status).toBe(200);
    expect(res.body.data.every((e: { organisationId: string }) => e.organisationId === a.orgId)).toBe(true);
  });

  it('lists only the user’s own organisations', async () => {
    const c = await signIn(app, a.users.organisation_admin);
    const res = await c.get('/organisations/mine');
    expect(res.body.data.map((o: { id: string }) => o.id)).toEqual([a.orgId]);
  });
});
