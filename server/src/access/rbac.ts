import type { Db } from '../db.ts';
import type { OrganisationRole } from '../../../src/types/auth.ts';
import { ROLE_PERMISSIONS, effectivePermissions, type Permission } from '../../../src/domain/permissions.ts';

/**
 * The RBAC service. Permissions are resolved from the database on every
 * request, so a role change, a custom-role edit or a deactivation applies on
 * the member's next request without waiting for their session to end.
 */
export interface MemberAccess {
  membershipId: string;
  role: OrganisationRole;
  customRole: { id: string; name: string } | null;
  permissions: Set<Permission>;
}

export async function memberAccess(db: Pick<Db, 'membership'>, userId: string, organisationId: string): Promise<MemberAccess | null> {
  const m = await db.membership.findUnique({ where: { userId_organisationId: { userId, organisationId } }, include: { customRole: true } });
  if (!m || m.status !== 'active') return null;
  const role = m.role as OrganisationRole;
  return {
    membershipId: m.id,
    role,
    customRole: m.customRole ? { id: m.customRole.id, name: m.customRole.name } : null,
    permissions: new Set(effectivePermissions(role, m.customRole)),
  };
}

/**
 * Support access (an approved, time-limited SupportAccessGrant) is read-only:
 * the Auditor's read permissions, without exports, the audit log or user details.
 */
export const SUPPORT_PERMISSIONS: ReadonlySet<Permission> = new Set(
  ROLE_PERMISSIONS.auditor.filter((p) => !p.endsWith('.export') && p !== 'audit.read' && p !== 'users.read' && p !== 'roles.read'),
);

/** Whether an organisation administrator with no custom role: the members the last-administrator rule protects. */
export function isFullAdministrator(m: { role: string; customRoleId: string | null; status: string }): boolean {
  return m.role === 'organisation_admin' && !m.customRoleId && m.status === 'active';
}
