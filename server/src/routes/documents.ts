import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import type { Db } from '../db.ts';
import type { Env } from '../env.ts';
import type { Document as DocumentRow } from '../../generated/client.ts';
import type { DocumentMeta } from '../../../src/types/records.ts';
import { requirePermission, tenantOf } from '../context.ts';
import { writeAudit } from '../audit.ts';
import { HttpError, invalid, notFound } from '../errors.ts';
import { assertWritable } from '../entitlements.ts';
import { sha256, signDownload, verifyDownload } from '../security.ts';
import { detectType, safeFileName, type DocumentStorage } from '../storage.ts';
import { findDriver, findVehicle } from '../tenant.ts';
import { applyVerification } from './compliance.ts';
import { documentCategory, isoDate, parse, reviewDecision, uuid } from '../validation.ts';

/** Metadata only. The storage key never leaves the server. */
export function documentDto(d: DocumentRow): DocumentMeta {
  return {
    id: d.id,
    organisationId: d.organisationId,
    name: d.name,
    category: d.category as DocumentMeta['category'],
    mimeType: d.mimeType,
    sizeBytes: d.sizeBytes,
    uploadedAt: d.uploadedAt.toISOString(),
    uploadedBy: d.uploadedBy,
    vehicleId: d.vehicleId,
    driverId: d.driverId,
    recordId: d.recordId,
    expiryDate: d.expiryDate,
    version: d.version,
    reviewStatus: d.reviewStatus,
    reviewedBy: d.reviewedBy ?? undefined,
    reviewedAt: d.reviewedAt?.toISOString(),
    rejectionReason: d.rejectionReason ?? undefined,
    scanStatus: d.scanStatus as DocumentMeta['scanStatus'],
    deletedAt: d.deletedAt?.toISOString(),
  };
}

const uploadFields = z.object({
  category: documentCategory,
  vehicleId: uuid.optional(),
  driverId: uuid.optional(),
  recordId: uuid.optional(),
  expiryDate: isoDate.optional(),
});

async function findDocument(db: Db, orgId: string, id: string) {
  const doc = await db.document.findFirst({ where: { id, organisationId: orgId, deletedAt: null } });
  if (!doc) throw notFound('Document');
  return doc;
}

