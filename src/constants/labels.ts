import type { ComplianceCategory, ComplianceStatus, OperationalStatus, Priority, RequirementLevel, VerificationStatus } from '@/types/compliance';
import type { OrganisationRole } from '@/types/auth';
import type { DriverStatus, LicenceClass } from '@/types/fleet';
import type { DocumentCategory, InspectionOutcome, PaymentStatus } from '@/types/records';

export const COMPLIANCE_STATUS_LABEL: Record<ComplianceStatus, string> = {
  compliant: 'Compliant',
  expiring: 'Expiring soon',
  overdue: 'Expired',
  missing: 'Missing',
  pending: 'Pending verification',
  rejected: 'Rejected',
};

/** Longer form used where the non-compliant meaning must be explicit. */
export const COMPLIANCE_STATUS_DESCRIPTION: Record<ComplianceStatus, string> = {
  compliant: 'Valid and verified',
  expiring: 'Valid, approaching expiry',
  overdue: 'Non-compliant: expired',
  missing: 'Non-compliant: required record missing',
  pending: 'On file, awaiting verification',
  rejected: 'Document rejected, correction needed',
};

export const REQUIREMENT_LEVEL_LABEL: Record<RequirementLevel, string> = { required: 'Required', optional: 'Optional', not_applicable: 'Not applicable' };
export const VERIFICATION_LABEL: Record<VerificationStatus, string> = { pending: 'Pending verification', verified: 'Verified', rejected: 'Rejected' };

export const COMPLIANCE_CATEGORY_LABEL: Record<ComplianceCategory, string> = {
  vehicle_licence: 'Vehicle licence',
  insurance: 'Insurance',
  roadworthiness: 'Roadworthiness (VID)',
  permit: 'Operating permit',
  road_user_charge: 'Road user charge',
  toll_card: 'Toll card',
  driver_licence: 'Driver licence',
  defensive_driving: 'Defensive driving certificate',
  medical_certificate: 'Medical certificate',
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

export const DRIVER_STATUS_LABEL: Record<DriverStatus, string> = {
  active: 'Active',
  on_leave: 'On leave',
  suspended: 'Suspended',
  inactive: 'Inactive',
};

export const LICENCE_CLASS_LABEL: Record<LicenceClass, string> = {
  '1': 'Class 1 — Buses',
  '2': 'Class 2 — Heavy vehicles',
  '3': 'Class 3 — Motorcycles',
  '4': 'Class 4 — Light vehicles',
  '5': 'Class 5 — Tractors & plant',
};

export const DOCUMENT_CATEGORY_LABEL: Record<DocumentCategory, string> = {
  licence_disc: 'Vehicle licence disc',
  insurance_cover_note: 'Insurance cover note',
  insurance_policy: 'Insurance policy schedule',
  inspection_certificate: 'Inspection certificate',
  permit: 'Permit',
  payment_receipt: 'Payment receipt',
  driver_licence: 'Driver licence copy',
  driver_certificate: 'Driver certificate',
  vehicle_record: 'Vehicle record',
  other: 'Other',
};

export const INSPECTION_OUTCOME_LABEL: Record<InspectionOutcome, string> = {
  pass: 'Pass',
  conditional: 'Conditional pass',
  fail: 'Fail',
};

export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  paid: 'Paid',
  part_paid: 'Part paid',
  outstanding: 'Outstanding',
};
