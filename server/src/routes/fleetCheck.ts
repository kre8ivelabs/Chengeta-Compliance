import { Router, type Request } from 'express';
import { z } from 'zod';
import type { Db } from '../db.ts';
import type { ComplianceCheck as CheckRow, Prisma } from '../../generated/client.ts';
import { requirePermission, tenantOf } from '../context.ts';
import { writeAudit } from '../audit.ts';
import { HttpError, notFound } from '../errors.ts';
import { assertModule } from '../commercial.ts';
import { loadPolicy } from '../evaluation.ts';
import { liveCategories } from '../integrationStatus.ts';
import { parse } from '../validation.ts';
import { fleetCheckCsv, runFleetCheck, type CheckRecord, type CheckResult, type CheckSummary, type VehicleFinding } from '../../../src/domain/fleetCheck.ts';
import { vehicleRequirementLevels } from '../../../src/domain/compliance/policy.ts';
import { COMPLIANCE_CATEGORY_LABEL } from '../../../src/domain/labels.ts';
import type { ComplianceCategory, RequirementLevel, VehicleType } from '../../../src/types/compliance.ts';
import { FLEET_CHECK_DISCLAIMER } from '../../../src/types/fleetCheck.ts';

const labelOf = (c: ComplianceCategory) => COMPLIANCE_CATEGORY_LABEL[c];

const runInput = z.object({
  includeOffRoad: z.boolean().default(false),
  staleAfterDays: z.number().int().min(30).max(1825).default(365),
});

export interface CheckDto {
  id: string;
  status: string;
  trigger: string;
  ranBy: string;
  startedAt: string;
  completedAt: string | null;
  options: { includeOffRoad: boolean; staleAfterDays: number };
  summary: CheckSummary;
  /** Plain statement shown with every check result. */
  disclaimer: string;
}

export const CHECK_DISCLAIMER = FLEET_CHECK_DISCLAIMER;

export function checkDto(c: CheckRow): CheckDto {
  return {
    id: c.id,
    status: c.status,
    trigger: c.trigger,
    ranBy: c.ranBy,
    startedAt: c.startedAt.toISOString(),
    completedAt: c.completedAt?.toISOString() ?? null,
    options: c.options as CheckDto['options'],
    summary: c.summary as unknown as CheckSummary,
    disclaimer: CHECK_DISCLAIMER,
  };
}

/** Runs and stores a check. Shared by the web routes and the Enterprise API. */
export async function performFleetCheck(db: Db, orgId: string, actor: { name: string; userId: string | null; trigger: 'web' | 'api' }, options: z.infer<typeof runInput>, req: Request) {
  return db.$transaction(
    async (tx) => {
      // One check at a time per organisation; a second request while one runs is refused, not run twice.
      const [lock] = await tx.$queryRaw<{ ok: boolean }[]>`SELECT pg_try_advisory_xact_lock(hashtext(${'check:' + orgId})) AS ok`;
      if (!lock?.ok) throw new HttpError(409, 'check_running', 'A fleet compliance check is already running for this organisation.');
      return runAndStore(tx, db, orgId, actor, options, req);
    },
    { timeout: 120_000, maxWait: 10_000 },
  );
}

