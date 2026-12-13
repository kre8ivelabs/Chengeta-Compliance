import type { OrganisationRole } from '@/types/auth';

export type Permission =
  | 'vehicles:write'
  | 'drivers:write'
  | 'drivers:assign'
  | 'compliance:update'
  | 'compliance:verify'
  | 'documents:upload';

/**
 * Role → permission map used ONLY to shape the interface (hide or disable
 * controls). The API is the authority and must enforce the same rules.
 */
export const ROLE_PERMISSIONS: Record<OrganisationRole, Permission[]> = {
  organisation_admin: ['vehicles:write', 'drivers:write', 'drivers:assign', 'compliance:update', 'compliance:verify', 'documents:upload'],
  compliance_manager: ['compliance:update', 'compliance:verify', 'documents:upload'],
  fleet_manager: ['vehicles:write', 'drivers:write', 'drivers:assign', 'compliance:update', 'documents:upload'],
  operations_manager: ['vehicles:write', 'drivers:assign', 'documents:upload'],
  finance_officer: ['documents:upload'],
  auditor: [],
};
