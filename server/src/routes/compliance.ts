import { Router, type Request } from 'express';
import type { Db } from '../db.ts';
import type { ComplianceRecord as RecordRow, Prisma } from '../../generated/client.ts';
import { requirePermission, tenantOf } from '../context.ts';
import { writeAudit } from '../audit.ts';
import { conflict, HttpError, notFound } from '../errors.ts';
import { assertWritable } from '../entitlements.ts';
import { evaluateVehicle, loadPolicy, recordView, withDocumentCounts } from '../evaluation.ts';
import { findDriver, findVehicle } from '../tenant.ts';
import { COMPLIANCE_CATEGORY_LABEL } from '../../../src/domain/labels.ts';
import type { ComplianceCategory } from '../../../src/types/compliance.ts';
import type { ComplianceProfileSummary } from '../../../src/types/fleet.ts';
import { parse, recordCreateInput, recordUpdateInput, reviewDecision } from '../validation.ts';

type Tx = Prisma.TransactionClient;
const label = (c: string) => COMPLIANCE_CATEGORY_LABEL[c as ComplianceCategory].toLowerCase();

/**
 * Verification is a separate, permissioned decision. Capturing a record or
 * uploading a document never verifies it. The decision applies to the record
 * and every live document that supports it.
 */
export async function applyVerification(tx: Tx, req: Request, rec: RecordRow, decision: 'verified' | 'rejected', reason?: string) {
  const t = requirePermission(req, 'compliance:verify');
  const at = new Date();
  const updated = await tx.complianceRecord.update({
    where: { id: rec.id },
    data: { verification: decision, verifiedBy: t.auth.name, verifiedAt: at, rejectionReason: decision === 'rejected' ? (reason ?? null) : null },
  });
  await tx.document.updateMany({
    where: { organisationId: t.orgId, recordId: rec.id, deletedAt: null },
    data: { reviewStatus: decision, reviewedBy: t.auth.name, reviewedAt: at, rejectionReason: decision === 'rejected' ? (reason ?? null) : null },
  });
  await writeAudit(tx, req, {
    entity: 'record',
    entityId: rec.id,
    vehicleId: rec.vehicleId,
    driverId: rec.driverId,
    action: decision,
    summary: decision === 'verified' ? `verified the ${label(rec.category)} against the original document for` : `rejected the ${label(rec.category)} (${reason}) for`,
    changes: [{ field: 'Verification', from: rec.verification, to: decision }],
  });
  return updated;
}

/** Links uploaded documents (of this organisation only) to a record. They go back to pending review. */
async function linkDocuments(tx: Tx, orgId: string, rec: RecordRow, ids: string[]) {
  if (!ids.length) return;
  const found = await tx.document.count({ where: { organisationId: orgId, id: { in: ids }, deletedAt: null } });
  if (found !== new Set(ids).size) throw notFound('Document');
  await tx.document.updateMany({ where: { organisationId: orgId, id: { in: ids } }, data: { recordId: rec.id, expiryDate: rec.expiryDate, reviewStatus: 'pending', reviewedBy: null, reviewedAt: null } });
}

async function findRecord(db: Db | Tx, orgId: string, id: string) {
  const rec = await db.complianceRecord.findFirst({ where: { id, organisationId: orgId } });
  if (!rec) throw notFound('Compliance record');
  return rec;
}

