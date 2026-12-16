import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createOrg, setup, signIn } from './helpers.ts';

const { db, app } = setup();

const header = 'Fleet No,Reg,make,model,year,vehicle_type,department,chassis_number';

describe('vehicle CSV import', () => {
  it('maps columns, previews and reports duplicates and invalid rows without creating anything', async () => {
    const f = await createOrg(db);
    const existing = await db.vehicle.findUniqueOrThrow({ where: { id: f.vehicleId } });
    await db.vehicle.update({ where: { id: f.vehicleId }, data: { chassisNumber: 'AHTFR22G300123456' } });
    const csv = [
      header,
      'FL-100,ABC 1001,Isuzu,NPR,2021,Truck,Ops,',
      `${existing.fleetNumber},ABC 1002,Isuzu,NPR,2021,Truck,Ops,`, // existing fleet number
      `FL-101,${existing.registration},Isuzu,NPR,2021,Truck,Ops,`, // existing registration
      'FL-100,ABC 1003,Isuzu,NPR,2021,Truck,Ops,', // fleet number repeated in file
      'FL-102,ABC-1001,Isuzu,NPR,2021,Truck,Ops,', // registration repeated in file (normalised)
      'FL-103,ABC 1004,Isuzu,NPR,2021,Truck,Ops,AHTFR22G3OO123456', // VIN with O
      'FL-104,ABC 1005,Isuzu,NPR,2021,Truck,Ops,ahtfr22g300123456', // existing chassis
      'FL-105,ABC 1006,Isuzu,NPR,1900,Spaceship,Ops,', // invalid year and type
    ].join('\n');
    const fleet = await signIn(app, f.users.fleet_manager, f.orgId);
    const res = await fleet.post('/imports/vehicles', { csv, dryRun: true, mapping: { fleet_number: 'Fleet No', registration: 'Reg' } });
    expect(res.status).toBe(200);
    const rows = res.body.data.rows as { line: number; status: string; messages: string[]; values: Record<string, string> }[];
    expect(rows.map((r) => r.status)).toEqual(['valid', 'duplicate', 'duplicate', 'duplicate', 'duplicate', 'invalid', 'duplicate', 'invalid']);
    expect(rows[1]!.messages[0]).toMatch(/fleet number is already registered/);
    expect(rows[2]!.messages[0]).toMatch(/registration is already registered/);
    expect(rows[4]!.messages[0]).toMatch(/registration number earlier in this file/);
    expect(rows[5]!.messages.join(' ')).toMatch(/I, O or Q/);
    expect(rows[6]!.messages[0]).toMatch(/chassis number is already registered/);
    expect(rows[0]!.values.fleet_number).toBe('FL-100');
    expect(res.body.data.counts).toEqual({ valid: 1, duplicate: 5, invalid: 2 });
    expect(await db.vehicle.count({ where: { organisationId: f.orgId } })).toBe(1);
    expect(await db.importBatch.count({ where: { organisationId: f.orgId } })).toBe(0);

    const badMap = await fleet.post('/imports/vehicles', { csv, dryRun: true, mapping: { fleet_number: 'No Such Column' } });
    expect(badMap.status).toBe(422);
  });

  it('imports only valid rows, keeps history and offers the failed rows for download', async () => {
    const f = await createOrg(db);
    const csv = ['fleet_number,registration,make,model,year,vehicle_type,department', 'IM-1,IMP 001,Toyota,Hilux,2022,Truck,Ops', 'IM-1,IMP 002,Toyota,Hilux,2022,Truck,Ops', 'IM-3,IMP 003,Toyota,Hilux,2022,Truck,'].join('\n');
    const admin = await signIn(app, f.users.organisation_admin, f.orgId);
    const res = await admin.post('/imports/vehicles', { csv, dryRun: false, fileName: 'fleet.csv' });
    expect(res.status).toBe(201);
    expect(res.body.data.created).toBe(1);
    expect(res.body.data.batchId).toBeTruthy();
    expect(await db.vehicle.count({ where: { organisationId: f.orgId } })).toBe(2);
    // Re-importing the same file creates nothing new.
    const again = await admin.post('/imports/vehicles', { csv, dryRun: false, fileName: 'fleet.csv' });
    expect(again.body.data.created).toBe(0);

    const history = await admin.get('/imports?kind=vehicles');
    expect(history.body.data).toHaveLength(2);
    expect(history.body.data[1]).toMatchObject({ fileName: 'fleet.csv', totalRows: 3, created: 1, duplicates: 1, invalid: 1 });
    const failed = await admin.get(`/imports/${res.body.data.batchId}/failed-rows.csv`);
    expect(failed.status).toBe(200);
    expect(failed.headers['content-type']).toMatch(/text\/csv/);
    expect(failed.text.split('\n')[0]).toMatch(/^line,status,reasons,fleet_number/);
    expect(failed.text).toMatch(/department is required/);
    expect(failed.text).toMatch(/IM-1,IMP 002/);

    // Another organisation cannot read this history by id.
    const other = await createOrg(db);
    const outsider = await signIn(app, other.users.organisation_admin, other.orgId);
    expect((await outsider.get(`/imports/${res.body.data.batchId}`)).status).toBe(404);
    expect((await outsider.get(`/imports/${res.body.data.batchId}/failed-rows.csv`)).status).toBe(404);
    expect((await outsider.get('/imports')).body.data).toHaveLength(0);
    // Import history is append-only.
    await expect(db.importBatch.update({ where: { id: res.body.data.batchId }, data: { created: 99 } })).rejects.toThrow();
  });

  it('enforces permissions and plan limits', async () => {
    const f = await createOrg(db, { maxVehicles: 2 });
    const csv = ['fleet_number,registration,make,model,year,vehicle_type,department', 'L-1,LIM 001,Isuzu,NPR,2020,Truck,Ops', 'L-2,LIM 002,Isuzu,NPR,2020,Truck,Ops'].join('\n');
    const auditor = await signIn(app, f.users.auditor, f.orgId);
    expect((await auditor.post('/imports/vehicles', { csv, dryRun: true })).status).toBe(403);
    const admin = await signIn(app, f.users.organisation_admin, f.orgId);
    const res = await admin.post('/imports/vehicles', { csv, dryRun: false });
    expect(res.status).toBe(402);
    expect(res.body.code).toBe('plan_limit');
    expect(await db.vehicle.count({ where: { organisationId: f.orgId } })).toBe(1);
  });

  it('creates no duplicates when the same import runs twice at once', async () => {
    const f = await createOrg(db);
    const csv = ['fleet_number,registration,make,model,year,vehicle_type,department', 'C-1,CON 001,Isuzu,NPR,2020,Truck,Ops', 'C-2,CON 002,Isuzu,NPR,2020,Truck,Ops'].join('\n');
    const a = await signIn(app, f.users.organisation_admin, f.orgId);
    const b = await signIn(app, f.users.fleet_manager, f.orgId);
    const results = await Promise.all([a.post('/imports/vehicles', { csv, dryRun: false }), b.post('/imports/vehicles', { csv, dryRun: false })]);
    expect(results.every((r) => r.status === 201 || r.status === 409)).toBe(true);
    expect(await db.vehicle.count({ where: { organisationId: f.orgId, fleetNumber: { startsWith: 'C-' } } })).toBe(2);
  });

  it('validates chassis numbers on manual vehicle entry', async () => {
    const f = await createOrg(db);
    const admin = await signIn(app, f.users.organisation_admin, f.orgId);
    const base = { fleetNumber: `M-${randomUUID().slice(0, 4)}`, registration: `MAN${randomUUID().slice(0, 4)}`, make: 'Toyota', model: 'Hilux', year: 2022, type: 'Light commercial vehicle', fuelType: 'Diesel', department: 'Ops' };
    expect((await admin.post('/vehicles', { ...base, chassisNumber: 'JTFIIQ1234567890O' })).status).toBe(422);
    expect((await admin.post('/vehicles', { ...base, chassisNumber: 'JTFBB12345A678901' })).status).toBe(201);
    const dup = await admin.post('/vehicles', { ...base, fleetNumber: 'M-other', registration: 'MANOTHER', chassisNumber: 'jtfbb12345a678901' });
    expect(dup.status).toBe(409);
    expect(dup.body.details.chassisNumber).toBeDefined();
  });
});

