import { Router } from 'express';
import { z } from 'zod';
import type { Db } from '../db.ts';
import type { Organisation } from '../../../src/types/organisation.ts';
import type { OrganisationMember } from '../../../src/types/users.ts';
import type { OrganisationSettings } from '../../../src/types/settings.ts';
import { authOf, requirePermission, tenantOf } from '../context.ts';
import { writeAudit } from '../audit.ts';
import { auditDtos } from '../auditView.ts';
import { forbidden, HttpError, invalid, notFound } from '../errors.ts';
import { loadSettings } from '../evaluation.ts';
import { activeSubscription } from '../entitlements.ts';
import { parse, uuid } from '../validation.ts';

/** Organisations the signed-in user belongs to. Mounted before requireTenant. */
export function myOrganisationsRoute(db: Db): Router {
  const r = Router();
  r.get('/organisations/mine', async (req, res) => {
    const auth = authOf(req);
    const memberships = await db.membership.findMany({
      where: { userId: auth.userId, status: 'active' },
      include: { organisation: { include: { subscription: { include: { plan: true } } } } },
      orderBy: { createdAt: 'asc' },
    });
    const data: Organisation[] = memberships.map(({ organisation: o }) => ({
      id: o.id,
      name: o.name,
      shortName: o.shortName,
      industry: o.industry,
      city: o.city,
      country: o.country,
      fleetSize: o.fleetSize as Organisation['fleetSize'],
      planName: o.subscription?.plan.name ?? 'No plan',
    }));
    res.json({ data });
  });
  return r;
}

const SETTINGS_KEYS = [
  'business',
  'departments',
  'branches',
  'enabledVehicleTypes',
  'policy',
  'permitCategories',
  'disabledDocumentCategories',
  'customDocumentCategories',
  'automationRules',
  'currency',
  'notifications',
  'retention',
  'allowSupportAccessRequests',
] as const;

const settingsPatch = z.object({
  patch: z.partialRecord(z.enum(SETTINGS_KEYS), z.unknown()).refine((p) => Object.keys(p).length > 0, 'Nothing to change.'),
  summary: z.string().trim().min(3).max(200),
});

const grantInput = z.object({
  platformUserEmail: z.email(),
  reason: z.string().trim().min(10, 'Describe why support needs access.').max(500),
  scope: z.enum(['metadata', 'metadata_and_documents']),
  hours: z.number().int().min(1).max(72),
});