export function complianceRoutes(db: Db): Router {
  const r = Router();

  const view = async (orgId: string, rec: RecordRow) => {
    const [withCount] = await withDocumentCounts(db, orgId, [rec]);
    return recordView(withCount!, await loadPolicy(db, orgId));
  };

  r.get('/compliance/records', async (req, res) => {
    const { orgId } = tenantOf(req);
    const categories = typeof req.query.categories === 'string' ? req.query.categories.split(',').filter((c) => c in COMPLIANCE_CATEGORY_LABEL) : [];
    const includeHistory = req.query.includeHistory === 'true';
    const rows = await db.complianceRecord.findMany({
      where: { organisationId: orgId, ...(categories.length ? { category: { in: categories } } : {}), ...(includeHistory ? {} : { current: true }) },
      orderBy: { expiryDate: 'asc' },
      take: 5000,
    });
    const [vehicles, drivers] = await Promise.all([
      db.vehicle.findMany({ where: { organisationId: orgId }, select: { id: true, fleetNumber: true, registration: true, type: true, department: true } }),
      db.driver.findMany({ where: { organisationId: orgId }, select: { id: true, firstName: true, lastName: true, employeeNumber: true, department: true } }),
    ]);
    const vm = new Map(vehicles.map((v) => [v.id, v]));
    const dm = new Map(drivers.map((d) => [d.id, d]));
    const policy = await loadPolicy(db, orgId);
    const data = (await withDocumentCounts(db, orgId, rows)).map((x) => {
      const v = x.vehicleId ? vm.get(x.vehicleId) : undefined;
      const d = x.driverId ? dm.get(x.driverId) : undefined;
      return {
        ...recordView(x, policy),
        subjectLabel: v ? `${v.fleetNumber} · ${v.registration}` : d ? `${d.firstName} ${d.lastName} (${d.employeeNumber})` : 'Unknown',
        vehicleType: v?.type ?? null,
        department: v?.department ?? d?.department ?? null,
      };
    });
    res.json({ data });
  });

  r.get('/compliance/profiles', async (req, res) => {
    const { orgId } = tenantOf(req);
    const vehicles = await db.vehicle.findMany({ where: { organisationId: orgId }, orderBy: { fleetNumber: 'asc' } });
    const records = await withDocumentCounts(db, orgId, await db.complianceRecord.findMany({ where: { organisationId: orgId, current: true, vehicleId: { not: null } } }));
    const policy = await loadPolicy(db, orgId);
    const now = new Date();
    const data: ComplianceProfileSummary[] = vehicles.map((v) => {
      const own = records.filter((x) => x.vehicleId === v.id);
      const e = evaluateVehicle(v, own, policy, now);
      const scoredIds = new Set(e.items.filter((i) => i.scored).flatMap((i) => i.records.map((x) => x.id)));
      const scored = own.filter((x) => scoredIds.has(x.id)).map((x) => recordView(x, policy, now));
      const next = [...scored].sort((a, b) => a.daysRemaining - b.daysRemaining)[0];
      return {
        vehicleId: v.id,
        fleetNumber: v.fleetNumber,
        registration: v.registration,
        vehicleLabel: `${v.make} ${v.model}`,
        vehicleType: v.type as ComplianceProfileSummary['vehicleType'],
        department: v.department,
        score: e.score,
        status: e.status,
        risk: e.risk,
        counts: e.counts,
        missingDocuments: scored.filter((x) => x.documentCount === 0).length,
        missingRequirements: e.counts.missing,
        nextExpiry: next ? { category: next.category, date: next.expiryDate, daysRemaining: next.daysRemaining } : null,
        lastUpdated: [v.updatedAt.toISOString(), ...scored.map((x) => x.updatedAt)].sort().at(-1)!,
      };
    });
    res.json({ data });
  });

  r.post('/compliance/records', async (req, res) => {
    const t = requirePermission(req, 'compliance:update');
    await assertWritable(db, t.orgId);
    const input = parse(recordCreateInput, req.body);
    if (input.verified) requirePermission(req, 'compliance:verify');
    if (input.vehicleId) await findVehicle(db, t.orgId, input.vehicleId);
    if (input.driverId) await findDriver(db, t.orgId, input.driverId);
    const existing = await db.complianceRecord.findMany({ where: { organisationId: t.orgId, current: true, category: input.category, vehicleId: input.vehicleId, driverId: input.driverId } });
    // A vehicle may hold several permits of different types at once.
    if (existing.some((e) => input.category !== 'permit' || (e.details as { permitType?: string }).permitType === input.details.permitType)) {
      throw conflict('A current record already exists for this requirement. Record a renewal instead.');
    }
    const rec = await db.$transaction(async (tx) => {
      let rec = await tx.complianceRecord.create({
        data: {
          organisationId: t.orgId,
          vehicleId: input.vehicleId,
          driverId: input.driverId,
          category: input.category,
          reference: input.reference,
          issuer: input.issuer,
          issueDate: input.issueDate,
          expiryDate: input.expiryDate,
          details: input.details,
          officer: t.auth.name,
        },
      });
      await writeAudit(tx, req, { entity: 'record', entityId: rec.id, vehicleId: rec.vehicleId, driverId: rec.driverId, action: 'created', summary: `captured the ${label(rec.category)} for` });
      await linkDocuments(tx, t.orgId, rec, input.documentIds);
      if (input.verified) rec = await applyVerification(tx, req, rec, 'verified');
      return rec;
    });
    res.status(201).json({ data: await view(t.orgId, rec) });
  });

  const update = (mode: 'renewal' | 'correction') => async (req: Request<{ id: string }>, res: import('express').Response) => {
    const t = requirePermission(req, 'compliance:update');
    await assertWritable(db, t.orgId);
    const input = parse(recordUpdateInput, { ...req.body, mode });
    if (input.verified) requirePermission(req, 'compliance:verify');
    const rec = await findRecord(db, t.orgId, req.params.id);
    if (!rec.current) throw new HttpError(409, 'superseded', 'This record has been superseded. Update the current record instead.');
    const result = await db.$transaction(async (tx) => {
      if (mode === 'renewal') {
        // Renewal adds a new record; the old one is kept as history.
        let next = await tx.complianceRecord.create({
          data: {
            organisationId: t.orgId,
            vehicleId: rec.vehicleId,
            driverId: rec.driverId,
            category: rec.category,
            reference: input.reference,
            issuer: input.issuer || rec.issuer,
            issueDate: input.issueDate,
            expiryDate: input.expiryDate,
            details: { ...(rec.details as object), ...input.details },
            officer: t.auth.name,
          },
        });
        await tx.complianceRecord.update({ where: { id: rec.id }, data: { current: false, supersededById: next.id } });
        await writeAudit(tx, req, { entity: 'record', entityId: next.id, vehicleId: rec.vehicleId, driverId: rec.driverId, action: 'renewed', summary: `recorded a renewal of the ${label(rec.category)} for` });
        await linkDocuments(tx, t.orgId, next, input.documentIds);
        if (input.verified) next = await applyVerification(tx, req, next, 'verified');
        return next;
      }
      const changes: { field: string; from: string; to: string }[] = (
        [
          ['Reference', rec.reference, input.reference],
          ['Issuer', rec.issuer, input.issuer],
          ['Issue date', rec.issueDate, input.issueDate],
          ['Expiry date', rec.expiryDate, input.expiryDate],
        ] as const
      )
        .filter(([, a, b]) => a !== b)
        .map(([field, from, to]) => ({ field, from: from || '—', to: to || '—' }));
      const corrected = changes.length > 0 || input.documentIds.length > 0;
      // A correction goes back for review unless it is verified in the same step.
      const backToPending = corrected && rec.verification !== 'pending';
      if (backToPending) changes.push({ field: 'Verification', from: rec.verification, to: 'pending' });
      let updated = await tx.complianceRecord.update({
        where: { id: rec.id },
        data: {
          reference: input.reference,
          issuer: input.issuer,
          issueDate: input.issueDate,
          expiryDate: input.expiryDate,
          details: { ...(rec.details as object), ...input.details },
          ...(backToPending ? { verification: 'pending' as const, rejectionReason: null } : {}),
        },
      });
      if (changes.length) await writeAudit(tx, req, { entity: 'record', entityId: rec.id, vehicleId: rec.vehicleId, driverId: rec.driverId, action: 'updated', summary: `corrected the ${label(rec.category)} record for`, changes });
      await linkDocuments(tx, t.orgId, updated, input.documentIds);
      if (input.verified && updated.verification !== 'verified') updated = await applyVerification(tx, req, updated, 'verified');
      return updated;
    });
    res.json({ data: await view(t.orgId, result) });
  };
  r.post('/compliance/records/:id/renew', update('renewal'));
  r.post('/compliance/records/:id/correct', update('correction'));

  r.post('/compliance/records/:id/verification', async (req, res) => {
    const t = requirePermission(req, 'compliance:verify');
    const body = parse(reviewDecision, req.body);
    const rec = await findRecord(db, t.orgId, req.params.id);
    if (!rec.current) throw new HttpError(409, 'superseded', 'Only the current record can be reviewed.');
    const updated = await db.$transaction((tx) => applyVerification(tx, req, rec, body.decision, body.reason));
    res.json({ data: await view(t.orgId, updated) });
  });

  return r;
}
