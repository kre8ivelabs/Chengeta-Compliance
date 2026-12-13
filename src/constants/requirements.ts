import type { ComplianceCategory, VehicleType } from '@/types/compliance';
import { DRIVER_CATEGORIES } from '@/types/compliance';

/**
 * Default requirement set per vehicle category. In production the organisation
 * configures these and the backend decides what is required.
 */
export function requiredVehicleCategories(type: VehicleType): ComplianceCategory[] {
  const base: ComplianceCategory[] = ['vehicle_licence', 'insurance', 'roadworthiness'];
  if (type === 'Heavy commercial vehicle' || type === 'Truck' || type === 'Trailer') return [...base, 'road_user_charge', 'permit'];
  if (type === 'Bus') return [...base, 'permit'];
  return base;
}

export const REQUIRED_DRIVER_CATEGORIES: readonly ComplianceCategory[] = DRIVER_CATEGORIES;

/** Suggested issuer for a new record. The user can change it. */
export const SUGGESTED_ISSUER: Partial<Record<ComplianceCategory, string>> = {
  vehicle_licence: 'ZINARA',
  road_user_charge: 'ZINARA',
  roadworthiness: 'Vehicle Inspection Department (VID)',
  driver_licence: 'Central Vehicle Registry (CVR)',
  defensive_driving: 'Traffic Safety Council of Zimbabwe',
};
