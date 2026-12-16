import type { ComplianceCategory, ComplianceStatus, RequirementLevel, VehicleType } from '../../types/compliance';

/**
 * Organisation-configurable compliance rules. One policy drives status,
 * scoring and reminders in every module, in the browser and on the server.
 */
export interface CompliancePolicy {
  /** Days before expiry at which a valid record counts as "expiring". */
  expiringWindowDays: number;
  /** Score (0–100) given to a requirement in each status. */
  statusScores: Record<ComplianceStatus, number>;
  /** Points removed from a requirement whose record has no supporting document. */
  missingDocumentPenalty: number;
  /** Relative weight of each category in the overall score. */
  categoryWeights: Record<ComplianceCategory, number>;
  /** Default requirement level per vehicle category. Unlisted categories are not applicable. */
  vehicleRequirements: Record<VehicleType, Partial<Record<ComplianceCategory, RequirementLevel>>>;
  driverRequirements: Partial<Record<ComplianceCategory, RequirementLevel>>;
  /** Licence classes that make a driver a professional driver (buses, heavy vehicles). */
  professionalLicenceClasses: string[];
  /** Applied on top of driverRequirements for professional drivers. */
  professionalDriverRequirements: Partial<Record<ComplianceCategory, RequirementLevel>>;
  /** Reminder stages in days before expiry. 0 is the expiry date itself. */
  reminderDays: number[];
}

const HEAVY: Partial<Record<ComplianceCategory, RequirementLevel>> = {
  vehicle_licence: 'required',
  insurance: 'required',
  roadworthiness: 'required',
  road_user_charge: 'required',
  permit: 'required',
  toll_card: 'optional',
};

export const DEFAULT_POLICY: CompliancePolicy = {
  expiringWindowDays: 30,
  statusScores: { compliant: 100, pending: 75, expiring: 50, rejected: 25, overdue: 0, missing: 0 },
  missingDocumentPenalty: 10,
  categoryWeights: {
    vehicle_licence: 1.25,
    insurance: 1.5,
    roadworthiness: 1.5,
    road_user_charge: 1,
    permit: 1,
    toll_card: 0.5,
    driver_licence: 1.5,
    defensive_driving: 1,
    medical_certificate: 1,
    documentation: 0.5,
  },
  vehicleRequirements: {
    'Heavy commercial vehicle': HEAVY,
    Truck: HEAVY,
    Trailer: { vehicle_licence: 'required', insurance: 'required', roadworthiness: 'required', road_user_charge: 'required', permit: 'required' },
    Bus: { vehicle_licence: 'required', insurance: 'required', roadworthiness: 'required', permit: 'required', toll_card: 'optional' },
    'Light commercial vehicle': { vehicle_licence: 'required', insurance: 'required', roadworthiness: 'required', toll_card: 'optional' },
    'Passenger vehicle': { vehicle_licence: 'required', insurance: 'required', roadworthiness: 'required', toll_card: 'optional' },
    'Construction vehicle': { vehicle_licence: 'required', insurance: 'required', roadworthiness: 'required' },
  },
  driverRequirements: { driver_licence: 'required', defensive_driving: 'optional', medical_certificate: 'optional' },
  professionalLicenceClasses: ['1', '2'],
  professionalDriverRequirements: { defensive_driving: 'required', medical_certificate: 'required' },
  reminderDays: [90, 60, 30, 14, 7, 0],
};

/** Requirement levels for one vehicle: policy default for its category, then per-vehicle overrides. */
export function vehicleRequirementLevels(
  policy: CompliancePolicy,
  type: VehicleType,
  overrides?: Partial<Record<ComplianceCategory, RequirementLevel>>,
): Partial<Record<ComplianceCategory, RequirementLevel>> {
  return { ...policy.vehicleRequirements[type], ...overrides };
}

export function requiredCategories(levels: Partial<Record<ComplianceCategory, RequirementLevel>>): ComplianceCategory[] {
  return (Object.entries(levels) as [ComplianceCategory, RequirementLevel][]).filter(([, l]) => l === 'required').map(([c]) => c);
}

export function driverRequirementLevels(
  policy: CompliancePolicy,
  licenceClasses: readonly string[],
  overrides?: Partial<Record<ComplianceCategory, RequirementLevel>>,
): Partial<Record<ComplianceCategory, RequirementLevel>> {
  const professional = licenceClasses.some((c) => policy.professionalLicenceClasses.includes(c));
  return { ...policy.driverRequirements, ...(professional ? policy.professionalDriverRequirements : {}), ...overrides };
}
