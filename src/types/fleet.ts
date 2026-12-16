import type { ComplianceCategory, ComplianceStatus, OperationalStatus, RequirementLevel, VehicleType } from './compliance';
import type { RiskLevel } from '../domain/compliance/evaluate';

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
  /** Vehicle-specific changes to the organisation's default requirements. */
  requirementOverrides?: Partial<Record<ComplianceCategory, RequirementLevel>>;
  createdAt: string;
  updatedAt: string;
}

/** Vehicle as returned by list/detail endpoints, with server-derived fields. */
export interface VehicleSummary extends Vehicle {
  driverName: string | null;
  complianceStatus: ComplianceStatus;
  complianceScore: number;
  risk: RiskLevel;
}

export type VehicleInput = Omit<Vehicle, 'id' | 'organisationId' | 'createdAt' | 'updatedAt' | 'requirementOverrides'>;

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
  complianceScore: number;
  risk: RiskLevel;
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
  missingRequirements: number;
  risk: RiskLevel;
  vehicleType: VehicleType;
  nextExpiry: { category: ComplianceCategory; date: string; daysRemaining: number } | null;
  lastUpdated: string;
}

/** One requirement as evaluated by the compliance engine, as the API returns it. */
export interface RequirementView {
  category: ComplianceCategory;
  level: RequirementLevel;
  status: ComplianceStatus;
  daysRemaining: number | null;
  score: number;
  weight: number;
  scored: boolean;
  reasons: string[];
  recordIds: string[];
}

/** Engine result for one vehicle or driver, with the explanation behind the score. */
export interface SubjectEvaluation {
  score: number;
  status: ComplianceStatus;
  risk: RiskLevel;
  riskReasons: string[];
  counts: CategoryCount;
  items: RequirementView[];
}

/** One period in a vehicle's driver assignment history. */
export interface VehicleAssignmentView {
  id: string;
  vehicleId: string;
  vehicleLabel: string;
  driverId: string;
  driverName: string;
  startsAt: string;
  endsAt: string | null;
  status: 'active' | 'ended' | 'void';
  /** False for shared (pool) vehicles where drivers may overlap. */
  exclusive: boolean;
  /** inferred: carried over when history began; the start date is assumed. */
  evidence: 'recorded' | 'inferred';
  reason: string;
  assignedBy: string;
  endedBy: string | null;
  endReason: string | null;
  createdAt: string;
  history: { at: string; actor: string; action: string; note?: string }[];
}

export interface AssignmentInput {
  driverId: string;
  startsAt: string;
  endsAt?: string | null;
  exclusive?: boolean;
  reason: string;
}
