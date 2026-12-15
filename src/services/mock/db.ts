import type { ComplianceCategory } from '@/types/compliance';
import { VEHICLE_CATEGORIES, DRIVER_CATEGORIES } from '@/types/compliance';
import type { ComplianceProfileSummary, Driver, DriverSummary, SubjectEvaluation, Vehicle, VehicleSummary } from '@/types/fleet';
import type { AuditEvent, ComplianceRecord, ComplianceRecordView } from '@/types/records';
import { COMPLIANCE_CATEGORY_LABEL, ROLE_LABEL } from '@/constants/labels';
import { daysUntil, driverRequirementLevels, evaluate, recordStatus, vehicleRequirementLevels, type Evaluation } from '@/domain/compliance';
import { generateDataset, type MockDataset } from './data/generate';
import { readMockSession } from './auth.mock';
import { ApiError } from '@/services/api/errors';
import { getActiveOrganisation } from '@/services/api/client';
import { assertWritable } from './platformStore';
import type { Permission } from '@/domain/permissions';
import { currentPermissions } from './access.mock';
import type { OrganisationRole } from '@/types/auth';

/**
 * In-memory demonstration database, one dataset per organisation.
 * It stands in for the backend: derived fields (status, score, counts) are
 * computed here exactly as the API would return them. Data resets on reload.
 */
const store = new Map<string, MockDataset>();

/**
 * Organisations registered through onboarding have no generated data, so
 * their datasets are kept in this browser's storage between page loads.
 * The two built-in demonstration organisations are regenerated instead.
 */
export const REGISTERED_ORG_PREFIX = 'org-reg-';
const DATASETS_KEY = 'chengeta.demo.datasets';

function readPersisted(): Record<string, MockDataset> {
  try {
    return JSON.parse(window.localStorage.getItem(DATASETS_KEY) ?? '{}') as Record<string, MockDataset>;
  } catch {
    return {};
  }
}

export function persistRegisteredDatasets(): void {
  const out: Record<string, MockDataset> = {};
  for (const [id, ds] of store) if (id.startsWith(REGISTERED_ORG_PREFIX)) out[id] = ds;
  if (Object.keys(out).length) window.localStorage.setItem(DATASETS_KEY, JSON.stringify({ ...readPersisted(), ...out }));
}

if (typeof window !== 'undefined') window.addEventListener('pagehide', persistRegisteredDatasets);

export function getDataset(organisationId: string): MockDataset {
  let ds = store.get(organisationId);
  if (!ds) {
    if (organisationId.startsWith(REGISTERED_ORG_PREFIX)) {
      const saved = readPersisted()[organisationId];
      if (!saved) throw new ApiError(404, { code: 'not_found', message: 'Organisation was not found.' });
      ds = saved;
    } else {
      ds = generateDataset(organisationId, new Date());
    }
    store.set(organisationId, ds);
  }
  return ds;
}

/** Adds a newly registered organisation's dataset. */
export function addDataset(organisationId: string, ds: MockDataset): void {
  store.set(organisationId, ds);
  persistRegisteredDatasets();
}

/** Whether the demonstration store knows this organisation. */
export function hasDataset(organisationId: string): boolean {
  return store.has(organisationId) || (organisationId.startsWith(REGISTERED_ORG_PREFIX) && organisationId in readPersisted());
}

export function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function currentActor(): { name: string; role: string } {
  const session = readMockSession();
  if (!session) return { name: 'Unknown user', role: '' };
  return { name: `${session.user.firstName} ${session.user.lastName}`, role: ROLE_LABEL[session.user.role] };
}

export function recordAudit(organisationId: string, e: Omit<AuditEvent, 'id' | 'organisationId' | 'actor' | 'actorRole' | 'at'>): void {
  const actor = currentActor();
  getDataset(organisationId).audit.unshift({
    id: newId('aud'),
    organisationId,
    actor: actor.name,
    actorRole: actor.role,
    at: new Date().toISOString(),
    ...e,
  });
}

// ---------- derived views (compliance engine) ----------

export function policyOf(ds: MockDataset) {
  return ds.settings.policy;
}

