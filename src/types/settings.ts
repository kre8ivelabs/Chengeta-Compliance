import type { AutomationRule, NotificationChannel } from '../domain/alerts';
import type { CompliancePolicy } from '../domain/compliance/policy';
import type { Currency, VehicleType } from './compliance';
import type { DocumentCategory } from './records';
import type { OnboardingState } from './commercial';

export const INDUSTRIES = [
  'Transport & logistics',
  'Haulage',
  'Mining',
  'Construction',
  'Passenger transport',
  'Corporate fleet',
  'Vehicle leasing',
  'Public institution',
  'Other',
] as const;
export type Industry = (typeof INDUSTRIES)[number];

export interface PermitCategory {
  id: string;
  name: string;
  defaultIssuer: string;
  active: boolean;
}

export interface BusinessDetails {
  legalName: string;
  tradingName: string;
  registrationNumber: string;
  taxNumber: string;
  industry: Industry;
  address: string;
  city: string;
  country: string;
  phone: string;
  email: string;
}

/** Everything an organisation administrator can configure. Stored per organisation. */
export interface OrganisationSettings {
  business: BusinessDetails;
  departments: string[];
  branches: string[];
  enabledVehicleTypes: VehicleType[];
  policy: CompliancePolicy;
  permitCategories: PermitCategory[];
  disabledDocumentCategories: DocumentCategory[];
  customDocumentCategories: string[];
  automationRules: AutomationRule[];
  currency: { default: Currency; enabled: Currency[] };
  notifications: { channels: Record<NotificationChannel, boolean>; dailyDigest: boolean };
  retention: { documentYears: number; auditYears: number };
  /** Whether CHENGETA support may request time-limited access. */
  allowSupportAccessRequests: boolean;
  /** Progress through the onboarding checklist. Absent for organisations set up before onboarding existed. */
  onboarding?: OnboardingState;
  updatedAt: string;
  updatedBy: string;
}
