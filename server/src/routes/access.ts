import { Router, type Request } from 'express';
import { z } from 'zod';
import type { Db } from '../db.ts';
import { ROLE_LABEL, requirePermission, tenantOf } from '../context.ts';
import { notFound } from '../errors.ts';
import { parse, uuid } from '../validation.ts';
import { entitlementsFor } from '../access/entitlements.ts';
import { memberAccess } from '../access/rbac.ts';
import { MODULES, type ModuleId } from '../../../src/domain/modules.ts';
import { PERMISSIONS, PERMISSION_IDS } from '../../../src/domain/permissions.ts';
import type { AccessAuditEntry, AccessProfile, MemberAccessView, PermissionCatalogueEntry } from '../../../src/types/access.ts';
import type { AccessAuditEvent } from '../../generated/client.ts';

export function accessAuditDto(r: AccessAuditEvent): AccessAuditEntry {
  return {
    id: r.id,
    at: r.at.toISOString(),
    actorType: r.actorType as AccessAuditEntry['actorType'],
    actor: r.actor,
    action: r.action,
    resourceType: r.resourceType,
    resourceId: r.resourceId,
    before: r.before,
    after: r.after,
    reason: r.reason,
    outcome: r.outcome as AccessAuditEntry['outcome'],
    requestId: r.requestId,
  };
}

export const PERMISSION_CATALOGUE: PermissionCatalogueEntry[] = PERMISSION_IDS.map((id) => {
  const p = PERMISSIONS[id];
  return { id, label: p.label, module: p.module, moduleLabel: MODULES[p.module].label, category: MODULES[p.module].category, kind: p.kind };
});

/** The access profile, entitlements and access audit trail for the current organisation. Mounted behind requireTenant. */
export function accessRoutes(db: Db): Router {
  const r = Router();

  /** What the signed-in member may do here. The web app shapes its interface from this; the API enforces it independently. */
  r.get('/access/me', async (req: Request, res) => {
    const t = tenantOf(req);
    const e = await entitlementsFor(db, req, t.orgId);
    const data: AccessProfile = {
      organisationId: t.orgId,
      role: t.role,
      roleLabel: t.support ? 'CHENGETA Support (customer-approved access)' : t.customRole?.name ?? ROLE_LABEL[t.role],
      customRole: t.customRole,
      permissions: PERMISSION_IDS.filter((p) => t.permissions.has(p)),
      plan: e.plan,
      subscriptionStatus: e.status,
      mode: e.mode,
      modules: e.states,
      restrictions: e.restrictions,
      exportsAllowed: e.exportsAllowed,
      features: e.features,
      supportAccess: !!t.support,
    };
    res.json({ data });
  });

  r.get('/access/permissions', (req, res) => {
    tenantOf(req);
    res.json({ data: PERMISSION_CATALOGUE });
  });

  /** Role, permission, membership, entitlement and refused-request history for this organisation. */
  r.get('/access/audit', async (req, res) => {
    const t = requirePermission(req, 'audit.read');
    const q = parse(z.object({ outcome: z.enum(['success', 'denied']).optional(), limit: z.coerce.number().int().min(1).max(500).default(200) }), req.query);
    const rows = await db.accessAuditEvent.findMany({ where: { organisationId: t.orgId, ...(q.outcome ? { outcome: q.outcome } : {}) }, orderBy: { at: 'desc' }, take: q.limit });
    res.json({ data: rows.map(accessAuditDto) });
  });

  /** A member's effective access: what they can and cannot do, and which modules they can reach. */
  r.get('/members/:id/access', async (req, res) => {
    const t = requirePermission(req, 'users.read');
    const id = parse(uuid, req.params.id);
    const m = await db.membership.findUnique({ where: { userId_organisationId: { userId: id, organisationId: t.orgId } }, include: { user: true, customRole: true } });
    if (!m) throw notFound('Member');
    const access = m.status === 'active' ? await memberAccess(db, id, t.orgId) : null;
    const granted = PERMISSION_IDS.filter((p) => access?.permissions.has(p));
    const e = await entitlementsFor(db, req, t.orgId);
    const data: MemberAccessView = {
      memberId: id,
      name: `${m.user.firstName} ${m.user.lastName}`.trim(),
      roleLabel: m.customRole?.name ?? ROLE_LABEL[m.role],
      granted,
      denied: PERMISSION_IDS.filter((p) => !granted.includes(p)),
      modules: Object.fromEntries(Object.entries(e.states).map(([k, v]) => [k, m.status === 'active' ? v : 'not_entitled'])) as Record<ModuleId, MemberAccessView['modules'][ModuleId]>,
    };
    res.json({ data });
  });

  return r;
}
