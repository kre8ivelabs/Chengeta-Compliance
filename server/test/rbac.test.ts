import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createOrg, setup, signIn, vehicleBody, type Fixture } from './helpers.ts';
import type { OrganisationRole } from '../../src/types/auth.ts';

const { app, db } = setup();
let f: Fixture;
beforeAll(async () => {
  f = await createOrg(db);
});
afterAll(() => db.$disconnect());

const ALL: OrganisationRole[] = ['organisation_admin', 'compliance_manager', 'fleet_manager', 'finance_officer', 'operations_manager', 'auditor'];
let n = 0;

describe('role-based access on the server', () => {
  it.each(ALL)('vehicle creation for %s follows the permission matrix', async (role) => {
    const c = await signIn(app, f.users[role], f.orgId);
    const res = await c.post('/vehicles', vehicleBody(`${role.slice(0, 3)}${n++}`));
    const allowed = ['organisation_admin', 'fleet_manager', 'operations_manager'].includes(role);
    expect(res.status).toBe(allowed ? 201 : 403);
  });

  it.each(ALL)('record verification for %s needs compliance:verify', async (role) => {
    const c = await signIn(app, f.users[role], f.orgId);
    const res = await c.post(`/compliance/records/${f.recordId}/verification`, { decision: 'rejected', reason: 'Test of permissions' });
    expect(res.status).toBe(['organisation_admin', 'compliance_manager'].includes(role) ? 200 : 403);
  });

  it('the auditor can read but not change anything', async () => {
    const c = await signIn(app, f.users.auditor, f.orgId);
    expect((await c.get('/vehicles')).status).toBe(200);
    expect((await c.get('/audit')).status).toBe(200);
    expect((await c.put(`/vehicles/${f.vehicleId}`, vehicleBody('aud'))).status).toBe(403);
    expect((await c.patch('/settings', { patch: { departments: ['X'] }, summary: 'try it' })).status).toBe(403);
    expect((await c.del(`/vehicles/${f.vehicleId}/driver`)).status).toBe(403);
  });

  it('only auditors and administrators read the audit trail', async () => {
    for (const role of ALL) {
      const c = await signIn(app, f.users[role], f.orgId);
      expect((await c.get('/audit')).status, role).toBe(['organisation_admin', 'auditor', 'compliance_manager'].includes(role) ? 200 : 403);
    }
  });

  it('capturing a record as verified needs verify permission too', async () => {
    const c = await signIn(app, f.users.fleet_manager, f.orgId);
    const res = await c.post('/compliance/records', { category: 'insurance', vehicleId: f.vehicleId, driverId: null, reference: 'P-1', issueDate: '2026-01-01', expiryDate: '2027-01-01', verified: true });
    expect(res.status).toBe(403);
    const ok = await c.post('/compliance/records', { category: 'insurance', vehicleId: f.vehicleId, driverId: null, reference: 'P-1', issueDate: '2026-01-01', expiryDate: '2028-01-01' });
    expect(ok.status).toBe(201);
    // Capture is never verification.
    expect(ok.body.data.verification).toBe('pending');
    expect(ok.body.data.status).toBe('pending');
  });

  it('unauthenticated requests get 401', async () => {
    const { default: request } = await import('supertest');
    const res = await request(app).get('/api/v1/vehicles').set('X-Organisation-Id', f.orgId);
    expect(res.status).toBe(401);
  });
});
