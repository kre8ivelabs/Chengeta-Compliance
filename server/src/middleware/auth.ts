import { memberAccess, SUPPORT_PERMISSIONS } from '../access/rbac.ts';
import type { NextFunction, Request, Response } from 'express';
import type { Db } from '../db.ts';
import type { OrganisationRole } from '../../../src/types/auth.ts';
import { HttpError, forbidden, unauthorised } from '../errors.ts';
import { sha256 } from '../security.ts';

export const SESSION_COOKIE = 'chengeta_session';

/** Resolves the session cookie to a user. Leaves req.auth unset when there is no valid session. */
export function loadSession(db: Db) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    const token = req.cookies?.[SESSION_COOKIE] as string | undefined;
    if (!token) return next();
    const session = await db.session.findUnique({ where: { tokenHash: sha256(token) }, include: { user: true } });
    if (!session || session.revokedAt || session.expiresAt <= new Date() || session.user.status !== 'active') return next();
    req.auth = {
      sessionId: session.id,
      userId: session.userId,
      name: `${session.user.firstName} ${session.user.lastName}`,
      email: session.user.email,
      platformAdmin: session.user.platformAdmin,
      platformRole: session.user.platformAdmin ? session.user.platformRole : null,
    };
    next();
  };
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  if (!req.auth) return next(unauthorised());
  next();
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Tenant isolation. Every tenant route needs X-Organisation-Id, and the
 * caller must be an active member of that organisation, or a CHENGETA
 * platform administrator holding an unexpired grant from that organisation.
 * Support access is always read-only (auditor role). The same 403 is returned
 * whether or not the organisation exists, so ids cannot be probed.
 */
export function requireTenant(db: Db) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    const auth = req.auth;
    if (!auth) return next(unauthorised());
    const orgId = req.header('x-organisation-id');
    if (!orgId) return next(new HttpError(400, 'organisation_required', 'Choose an organisation first.'));
    const denied = forbidden('You do not have access to this organisation.');
    if (!UUID.test(orgId)) return next(denied);

    const member = await memberAccess(db, auth.userId, orgId);
    if (member) {
      req.tenant = { orgId, role: member.role, support: null, permissions: member.permissions, customRole: member.customRole };
      return next();
    }
    if (auth.platformAdmin) {
      const grant = await db.supportAccessGrant.findFirst({
        where: { organisationId: orgId, platformUserId: auth.userId, revokedAt: null, expiresAt: { gt: new Date() } },
        orderBy: { expiresAt: 'desc' },
      });
      if (grant) {
        req.tenant = { orgId, role: 'auditor', support: { grantId: grant.id, scope: grant.scope === 'metadata_and_documents' ? 'metadata_and_documents' : 'metadata', expiresAt: grant.expiresAt }, permissions: SUPPORT_PERMISSIONS, customRole: null };
        // Each request made under support access is recorded for the customer.
        await db.auditEvent.create({
          data: {
            organisationId: orgId,
            entity: 'organisation',
            entityId: orgId,
            action: 'support_access_used',
            summary: `viewed ${req.method} ${req.baseUrl}${req.path} under support access.`,
            actorId: auth.userId,
            actor: auth.name,
            actorRole: 'CHENGETA Support (customer-approved access)',
            ip: req.ip ?? null,
            requestId: req.requestId ?? null,
          },
        });
        // Read-only: the one POST allowed asks for a download link, which the route checks against the grant's scope.
        const linkRequest = req.method === 'POST' && /^\/documents\/[^/]+\/download-url$/.test(req.path);
        if (req.method !== 'GET' && !linkRequest) return next(forbidden('Support access is read-only.'));
        return next();
      }
    }
    next(denied);
  };
}
