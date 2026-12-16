import { isPlatformStaffRole, type PlatformStaffRole } from './platformPermissions';

/**
 * One identity system, eight account types. The account type is always derived
 * on the server from the database (platform role or organisation membership);
 * anything a browser sends about roles, organisations or account types is ignored.
 */
export const ACCOUNT_TYPES = [
  'super_admin',
  'platform_operations',
  'platform_developer',
  'platform_finance',
  'platform_support',
  'platform_auditor',
  'customer_admin',
  'customer_employee',
] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];
export type Workspace = 'platform' | 'customer';

export const ACCOUNT_TYPE_LABEL: Record<AccountType, string> = {
  super_admin: 'CHENGETA Super Admin / Owner',
  platform_operations: 'Platform Operations',
  platform_developer: 'Platform Developer',
  platform_finance: 'Platform Finance',
  platform_support: 'Platform Support',
  platform_auditor: 'Platform Auditor',
  customer_admin: 'Customer Organisation Administrator',
  customer_employee: 'Customer Organisation Employee',
};

const BY_PLATFORM_ROLE: Record<PlatformStaffRole, AccountType> = {
  super_admin: 'super_admin',
  operations_admin: 'platform_operations',
  developer: 'platform_developer',
  finance_admin: 'platform_finance',
  support_officer: 'platform_support',
  auditor: 'platform_auditor',
};

export function accountTypeOf(u: { platformAdmin: boolean; platformRole: string | null | undefined; isOrganisationAdmin: boolean }): AccountType {
  if (u.platformAdmin && isPlatformStaffRole(u.platformRole)) return BY_PLATFORM_ROLE[u.platformRole];
  return u.isOrganisationAdmin ? 'customer_admin' : 'customer_employee';
}

export const workspaceOf = (t: AccountType): Workspace => (t.startsWith('customer_') ? 'customer' : 'platform');

/** Every platform account must use a second factor. */
export const mfaRequiredFor = (t: AccountType) => workspaceOf(t) === 'platform';
