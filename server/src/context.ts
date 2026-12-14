import type { Request } from 'express';
import type { OrganisationRole } from '../../src/types/auth.ts';
import { roleHas, type Permission } from '../../src/domain/permissions.ts';
import { forbidden, unauthorised } from './errors.ts';

export interface AuthContext {
  sessionId: string;
  userId: string;
  name: string;
  email: string;
  platformAdmin: boolean;
  /** CHENGETA staff role (src/domain/platformPermissions.ts). Null for customers. */
  platformRole: string | null;
}

export interface TenantContext {
  orgId: string;
  role: OrganisationRole;
  /** Set when a CHENGETA platform administrator acts under a support grant. */
  support: { grantId: string; scope: 'metadata' | 'metadata_and_documents'; expiresAt: Date } | null;
}

declare module 'express-serve-static-core' {
  interface Request {
    auth?: AuthContext;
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

/** Throws 403 unless the caller's role in this organisation has the permission. */
export function requirePermission(req: Request, permission: Permission) {
  const t = tenantOf(req);
  if (!roleHas(t.role, permission)) throw forbidden();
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
  return t.support ? 'CHENGETA Support (customer-approved access)' : ROLE_LABEL[t.role];
}
