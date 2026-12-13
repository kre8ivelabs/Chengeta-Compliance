import type { ComplianceCategory, ComplianceStatus, OperationalStatus, Priority } from '@/types/compliance';
import type { OrganisationRole } from '@/types/auth';

export const COMPLIANCE_STATUS_LABEL: Record<ComplianceStatus, string> = {
  compliant: 'Compliant',
  expiring: 'Expiring soon',
  overdue: 'Overdue',
  pending: 'Pending verification',
};

export const COMPLIANCE_CATEGORY_LABEL: Record<ComplianceCategory, string> = {
  vehicle_licence: 'Vehicle licence',
  insurance: 'Insurance',
  roadworthiness: 'Roadworthiness (VID)',
  permit: 'Operating permit',
  road_user_charge: 'Road user charge',
  driver_licence: 'Driver licence',
  documentation: 'Documentation',
};

export const OPERATIONAL_STATUS_LABEL: Record<OperationalStatus, string> = {
  in_operation: 'In operation',
  in_transit: 'In transit',
  standby: 'Standby',
  workshop: 'In workshop',
  off_road: 'Off road',
};

export const PRIORITY_LABEL: Record<Priority, string> = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

export const ROLE_LABEL: Record<OrganisationRole, string> = {
  organisation_admin: 'Organisation Administrator',
  compliance_manager: 'Compliance Manager',
  fleet_manager: 'Fleet Manager',
  finance_officer: 'Finance Officer',
  operations_manager: 'Operations Manager',
  auditor: 'Auditor (read-only)',
};