/** Tenant document routes (mounted behind requireTenant). */
export function documentRoutes(db: Db, env: Env, storage: DocumentStorage): Router {
  const r = Router();
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: env.MAX_UPLOAD_MB * 1024 * 1024, files: 1, fields: 10 } });

  r.post('/documents', (req, res, next) => {
    upload.single('file')(req, res, (err: unknown) => {
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') return next(new HttpError(413, 'file_too_large', `The file is larger than ${env.MAX_UPLOAD_MB} MB.`));
      if (err) return next(invalid('The upload could not be read.'));
      next();
    });
  }, async (req, res) => {
    const t = requirePermission(req, 'documents:upload');
    await assertWritable(db, t.orgId);
    if (!req.file) throw invalid('Choose a file to upload.', { file: ['Choose a file to upload.'] });
    const fields = parse(uploadFields, req.body);
    const name = safeFileName(req.file.originalname);
    // The type is decided from the file's content, never from the name or the browser.
    const mime = detectType(name, req.file.buffer);
    if (!mime) throw new HttpError(415, 'unsupported_type', `${name}: this file type is not supported. Use PDF, JPG, PNG, DOCX or XLSX.`);
    if (fields.vehicleId) await findVehicle(db, t.orgId, fields.vehicleId);
    if (fields.driverId) await findDriver(db, t.orgId, fields.driverId);
    if (fields.recordId && !(await db.complianceRecord.findFirst({ where: { id: fields.recordId, organisationId: t.orgId } }))) throw notFound('Compliance record');

    const storageKey = await storage.put(t.orgId, req.file.buffer);
    const previous = await db.document.count({ where: { organisationId: t.orgId, name, vehicleId: fields.vehicleId ?? null, driverId: fields.driverId ?? null } });
    const doc = await db.$transaction(async (tx) => {
      const doc = await tx.document.create({
        data: {
          organisationId: t.orgId,
          name,
          category: fields.category,
          mimeType: mime,
          sizeBytes: req.file!.size,
          sha256: sha256(req.file!.buffer),
          storageKey,
          uploadedBy: t.auth.name,
          vehicleId: fields.vehicleId ?? null,
          driverId: fields.driverId ?? null,
          recordId: fields.recordId ?? null,
          expiryDate: fields.expiryDate ?? null,
          version: previous + 1,
          // No malware scanner is configured in this build; the status says so.
          scanStatus: 'not_configured',
        },
      });
      await writeAudit(tx, req, { entity: 'document', entityId: doc.id, vehicleId: doc.vehicleId, driverId: doc.driverId, action: 'document_uploaded', summary: `uploaded ${doc.name} for` });
      return doc;
    });
    res.status(201).json({ data: documentDto(doc) });
  });

  r.get('/documents', async (req, res) => {
    const { orgId } = tenantOf(req);
    const docs = await db.document.findMany({ where: { organisationId: orgId, deletedAt: null }, orderBy: { uploadedAt: 'desc' }, take: 5000 });
    res.json({ data: docs.map(documentDto) });
  });

  r.post('/documents/:id/review', async (req, res) => {
    const t = requirePermission(req, 'compliance:verify');
    const body = parse(reviewDecision, req.body);
    const doc = await findDocument(db, t.orgId, req.params.id);
    const rec = doc.recordId ? await db.complianceRecord.findFirst({ where: { id: doc.recordId, organisationId: t.orgId, current: true } }) : null;
    await db.$transaction(async (tx) => {
      if (rec) return applyVerification(tx, req, rec, body.decision, body.reason);
      await tx.document.update({ where: { id: doc.id }, data: { reviewStatus: body.decision, reviewedBy: t.auth.name, reviewedAt: new Date(), rejectionReason: body.decision === 'rejected' ? body.reason : null } });
      await writeAudit(tx, req, { entity: 'document', entityId: doc.id, vehicleId: doc.vehicleId, driverId: doc.driverId, action: body.decision, summary: `${body.decision} ${doc.name} for` });
    });
    res.json({ data: documentDto(await findDocument(db, t.orgId, doc.id)) });
  });

  r.delete('/documents/:id', async (req, res) => {
    const t = requirePermission(req, 'documents:delete');
    const { reason } = parse(z.object({ reason: z.string().trim().min(3, 'Give a reason.').max(300) }), req.body);
    const doc = await findDocument(db, t.orgId, req.params.id);
    if (doc.recordId && (await db.complianceRecord.count({ where: { id: doc.recordId, organisationId: t.orgId, current: true } }))) {
      throw new HttpError(409, 'in_use', 'This document supports a current compliance record and must be kept. Replace it through a correction instead.');
    }
    // Soft delete: the file and its metadata are kept for the retention period.
    await db.$transaction(async (tx) => {
      await tx.document.update({ where: { id: doc.id }, data: { deletedAt: new Date(), deletedReason: reason } });
      await writeAudit(tx, req, { entity: 'document', entityId: doc.id, vehicleId: doc.vehicleId, driverId: doc.driverId, action: 'document_deleted', summary: `deleted ${doc.name} (${reason}) from` });
    });
    res.status(204).end();
  });

  r.post('/documents/:id/download-url', async (req, res) => {
    const t = tenantOf(req);
    // Support access covers document files only when the customer granted that scope.
    if (t.support && t.support.scope !== 'metadata_and_documents') throw new HttpError(403, 'forbidden', 'This support grant does not include document files.');
    const doc = await findDocument(db, t.orgId, req.params.id);
    const token = signDownload(env.DOWNLOAD_SIGNING_SECRET, { d: doc.id, o: t.orgId, u: t.auth.userId, e: Date.now() + env.DOWNLOAD_LINK_TTL_SECONDS * 1000 });
    await writeAudit(db, req, { entity: 'document', entityId: doc.id, vehicleId: doc.vehicleId, driverId: doc.driverId, action: 'document_downloaded', summary: `requested ${doc.name} for` });
    res.json({ data: { url: `${env.PUBLIC_API_URL.replace(/\/$/, '')}/documents/download/${token}`, expiresInSeconds: env.DOWNLOAD_LINK_TTL_SECONDS } });
  });

  return r;
}

/**
 * Serves a file for a signed, unexpired link. Mounted before requireTenant
 * (a browser download sends no X-Organisation-Id) but still requires the
 * session of the user the link was issued to, and re-checks their access.
 */
export function documentDownloadRoute(db: Db, env: Env, storage: DocumentStorage): Router {
  const r = Router();
  r.get('/documents/download/:token', async (req, res) => {
    const claim = verifyDownload(env.DOWNLOAD_SIGNING_SECRET, req.params.token);
    if (!claim || !req.auth || claim.u !== req.auth.userId) throw new HttpError(403, 'link_invalid', 'This link has expired or is not valid for you. Request the document again.');
    const member = await db.membership.findFirst({ where: { userId: claim.u, organisationId: claim.o, status: 'active' } });
    const grant = member
      ? null
      : await db.supportAccessGrant.findFirst({ where: { organisationId: claim.o, platformUserId: claim.u, scope: 'metadata_and_documents', revokedAt: null, expiresAt: { gt: new Date() } } });
    if (!member && !grant) throw new HttpError(403, 'link_invalid', 'This link has expired or is not valid for you. Request the document again.');
    const doc = await db.document.findFirst({ where: { id: claim.d, organisationId: claim.o, deletedAt: null } });
    if (!doc) throw notFound('Document');
    const content = await storage.get(doc.storageKey);
    if (sha256(content) !== doc.sha256) throw new HttpError(500, 'integrity_error', 'The stored file failed its integrity check. Contact support.');
    res.setHeader('Content-Type', doc.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(doc.name)}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(content);
  });
  return r;
}
