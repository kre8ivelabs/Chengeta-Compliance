import type { OperationalStatus } from '@/types/compliance';
import type { DriverInput, NewDriverInput, SubjectEvaluation, VehicleInput } from '@/types/fleet';
import type { AuditEvent, ComplianceRecord, DocumentMeta, RecordCreateInput, RecordUpdateInput } from '@/types/records';
import { ApiError } from '@/services/api/errors';
import { COMPLIANCE_CATEGORY_LABEL, OPERATIONAL_STATUS_LABEL } from '@/constants/labels';
import { toIsoDate } from '@/utils/dates';
import { mockDelay } from './delay';
import {
  applyVerification,
  requirePermission,
  currentActor,
  getDataset,
  newId,
  profileSummary,
  recordAudit,
  summariseDriver,
  summariseVehicle,
  viewRecord,
  evaluateVehicle,
  evaluateDriver,
  toEvaluationView,
} from './db';
import { VEHICLE_ISSUER } from './data/generate';
import { assertCapacity, hasActiveGrant, isPlatformSession } from './platformStore';
import { readMockSession } from './auth.mock';

const notFound = (what: string) => new ApiError(404, { code: 'not_found', message: `${what} was not found.` });
const now = () => new Date().toISOString();
const norm = (s: string) => s.replace(/\s+/g, '').toUpperCase();

const VEHICLE_FIELD_LABEL: Partial<Record<keyof VehicleInput, string>> = {
  fleetNumber: 'Fleet number',
  registration: 'Registration number',
  make: 'Make',
  model: 'Model',
  year: 'Year',
  chassisNumber: 'Chassis number',
  type: 'Vehicle category',
  fuelType: 'Fuel type',
  department: 'Department',
  branch: 'Branch',
  operationalStatus: 'Operational status',
  notes: 'Notes',
};

function assertUniqueVehicle(orgId: string, input: VehicleInput, exceptId?: string) {
  const ds = getDataset(orgId);
  const others = ds.vehicles.filter((v) => v.id !== exceptId);
  const details: Record<string, string[]> = {};
  if (others.some((v) => norm(v.fleetNumber) === norm(input.fleetNumber))) details.fleetNumber = ['This fleet number is already in use.'];
  if (others.some((v) => norm(v.registration) === norm(input.registration))) details.registration = ['A vehicle with this registration number is already in the register.'];
  if (Object.keys(details).length) throw new ApiError(409, { code: 'conflict', message: 'Some values are already in use.', details });
}

// ---------------- Vehicles ----------------

