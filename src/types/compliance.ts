export type ComplianceStatus = 'compliant' | 'expiring' | 'overdue' | 'pending';

export type ComplianceCategory =
  | 'vehicle_licence'
  | 'insurance'
  | 'roadworthiness'
  | 'permit'
  | 'road_user_charge'
  | 'driver_licence'
  | 'defensive_driving'
  | 'medical_certificate'
  | 'documentation';

/** Categories tracked against vehicles (as opposed to drivers). */
export const VEHICLE_CATEGORIES = ['vehicle_licence', 'road_user_charge', 'insurance', 'roadworthiness', 'permit'] as const;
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
