import type { OrganisationRole } from '../types/auth';

/**
 * Action permissions. Every organisation member can read their organisation's
 * data; these govern changes and sensitive reads. The server enforces this
 * matrix on every request; the browser uses it only to shape the interface.
 */
export type Permission =
  | 'vehicles:write'
  | 'drivers:write'
  | 'drivers:assign'
  | 'compliance:update'
  | 'compliance:verify'
  /** Run the one-click fleet compliance check. */
  | 'compliance:check'
  | 'documents:upload'
  | 'documents:delete'
  | 'alerts:manage'
  | 'insurance:write'
  | 'inspections:write'
  | 'tolls:write'
  | 'finance:write'
  | 'reports:export'
  | 'audit:read'
  | 'settings:manage'
  | 'users:manage'
  | 'integrations:manage'
  | 'billing:manage'
  | 'support:write'
  /** Record obligations, build quotations and raise payment requests. */
  | 'payments:manage'
  /** Approve payment requests and refunds within the organisation's approval policy. */
  | 'payments:approve';

export const ALL_PERMISSIONS: readonly Permission[] = [
  'vehicles:write',
  'drivers:write',
  'drivers:assign',
  'compliance:update',
  'compliance:verify',
  'compliance:check',
  'documents:upload',
  'documents:delete',
  'alerts:manage',
  'insurance:write',
  'inspections:write',
  'tolls:write',
  'finance:write',
  'reports:export',
  'audit:read',
  'settings:manage',
  'users:manage',
  'integrations:manage',
  'billing:manage',
  'support:write',
  'payments:manage',
  'payments:approve',
];

export const ROLE_PERMISSIONS: Record<OrganisationRole, readonly Permission[]> = {
  organisation_admin: ALL_PERMISSIONS,
  compliance_manager: ['compliance:update', 'compliance:verify', 'compliance:check', 'documents:upload', 'alerts:manage', 'insurance:write', 'inspections:write', 'reports:export', 'audit:read', 'support:write', 'payments:manage'],
  fleet_manager: ['vehicles:write', 'drivers:write', 'drivers:assign', 'compliance:update', 'compliance:check', 'documents:upload', 'alerts:manage', 'inspections:write', 'tolls:write', 'reports:export', 'support:write'],
  operations_manager: ['vehicles:write', 'drivers:assign', 'compliance:check', 'documents:upload', 'alerts:manage', 'inspections:write', 'tolls:write', 'reports:export', 'support:write'],
  finance_officer: ['documents:upload', 'insurance:write', 'tolls:write', 'finance:write', 'reports:export', 'billing:manage', 'support:write', 'payments:manage', 'payments:approve'],
  auditor: ['reports:export', 'audit:read'],
};

export function roleHas(role: OrganisationRole | null | undefined, permission: Permission): boolean {
  return !!role && ROLE_PERMISSIONS[role].includes(permission);
}