export const mockVehicleService = {
  async list(orgId: string) {
    const ds = getDataset(orgId);
    return mockDelay(ds.vehicles.map((v) => summariseVehicle(ds, v)), 300);
  },
  async get(orgId: string, id: string) {
    const ds = getDataset(orgId);
    const v = ds.vehicles.find((x) => x.id === id);
    if (!v) throw notFound('Vehicle');
    return mockDelay(summariseVehicle(ds, v), 200);
  },
  async create(orgId: string, input: VehicleInput) {
    requirePermission('vehicles.create');
    assertCapacity(orgId, { vehicles: 1 });
    await mockDelay(null, 450);
    assertUniqueVehicle(orgId, input);
    const ds = getDataset(orgId);
    const v = { ...input, id: newId('veh'), organisationId: orgId, createdAt: now(), updatedAt: now() };
    ds.vehicles.unshift(v);
    recordAudit(orgId, { entity: 'vehicle', entityId: v.id, vehicleId: v.id, driverId: null, action: 'created', summary: 'added a vehicle to the register:' });
    if (v.driverId) recordAudit(orgId, { entity: 'vehicle', entityId: v.id, vehicleId: v.id, driverId: v.driverId, action: 'assigned', summary: 'assigned a driver to' });
    return summariseVehicle(ds, v);
  },
  async update(orgId: string, id: string, input: VehicleInput) {
    requirePermission('vehicles.update');
    await mockDelay(null, 450);
    const ds = getDataset(orgId);
    const v = ds.vehicles.find((x) => x.id === id);
    if (!v) throw notFound('Vehicle');
    assertUniqueVehicle(orgId, input, id);
    const changes = (Object.keys(VEHICLE_FIELD_LABEL) as (keyof VehicleInput)[])
      .filter((k) => String(v[k] ?? '') !== String(input[k] ?? ''))
      .map((k) => ({ field: VEHICLE_FIELD_LABEL[k]!, from: String(v[k] ?? '—') || '—', to: String(input[k] ?? '—') || '—' }));
    const driverChanged = v.driverId !== input.driverId;
    const previousDriver = v.driverId;
    Object.assign(v, input, { updatedAt: now() });
    if (changes.length) recordAudit(orgId, { entity: 'vehicle', entityId: id, vehicleId: id, driverId: null, action: 'updated', summary: 'updated the vehicle record for', changes });
    if (driverChanged) {
      if (previousDriver) recordAudit(orgId, { entity: 'vehicle', entityId: id, vehicleId: id, driverId: previousDriver, action: 'unassigned', summary: 'removed the driver assignment from' });
      if (input.driverId) recordAudit(orgId, { entity: 'vehicle', entityId: id, vehicleId: id, driverId: input.driverId, action: 'assigned', summary: 'assigned a driver to' });
    }
    return summariseVehicle(ds, v);
  },
  async bulkUpdateStatus(orgId: string, ids: string[], status: OperationalStatus) {
    requirePermission('vehicles.update');
    await mockDelay(null, 400);
    const ds = getDataset(orgId);
    for (const v of ds.vehicles.filter((x) => ids.includes(x.id) && x.operationalStatus !== status)) {
      recordAudit(orgId, {
        entity: 'vehicle',
        entityId: v.id,
        vehicleId: v.id,
        driverId: null,
        action: 'status_changed',
        summary: 'changed the operational status of',
        changes: [{ field: 'Operational status', from: OPERATIONAL_STATUS_LABEL[v.operationalStatus], to: OPERATIONAL_STATUS_LABEL[status] }],
      });
      v.operationalStatus = status;
      v.updatedAt = now();
    }
  },
  async records(orgId: string, vehicleId: string) {
    const ds = getDataset(orgId);
    return mockDelay(ds.records.filter((r) => r.vehicleId === vehicleId).map((r) => viewRecord(ds, r)), 200);
  },
  async documents(orgId: string, vehicleId: string) {
    const ds = getDataset(orgId);
    return mockDelay(ds.documents.filter((d) => d.vehicleId === vehicleId).sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt)), 200);
  },
  async evaluation(orgId: string, vehicleId: string): Promise<SubjectEvaluation> {
    const ds = getDataset(orgId);
    const v = ds.vehicles.find((x) => x.id === vehicleId);
    if (!v) throw notFound('Vehicle');
    return mockDelay(toEvaluationView(evaluateVehicle(ds, v)), 150);
  },
  async activity(orgId: string, vehicleId: string): Promise<AuditEvent[]> {
    const ds = getDataset(orgId);
    return mockDelay(ds.audit.filter((e) => e.vehicleId === vehicleId && e.entity !== 'driver').map((e) => withLabels(ds, e)), 200);
  },
};

function withLabels(ds: ReturnType<typeof getDataset>, e: AuditEvent): AuditEvent {
  const v = e.vehicleId ? ds.vehicles.find((x) => x.id === e.vehicleId) : undefined;
  const d = e.driverId ? ds.drivers.find((x) => x.id === e.driverId) : undefined;
  return { ...e, vehicleLabel: v ? v.fleetNumber : undefined, driverLabel: d ? `${d.firstName} ${d.lastName}` : undefined };
}

// ---------------- Drivers ----------------

