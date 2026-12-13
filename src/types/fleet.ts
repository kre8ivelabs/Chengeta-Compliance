import type { ComplianceCategory, ComplianceStatus, OperationalStatus, VehicleType } from './compliance';

export const FUEL_TYPES = ['Diesel', 'Petrol', 'Hybrid', 'Electric', 'LPG', 'Not applicable'] as const;
export type FuelType = (typeof FUEL_TYPES)[number];

/** Internal fleet asset record. Not a registration with any authority. */
export interface Vehicle {
  id: string;
  organisationId: string;
  fleetNumber: string;
  /** Registration number recorded as an internal identifier. */
  registration: string;
  make: string;
  model: string;
  year: number;
  chassisNumber: string;
  type: VehicleType;
  fuelType: FuelType;
  department: string;
  branch: string;
  driverId: string | null;
  operationalStatus: OperationalStatus;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

/** Vehicle as returned by list/detail endpoints, with server-derived fields. */
export interface VehicleSummary extends Vehicle {
  driverName: string | null;
  complianceStatus: ComplianceStatus;
  complianceScore: number;
}

export type VehicleInput = Omit<Vehicle, 'id' | 'organisationId' | 'createdAt' | 'updatedAt'>;

export type DriverStatus = 'active' | 'on_leave' | 'suspended' | 'inactive';

/** Zimbabwe driving licence classes. */
export const LICENCE_CLASSES = ['1', '2', '3', '4', '5'] as const;
export type LicenceClass = (typeof LICENCE_CLASSES)[number];

export interface Driver {
  id: string;
  organisationId: string;
  firstName: string;
  lastName: string;
  employeeNumber: string;
  phone: string;
  email: string;
  licenceNumber: string;
  licenceClasses: LicenceClass[];
  department: string;
  branch: string;
  status: DriverStatus;
  hireDate: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface DriverSummary extends Driver {
  fullName: string;
  licenceExpiry: string | null;
  defensiveDrivingExpiry: string | null;
  medicalCertificateExpiry: string | null;
  assignedVehicles: { id: string; fleetNumber: string; registration: string }[];
  complianceStatus: ComplianceStatus;
}

export type DriverInput = Omit<Driver, 'id' | 'organisationId' | 'createdAt' | 'updatedAt'>;

/** Driver creation also captures the first licence and certificate expiries. */
export interface NewDriverInput extends DriverInput {
  licenceExpiry: string;
  defensiveDrivingExpiry?: string;
  medicalCertificateExpiry?: string;
}

export type CategoryCount = Record<ComplianceStatus, number>;

export interface ComplianceProfileSummary {
  vehicleId: string;
  fleetNumber: string;
  registration: string;
  vehicleLabel: string;
  department: string;
  score: number;
  status: ComplianceStatus;
  counts: CategoryCount;
  missingDocuments: number;
  nextExpiry: { category: ComplianceCategory; date: string; daysRemaining: number } | null;
  lastUpdated: string;
}
