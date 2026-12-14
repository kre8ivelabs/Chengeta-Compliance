import type { Db } from './db.ts';
import type { Driver as DriverRow, Vehicle as VehicleRow } from '../generated/client.ts';
import type { CompliancePolicy } from '../../src/domain/compliance/policy.ts';
import type { DriverSummary, VehicleSummary, Vehicle, Driver } from '../../src/types/fleet.ts';
import { evaluateDriver, evaluateVehicle, withDocumentCounts, type RecordWithCount } from './evaluation.ts';
import { notFound } from './errors.ts';

/**
 * Tenant-scoped lookups. Every read of a tenant-owned row goes through a
 * where-clause on organisationId, so a record id from another organisation
 * resolves to "not found", exactly as an id that does not exist.
 */
export async function findVehicle(db: Db, orgId: string, id: string): Promise<VehicleRow> {
  const v = await db.vehicle.findFirst({ where: { id, organisationId: orgId } });
  if (!v) throw notFound('Vehicle');
  return v;
}

export async function findDriver(db: Db, orgId: string, id: string): Promise<DriverRow> {
  const d = await db.driver.findFirst({ where: { id, organisationId: orgId } });
  if (!d) throw notFound('Driver');
  return d;
}

export async function currentRecords(db: Db, orgId: string, where: { vehicleId?: string | { in: string[] }; driverId?: string | { in: string[] } }): Promise<RecordWithCount[]> {
  const rows = await db.complianceRecord.findMany({ where: { organisationId: orgId, current: true, ...where } });
  return withDocumentCounts(db, orgId, rows);
}

const iso = (d: Date) => d.toISOString();

export function vehicleDto(v: VehicleRow): Vehicle {
  return {
    id: v.id,
    organisationId: v.organisationId,
    fleetNumber: v.fleetNumber,
    registration: v.registration,
    make: v.make,
    model: v.model,
    year: v.year,
    chassisNumber: v.chassisNumber,
    type: v.type as Vehicle['type'],
    fuelType: v.fuelType as Vehicle['fuelType'],
    department: v.department,
    branch: v.branch,
    driverId: v.driverId,
    operationalStatus: v.operationalStatus as Vehicle['operationalStatus'],
    notes: v.notes,
    requirementOverrides: (v.requirementOverrides ?? undefined) as Vehicle['requirementOverrides'],
    createdAt: iso(v.createdAt),
    updatedAt: iso(v.updatedAt),
  };
}

export function driverDto(d: DriverRow): Driver {
  return {
    id: d.id,
    organisationId: d.organisationId,
    firstName: d.firstName,
    lastName: d.lastName,
    employeeNumber: d.employeeNumber,
    phone: d.phone,
    email: d.email,
    licenceNumber: d.licenceNumber,
    licenceClasses: d.licenceClasses as Driver['licenceClasses'],
    department: d.department,
    branch: d.branch,
    status: d.status as Driver['status'],
    hireDate: d.hireDate,
    notes: d.notes,
    createdAt: iso(d.createdAt),
    updatedAt: iso(d.updatedAt),
  };
}

/** Vehicle summaries for many vehicles in three queries. */
export async function summariseVehicles(db: Db, orgId: string, vehicles: VehicleRow[], policy: CompliancePolicy): Promise<VehicleSummary[]> {
  const ids = vehicles.map((v) => v.id);
  const records = await currentRecords(db, orgId, { vehicleId: { in: ids } });
  const driverIds = [...new Set(vehicles.map((v) => v.driverId).filter((x): x is string => !!x))];
  const drivers = driverIds.length ? await db.driver.findMany({ where: { organisationId: orgId, id: { in: driverIds } } }) : [];
  const names = new Map(drivers.map((d) => [d.id, `${d.firstName} ${d.lastName}`]));
  const today = new Date();
  return vehicles.map((v) => {
    const e = evaluateVehicle(v, records.filter((r) => r.vehicleId === v.id), policy, today);
    return { ...vehicleDto(v), driverName: v.driverId ? (names.get(v.driverId) ?? null) : null, complianceStatus: e.status, complianceScore: e.score, risk: e.risk };
  });
}

export async function summariseDrivers(db: Db, orgId: string, drivers: DriverRow[], policy: CompliancePolicy): Promise<DriverSummary[]> {
  const ids = drivers.map((d) => d.id);
  const records = await currentRecords(db, orgId, { driverId: { in: ids } });
  const vehicles = ids.length ? await db.vehicle.findMany({ where: { organisationId: orgId, driverId: { in: ids } }, select: { id: true, fleetNumber: true, registration: true, driverId: true } }) : [];
  const today = new Date();
  return drivers.map((d) => {
    const own = records.filter((r) => r.driverId === d.id);
    const e = evaluateDriver(d, own, policy, today);
    const expiry = (c: string) => own.filter((r) => r.category === c).map((r) => r.expiryDate).sort()[0] ?? null;
    return {
      ...driverDto(d),
      fullName: `${d.firstName} ${d.lastName}`,
      licenceExpiry: expiry('driver_licence'),
      defensiveDrivingExpiry: expiry('defensive_driving'),
      medicalCertificateExpiry: expiry('medical_certificate'),
      assignedVehicles: vehicles.filter((v) => v.driverId === d.id).map(({ id, fleetNumber, registration }) => ({ id, fleetNumber, registration })),
      complianceStatus: e.status,
      complianceScore: e.score,
      risk: e.risk,
    };
  });
}