export const mockDriverService = {
  async list(orgId: string) {
    const ds = getDataset(orgId);
    return mockDelay(ds.drivers.map((d) => summariseDriver(ds, d)), 300);
  },
  async get(orgId: string, id: string) {
    const ds = getDataset(orgId);
    const d = ds.drivers.find((x) => x.id === id);
    if (!d) throw notFound('Driver');
    return mockDelay(summariseDriver(ds, d), 200);
  },
  async create(orgId: string, input: NewDriverInput) {
    requirePermission('drivers.create');
    await mockDelay(null, 450);
    const ds = getDataset(orgId);
    if (ds.drivers.some((d) => norm(d.employeeNumber) === norm(input.employeeNumber))) {
      throw new ApiError(409, { code: 'conflict', message: 'Some values are already in use.', details: { employeeNumber: ['This employee number is already in use.'] } });
    }
    const { licenceExpiry, defensiveDrivingExpiry, medicalCertificateExpiry, ...fields } = input;
    const d = { ...fields, id: newId('drv'), organisationId: orgId, createdAt: now(), updatedAt: now() };
    ds.drivers.unshift(d);
    const officer = currentActor().name;
    const addRec = (category: ComplianceRecord['category'], expiry: string, issuer: string, reference: string) =>
      ds.records.push({
        id: newId('rec'),
        organisationId: orgId,
        vehicleId: null,
        driverId: d.id,
        category,
        reference,
        issuer,
        issueDate: toIsoDate(new Date()),
        expiryDate: expiry,
        verification: 'pending',
        officer,
        details: {},
        current: true,
        createdAt: now(),
        updatedAt: now(),
      });
    addRec('driver_licence', licenceExpiry, 'Central Vehicle Registry (CVR)', d.licenceNumber);
    if (defensiveDrivingExpiry) addRec('defensive_driving', defensiveDrivingExpiry, 'Traffic Safety Council of Zimbabwe', 'To be captured');
    if (medicalCertificateExpiry) addRec('medical_certificate', medicalCertificateExpiry, 'Registered medical practitioner', 'To be captured');
    recordAudit(orgId, { entity: 'driver', entityId: d.id, vehicleId: null, driverId: d.id, action: 'created', summary: 'added a driver to the directory:' });
    return summariseDriver(ds, d);
  },
  async update(orgId: string, id: string, input: DriverInput) {
    requirePermission('drivers.update');
    await mockDelay(null, 400);
    const ds = getDataset(orgId);
    const d = ds.drivers.find((x) => x.id === id);
    if (!d) throw notFound('Driver');
    if (ds.drivers.some((x) => x.id !== id && norm(x.employeeNumber) === norm(input.employeeNumber))) {
      throw new ApiError(409, { code: 'conflict', message: 'Some values are already in use.', details: { employeeNumber: ['This employee number is already in use.'] } });
    }
    const statusChanged = d.status !== input.status;
    Object.assign(d, input, { updatedAt: now() });
    recordAudit(orgId, { entity: 'driver', entityId: id, vehicleId: null, driverId: id, action: statusChanged ? 'status_changed' : 'updated', summary: 'updated the driver record for' });
    return summariseDriver(ds, d);
  },
  async assignVehicle(orgId: string, driverId: string, vehicleId: string) {
    requirePermission('drivers.assign');
    await mockDelay(null, 350);
    const ds = getDataset(orgId);
    const v = ds.vehicles.find((x) => x.id === vehicleId);
    const d = ds.drivers.find((x) => x.id === driverId);
    if (!v || !d) throw notFound('Vehicle or driver');
    if (v.type === 'Trailer') throw new ApiError(422, { code: 'invalid_assignment', message: 'Trailers are not assigned to drivers.' });
    if (v.driverId === driverId) return;
    if (v.driverId) recordAudit(orgId, { entity: 'vehicle', entityId: v.id, vehicleId: v.id, driverId: v.driverId, action: 'unassigned', summary: 'removed the driver assignment from' });
    v.driverId = driverId;
    v.updatedAt = now();
    recordAudit(orgId, { entity: 'vehicle', entityId: v.id, vehicleId: v.id, driverId, action: 'assigned', summary: 'assigned a driver to' });
  },
  async unassignVehicle(orgId: string, vehicleId: string) {
    requirePermission('drivers.assign');
    await mockDelay(null, 300);
    const ds = getDataset(orgId);
    const v = ds.vehicles.find((x) => x.id === vehicleId);
    if (!v) throw notFound('Vehicle');
    if (!v.driverId) return;
    recordAudit(orgId, { entity: 'vehicle', entityId: v.id, vehicleId: v.id, driverId: v.driverId, action: 'unassigned', summary: 'removed the driver assignment from' });
    v.driverId = null;
    v.updatedAt = now();
  },
  async records(orgId: string, driverId: string) {
    const ds = getDataset(orgId);
    return mockDelay(ds.records.filter((r) => r.driverId === driverId).map((r) => viewRecord(ds, r)), 200);
  },
  async documents(orgId: string, driverId: string) {
    return mockDelay(getDataset(orgId).documents.filter((d) => d.driverId === driverId), 200);
  },
  async evaluation(orgId: string, driverId: string): Promise<SubjectEvaluation> {
    const ds = getDataset(orgId);
    const d = ds.drivers.find((x) => x.id === driverId);
    if (!d) throw notFound('Driver');
    return mockDelay(toEvaluationView(evaluateDriver(ds, d)), 150);
  },
  async activity(orgId: string, driverId: string): Promise<AuditEvent[]> {
    const ds = getDataset(orgId);
    return mockDelay(ds.audit.filter((e) => e.driverId === driverId).map((e) => withLabels(ds, e)), 200);
  },
};

