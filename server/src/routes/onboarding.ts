import { Router } from 'express';
import { z } from 'zod';
import type { Db } from '../db.ts';
import type { Prisma } from '../../generated/client.ts';
import { requirePermission, tenantOf } from '../context.ts';
import { writeAudit } from '../audit.ts';
import { forbidden, invalid, notFound } from '../errors.ts';
import { loadSettings } from '../evaluation.ts';
import { parse, uuid } from '../validation.ts';
import { serial } from '../payments/engine.ts';
import { assertCapacity, assertWritable, loadSubscription } from '../commercial.ts';
import { applyColumnMapping, failedRowsCsv, parseDriverImport, parseVehicleImport } from '../../../src/domain/fleetImport.ts';
import type { FleetImportResult, FleetImportRow, ImportBatchSummary, ImportKind, OnboardingState } from '../../../src/types/commercial.ts';
import type { NewDriverInput, VehicleInput } from '../../../src/types/fleet.ts';
import type { OrganisationSettings } from '../../../src/types/settings.ts';

const today = () => new Date().toISOString().slice(0, 10);
const ALL_DONE: OnboardingState = { completedSteps: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], skippedSteps: [], completedAt: null };

const importBody = z.object({
  csv: z.string().min(1, 'The file is empty.').max(2_000_000, 'The file is larger than 2 MB. Split it into smaller files.'),
  dryRun: z.boolean().default(true),
  fileName: z.string().trim().max(200).default(''),
  mapping: z.record(z.string().max(60), z.string().max(120)).optional(),
});

function batchDto(b: { id: string; kind: string; fileName: string; totalRows: number; created: number; duplicates: number; invalid: number; createdBy: string; createdAt: Date }): ImportBatchSummary {
  return { id: b.id, kind: b.kind as ImportKind, fileName: b.fileName, totalRows: b.totalRows, created: b.created, duplicates: b.duplicates, invalid: b.invalid, createdBy: b.createdBy, createdAt: b.createdAt.toISOString() };
}

