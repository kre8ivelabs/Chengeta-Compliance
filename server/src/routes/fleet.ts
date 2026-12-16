import { Router } from 'express';
import { z } from 'zod';
import type { Db } from '../db.ts';
import { requirePermission, tenantOf } from '../context.ts';
import { writeAudit } from '../audit.ts';
import { auditDtos } from '../auditView.ts';
import { HttpError, invalid, notFound } from '../errors.ts';
import { chassisProblem } from '../../../src/domain/fleetImport.ts';
import { assertVehicleCapacity, assertWritable } from '../entitlements.ts';
import { evaluateDriver, evaluateVehicle, evaluationView, loadPolicy, recordView, withDocumentCounts } from '../evaluation.ts';
import { currentRecords, findDriver, findVehicle, summariseDrivers, summariseVehicles } from '../tenant.ts';
import { documentDto } from './documents.ts';
import { driverInput, newDriverInput, operationalStatus, parse, uuid, vehicleInput } from '../validation.ts';

const today = () => new Date().toISOString().slice(0, 10);

/** Vehicles and drivers. Every query is scoped to the caller's organisation. */
/** Chassis numbers are validated and unique within an organisation (when given). */
async function assertChassis(db: Db, orgId: string, chassis: string, exceptId: string | null) {
  if (!chassis) return;
  const problem = chassisProblem(chassis);
  if (problem) throw invalid('Check the chassis number.', { chassisNumber: [problem[0]!.toUpperCase() + problem.slice(1)] });
  const clash = await db.vehicle.findFirst({ where: { organisationId: orgId, chassisNumber: { equals: chassis.trim(), mode: 'insensitive' }, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { fleetNumber: true } });
  if (clash) throw new HttpError(409, 'conflict', 'Another vehicle already has this chassis number.', { chassisNumber: [`Already used by ${clash.fleetNumber}.`] });
}

export function fleetRoutes(db: Db): Router {
  const r = Router();

  // ---------- Vehicles ----------
  r.get('/vehicles', async (req, res) => {
    const { orgId } = tenantOf(req);
    const rows = await db.vehicle.findMany({ where: { organisationId: orgId }, orderBy: { fleetNumber: 'asc' } });
    res.json({ data: await summariseVehicles(db, orgId, rows, await loadPolicy(db, orgId)) });
  });

  r.get('/vehicles/:id', async (req, res) => {
    const { orgId } = tenantOf(req);
    const v = await findVehicle(db, orgId, req.params.id);
    const [summary] = await summariseVehicles(db, orgId, [v], await loadPolicy(db, orgId));
    res.json({ data: summary });
  });

  r.post('/vehicles', async (req, res) => {
    const t = requirePermission(req, 'vehicles.create');
    const input = parse(vehicleInput, req.body);
    await assertChassis(db, t.orgId, input.chassisNumber, null);
    await assertVehicleCapacity(db, t.orgId);
    if (input.driverId) await findDriver(db, t.orgId, input.driverId);
    const v = await db.vehicle.create({ data: { ...input, organisationId: t.orgId } });
    await writeAudit(db, req, { entity: 'vehicle', entityId: v.id, vehicleId: v.id, action: 'created', summary: 'added a vehicle to the fleet register:' });
    const [summary] = await summariseVehicles(db, t.orgId, [v], await loadPolicy(db, t.orgId));
    res.status(201).json({ data: summary });
  });

  r.put('/vehicles/:id', async (req, res) => {
    const t = requirePermission(req, 'vehicles.update');
    await assertWritable(db, t.orgId);
    const before = await findVehicle(db, t.orgId, req.params.id);
    const input = parse(vehicleInput, req.body);
    await assertChassis(db, t.orgId, input.chassisNumber, before.id);
    if (input.driverId) await findDriver(db, t.orgId, input.driverId);
    const v = await db.vehicle.update({ where: { id: before.id }, data: input });
    const changes = (['registration', 'department', 'operationalStatus', 'type'] as const)
      .filter((k) => before[k] !== v[k])
      .map((k) => ({ field: k, from: String(before[k]), to: String(v[k]) }));
    await writeAudit(db, req, { entity: 'vehicle', entityId: v.id, vehicleId: v.id, action: before.operationalStatus !== v.operationalStatus ? 'status_changed' : 'updated', summary: 'updated the fleet record for', changes });
    const [summary] = await summariseVehicles(db, t.orgId, [v], await loadPolicy(db, t.orgId));
    res.json({ data: summary });
  });

  r.post('/vehicles/bulk/operational-status', async (req, res) => {
    const t = requirePermission(req, 'vehicles.update');
    await assertWritable(db, t.orgId);
    const body = parse(z.object({ ids: z.array(uuid).min(1).max(500), status: operationalStatus }), req.body);
    const rows = await db.vehicle.findMany({ where: { organisationId: t.orgId, id: { in: body.ids } } });
    // All ids must belong to this organisation; a foreign id fails the whole request.
    if (rows.length !== new Set(body.ids).size) throw notFound('Vehicle');
    await db.$transaction(async (tx) => {
      await tx.vehicle.updateMany({ where: { organisationId: t.orgId, id: { in: body.ids } }, data: { operationalStatus: body.status } });
      for (const v of rows.filter((x) => x.operationalStatus !== body.status)) {
        await writeAudit(tx, req, { entity: 'vehicle', entityId: v.id, vehicleId: v.id, action: 'status_changed', summary: 'changed the operational status of', changes: [{ field: 'operationalStatus', from: v.operationalStatus, to: body.status }] });
      }
    });
    res.status(204).end();
  });

  r.put('/vehicles/:id/driver', async (req, res) => {
    const t = requirePermission(req, 'drivers.assign');
    await assertWritable(db, t.orgId);
    const { driverId } = parse(z.object({ driverId: uuid }), req.body);
    const v = await findVehicle(db, t.orgId, req.params.id);
    await findDriver(db, t.orgId, driverId);
    if (v.type === 'Trailer') throw new HttpError(422, 'invalid_assignment', 'Trailers are not assigned to drivers.');
    if (v.driverId !== driverId) {
      await db.$transaction(async (tx) => {
        if (v.driverId) await writeAudit(tx, req, { entity: 'vehicle', entityId: v.id, vehicleId: v.id, driverId: v.driverId, action: 'unassigned', summary: 'removed the driver assignment from' });
        await tx.vehicle.update({ where: { id: v.id }, data: { driverId } });
        await writeAudit(tx, req, { entity: 'vehicle', entityId: v.id, vehicleId: v.id, driverId, action: 'assigned', summary: 'assigned a driver to' });
      });
    }
    res.status(204).end();
  });

  r.delete('/vehicles/:id/driver', async (req, res) => {
    const t = requirePermission(req, 'drivers.assign');
    const v = await findVehicle(db, t.orgId, req.params.id);
    if (v.driverId) {
      await db.$transaction(async (tx) => {
        await tx.vehicle.update({ where: { id: v.id }, data: { driverId: null } });
        await writeAudit(tx, req, { entity: 'vehicle', entityId: v.id, vehicleId: v.id, driverId: v.driverId, action: 'unassigned', summary: 'removed the driver assignment from' });
      });
    }
    res.status(204).end();
  });

  r.get('/vehicles/:id/compliance-records', async (req, res) => {
    const { orgId } = tenantOf(req);
    const v = await findVehicle(db, orgId, req.params.id);
    const includeHistory = req.query.includeHistory === 'true';
    const rows = await db.complianceRecord.findMany({ where: { organisationId: orgId, vehicleId: v.id, ...(includeHistory ? {} : { current: true }) }, orderBy: { expiryDate: 'desc' } });
    const policy = await loadPolicy(db, orgId);
    res.json({ data: (await withDocumentCounts(db, orgId, rows)).map((x) => recordView(x, policy)) });
  });

  r.get('/vehicles/:id/evaluation', async (req, res) => {
    const { orgId } = tenantOf(req);
    const v = await findVehicle(db, orgId, req.params.id);
    const e = evaluateVehicle(v, await currentRecords(db, orgId, { vehicleId: v.id }), await loadPolicy(db, orgId));
    res.json({ data: evaluationView(e) });
  });

  r.get('/vehicles/:id/documents', async (req, res) => {
    const { orgId } = tenantOf(req);
    const v = await findVehicle(db, orgId, req.params.id);
    const docs = await db.document.findMany({ where: { organisationId: orgId, vehicleId: v.id, deletedAt: null }, orderBy: { uploadedAt: 'desc' } });
    res.json({ data: docs.map(documentDto) });
  });

  r.get('/vehicles/:id/activity', async (req, res) => {
    const { orgId } = tenantOf(req);
    const v = await findVehicle(db, orgId, req.params.id);
    const rows = await db.auditEvent.findMany({ where: { organisationId: orgId, vehicleId: v.id }, orderBy: { at: 'desc' }, take: 200 });
    res.json({ data: await auditDtos(db, orgId, rows) });
  });

  // ---------- Drivers ----------
  r.get('/drivers', async (req, res) => {
    const { orgId } = tenantOf(req);
    const rows = await db.driver.findMany({ where: { organisationId: orgId }, orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }] });
    res.json({ data: await summariseDrivers(db, orgId, rows, await loadPolicy(db, orgId)) });
  });

  r.get('/drivers/:id', async (req, res) => {
    const { orgId } = tenantOf(req);
    const d = await findDriver(db, orgId, req.params.id);
    const [summary] = await summariseDrivers(db, orgId, [d], await loadPolicy(db, orgId));
    res.json({ data: summary });
  });

  r.post('/drivers', async (req, res) => {
    const t = requirePermission(req, 'drivers.create');
    await assertWritable(db, t.orgId);
    const { licenceExpiry, defensiveDrivingExpiry, medicalCertificateExpiry, ...fields } = parse(newDriverInput, req.body);
    const d = await db.$transaction(async (tx) => {
      const d = await tx.driver.create({ data: { ...fields, organisationId: t.orgId } });
      // Captured expiries start as pending verification; capture is not verification.
      const add = (category: string, expiryDate: string, issuer: string, reference: string) =>
        tx.complianceRecord.create({ data: { organisationId: t.orgId, driverId: d.id, category, reference, issuer, issueDate: today(), expiryDate, officer: t.auth.name } });
      await add('driver_licence', licenceExpiry, 'Central Vehicle Registry (CVR)', d.licenceNumber);
      if (defensiveDrivingExpiry) await add('defensive_driving', defensiveDrivingExpiry, 'Traffic Safety Council of Zimbabwe', 'To be captured');
      if (medicalCertificateExpiry) await add('medical_certificate', medicalCertificateExpiry, 'Registered medical practitioner', 'To be captured');
      await writeAudit(tx, req, { entity: 'driver', entityId: d.id, driverId: d.id, action: 'created', summary: 'added a driver to the directory:' });
      return d;
    });
    const [summary] = await summariseDrivers(db, t.orgId, [d], await loadPolicy(db, t.orgId));
    res.status(201).json({ data: summary });
  });

  r.put('/drivers/:id', async (req, res) => {
    const t = requirePermission(req, 'drivers.update');
    await assertWritable(db, t.orgId);
    const before = await findDriver(db, t.orgId, req.params.id);
    const input = parse(driverInput, req.body);
    const d = await db.driver.update({ where: { id: before.id }, data: input });
    await writeAudit(db, req, { entity: 'driver', entityId: d.id, driverId: d.id, action: before.status !== d.status ? 'status_changed' : 'updated', summary: 'updated the driver record for' });
    const [summary] = await summariseDrivers(db, t.orgId, [d], await loadPolicy(db, t.orgId));
    res.json({ data: summary });
  });

  r.get('/drivers/:id/compliance-records', async (req, res) => {
    const { orgId } = tenantOf(req);
    const d = await findDriver(db, orgId, req.params.id);
    const rows = await db.complianceRecord.findMany({ where: { organisationId: orgId, driverId: d.id }, orderBy: { expiryDate: 'desc' } });
    const policy = await loadPolicy(db, orgId);
    res.json({ data: (await withDocumentCounts(db, orgId, rows)).map((x) => recordView(x, policy)) });
  });

  r.get('/drivers/:id/evaluation', async (req, res) => {
    const { orgId } = tenantOf(req);
    const d = await findDriver(db, orgId, req.params.id);
    res.json({ data: evaluationView(evaluateDriver(d, await currentRecords(db, orgId, { driverId: d.id }), await loadPolicy(db, orgId))) });
  });

  r.get('/drivers/:id/documents', async (req, res) => {
    const { orgId } = tenantOf(req);
    const d = await findDriver(db, orgId, req.params.id);
    const docs = await db.document.findMany({ where: { organisationId: orgId, driverId: d.id, deletedAt: null }, orderBy: { uploadedAt: 'desc' } });
    res.json({ data: docs.map(documentDto) });
  });

  r.get('/drivers/:id/activity', async (req, res) => {
    const { orgId } = tenantOf(req);
    const d = await findDriver(db, orgId, req.params.id);
    const rows = await db.auditEvent.findMany({ where: { organisationId: orgId, driverId: d.id }, orderBy: { at: 'desc' }, take: 200 });
    res.json({ data: await auditDtos(db, orgId, rows) });
  });

  return r;
}