describe('driver CSV import', () => {
  it('validates driver records and creates captured (pending) licence records', async () => {
    const f = await createOrg(db);
    const csv = [
      'employee_number,first_name,last_name,licence_number,licence_classes,licence_expiry,department,hire_date,email',
      'D-1,Rudo,Driver,LIC-0001,2;4,2028-01-31,Ops,2021-01-01,rudo@test.example',
      'D-2,Bad,Class,LIC-0002,9,2028-01-31,Ops,2021-01-01,',
      'D-3,Bad,Date,LIC-0003,4,31/01/2028,Ops,2021-01-01,',
      'D-4,Future,Hire,LIC-0004,4,2028-01-31,Ops,2999-01-01,',
      'D-5,Bad,Email,LIC-0005,4,2028-01-31,Ops,2021-01-01,not-an-email',
      'D-6,Same,Licence,LIC-0001,4,2028-01-31,Ops,2021-01-01,',
    ].join('\n');
    const admin = await signIn(app, f.users.organisation_admin, f.orgId);
    const res = await admin.post('/imports/drivers', { csv, dryRun: false });
    expect(res.status).toBe(201);
    expect(res.body.data.rows.map((r: { status: string }) => r.status)).toEqual(['valid', 'invalid', 'invalid', 'invalid', 'invalid', 'duplicate']);
    expect(res.body.data.created).toBe(1);
    const d = await db.driver.findFirstOrThrow({ where: { organisationId: f.orgId, employeeNumber: 'D-1' } });
    const recs = await db.complianceRecord.findMany({ where: { organisationId: f.orgId, driverId: d.id } });
    expect(recs).toHaveLength(1);
    expect(recs[0]!.verification).toBe('pending');
  });
});
