import { Router, type Request } from 'express';
import { z } from 'zod';
import type { Db } from '../db.ts';
import { ROLE_LABEL, requirePermission } from '../context.ts';
import { conflict, forbidden, invalid, notFound } from '../errors.ts';
import { parse, uuid } from '../validation.ts';
import { writeAccessAudit } from '../access/audit.ts';
import { ORGANISATION_ROLES, PERMISSION_IDS, ROLE_PERMISSIONS, escalationsIn, isPermission, type Permission } from '../../../src/domain/permissions.ts';
import type { RoleView } from '../../../src/types/access.ts';
import type { CustomRole } from '../../generated/client.ts';

export const ROLE_DESCRIPTION: Record<(typeof ORGANISATION_ROLES)[number], string> = {
  organisation_admin: 'Everything in the organisation: records, users, roles, settings and the subscription. No CHENGETA platform access.',
  compliance_manager: 'Maintains and verifies compliance records and documents, manages traffic notices and disputes.',
  fleet_manager: 'Manages vehicles, drivers and assignments, and keeps their compliance records current.',
  finance_officer: 'Payments, receipts, reconciliation and financial reports. Cannot change the plan, manage users or verify compliance.',
  operations_manager: 'Day-to-day operations: assignments, inspections, tolls, alerts and traffic notices.',
  auditor: 'Read-only access to records, reports and the audit log, with exports. Cannot change anything.',
};

const roleInput = z.object({
  name: z.string().trim().min(3, 'Name the role (3–60 characters).').max(60),
  description: z.string().trim().max(300).default(''),
  permissions: z.array(z.string().max(60)).max(PERMISSION_IDS.length).refine((ps) => new Set(ps).size === ps.length, 'List each permission once.'),
});

function customDto(r: CustomRole, members: number): RoleView {
  return {
    id: r.id,
    kind: 'custom',
    name: r.name,
    description: r.description,
    permissions: r.permissions.filter(isPermission),
    status: r.status as RoleView['status'],
    members,
    createdBy: r.createdBy,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    updatedBy: r.updatedBy,
    version: r.version,
  };
}

/** Rejects unknown permission ids, platform permissions and anything the delegating member does not hold. */
function checkDelegation(req: Request, requested: readonly string[]): Permission[] {
  const unknown = requested.filter((p) => !isPermission(p));
  if (unknown.length) throw invalid('Some permissions do not exist.', { permissions: [`Unknown: ${unknown.join(', ')}`] });
  const held = [...req.tenant!.permissions];
  const escalation = escalationsIn(requested, held);
  if (escalation.length) throw forbidden(`You can only give a role permissions you hold yourself. Not held: ${escalation.join(', ')}.`);
  return requested as Permission[];
}

const counts = async (db: Db, orgId: string) => {
  const rows = await db.membership.groupBy({ by: ['role', 'customRoleId'], where: { organisationId: orgId, status: { in: ['active', 'invited'] } }, _count: true });
  return {
    system: (role: string) => rows.filter((r) => r.role === role && !r.customRoleId).reduce((n, r) => n + r._count, 0),
    custom: (id: string) => rows.filter((r) => r.customRoleId === id).reduce((n, r) => n + r._count, 0),
  };
};