export function viewRecord(ds: MockDataset, rec: ComplianceRecord, now = new Date()): ComplianceRecordView {
  const daysRemaining = daysUntil(rec.expiryDate, now);
  return {
    ...rec,
    daysRemaining,
    status: recordStatus(daysRemaining, rec.verification, policyOf(ds).expiringWindowDays),
    documentCount: ds.documents.filter((d) => d.recordId === rec.id && !d.deletedAt).length,
  };
}

export function currentVehicleRecords(ds: MockDataset, vehicleId: string): ComplianceRecordView[] {
  return ds.records
    .filter((r) => r.vehicleId === vehicleId && r.current && (VEHICLE_CATEGORIES as readonly string[]).includes(r.category))
    .map((r) => viewRecord(ds, r));
}

export function currentDriverRecords(ds: MockDataset, driverId: string): ComplianceRecordView[] {
  return ds.records
    .filter((r) => r.driverId === driverId && r.current && (DRIVER_CATEGORIES as readonly string[]).includes(r.category))
    .map((r) => viewRecord(ds, r));
}

const label = (c: ComplianceCategory) => COMPLIANCE_CATEGORY_LABEL[c];

export function evaluateVehicle(ds: MockDataset, v: Vehicle, now = new Date()): Evaluation<ComplianceRecordView> {
  const levels = vehicleRequirementLevels(policyOf(ds), v.type, v.requirementOverrides);
  return evaluate(currentVehicleRecords(ds, v.id), levels, policyOf(ds), now, label);
}

export function evaluateDriver(ds: MockDataset, d: Driver, now = new Date()): Evaluation<ComplianceRecordView> {
  const levels = driverRequirementLevels(policyOf(ds), d.licenceClasses);
  return evaluate(currentDriverRecords(ds, d.id), levels, policyOf(ds), now, label);
}

export function toEvaluationView(e: Evaluation<ComplianceRecordView>): SubjectEvaluation {
  return {
    score: e.score,
    status: e.status,
    risk: e.risk,
    riskReasons: e.riskReasons,
    counts: e.counts,
    items: e.items.map(({ records, ...rest }) => ({ ...rest, recordIds: records.map((r) => r.id) })),
  };
}

export function driverName(d: Driver | undefined): string | null {
  return d ? `${d.firstName} ${d.lastName}` : null;
}

export function summariseVehicle(ds: MockDataset, v: Vehicle): VehicleSummary {
  const e = evaluateVehicle(ds, v);
  return {
    ...v,
    driverName: driverName(ds.drivers.find((d) => d.id === v.driverId)),
    complianceStatus: e.status,
    complianceScore: e.score,
    risk: e.risk,
  };
}

export function summariseDriver(ds: MockDataset, d: Driver): DriverSummary {
  const recs = currentDriverRecords(ds, d.id);
  const e = evaluateDriver(ds, d);
  const expiry = (c: string) => recs.find((r) => r.category === c)?.expiryDate ?? null;
  return {
    ...d,
    fullName: `${d.firstName} ${d.lastName}`,
    licenceExpiry: expiry('driver_licence'),
    defensiveDrivingExpiry: expiry('defensive_driving'),
    medicalCertificateExpiry: expiry('medical_certificate'),
    assignedVehicles: ds.vehicles
      .filter((v) => v.driverId === d.id)
      .map((v) => ({ id: v.id, fleetNumber: v.fleetNumber, registration: v.registration })),
    complianceStatus: e.status,
    complianceScore: e.score,
    risk: e.risk,
  };
}

export function profileSummary(ds: MockDataset, v: Vehicle): ComplianceProfileSummary {
  const e = evaluateVehicle(ds, v);
  const recs = e.items.flatMap((i) => (i.scored ? i.records : []));
  const next = [...recs].sort((a, b) => a.daysRemaining - b.daysRemaining)[0];
  const lastUpdated = [v.updatedAt, ...recs.map((r) => r.updatedAt)].sort().at(-1) ?? v.updatedAt;
  return {
    vehicleId: v.id,
    fleetNumber: v.fleetNumber,
    registration: v.registration,
    vehicleLabel: `${v.make} ${v.model}`,
    vehicleType: v.type,
    department: v.department,
    score: e.score,
    status: e.status,
    risk: e.risk,
    counts: e.counts,
    missingDocuments: recs.filter((r) => r.documentCount === 0).length,
    missingRequirements: e.counts.missing,
    nextExpiry: next ? { category: next.category, date: next.expiryDate, daysRemaining: next.daysRemaining } : null,
    lastUpdated,
  };
}