async function runAndStore(tx: Prisma.TransactionClient, db: Db, orgId: string, actor: { name: string; userId: string | null; trigger: 'web' | 'api' }, options: z.infer<typeof runInput>, req: Request) {
  const [vehicles, recordRows, docs, policy, live] = await Promise.all([
    tx.vehicle.findMany({ where: { organisationId: orgId } }),
    tx.complianceRecord.findMany({ where: { organisationId: orgId, current: true, vehicleId: { not: null } } }),
    tx.document.findMany({ where: { organisationId: orgId, deletedAt: null, recordId: { not: null } }, select: { recordId: true, reviewStatus: true, expiryDate: true } }),
    loadPolicy(db, orgId),
    liveCategories(db, orgId),
  ]);
  const docsByRecord = new Map<string, CheckRecord['documents']>();
  for (const d of docs) (docsByRecord.get(d.recordId!) ?? docsByRecord.set(d.recordId!, []).get(d.recordId!)!).push({ reviewStatus: d.reviewStatus, recordId: d.recordId, expiryDate: d.expiryDate });
  const result: CheckResult = runFleetCheck({
    vehicles: vehicles.map((v) => ({
      id: v.id,
      fleetNumber: v.fleetNumber,
      registration: v.registration,
      type: v.type,
      department: v.department,
      operationalStatus: v.operationalStatus,
      levels: vehicleRequirementLevels(policy, v.type as VehicleType, (v.requirementOverrides ?? undefined) as Partial<Record<ComplianceCategory, RequirementLevel>> | undefined),
    })),
    records: recordRows.map((r) => ({
      id: r.id,
      vehicleId: r.vehicleId,
      category: r.category as ComplianceCategory,
      reference: r.reference,
      expiryDate: r.expiryDate,
      verification: r.verification,
      verifiedAt: r.verifiedAt?.toISOString() ?? null,
      verifiedBy: r.verifiedBy,
      updatedAt: r.updatedAt.toISOString(),
      source: ((r.details as { source?: string }).source ?? 'manual') as string,
      documents: docsByRecord.get(r.id) ?? [],
    })),
    policy,
    liveCategories: live,
    labelOf,
    today: new Date(),
    options,
  });
  {
    const c = await tx.complianceCheck.create({
      data: {
        organisationId: orgId,
        status: 'completed',
        trigger: actor.trigger,
        ranBy: actor.name,
        ranById: actor.userId,
        options,
        summary: result.summary as unknown as Prisma.InputJsonValue,
        policySnapshot: policy as unknown as Prisma.InputJsonValue,
        vehiclesAssessed: result.summary.vehiclesAssessed,
        fleetScore: result.summary.fleetScore,
        completedAt: new Date(),
      },
    });
    if (result.vehicles.length) {
      await tx.complianceCheckVehicle.createMany({
        data: result.vehicles.map((v) => ({ checkId: c.id, organisationId: orgId, vehicleId: v.vehicleId, fleetNumber: v.fleetNumber, registration: v.registration, score: v.score, status: v.status, risk: v.risk, issues: v.issues, finding: v as unknown as Prisma.InputJsonValue })),
      });
    }
    if (actor.trigger === 'web') {
      await writeAudit(tx, req, { entity: 'compliance_check', entityId: c.id, action: 'compliance_check_run', summary: `ran a fleet compliance check on ${result.summary.vehiclesAssessed} vehicle${result.summary.vehiclesAssessed === 1 ? '' : 's'} (fleet score ${result.summary.fleetScore}).` });
    }
    return c;
  }
}

export async function findCheck(db: Db, orgId: string, id: string) {
  const c = await db.complianceCheck.findFirst({ where: { id, organisationId: orgId } });
  if (!c) throw notFound('Compliance check');
  return c;
}

export async function checkFindings(db: Db, checkId: string): Promise<VehicleFinding[]> {
  const rows = await db.complianceCheckVehicle.findMany({ where: { checkId }, orderBy: [{ score: 'asc' }, { fleetNumber: 'asc' }] });
  return rows.map((r) => r.finding as unknown as VehicleFinding);
}

export function fleetCheckRoutes(db: Db): Router {
  const r = Router();
  r.use('/compliance/checks', async (req, _res, next) => {
    try {
      await assertModule(db, req.tenant!.orgId, 'compliance_register');
      next();
    } catch (e) {
      next(e);
    }
  });

  r.get('/compliance/checks', async (req, res) => {
    const { orgId } = tenantOf(req);
    const rows = await db.complianceCheck.findMany({ where: { organisationId: orgId }, orderBy: { startedAt: 'desc' }, take: 100 });
    res.json({ data: rows.map(checkDto) });
  });

  r.post('/compliance/checks', async (req, res) => {
    const t = requirePermission(req, 'compliance:check');
    const options = parse(runInput, req.body ?? {});
    const c = await performFleetCheck(db, t.orgId, { name: t.auth.name, userId: t.auth.userId, trigger: 'web' }, options, req);
    res.status(201).json({ data: { ...checkDto(c), vehicles: await checkFindings(db, c.id) } });
  });

  r.get('/compliance/checks/:id', async (req, res) => {
    const { orgId } = tenantOf(req);
    const c = await findCheck(db, orgId, req.params.id);
    res.json({ data: { ...checkDto(c), vehicles: await checkFindings(db, c.id) } });
  });

  r.get('/compliance/checks/:id/export.csv', async (req, res) => {
    const t = requirePermission(req, 'reports:export');
    const c = await findCheck(db, t.orgId, req.params.id);
    const csv = fleetCheckCsv({ summary: c.summary as unknown as CheckSummary, vehicles: await checkFindings(db, c.id) }, { checkId: c.id, ranAt: c.startedAt.toISOString(), ranBy: c.ranBy }, labelOf);
    await writeAudit(db, req, { entity: 'compliance_check', entityId: c.id, action: 'exported', summary: 'exported the findings of a fleet compliance check.' });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="fleet-compliance-check-${c.startedAt.toISOString().slice(0, 10)}.csv"`);
    res.send(csv);
  });

  return r;
}
