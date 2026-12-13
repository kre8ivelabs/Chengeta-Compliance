export type ComplianceStatus = 'compliant' | 'expiring' | 'overdue' | 'pending';

export type ComplianceCategory =
  | 'vehicle_licence'
  | 'insurance'
  | 'roadworthiness'
  | 'permit'
  | 'road_user_charge'
  | 'driver_licence'
  | 'documentation';

export type OperationalStatus = 'in_operation' | 'workshop' | 'standby' | 'off_road' | 'in_transit';

export type VehicleType =
  | 'Heavy commercial vehicle'
  | 'Truck'
  | 'Trailer'
  | 'Bus'
  | 'Light commercial vehicle'
  | 'Passenger vehicle'
  | 'Construction vehicle';

export type Priority = 'critical' | 'high' | 'medium' | 'low';
