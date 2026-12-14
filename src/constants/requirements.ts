import type { ComplianceCategory } from '@/types/compliance';

/** Suggested issuer for a new record. The user can change it. */
export const SUGGESTED_ISSUER: Partial<Record<ComplianceCategory, string>> = {
  vehicle_licence: 'ZINARA',
  road_user_charge: 'ZINARA',
  roadworthiness: 'Vehicle Inspection Department (VID)',
  driver_licence: 'Central Vehicle Registry (CVR)',
  defensive_driving: 'Traffic Safety Council of Zimbabwe',
  toll_card: 'ZINARA',
};
