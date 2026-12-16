/**
 * Status model shared by every module.
 * - compliant: valid and verified
 * - expiring: valid, inside the reminder window
 * - overdue: expired (non-compliant)
 * - missing: a required record is not on file (non-compliant)
 * - pending: on file but not yet verified against the original
 * - rejected: the supporting document was rejected and needs correction
 */
export type ComplianceStatus = 'compliant' | 'expiring' | 'overdue' | 'missing' | 'pending' | 'rejected';

export const COMPLIANCE_STATUSES: readonly ComplianceStatus[] = ['compliant', 'expiring', 'pending', 'rejected', 'overdue', 'missing'];

/** Review state of a record or document. Upload alone never makes a requirement compliant. */
export type VerificationStatus = 'pending' | 'verified' | 'rejected';

/** Whether a category applies to a given vehicle or driver. */
export type RequirementLevel = 'required' | 'optional' | 'not_applicable';

export type Currency = 'USD' | 'ZWG';
export const CURRENCIES: readonly Currency[] = ['USD', 'ZWG'];

export type ComplianceCategory =
  | 'vehicle_licence'
  | 'insurance'
  | 'roadworthiness'
  | 'permit'
  | 'road_user_charge'
  | 'toll_card'
  | 'driver_licence'
  | 'defensive_driving'
  | 'medical_certificate'
  | 'documentation';

/** Categories tracked against vehicles (as opposed to drivers). */
export const VEHICLE_CATEGORIES = ['vehicle_licence', 'road_user_charge', 'insurance', 'roadworthiness', 'permit', 'toll_card'] as const;
export type VehicleCategory = (typeof VEHICLE_CATEGORIES)[number];

/** Categories tracked against drivers. */
export const DRIVER_CATEGORIES = ['driver_licence', 'defensive_driving', 'medical_certificate'] as const;
export type DriverCategory = (typeof DRIVER_CATEGORIES)[number];

export type OperationalStatus = 'in_operation' | 'workshop' | 'standby' | 'off_road' | 'in_transit';

export const VEHICLE_TYPES = [
  'Heavy commercial vehicle',
  'Truck',
  'Trailer',
  'Bus',
  'Light commercial vehicle',
  'Passenger vehicle',
  'Construction vehicle',
] as const;

export type VehicleType =
  | 'Heavy commercial vehicle'
  | 'Truck'
  | 'Trailer'
  | 'Bus'
  | 'Light commercial vehicle'
  | 'Passenger vehicle'
  | 'Construction vehicle';

export type Priority = 'critical' | 'high' | 'medium' | 'low';
