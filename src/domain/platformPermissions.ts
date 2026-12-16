/**
 * CHENGETA platform roles. These belong to CHENGETA TECHNOLOGIES staff and are
 * separate from organisation roles: none of them opens a customer's workspace.
 * Customer records are reached only through a time-limited support grant that
 * the customer's administrator gives (see the support-access routes).
 *
 * The API enforces this matrix on every /platform request; the web app uses it
 * only to decide what to show.
 */

export const PLATFORM_ROLES = ['super_admin', 'operations_admin', 'developer', 'finance_admin', 'support_officer', 'auditor'] as const;
export type PlatformStaffRole = (typeof PLATFORM_ROLES)[number];

export const PLATFORM_ROLE_LABEL: Record<PlatformStaffRole, string> = {
  super_admin: 'CHENGETA Super Admin / Owner',
  operations_admin: 'Platform Operations',
  developer: 'Platform Developer',
  finance_admin: 'Platform Finance',
  support_officer: 'Platform Support',
  auditor: 'Platform Auditor',
};

export type PlatformPermission =
  /** Organisation directory and details (metadata and counts, never customer records). */
  | 'platform:organisations:read'
  /** Suspend or reactivate an organisation. */
  | 'platform:organisations:status'
  /** Change plans, trials, custom terms and module entitlements. */
  | 'platform:subscriptions:manage'
  /** Edit plan prices and limits and commercial settings. */
  | 'platform:pricing:manage'
  /** CHENGETA invoices and payments (read). */
  | 'platform:billing:read'
  /** Verify reported payment references, void invoices. */
  | 'platform:billing:manage'
  /** Support queue (read). */
  | 'platform:support:read'
  /** Assign, reply, change status, add internal notes, escalate, resolve. */
  | 'platform:support:manage'
  /** Ask a customer for time-limited access. */
  | 'platform:support_access:request'
  /** Payment providers, beneficiaries and integration settings. */
  | 'platform:integrations:manage'
  /** Platform and customer audit metadata. */
  | 'platform:audit:read'
  /** Create CHENGETA staff accounts and change their roles. */
  | 'platform:users:manage'
  /** Platform configuration (payment instructions, grace periods). */
  | 'platform:config:manage'
  | 'platform:health:read'
  /** Technical diagnostics: migrations, jobs, configuration flags (never secrets or customer records). */
  | 'platform:technical:read'
  /** Security monitoring: sign-in events, staff MFA status, sessions, elevation requests. */
  | 'platform:security:read'
  /** Reset a staff member's MFA, end their sessions, decide elevation requests. */
  | 'platform:security:manage'
  /** Ask for temporary, approved elevated access (Platform Developer). */
  | 'platform:elevation:request';

const ALL: PlatformPermission[] = [
  'platform:organisations:read',
  'platform:organisations:status',
  'platform:subscriptions:manage',
  'platform:pricing:manage',
  'platform:billing:read',
  'platform:billing:manage',
  'platform:support:read',
  'platform:support:manage',
  'platform:support_access:request',
  'platform:integrations:manage',
  'platform:audit:read',
  'platform:users:manage',
  'platform:config:manage',
  'platform:health:read',
  'platform:technical:read',
  'platform:security:read',
  'platform:security:manage',
];

export const PLATFORM_ROLE_PERMISSIONS: Record<PlatformStaffRole, readonly PlatformPermission[]> = {
  // The owner holds everything except asking for elevation, which is for developers.
  super_admin: ALL,
  operations_admin: [
    'platform:organisations:read',
    'platform:organisations:status',
    'platform:subscriptions:manage',
    'platform:billing:read',
    'platform:support:read',
    'platform:integrations:manage',
    'platform:audit:read',
    'platform:health:read',
    'platform:technical:read',
  ],
  // Technical only. No billing, subscriptions, customer users or customer data;
  // anything more is a temporary elevation that a super administrator approves.
  developer: ['platform:health:read', 'platform:technical:read', 'platform:elevation:request'],
  finance_admin: ['platform:organisations:read', 'platform:billing:read', 'platform:billing:manage', 'platform:pricing:manage', 'platform:config:manage', 'platform:audit:read', 'platform:health:read'],
  support_officer: ['platform:organisations:read', 'platform:support:read', 'platform:support:manage', 'platform:support_access:request', 'platform:health:read'],
  auditor: ['platform:organisations:read', 'platform:billing:read', 'platform:support:read', 'platform:audit:read', 'platform:health:read', 'platform:security:read'],
};

export function platformRoleHas(role: string | null | undefined, permission: PlatformPermission): boolean {
  if (!role || !(PLATFORM_ROLES as readonly string[]).includes(role)) return false;
  return PLATFORM_ROLE_PERMISSIONS[role as PlatformStaffRole].includes(permission);
}

export function isPlatformStaffRole(v: unknown): v is PlatformStaffRole {
  return typeof v === 'string' && (PLATFORM_ROLES as readonly string[]).includes(v);
}

/**
 * The only permissions a Platform Developer can be temporarily elevated to.
 * Billing, subscriptions, pricing, staff accounts, security administration and
 * customer support grants are never elevatable (also enforced by a database
 * constraint on PlatformElevation).
 */
export const ELEVATABLE_PERMISSIONS = ['platform:organisations:read', 'platform:support:read', 'platform:audit:read', 'platform:integrations:manage'] as const satisfies readonly PlatformPermission[];
export type ElevatablePermission = (typeof ELEVATABLE_PERMISSIONS)[number];
export const ELEVATION_MAX_MINUTES = 240;
export const ELEVATION_MIN_MINUTES = 15;

/** Whether a role, plus any active elevation, holds the permission. */
export function platformAccessHas(role: string | null | undefined, elevated: readonly string[] | undefined, permission: PlatformPermission): boolean {
  return platformRoleHas(role, permission) || (!!elevated && elevated.includes(permission) && (ELEVATABLE_PERMISSIONS as readonly string[]).includes(permission));
}