/** Default and custom roles for the current organisation. Mounted behind requireTenant and routePolicy. */
export function roleRoutes(db: Db): Router {
  const r = Router();
  const manage = (req: Request, permission: Permission) => {
    const t = requirePermission(req, permission);
    if (t.support) throw forbidden('Support access is read-only.');
    return t;
  };

  r.get('/roles', async (req, res) => {
    const t = requirePermission(req, 'roles.read');
    const [custom, c] = await Promise.all([db.customRole.findMany({ where: { organisationId: t.orgId }, orderBy: [{ status: 'asc' }, { name: 'asc' }] }), counts(db, t.orgId)]);
    const data: RoleView[] = [
      ...ORGANISATION_ROLES.map((role) => ({ id: role, kind: 'system' as const, name: ROLE_LABEL[role], description: ROLE_DESCRIPTION[role], permissions: [...ROLE_PERMISSIONS[role]], status: 'active' as const, members: c.system(role) })),
      ...custom.map((x) => customDto(x, c.custom(x.id))),
    ];
    res.json({ data });
  });

  r.post('/roles', async (req, res) => {
    const t = manage(req, 'roles.create');
    const body = parse(roleInput, req.body);
    const permissions = checkDelegation(req, body.permissions);
    if (ORGANISATION_ROLES.some((role) => ROLE_LABEL[role].toLowerCase() === body.name.toLowerCase())) throw invalid('That name belongs to a default role.', { name: ['Choose a different name.'] });
    const role = await db.$transaction(async (tx) => {
      const created = await tx.customRole.create({ data: { organisationId: t.orgId, name: body.name, description: body.description, permissions, createdById: t.auth.userId, createdBy: t.auth.name, updatedBy: t.auth.name } });
      await writeAccessAudit(tx, req, { action: 'role_created', resourceType: 'role', resourceId: created.id, after: { name: created.name, permissions } });
      return created;
    });
    res.status(201).json({ data: customDto(role, 0) });
  });

  /** Edits a custom role. Default roles cannot be edited. Retiring needs roles.delete and is refused while members hold the role. */
  r.patch('/roles/:id', async (req, res) => {
    const id = parse(uuid, req.params.id);
    const body = parse(roleInput.partial().extend({ status: z.enum(['active', 'retired']).optional(), version: z.number().int().min(1) }), req.body);
    const t = manage(req, body.status === 'retired' ? 'roles.delete' : 'roles.update');
    if (body.status === 'retired' && !t.permissions.has('roles.delete')) throw forbidden();
    const out = await db.$transaction(async (tx) => {
      // Locks the row, so two administrators cannot overwrite each other's change.
      await tx.$executeRaw`SELECT 1 FROM "CustomRole" WHERE id = ${id} AND "organisationId" = ${t.orgId} FOR UPDATE`;
      const cur = await tx.customRole.findFirst({ where: { id, organisationId: t.orgId } });
      if (!cur) throw notFound('Role');
      if (cur.version !== body.version) throw conflict('Someone else changed this role. Reload it and try again.');
      const permissions = body.permissions ? checkDelegation(req, body.permissions) : (cur.permissions as Permission[]);
      // Removing permissions is never an escalation, but you cannot edit a role that holds more than you do.
      if (body.permissions && escalationsIn(cur.permissions, [...t.permissions]).length) throw forbidden('This role holds permissions you do not have, so you cannot change it.');
      const holders = await tx.membership.count({ where: { organisationId: t.orgId, customRoleId: id, status: { in: ['active', 'invited'] } } });
      if (body.status === 'retired' && holders) throw conflict(`Move the ${holders} member${holders === 1 ? '' : 's'} with this role to another role before retiring it.`);
      if (body.name && ORGANISATION_ROLES.some((role) => ROLE_LABEL[role].toLowerCase() === body.name!.toLowerCase())) throw invalid('That name belongs to a default role.', { name: ['Choose a different name.'] });
      const next = await tx.customRole.update({ where: { id }, data: { name: body.name ?? cur.name, description: body.description ?? cur.description, permissions, status: body.status ?? cur.status, updatedBy: t.auth.name, version: { increment: 1 } } });
      const added = permissions.filter((p) => !cur.permissions.includes(p));
      const removed = cur.permissions.filter((p) => !permissions.includes(p as Permission));
      await writeAccessAudit(tx, req, {
        action: body.status === 'retired' && cur.status !== 'retired' ? 'role_retired' : added.length || removed.length ? 'role_permissions_changed' : 'role_updated',
        resourceType: 'role',
        resourceId: id,
        before: { name: cur.name, status: cur.status, permissions: cur.permissions },
        after: { name: next.name, status: next.status, permissions: next.permissions, granted: added, revoked: removed },
      });
      return customDto(next, holders);
    });
    res.json({ data: out });
  });

  return r;
}
