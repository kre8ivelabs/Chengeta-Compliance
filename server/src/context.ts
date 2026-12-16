import type { Request } from 'express';
import type { OrganisationRole } from '../../src/types/auth.ts';
import type { Permission } from '../../src/domain/permissions.ts';
import { forbidden, unauthorised } from './errors.ts';

export interface AuthContext {
  sessionId: string;
  userId: string;
  name: string;
  email: string;
  platformAdmin: boolean;
  /** CHENGETA staff role (src/domain/platformPermissions.ts). Null for customers. */
  platformRole: string | null;
  /** Last password (and second-factor) confirmation on this session. */
  reauthAt: Date | null;
  /** Platform permissions from an approved, unexpired elevation (Platform Developer). */
  elevated: string[];
}

/** A session whose password was accepted but whose second factor is still pending. It authenticates nothing else. */
export interface PendingAuth {
  sessionId: string;
  userId: string;
  email: string;
  name: string;
  stage: 'mfa' | 'mfa_enrolment';
  platformAdmin: boolean;
}

export interface TenantContext {
  orgId: string;
  role: OrganisationRole;
  /** Set when a CHENGETA platform administrator acts under a support grant. */
  support: { grantId: string; scope: 'metadata' | 'metadata_and_documents'; expiresAt: Date } | null;
  /** The member's effective permissions, resolved from the database for this request (server/src/access/rbac.ts). */
  permissions: ReadonlySet<Permission>;
  /** The custom role in effect, if any. */
  customRole: { id: string; name: string } | null;
}

declare module 'express-serve-static-core' {
  interface Request {
    auth?: AuthContext;
    pendingAuth?: PendingAuth;
    tenant?: TenantContext;
    requestId?: string;
  }
}

export function authOf(req: Request): AuthContext {
  if (!req.auth) throw unauthorised();
  return req.auth;
}

export function tenantOf(req: Request): TenantContext & { auth: AuthContext } {
  const auth = authOf(req);
  if (!req.tenant) throw forbidden('Choose an organisation first.');
  return { ...req.tenant, auth };
}

/** Whether the caller holds the permission in the current organisation. */
export function hasPermission(req: Request, permission: Permission): boolean {
  return !!req.tenant?.permissions.has(permission);
}

/** Throws 403 unless the caller holds the permission in this organisation. */
export function requirePermission(req: Request, permission: Permission) {
  const t = tenantOf(req);
  if (!t.permissions.has(permission)) throw forbidden();
  return t;
}

export const ROLE_LABEL: Record<OrganisationRole, string> = {
  organisation_admin: 'Organisation Administrator',
  compliance_manager: 'Compliance Manager',
  fleet_manager: 'Fleet Manager',
  finance_officer: 'Finance Officer',
  operations_manager: 'Operations Manager',
  auditor: 'Auditor',
};

export function actorRoleLabel(t: TenantContext): string {
  return t.support ? 'CHENGETA Support (customer-approved access)' : t.customRole ? t.customRole.name : ROLE_LABEL[t.role];
}
