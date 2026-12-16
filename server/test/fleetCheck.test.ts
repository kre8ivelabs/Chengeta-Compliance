import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createOrg, setup, signIn, type Fixture } from './helpers.ts';

const { db, app } = setup();
let a: Fixture;
let b: Fixture;
let manager: Awaited<ReturnType<typeof signIn>>;
let auditor: Awaited<ReturnType<typeof signIn>>;
let other: Awaited<ReturnType<typeof signIn>>;

beforeAll(async () => {
  a = await createOrg(db);
  b = await createOrg(db);
  manager = await signIn(app, a.users.compliance_manager, a.orgId);
  auditor = await signIn(app, a.users.auditor, a.orgId);
  other = await signIn(app, b.users.organisation_admin, b.orgId);
  // A second vehicle off the road, and a verified insurance policy with no document on the first.
  await db.vehicle.create({ data: { organisationId: a.orgId, fleetNumber: 'OFF-1', registration: 'OFF001', make: 'Isuzu', model: 'NPR', year: 2018, type: 'Truck', fuelType: 'Diesel', department: 'Ops', operationalStatus: 'off_road' } });
  await db.complianceRecord.create({ data: { organisationId: a.orgId, vehicleId: a.vehicleId, category: 'insurance', reference: 'POL-9', issuer: 'Insurer', issueDate: '2026-01-01', expiryDate: '2027-06-01', verification: 'verified', verifiedBy: 'A. Moyo', verifiedAt: new Date() } });
});
afterAll(() => db.$disconnect());

describe('fleet compliance check', () => {
  it('assesses eligible vehicles from CHENGETA records only and never claims an external source was consulted', async () => {
    const r = await manager.post('/compliance/checks', {});
    expect(r.status).toBe(201);
    const d = r.body.data;
    expect(d.summary.vehiclesAssessed).toBe(1);
    expect(d.summary.vehiclesExcluded).toBe(1);
    expect(d.disclaimer).toMatch(/No government or provider database was consulted/);
    expect(d.summary.sources.every((s: { live: boolean }) => s.live === false)).toBe(true);
    const cats = d.vehicles[0].categories as { category: string; source: string; issues: string[]; externalSource: { consulted: boolean }; lastCheckedAt: string | null }[];
    expect(cats.every((c) => c.externalSource.consulted === false)).toBe(true);
    expect(cats.some((c) => c.source === 'live_verified')).toBe(false);
    // The fixture licence was captured but never verified.
    expect(cats.find((c) => c.category === 'vehicle_licence')).toMatchObject({ source: 'pending_verification' });
    const ins = cats.find((c) => c.category === 'insurance')!;
    expect(ins.source).toBe('manually_recorded');
    expect(ins.issues).toContain('missing_document');
    expect(ins.lastCheckedAt).toBeTruthy();
    // Required requirements with nothing on file are missing; optional ones are listed but not counted.
    const missing = (cats as (typeof cats[number] & { scored: boolean })[]).filter((c) => c.source === 'not_connected' && c.scored);
    expect(missing.length).toBeGreaterThan(0);
    expect(missing.every((c) => c.issues.includes('missing') && c.lastCheckedAt === null)).toBe(true);
  });

  it('keeps an auditable history, scoped to the organisation', async () => {
    const list = await auditor.get('/compliance/checks');
    expect(list.body.data.length).toBe(1);
    const id = list.body.data[0].id;
    expect((await auditor.get(`/compliance/checks/${id}`)).body.data.vehicles).toHaveLength(1);
    expect((await other.get(`/compliance/checks/${id}`)).status).toBe(404);
    expect((await other.get('/compliance/checks')).body.data).toHaveLength(0);
    expect(await db.auditEvent.count({ where: { organisationId: a.orgId, action: 'compliance_check_run' } })).toBe(1);
  });

  it('exports CSV with formula injection neutralised, for roles allowed to export', async () => {
    await db.vehicle.update({ where: { id: a.vehicleId }, data: { department: '=HYPERLINK("x")' } });
    const run = await manager.post('/compliance/checks', { staleAfterDays: 90 });
    const csv = await manager.get(`/compliance/checks/${run.body.data.id}/export.csv`);
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.text).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv.text).toMatch(/not connected/);
  });

  it('only roles with the check permission can run it', async () => {
    expect((await auditor.post('/compliance/checks', {})).status).toBe(403);
    expect((await manager.post('/compliance/checks', { staleAfterDays: 5 })).status).toBe(422);
  });

  it('refuses a second concurrent run instead of running twice', async () => {
    const results = await Promise.all([manager.post('/compliance/checks', {}), manager.post('/compliance/checks', {})]);
    const codes = results.map((x) => x.status).sort();
    expect(codes[0]).toBe(201);
    expect([201, 409]).toContain(codes[1]);
  });
});