// ---------------- Compliance ----------------

export const mockComplianceService = {
  async listProfiles(orgId: string) {
    const ds = getDataset(orgId);
    return mockDelay(ds.vehicles.map((v) => profileSummary(ds, v)), 300);
  },
  async updateRecord(orgId: string, recordId: string, input: RecordUpdateInput) {
    requirePermission('compliance.update');
    await mockDelay(null, 500);
    const ds = getDataset(orgId);
    const rec = ds.records.find((r) => r.id === recordId);
    if (!rec) throw notFound('Compliance record');
    if (!rec.current) throw new ApiError(409, { code: 'superseded', message: 'This record has been superseded. Update the current record instead.' });
    if (input.expiryDate <= input.issueDate) {
      throw new ApiError(422, { code: 'validation', message: 'Check the dates.', details: { expiryDate: ['The expiry date must be after the issue date.'] } });
    }
    const label = COMPLIANCE_CATEGORY_LABEL[rec.category].toLowerCase();
    let target: ComplianceRecord;
    if (input.mode === 'renewal') {
      target = {
        ...rec,
        id: newId('rec'),
        reference: input.reference,
        issuer: input.issuer || VEHICLE_ISSUER[rec.category] || rec.issuer,
        issueDate: input.issueDate,
        expiryDate: input.expiryDate,
        verification: 'pending',
        verifiedBy: undefined,
        verifiedAt: undefined,
        rejectionReason: undefined,
        officer: currentActor().name,
        details: { ...rec.details, ...input.details },
        current: true,
        createdAt: now(),
        updatedAt: now(),
      };
      rec.current = false;
      rec.supersededById = target.id;
      rec.updatedAt = now();
      ds.records.push(target);
      recordAudit(orgId, { entity: 'record', entityId: target.id, vehicleId: rec.vehicleId, driverId: rec.driverId, action: 'renewed', summary: `recorded a renewal of the ${label} for` });
      linkDocuments(ds, target, input.documentIds);
      if (input.verified) applyVerification(orgId, target, 'verified');
    } else {
      const changes = [
        ['Reference', rec.reference, input.reference],
        ['Issuer', rec.issuer, input.issuer],
        ['Issue date', rec.issueDate, input.issueDate],
        ['Expiry date', rec.expiryDate, input.expiryDate],
      ]
        .filter(([, a, b]) => a !== b)
        .map(([field, from, to]) => ({ field: field!, from: from || '—', to: to || '—' }));
      const corrected = changes.length > 0 || input.documentIds.length > 0;
      Object.assign(rec, {
        reference: input.reference,
        issuer: input.issuer,
        issueDate: input.issueDate,
        expiryDate: input.expiryDate,
        details: { ...rec.details, ...input.details },
        updatedAt: now(),
      });
      // A corrected record (or one with a new document) goes back for review unless verified now.
      if (corrected && rec.verification !== 'pending') {
        changes.push({ field: 'Verification', from: rec.verification, to: 'pending' });
        rec.verification = 'pending';
        rec.rejectionReason = undefined;
      }
      target = rec;
      if (changes.length) recordAudit(orgId, { entity: 'record', entityId: rec.id, vehicleId: rec.vehicleId, driverId: rec.driverId, action: 'updated', summary: `corrected the ${label} record for`, changes });
      linkDocuments(ds, target, input.documentIds);
      if (input.verified && rec.verification !== 'verified') applyVerification(orgId, rec, 'verified');
    }
    return viewRecord(ds, target);
  },
  async verifyRecord(orgId: string, recordId: string, decision: 'verified' | 'rejected', reason?: string) {
    await mockDelay(null, 300);
    const ds = getDataset(orgId);
    const rec = ds.records.find((r) => r.id === recordId);
    if (!rec) throw notFound('Compliance record');
    if (!rec.current) throw new ApiError(409, { code: 'superseded', message: 'Only the current record can be reviewed.' });
    if (decision === 'rejected' && !reason?.trim()) {
      throw new ApiError(422, { code: 'validation', message: 'Give a reason for rejecting.', details: { reason: ['Give a reason for rejecting.'] } });
    }
    applyVerification(orgId, rec, decision, reason?.trim());
    return viewRecord(ds, rec);
  },
  async createRecord(orgId: string, input: RecordCreateInput) {
    requirePermission('compliance.create');
    await mockDelay(null, 500);
    const ds = getDataset(orgId);
    if (input.expiryDate <= input.issueDate) {
      throw new ApiError(422, { code: 'validation', message: 'Check the dates.', details: { expiryDate: ['The expiry date must be after the issue date.'] } });
    }
    const existing = ds.records.find(
      (r) =>
        r.current &&
        r.category === input.category &&
        r.vehicleId === input.vehicleId &&
        r.driverId === input.driverId &&
        // A vehicle may hold several permits of different types at once.
        (input.category !== 'permit' || r.details.permitType === input.details.permitType),
    );
    if (existing) throw new ApiError(409, { code: 'conflict', message: 'A current record already exists for this requirement. Record a renewal instead.' });
    const rec: ComplianceRecord = {
      id: newId('rec'),
      organisationId: orgId,
      vehicleId: input.vehicleId,
      driverId: input.driverId,
      category: input.category,
      reference: input.reference,
      issuer: input.issuer,
      issueDate: input.issueDate,
      expiryDate: input.expiryDate,
      verification: 'pending',
      officer: currentActor().name,
      details: input.details,
      current: true,
      createdAt: now(),
      updatedAt: now(),
    };
    ds.records.push(rec);
    const label = COMPLIANCE_CATEGORY_LABEL[rec.category].toLowerCase();
    recordAudit(orgId, { entity: 'record', entityId: rec.id, vehicleId: rec.vehicleId, driverId: rec.driverId, action: 'created', summary: `captured the ${label} for` });
    linkDocuments(ds, rec, input.documentIds);
    if (input.verified) applyVerification(orgId, rec, 'verified');
    return viewRecord(ds, rec);
  },
};

