import { pendingRefusal } from '../trial.ts';
import { memberAccess, SUPPORT_PERMISSIONS } from '../access/rbac.ts';
import type { NextFunction, Request, Response } from 'express';
import type { Db } from '../db.ts';
import type { Env } from '../env.ts';
import type { OrganisationRole } from '../../../src/types/auth.ts';
import { HttpError, forbidden, unauthorised } from '../errors.ts';
import { sha256 } from '../security.ts';

export const SESSION_COOKIE = 'chengeta_session';

/**
 * Resolves the session cookie to a user. Only a "full" session authenticates
 * a request; a session still waiting for its second factor becomes
 * req.pendingAuth, which only the MFA endpoints accept. A staff session is
 * never full without a verified second factor, and ends after
 * STAFF_IDLE_MINUTES of inactivity.
 */
export function loadSession(db: Db, env: Env) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const token = req.cookies?.[SESSION_COOKIE] as string | undefined;
      if (!token) return next();
      const now = new Date();
      const session = await db.session.findUnique({ where: { tokenHash: sha256(token) }, include: { user: true } });
      if (!session || session.revokedAt || session.expiresAt <= now || session.user.status !== 'active') return next();
      const u = session.user;
      const name = `${u.firstName} ${u.lastName}`;
      if (session.stage === 'mfa' || session.stage === 'mfa_enrolment') {
        req.pendingAuth = { sessionId: session.id, userId: u.id, email: u.email, name, stage: session.stage, platformAdmin: u.platformAdmin };
        return next();
      }
      if (u.platformAdmin && !session.mfaVerifiedAt) return next();
      if (u.platformAdmin && session.lastSeenAt && now.getTime() - session.lastSeenAt.getTime() > env.STAFF_IDLE_MINUTES * 60_000) {
        await db.$transaction([
          db.session.update({ where: { id: session.id }, data: { revokedAt: now } }),
          db.securityEvent.create({ data: { type: 'session_idle_expired', severity: 'info', summary: `Staff session for ${u.email} ended after ${env.STAFF_IDLE_MINUTES} idle minutes.`, userId: u.id, email: u.email, sessionId: session.id, ip: req.ip ?? null } }),
        ]);
        return next();
      }
      // Record activity at most once a minute.
      if (!session.lastSeenAt || now.getTime() - session.lastSeenAt.getTime() > 60_000) {
        await db.session.update({ where: { id: session.id }, data: { lastSeenAt: now } });
      }
      const elevated = u.platformAdmin && u.platformRole === 'developer'
        ? (await db.platformElevation.findMany({ where: { userId: u.id, status: 'approved', revokedAt: null, startsAt: { lte: now }, expiresAt: { gt: now } }, select: { permissions: true } })).flatMap((e) => e.permissions)
        : [];
      req.auth = {
        sessionId: session.id,
        userId: session.userId,
        name,
        email: u.email,
        platformAdmin: u.platformAdmin,
        platformRole: u.platformAdmin ? u.platformRole : null,
        reauthAt: session.reauthAt,
        elevated: [...new Set(elevated)],
      };
      next();
    } catch (e) {
      next(e);
    }
  };
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  if (!req.auth && req.pendingAuth) return next(new HttpError(401, 'mfa_required', 'Complete two-step verification to continue.'));
  if (!req.auth) return next(unauthorised());
  next();
}

/**
 * Sensitive actions need a password (and second-factor) confirmation in the
 * last REAUTH_WINDOW_MINUTES. Signing in counts as a confirmation.
 * 403 (not 401) so the web app asks again instead of signing the person out.
 */
export function requireRecentAuth(req: Request, env: Env): void {
  const at = req.auth?.reauthAt;
  if (!at || Date.now() - at.getTime() > env.REAUTH_WINDOW_MINUTES * 60_000) {
    throw new HttpError(403, 'reauth_required', 'Confirm your password and authentication code to continue.');
  }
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
      const org = await db.organisation.findUnique({ where: { id: orgId }, select: { accountStatus: true } });
      const waiting = pendingRefusal(org?.accountStatus ?? '');
      if (waiting) return next(waiting);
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
