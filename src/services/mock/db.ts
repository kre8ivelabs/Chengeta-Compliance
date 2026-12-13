import type { ComplianceStatus } from '@/types/compliance';
import { VEHICLE_CATEGORIES, DRIVER_CATEGORIES } from '@/types/compliance';
import type { ComplianceProfileSummary, Driver, DriverSummary, Vehicle, VehicleSummary } from '@/types/fleet';
import type { AuditEvent, ComplianceRecord, ComplianceRecordView } from '@/types/records';
import { ROLE_LABEL } from '@/constants/labels';
import { complianceScore, deriveItemStatus, worstStatus } from '@/utils/compliance';
import { daysBetween } from '@/utils/dates';
import { generateDataset, type MockDataset } from './data/generate';
import { readMockSession } from './auth.mock';

/**
 * In-memory demonstration database, one dataset per organisation.
 * It stands in for the backend: derived fields (status, score, counts) are
 * computed here exactly as the API would return them. Data resets on reload.
 */
const store = new Map<string, MockDataset>();

export function getDataset(organisationId: string): MockDataset {
  let ds = store.get(organisationId);
  if (!ds) {
    ds = generateDataset(organisationId, new Date());
    store.set(organisationId, ds);
  }
  return ds;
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

// ---------- derived views ----------

export function viewRecord(ds: MockDataset, rec: ComplianceRecord, now = new Date()): ComplianceRecordView {
  const daysRemaining = daysBetween(now, new Date(rec.expiryDate));
  return {
    ...rec,
    daysRemaining,
    status: deriveItemStatus(daysRemaining, rec.verified),
    documentCount: ds.documents.filter((d) => d.recordId === rec.id).length,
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

export function driverName(d: Driver | undefined): string | null {
  return d ? `${d.firstName} ${d.lastName}` : null;
}

export function summariseVehicle(ds: MockDataset, v: Vehicle): VehicleSummary {
  const recs = currentVehicleRecords(ds, v.id);
  return {
    ...v,
    driverName: driverName(ds.drivers.find((d) => d.id === v.driverId)),
    complianceStatus: recs.length ? worstStatus(recs.map((r) => r.status)) : 'pending',
    complianceScore: complianceScore(recs),
  };
}

export function summariseDriver(ds: MockDataset, d: Driver): DriverSummary {
  const recs = currentDriverRecords(ds, d.id);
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
    complianceStatus: recs.length ? worstStatus(recs.map((r) => r.status)) : 'pending',
  };
}

export function profileSummary(ds: MockDataset, v: Vehicle): ComplianceProfileSummary {
  const recs = currentVehicleRecords(ds, v.id);
  const counts: Record<ComplianceStatus, number> = { compliant: 0, expiring: 0, overdue: 0, pending: 0 };
  recs.forEach((r) => counts[r.status]++);
  const next = [...recs].sort((a, b) => a.daysRemaining - b.daysRemaining)[0];
  const lastUpdated = [v.updatedAt, ...recs.map((r) => r.updatedAt)].sort().at(-1) ?? v.updatedAt;
  return {
    vehicleId: v.id,
    fleetNumber: v.fleetNumber,
    registration: v.registration,
    vehicleLabel: `${v.make} ${v.model}`,
    department: v.department,
    score: complianceScore(recs),
    status: recs.length ? worstStatus(recs.map((r) => r.status)) : 'pending',
    counts,
    missingDocuments: recs.filter((r) => r.documentCount === 0).length,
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
  return '';
}
