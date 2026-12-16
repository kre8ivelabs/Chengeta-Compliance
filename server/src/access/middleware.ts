import type { NextFunction, Request, Response } from 'express';
import type { Db } from '../db.ts';
import { requireAuth, requireTenant } from '../middleware/auth.ts';
import { requirePermission as checkPermission, tenantOf } from '../context.ts';
import { requirePlatform } from '../platform.ts';
import { assertWritable } from '../commercial.ts';
import { forbidden, notFound } from '../errors.ts';
import { entitlementsFor, validateFeatureAccess, validateSubscriptionAccess } from './entitlements.ts';
import { writeAccessAudit } from './audit.ts';
import { FEATURES, type FeatureId } from '../../../src/domain/access.ts';
const FEATURES_MODULE = (f: FeatureId) => FEATURES[f];
import { moduleForPath, type ModuleId } from '../../../src/domain/modules.ts';
import { MODULE_READ_PERMISSION, type Permission } from '../../../src/domain/permissions.ts';
import type { PlatformPermission } from '../../../src/domain/platformPermissions.ts';

/**
 * The central authorisation engine for organisation routes. A request is
 * allowed only when every layer agrees:
 *   1. requireAuthentication: a valid session (401).
 *   2. requireOrganisationMembership: an active membership, or an approved support grant (403).
 *   3. requireModuleEntitlement: the plan, add-ons and overrides include the module (403 not_in_plan),
 *      and the subscription state allows the operation (402 subscription_restricted / subscription_inactive).
 *   4. requirePermission: the member's effective permissions include the action (403).
 *   5. requireResourceOwnership: the record belongs to the organisation (404, never revealing other organisations).
 *   6. Workflow rules in the route itself (409/422).
 * routePolicy applies 3 and the module's read permission to every route from the path,
 * so a new route is protected by default. Routes add their action permission and ownership checks.
 */
export const requireAuthentication = requireAuth;
export const requireOrganisationMembership = requireTenant;

export type Operation = 'read' | 'write' | 'export';

export function operationOf(req: Request): Operation {
  if (req.method === 'GET' || req.method === 'HEAD') return /(\/export(\.csv)?|\.csv)$/.test(req.path) ? 'export' : 'read';
  // Asking for a download link reads a document.
  if (req.method === 'POST' && /^\/documents\/[^/]+\/download-url$/.test(req.path)) return 'read';
  return 'write';
}

/** Paths every member may read whatever their role: the interface needs them to start. */
const MEMBER_WIDE: readonly RegExp[] = [/^\/settings$/, /^\/onboarding$/, /^\/help(\/|$)/, /^\/notifications(\/|$)/, /^\/access\/me$/, /^\/dashboard(\/|$)/];

/** Throws unless the organisation's entitlements and subscription state allow the operation on the module. */
export async function enforceModule(db: Db, req: Request, module: ModuleId, op: Operation): Promise<void> {
  const t = tenantOf(req);
  const e = await entitlementsFor(db, req, t.orgId);
  // Read-only states refuse changes with the specific codes (account_suspended, subscription_inactive),
  // after bringing the subscription's recorded state up to date.
  if (op === 'write' && e.states[module] === 'read_only') await assertWritable(db, t.orgId);
  validateSubscriptionAccess(e, module, op);
}

export function requireModuleEntitlement(db: Db, module: ModuleId, operation?: Operation) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      await enforceModule(db, req, module, operation ?? operationOf(req));
      next();
    } catch (err) {
      next(err);
    }
  };
}

/** Throws unless the plan includes the feature and its module allows the operation. */
export async function enforceFeature(db: Db, req: Request, feature: FeatureId, op: Operation): Promise<void> {
  const t = tenantOf(req);
  const e = await entitlementsFor(db, req, t.orgId);
  if (op === 'write' && e.states[FEATURES_MODULE(feature)] === 'read_only') await assertWritable(db, t.orgId);
  validateFeatureAccess(e, feature, op);
}

export function requireFeatureEntitlement(db: Db, feature: FeatureId, operation?: Operation) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      await enforceFeature(db, req, feature, operation ?? operationOf(req));
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requirePermission(permission: Permission) {
  return (req: Request, _res: Response, next: NextFunction) => {
    try {
      checkPermission(req, permission);
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requirePlatformPermission(permission: PlatformPermission) {
  return (req: Request, _res: Response, next: NextFunction) => {
    try {
      requirePlatform(req, permission);
      next();
    } catch (err) {
      next(err);
    }
  };
}

/**
 * Loads a record only if it belongs to the organisation. A record of another
 * organisation gets the same 404 as one that does not exist.
 */
export async function requireResourceOwnership<T>(find: (where: { id: string; organisationId: string }) => Promise<T | null>, req: Request, id: string, label: string): Promise<T> {
  const t = tenantOf(req);
  const row = await find({ id, organisationId: t.orgId });
  if (!row) throw notFound(label);
  return row;
}

/**
 * Applied once to every organisation route, after requireOrganisationMembership:
 * finds the module from the path, enforces its entitlement and subscription
 * state, and requires the module's read permission. Successful exports are
 * recorded in the access audit trail.
 */
export function routePolicy(db: Db) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const t = tenantOf(req);
      const module = moduleForPath(req.path);
      if (!module) return next();
      const op = operationOf(req);
      await enforceModule(db, req, module, op);
      const read = MODULE_READ_PERMISSION[module];
      if (read && !MEMBER_WIDE.some((p) => p.test(req.path)) && !t.permissions.has(read)) throw forbidden();
      if (op === 'export') {
        res.on('finish', () => {
          if (res.statusCode !== 200) return;
          void writeAccessAudit(db, req, { action: 'sensitive_export', resourceType: module, resourceId: `${req.method} ${req.path}`.slice(0, 300) }).catch(() => undefined);
        });
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}
