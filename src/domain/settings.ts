import { DEFAULT_AUTOMATION_RULES } from './alerts';
import { DEFAULT_POLICY } from './compliance/policy';
import { VEHICLE_TYPES } from '../types/compliance';
import type { BusinessDetails, OrganisationSettings, PermitCategory } from '../types/settings';

export const DEFAULT_PERMIT_CATEGORIES: PermitCategory[] = [
  { id: 'cross_border', name: 'Cross-border road transport permit', defaultIssuer: 'C-BRTA (South Africa)', active: true },
  { id: 'goods', name: 'Goods transport operator permit', defaultIssuer: 'Ministry of Transport (Zimbabwe)', active: true },
  { id: 'passenger', name: 'Passenger transport permit', defaultIssuer: 'Ministry of Transport (Zimbabwe)', active: true },
  { id: 'abnormal_load', name: 'Abnormal-load permit', defaultIssuer: 'Ministry of Transport (Zimbabwe)', active: true },
  { id: 'operating', name: 'Operating permit', defaultIssuer: 'Local authority', active: true },
];

/** Settings for a new organisation. Every value can be changed by its administrator. */
export function createDefaultSettings(business: BusinessDetails, now: Date = new Date()): OrganisationSettings {
  return {
    business,
    departments: [],
    branches: [],
    enabledVehicleTypes: [...VEHICLE_TYPES],
    policy: structuredClone(DEFAULT_POLICY),
    permitCategories: structuredClone(DEFAULT_PERMIT_CATEGORIES),
    disabledDocumentCategories: [],
    customDocumentCategories: [],
    automationRules: structuredClone(DEFAULT_AUTOMATION_RULES),
    currency: { default: 'USD', enabled: ['USD', 'ZWG'] },
    notifications: { channels: { in_app: true, email: true, sms: false, whatsapp: false }, dailyDigest: true },
    retention: { documentYears: 7, auditYears: 7 },
    allowSupportAccessRequests: true,
    updatedAt: now.toISOString(),
    updatedBy: 'System',
  };
}