/** Onboarding progress, CSV imports and import history. Mounted behind requireTenant. */
export function onboardingRoutes(db: Db): Router {
  const r = Router();

  const view = async (orgId: string) => {
    const settings = await loadSettings(db, orgId);
    const state = settings.onboarding ?? { ...ALL_DONE, completedAt: settings.updatedAt };
    const [invitedUsers, vehicles, drivers, recordsCaptured, sub] = await Promise.all([
      db.membership.count({ where: { organisationId: orgId, role: { not: 'organisation_admin' } } }),
      db.vehicle.count({ where: { organisationId: orgId } }),
      db.driver.count({ where: { organisationId: orgId } }),
      db.complianceRecord.count({ where: { organisationId: orgId } }),
      loadSubscription(db, orgId),
    ]);
    return { state, facts: { invitedUsers, vehicles, drivers, recordsCaptured, planChosen: !!sub, complianceConfigured: state.completedSteps.includes(10) } };
  };

  r.get('/onboarding', async (req, res) => {
    const { orgId } = tenantOf(req);
    res.json({ data: await view(orgId) });
  });

  /** Saves progress so onboarding can be resumed later. Steps 1–6 happen during registration. */
  r.post('/onboarding/steps/:step', async (req, res) => {
    const t = requirePermission(req, 'organisation.settings.manage');
    if (t.support) throw forbidden('Support access is read-only.');
    const step = parse(z.coerce.number().int().min(7, 'Unknown step.').max(11, 'Unknown step.'), req.params.step);
    const { outcome } = parse(z.object({ outcome: z.enum(['done', 'skipped']) }), req.body);
    await serial(db, async (tx) => {
      const row = await tx.organisationSettings.findUnique({ where: { organisationId: t.orgId } });
      const settings = (row?.data as unknown as OrganisationSettings) ?? (await loadSettings(db, t.orgId));
      const st: OnboardingState = settings.onboarding ?? { completedSteps: [], skippedSteps: [], completedAt: null };
      st.completedSteps = [...new Set([...st.completedSteps.filter((s) => s !== step), ...(outcome === 'done' ? [step] : [])])].sort((a, b) => a - b);
      st.skippedSteps = [...new Set([...st.skippedSteps.filter((s) => s !== step), ...(outcome === 'skipped' ? [step] : [])])].sort((a, b) => a - b);
      if (step === 11 && outcome === 'done') st.completedAt = new Date().toISOString();
      const next = { ...settings, onboarding: st };
      await tx.organisationSettings.upsert({ where: { organisationId: t.orgId }, create: { organisationId: t.orgId, data: next as unknown as Prisma.InputJsonValue, updatedBy: t.auth.name }, update: { data: next as unknown as Prisma.InputJsonValue } });
      if (step === 11 && outcome === 'done') await writeAudit(tx, req, { entity: 'organisation', entityId: t.orgId, action: 'settings_changed', summary: 'completed onboarding.' });
    });
    res.json({ data: await view(t.orgId) });
  });

  /**
   * Validates a vehicle or driver CSV (dryRun) or imports it. Rows are checked
   * against the register inside the same serializable transaction that
   * creates them, so concurrent imports cannot create duplicates. Only valid
   * rows are created; everything else is kept in the import history with the
   * reason, and can be downloaded for correction.
   */
  r.post('/imports/:kind', async (req, res) => {
    const kind = parse(z.enum(['vehicles', 'drivers']), req.params.kind) as ImportKind;
    const t = requirePermission(req, kind === 'vehicles' ? 'vehicles.create' : 'drivers.create');
    if (t.support) throw forbidden('Support access is read-only.');
    const body = parse(importBody, req.body);
    let csv: string;
    try {
      csv = applyColumnMapping(body.csv, kind, body.mapping);
    } catch (e) {
      throw invalid((e as Error).message, { mapping: [(e as Error).message] });
    }
    if (!body.dryRun) await assertWritable(db, t.orgId);
    const settings = await loadSettings(db, t.orgId);

    const validate = async (tx: Db | Parameters<Parameters<typeof serial>[1]>[0]) => {
      try {
        if (kind === 'vehicles') {
          const existing = await tx.vehicle.findMany({ where: { organisationId: t.orgId }, select: { fleetNumber: true, registration: true, chassisNumber: true } });
          return parseVehicleImport(csv, existing, { enabledTypes: settings.enabledVehicleTypes, currentYear: new Date().getFullYear() });
        }
        const existing = await tx.driver.findMany({ where: { organisationId: t.orgId }, select: { employeeNumber: true, licenceNumber: true } });
        return parseDriverImport(csv, existing, today());
      } catch (e) {
        throw invalid((e as Error).message);
      }
    };

    if (body.dryRun) {
      const parsed = await validate(db);
      if (kind === 'vehicles' && parsed.accepted.length) await assertCapacity(db, t.orgId, { vehicles: parsed.accepted.length });
      const result: FleetImportResult = { kind, dryRun: true, rows: parsed.rows, created: 0, counts: parsed.counts, batchId: null };
      res.json({ data: result });
      return;
    }

    const preview = await validate(db);
    if (kind === 'vehicles' && preview.accepted.length) await assertCapacity(db, t.orgId, { vehicles: preview.accepted.length });
    const result = await serial(db, async (tx) => {
      const parsed = await validate(tx);
      let created = 0;
      if (kind === 'vehicles') {
        for (const v of parsed.accepted as VehicleInput[]) {
          await tx.vehicle.create({ data: { ...v, organisationId: t.orgId, driverId: null } });
          created++;
        }
      } else {
        for (const input of parsed.accepted as NewDriverInput[]) {
          const { licenceExpiry, defensiveDrivingExpiry, medicalCertificateExpiry, ...fields } = input;
          const d = await tx.driver.create({ data: { ...fields, organisationId: t.orgId } });
          // Captured expiries start as pending verification; importing is not verification.
          const add = (category: string, expiryDate: string, issuer: string, reference: string) =>
            tx.complianceRecord.create({ data: { organisationId: t.orgId, driverId: d.id, category, reference, issuer, issueDate: today(), expiryDate, officer: t.auth.name, details: { source: 'import' } } });
          await add('driver_licence', licenceExpiry, 'Central Vehicle Registry (CVR)', d.licenceNumber);
          if (defensiveDrivingExpiry) await add('defensive_driving', defensiveDrivingExpiry, 'Traffic Safety Council of Zimbabwe', 'To be captured');
          if (medicalCertificateExpiry) await add('medical_certificate', medicalCertificateExpiry, 'Registered medical practitioner', 'To be captured');
          created++;
        }
      }
      const failed: FleetImportRow[] = parsed.rows.filter((x) => x.status !== 'valid');
      const batch = await tx.importBatch.create({
        data: {
          organisationId: t.orgId,
          kind,
          fileName: body.fileName,
          mapping: (body.mapping ?? undefined) as Prisma.InputJsonValue | undefined,
          totalRows: parsed.rows.length,
          created,
          duplicates: parsed.counts.duplicate,
          invalid: parsed.counts.invalid,
          failedRows: failed as unknown as Prisma.InputJsonValue,
          createdById: t.auth.userId,
          createdBy: t.auth.name,
        },
      });
      const noun = kind === 'vehicles' ? 'vehicle' : 'driver';
      await writeAudit(tx, req, { entity: noun, entityId: batch.id, action: 'imported', summary: `imported ${created} ${noun}${created === 1 ? '' : 's'} from CSV${body.fileName ? ` (${body.fileName})` : ''}; ${failed.length} row${failed.length === 1 ? '' : 's'} not imported.` });
      return { kind, dryRun: false, rows: parsed.rows, created, counts: parsed.counts, batchId: batch.id } satisfies FleetImportResult;
    });
    res.status(201).json({ data: result });
  });

  r.get('/imports', async (req, res) => {
    const { orgId } = tenantOf(req);
    const q = parse(z.object({ kind: z.enum(['vehicles', 'drivers']).optional() }), req.query);
    const rows = await db.importBatch.findMany({ where: { organisationId: orgId, ...(q.kind ? { kind: q.kind } : {}) }, orderBy: { createdAt: 'desc' }, take: 100 });
    res.json({ data: rows.map(batchDto) });
  });

  r.get('/imports/:id', async (req, res) => {
    const { orgId } = tenantOf(req);
    const b = await db.importBatch.findFirst({ where: { id: parse(uuid, req.params.id), organisationId: orgId } });
    if (!b) throw notFound('Import');
    res.json({ data: { ...batchDto(b), failedRows: b.failedRows as unknown as FleetImportRow[] } });
  });

  /** The rows that were not imported, as CSV, with their reasons. */
  r.get('/imports/:id/failed-rows.csv', async (req, res) => {
    const { orgId } = tenantOf(req);
    const b = await db.importBatch.findFirst({ where: { id: parse(uuid, req.params.id), organisationId: orgId } });
    if (!b) throw notFound('Import');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="import-${b.kind}-${b.createdAt.toISOString().slice(0, 10)}-not-imported.csv"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(failedRowsCsv(b.kind as ImportKind, b.failedRows as unknown as FleetImportRow[]));
  });

  return r;
}