/** Human label for the subject of an audit event. */
export function auditTarget(ds: MockDataset, e: AuditEvent): string {
  if (e.vehicleId) {
    const v = ds.vehicles.find((x) => x.id === e.vehicleId);
    if (v) return e.action === 'created' && e.entity === 'vehicle' ? `${v.fleetNumber} · ${v.make} ${v.model}` : `${v.fleetNumber} · ${v.registration}`;
  }
  if (e.driverId) {
    const d = ds.drivers.find((x) => x.id === e.driverId);
    if (d) return `${d.firstName} ${d.lastName} (${d.employeeNumber})`;
  }
  if (e.entity === 'user') {
    const m = ds.members.find((x) => x.id === e.entityId);
    if (m) return m.name;
  }
  if (e.entity === 'settings' || e.entity === 'organisation') return ds.settings.business.tradingName || ds.settings.business.legalName;
  return '';
}

// ---------- permissions (the mock stands in for the API, so it enforces them too) ----------

export function currentRole(): OrganisationRole | null {
  return readMockSession()?.user.role ?? null;
}

/** Throws 403 like the API would. The UI hides these actions; this is the backstop. */
export function requirePermission(permission: Permission): void {
  if (!currentPermissions().includes(permission)) {
    throw new ApiError(403, { code: 'forbidden', message: 'Your role does not allow this action.' });
  }
  // An ended trial, a cancelled subscription or a suspended account makes records read-only.
  // Billing, support, user management, exports and the audit trail stay available.
  const org = getActiveOrganisation();
  if (org && !STILL_ALLOWED_WHEN_READ_ONLY.includes(permission)) assertWritable(org);
}

const STILL_ALLOWED_WHEN_READ_ONLY: Permission[] = ['audit.read', 'reports.export', 'subscription.manage', 'subscription.invoices.pay', 'support.write', 'users.invite', 'users.update', 'users.deactivate', 'roles.create', 'roles.update', 'roles.delete', 'roles.manage', 'support_access.manage'];

// ---------- verification (records and their documents move together) ----------

/**
 * Records a verification decision on a record and every document attached to
 * it. Verification is never implied by upload; it is an explicit decision by
 * someone with compliance:verify.
 */
export function applyVerification(
  orgId: string,
  rec: ComplianceRecord,
  decision: 'verified' | 'rejected',
  reason?: string,
): void {
  requirePermission('compliance.verify');
  const ds = getDataset(orgId);
  const actor = currentActor().name;
  const at = new Date().toISOString();
  const before = rec.verification;
  rec.verification = decision;
  rec.verifiedBy = actor;
  rec.verifiedAt = at;
  rec.rejectionReason = decision === 'rejected' ? reason : undefined;
  rec.updatedAt = at;
  for (const doc of ds.documents.filter((d) => d.recordId === rec.id && !d.deletedAt)) {
    doc.reviewStatus = decision;
    doc.reviewedBy = actor;
    doc.reviewedAt = at;
    doc.rejectionReason = rec.rejectionReason;
  }
  const label = COMPLIANCE_CATEGORY_LABEL[rec.category].toLowerCase();
  recordAudit(orgId, {
    entity: 'record',
    entityId: rec.id,
    vehicleId: rec.vehicleId,
    driverId: rec.driverId,
    action: decision === 'verified' ? 'verified' : 'rejected',
    summary: decision === 'verified' ? `verified the ${label} for` : `rejected the ${label} document for`,
    changes: [{ field: 'Verification', from: before, to: decision === 'rejected' && reason ? `rejected: ${reason}` : decision }],
  });
}
