import type { ComplianceCategory } from '../types/compliance';

/** Requirement names, shared by the web app, reports and the API. */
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