/** Audit, settings, members and customer-granted support access. Mounted behind requireTenant. */
export function organisationRoutes(db: Db): Router {
  const r = Router();

  // The audit trail is read-only through the API; there are no update or delete routes,
  // and the database rejects UPDATE, DELETE and TRUNCATE on the table.
  r.get('/audit', async (req, res) => {
    const t = requirePermission(req, 'audit.read');
    const q = parse(
      z.object({
        entity: z.string().max(40).optional(),
        action: z.string().max(40).optional(),
        from: z.iso.date().optional(),
        to: z.iso.date().optional(),
        page: z.coerce.number().int().min(1).default(1),
        pageSize: z.coerce.number().int().min(1).max(200).default(50),
      }),
      req.query,
    );
    const where = {
      organisationId: t.orgId,
      ...(q.entity ? { entity: q.entity } : {}),
      ...(q.action ? { action: q.action } : {}),
      ...(q.from || q.to ? { at: { ...(q.from ? { gte: new Date(`${q.from}T00:00:00Z`) } : {}), ...(q.to ? { lte: new Date(`${q.to}T23:59:59.999Z`) } : {}) } } : {}),
    };
    const [rows, total] = await Promise.all([
      db.auditEvent.findMany({ where, orderBy: { at: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      db.auditEvent.count({ where }),
    ]);
    res.json({ data: await auditDtos(db, t.orgId, rows), meta: { page: q.page, pageSize: q.pageSize, total } });
  });

  r.get('/settings', async (req, res) => {
    const { orgId } = tenantOf(req);
    res.json({ data: await loadSettings(db, orgId) });
  });

  r.patch('/settings', async (req, res) => {
    const t = requirePermission(req, 'organisation.settings.manage');
    const body = parse(settingsPatch, req.body);
    const current = await loadSettings(db, t.orgId);
    const next: OrganisationSettings = { ...current, ...(body.patch as Partial<OrganisationSettings>), updatedAt: new Date().toISOString(), updatedBy: t.auth.name };
    if (!Array.isArray(next.departments) || !Array.isArray(next.branches) || typeof next.policy !== 'object' || next.policy === null) throw invalid('Settings are not in the expected shape.');
    await db.$transaction(async (tx) => {
      await tx.organisationSettings.upsert({
        where: { organisationId: t.orgId },
        create: { organisationId: t.orgId, data: next as object, updatedBy: t.auth.name },
        update: { data: next as object, updatedBy: t.auth.name },
      });
      await writeAudit(tx, req, { entity: 'settings', entityId: t.orgId, action: 'settings_changed', summary: `${body.summary}.`, changes: Object.keys(body.patch).map((f) => ({ field: f, from: '', to: 'updated' })) });
    });
    res.json({ data: next });
  });

  r.get('/members', async (req, res) => {
    const { orgId } = tenantOf(req);
    const rows = await db.membership.findMany({ where: { organisationId: orgId }, include: { user: true, customRole: true }, orderBy: { createdAt: 'asc' } });
    const data: OrganisationMember[] = rows.map((m) => ({
      id: m.userId,
      organisationId: m.organisationId,
      name: `${m.user.firstName} ${m.user.lastName}`,
      email: m.user.email,
      role: m.role,
      customRole: m.customRole ? { id: m.customRole.id, name: m.customRole.name } : null,
      status: m.status as OrganisationMember['status'],
      department: m.department ?? undefined,
      invitedAt: m.createdAt.toISOString(),
      lastActiveAt: m.user.lastSignInAt?.toISOString() ?? null,
    }));
    res.json({ data });
  });

  r.get('/subscription', async (req, res) => {
    const { orgId } = tenantOf(req);
    const sub = await activeSubscription(db, orgId);
    res.json({ data: sub ? { status: sub.status, trialEndsAt: sub.trialEndsAt, currentPeriodEnd: sub.currentPeriodEnd, plan: { code: sub.plan.code, name: sub.plan.name, maxVehicles: sub.plan.maxVehicles, maxUsers: sub.plan.maxUsers, features: sub.plan.features } } : null });
  });

  // ---------- Support access (granted by the customer, never assumed) ----------
  const onlyAdmin = (req: Parameters<typeof tenantOf>[0]) => {
    const t = requirePermission(req, 'support_access.manage');
    if (t.support) throw forbidden('Only an organisation administrator can manage support access.');
    return t;
  };

  r.get('/support-access/grants', async (req, res) => {
    const t = onlyAdmin(req);
    const grants = await db.supportAccessGrant.findMany({ where: { organisationId: t.orgId }, orderBy: { createdAt: 'desc' }, take: 100 });
    res.json({ data: grants });
  });

  r.post('/support-access/grants', async (req, res) => {
    const t = onlyAdmin(req);
    const body = parse(grantInput, req.body);
    const staff = await db.user.findUnique({ where: { email: body.platformUserEmail.toLowerCase() } });
    if (!staff || !staff.platformAdmin || staff.status !== 'active') throw invalid('That address is not a CHENGETA support account.', { platformUserEmail: ['Not a CHENGETA support account.'] });
    const grant = await db.$transaction(async (tx) => {
      const grant = await tx.supportAccessGrant.create({
        data: { organisationId: t.orgId, platformUserId: staff.id, grantedById: t.auth.userId, reason: body.reason, scope: body.scope, expiresAt: new Date(Date.now() + body.hours * 3_600_000) },
      });
      await writeAudit(tx, req, {
        entity: 'organisation',
        entityId: t.orgId,
        action: 'support_access_granted',
        summary: `granted CHENGETA support (${staff.firstName} ${staff.lastName}) read-only access to ${body.scope === 'metadata' ? 'records but not document files' : 'records and document files'} for ${body.hours} hours: ${body.reason}`,
      });
      return grant;
    });
    res.status(201).json({ data: grant });
  });

  r.post('/support-access/grants/:id/revoke', async (req, res) => {
    const t = onlyAdmin(req);
    const id = parse(uuid, req.params.id);
    const grant = await db.supportAccessGrant.findFirst({ where: { id, organisationId: t.orgId } });
    if (!grant) throw notFound('Support grant');
    if (grant.revokedAt) throw new HttpError(409, 'already_revoked', 'This grant has already been revoked.');
    await db.$transaction(async (tx) => {
      await tx.supportAccessGrant.update({ where: { id }, data: { revokedAt: new Date() } });
      await writeAudit(tx, req, { entity: 'organisation', entityId: t.orgId, action: 'support_access_revoked', summary: 'revoked CHENGETA support access.' });
    });
    res.status(204).end();
  });

  return r;
}