/** Links uploaded documents to a record. New documents always start as pending review. */
function linkDocuments(ds: ReturnType<typeof getDataset>, rec: ComplianceRecord, documentIds: string[]): void {
  for (const doc of ds.documents.filter((d) => documentIds.includes(d.id))) {
    doc.recordId = rec.id;
    doc.expiryDate = rec.expiryDate;
    doc.reviewStatus = 'pending';
  }
}

// ---------------- Documents ----------------

export const mockDocumentService = {
  /** Simulates an upload with progress. Only metadata is kept; file content is discarded. */
  async upload(
    orgId: string,
    input: { file: File; category: DocumentMeta['category']; vehicleId?: string | null; driverId?: string | null; recordId?: string | null; expiryDate?: string | null },
    onProgress?: (pct: number) => void,
  ): Promise<DocumentMeta> {
    requirePermission('documents.upload');
    for (let pct = 0; pct <= 100; pct += 20) {
      onProgress?.(pct);
      await mockDelay(null, 120);
    }
    const ds = getDataset(orgId);
    const actor = currentActor();
    const previous = ds.documents.filter((d) => d.name === input.file.name && d.vehicleId === (input.vehicleId ?? null) && d.driverId === (input.driverId ?? null));
    const doc: DocumentMeta = {
      id: newId('doc'),
      organisationId: orgId,
      name: input.file.name,
      category: input.category,
      mimeType: input.file.type || 'application/octet-stream',
      sizeBytes: input.file.size,
      uploadedAt: now(),
      uploadedBy: actor.name,
      vehicleId: input.vehicleId ?? null,
      driverId: input.driverId ?? null,
      recordId: input.recordId ?? null,
      expiryDate: input.expiryDate ?? null,
      version: previous.length + 1,
      reviewStatus: 'pending',
      // No malware scanner is connected in demonstration mode.
      scanStatus: 'not_configured',
    };
    ds.documents.unshift(doc);
    recordAudit(orgId, { entity: 'document', entityId: doc.id, vehicleId: doc.vehicleId, driverId: doc.driverId, action: 'document_uploaded', summary: `uploaded ${doc.name} for` });
    return doc;
  },
  async list(orgId: string): Promise<DocumentMeta[]> {
    return mockDelay(getDataset(orgId).documents.filter((d) => !d.deletedAt), 250);
  },
  /**
   * Review a document. When it supports a compliance record, the decision is
   * applied to the record and all of its documents together.
   */
  async review(orgId: string, documentId: string, decision: 'verified' | 'rejected', reason?: string): Promise<DocumentMeta> {
    requirePermission('compliance.verify');
    await mockDelay(null, 300);
    const ds = getDataset(orgId);
    const doc = ds.documents.find((d) => d.id === documentId && !d.deletedAt);
    if (!doc) throw notFound('Document');
    if (decision === 'rejected' && !reason?.trim()) {
      throw new ApiError(422, { code: 'validation', message: 'Give a reason for rejecting.', details: { reason: ['Give a reason for rejecting.'] } });
    }
    const rec = doc.recordId ? ds.records.find((r) => r.id === doc.recordId && r.current) : undefined;
    if (rec) applyVerification(orgId, rec, decision, reason?.trim());
    else {
      const actor = currentActor().name;
      Object.assign(doc, { reviewStatus: decision, reviewedBy: actor, reviewedAt: now(), rejectionReason: decision === 'rejected' ? reason?.trim() : undefined });
      recordAudit(orgId, { entity: 'document', entityId: doc.id, vehicleId: doc.vehicleId, driverId: doc.driverId, action: decision === 'verified' ? 'verified' : 'rejected', summary: `${decision === 'verified' ? 'verified' : 'rejected'} ${doc.name} for` });
    }
    return doc;
  },
  /** Soft delete under the retention policy. Documents supporting a current record cannot be deleted. */
  async remove(orgId: string, documentId: string, reason: string): Promise<void> {
    requirePermission('documents.delete');
    await mockDelay(null, 250);
    const ds = getDataset(orgId);
    const doc = ds.documents.find((d) => d.id === documentId && !d.deletedAt);
    if (!doc) throw notFound('Document');
    if (doc.recordId && ds.records.some((r) => r.id === doc.recordId && r.current)) {
      throw new ApiError(409, { code: 'in_use', message: 'This document supports a current compliance record and must be kept. Replace it through a correction instead.' });
    }
    doc.deletedAt = now();
    recordAudit(orgId, { entity: 'document', entityId: doc.id, vehicleId: doc.vehicleId, driverId: doc.driverId, action: 'document_deleted', summary: `deleted ${doc.name} (${reason}) from` });
  },
  async getDownloadUrl(orgId: string, documentId: string): Promise<string> {
    await mockDelay(null, 200);
    const doc = getDataset(orgId).documents.find((d) => d.id === documentId && !d.deletedAt);
    if (!doc) throw notFound('Document');
    // CHENGETA support staff may open files only under a grant that includes documents.
    const session = readMockSession();
    if (session && isPlatformSession()) {
      const grant = hasActiveGrant(orgId, session.user.email);
      if (!grant || grant.scope !== 'metadata_and_documents') {
        throw new ApiError(403, { code: 'support_scope', message: 'Your support access covers records only, not document files.' });
      }
    }
    recordAudit(orgId, { entity: 'document', entityId: doc.id, vehicleId: doc.vehicleId, driverId: doc.driverId, action: 'document_downloaded', summary: `requested ${doc.name} for` });
    throw new ApiError(501, {
      code: 'demo_unavailable',
      message: 'Document files are not stored in demonstration mode. In production, files are served through short-lived, access-checked links.',
    });
  },
};
