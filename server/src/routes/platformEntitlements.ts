import { Router } from 'express';
import { z } from 'zod';
import type { Db } from '../db.ts';
import type { Prisma } from '../../generated/client.ts';
import { platformAudit, requirePlatform, requireReason } from '../platform.ts';
import { conflict, invalid, notFound } from '../errors.ts';
import { isoDate, parse, uuid } from '../validation.ts';
import { serial } from '../payments/engine.ts';
import { writeAccessAudit } from '../access/audit.ts';
import { getOrganisationEntitlements } from '../access/entitlements.ts';
import { accessAuditDto } from './access.ts';
import { DEFAULT_LIFECYCLE_POLICY, lifecyclePolicyOf, type LifecyclePolicy } from '../../../src/domain/access.ts';
import { MODULES, PLAN_MODULES, isModuleId, normaliseModules, type ModuleId } from '../../../src/domain/modules.ts';
import type { ModuleAddonView, ModuleEntitlementRow, OrganisationEntitlementsView } from '../../../src/types/access.ts';
import type { ModuleAddon, OrganisationModuleEntitlement } from '../../generated/client.ts';

const PLAN_MODULE = z.string().refine((m): m is ModuleId => isModuleId(m) && PLAN_MODULES.includes(m), 'Choose a module that plans can include.');
const MODE = z.enum(['full', 'read_only', 'restricted']);

function rowDto(r: OrganisationModuleEntitlement): ModuleEntitlementRow {
  return {
    id: r.id,
    moduleId: r.moduleId,
    source: r.source as ModuleEntitlementRow['source'],
    effect: r.effect as ModuleEntitlementRow['effect'],
    addonCode: r.addonCode,
    reason: r.reason,
    grantedBy: r.grantedBy,
    createdAt: r.createdAt.toISOString(),
    expiresAt: r.expiresAt?.toISOString() ?? null,
    revokedAt: r.revokedAt?.toISOString() ?? null,
    revokedBy: r.revokedBy,
    revokeReason: r.revokeReason,
  };
}

function addonDto(a: ModuleAddon): ModuleAddonView {
  return { code: a.code, name: a.name, description: a.description, modules: normaliseModules(a.modules), active: a.active, version: a.version, updatedAt: a.updatedAt.toISOString(), updatedBy: a.updatedBy };
}

/**
 * CHENGETA staff management of entitlements: modules per plan, add-on
 * bundles, per-organisation add-ons and overrides, and the subscription
 * lifecycle access policy. Every change records the staff member, the
 * subject, the previous and new value and a reason. Prices are not here:
 * they stay in plan pricing and custom terms.
 */
export function platformEntitlementRoutes(db: Db): Router {
  const r = Router();

  r.get('/entitlements', async (req, res) => {
    requirePlatform(req, 'platform:organisations:read');
    const [plans, addons, settings] = await Promise.all([
      db.plan.findMany({ orderBy: [{ maxVehicles: 'asc' }, { code: 'asc' }] }),
      db.moduleAddon.findMany({ orderBy: { name: 'asc' } }),
      db.commercialSettings.findUnique({ where: { id: 'default' }, select: { accessPolicy: true, pastDueGraceDays: true } }),
    ]);
    res.json({
      data: {
        modules: Object.values(MODULES),
        plans: plans.map((p) => ({ code: p.code, name: p.name, modules: normaliseModules(p.features), version: p.version, updatedAt: p.updatedAt.toISOString(), updatedBy: p.updatedBy, active: p.active })),
        addons: addons.map(addonDto),
        policy: lifecyclePolicyOf(settings?.accessPolicy),
        defaultPolicy: DEFAULT_LIFECYCLE_POLICY,
        pastDueGraceDays: settings?.pastDueGraceDays ?? 14,
      },
    });
  });

  /** Changes which modules a plan includes. Prices and limits are untouched. Existing invoices are unaffected. */
  r.put('/plans/:code/modules', async (req, res) => {
    const a = requirePlatform(req, 'platform:pricing:manage');
    const body = parse(z.object({ modules: z.array(PLAN_MODULE).min(1).max(PLAN_MODULES.length), version: z.number().int().min(1), reason: z.string() }), req.body);
    const why = requireReason(body.reason);
    const out = await serial(db, async (tx) => {
      const p = await tx.plan.findUnique({ where: { code: String(req.params.code) } });
      if (!p) throw notFound('Plan');
      if (p.version !== body.version) throw conflict('This plan changed since you opened it. Reload and try again.');
      const before = normaliseModules(p.features);
      const after = normaliseModules(body.modules);
      if (before.join() === after.join()) throw invalid('Nothing has changed.');
      const updated = await tx.plan.update({ where: { id: p.id }, data: { features: after, version: { increment: 1 }, updatedBy: a.name } });
      await tx.pricingChange.create({ data: { actorId: a.userId, actor: a.name, subject: `Plan ${p.name} modules`, version: updated.version, changes: [{ field: 'features', from: JSON.stringify(before), to: JSON.stringify(after) }] as unknown as Prisma.InputJsonValue, reason: why } });
      await platformAudit(tx, a, 'plan_entitlements_changed', null, `Changed the modules of plan ${p.name}: added ${after.filter((m) => !before.includes(m)).join(', ') || 'none'}; removed ${before.filter((m) => !after.includes(m)).join(', ') || 'none'}. Reason: ${why}`);
      await writeAccessAudit(tx, req, { action: 'plan_entitlements_changed', resourceType: 'plan', resourceId: p.code, before: { modules: before }, after: { modules: after }, reason: why });
      return { code: updated.code, modules: after, version: updated.version };
    });
    res.json({ data: out });
  });

  r.put('/addons/:code', async (req, res) => {
    const a = requirePlatform(req, 'platform:pricing:manage');
    const code = z.string().regex(/^[a-z][a-z0-9_]{2,39}$/, 'Use 3–40 lower-case letters, digits and underscores.').parse(req.params.code);
    const body = parse(z.object({ name: z.string().trim().min(3).max(80), description: z.string().trim().max(300).default(''), modules: z.array(PLAN_MODULE).min(1).max(PLAN_MODULES.length), active: z.boolean(), reason: z.string() }), req.body);
    const why = requireReason(body.reason);
    const out = await serial(db, async (tx) => {
      const cur = await tx.moduleAddon.findUnique({ where: { code } });
      const next = await tx.moduleAddon.upsert({ where: { code }, create: { code, name: body.name, description: body.description, modules: normaliseModules(body.modules), active: body.active, updatedBy: a.name }, update: { name: body.name, description: body.description, modules: normaliseModules(body.modules), active: body.active, updatedBy: a.name, version: { increment: 1 } } });
      await platformAudit(tx, a, 'addon_changed', null, `${cur ? 'Changed' : 'Created'} add-on ${next.name}. Reason: ${why}`);
      await writeAccessAudit(tx, req, { action: cur ? 'addon_changed' : 'addon_created', resourceType: 'addon', resourceId: code, before: cur ? addonDto(cur) : null, after: addonDto(next), reason: why });
      return addonDto(next);
    });
    res.json({ data: out });
  });

  r.get('/organisations/:id/entitlements', async (req, res) => {
    requirePlatform(req, 'platform:organisations:read');
    const id = parse(uuid, req.params.id);
    const org = await db.organisation.findUnique({ where: { id }, select: { id: true } });
    if (!org) throw notFound('Organisation');
    const [e, rows, history] = await Promise.all([
      getOrganisationEntitlements(db, id),
      db.organisationModuleEntitlement.findMany({ where: { organisationId: id }, orderBy: { createdAt: 'desc' }, take: 200 }),
      db.accessAuditEvent.findMany({ where: { organisationId: id, actorType: 'platform_staff' }, orderBy: { at: 'desc' }, take: 100 }),
    ]);
    const data: OrganisationEntitlementsView & { history: ReturnType<typeof accessAuditDto>[] } = {
      organisationId: id,
      plan: e.plan,
      subscriptionStatus: e.status,
      mode: e.mode,
      states: e.states,
      sources: e.sources,
      restrictions: e.restrictions,
      rows: rows.map(rowDto),
      history: history.map(accessAuditDto),
    };
    res.json({ data });
  });

  /** Grants or removes a module for one organisation: an override, or every module of an add-on. */
  r.post('/organisations/:id/entitlements', async (req, res) => {
    const a = requirePlatform(req, 'platform:subscriptions:manage');
    const id = parse(uuid, req.params.id);
    const body = parse(
      z.union([
        z.object({ source: z.literal('override'), moduleId: PLAN_MODULE, effect: z.enum(['grant', 'revoke']), expiresOn: isoDate.optional(), reason: z.string() }),
        z.object({ source: z.literal('addon'), addonCode: z.string().max(40), expiresOn: isoDate.optional(), reason: z.string() }),
      ]),
      req.body,
    );
    const why = requireReason(body.reason);
    const expiresAt = body.expiresOn ? new Date(`${body.expiresOn}T23:59:59Z`) : null;
    if (expiresAt && expiresAt <= new Date()) throw invalid('Choose an end date in the future.', { expiresOn: ['Choose a date in the future.'] });
    const created = await serial(db, async (tx) => {
      const org = await tx.organisation.findUnique({ where: { id }, select: { name: true } });
      if (!org) throw notFound('Organisation');
      let modules: ModuleId[];
      let effect: 'grant' | 'revoke';
      let addonCode: string | null = null;
      if (body.source === 'addon') {
        const addon = await tx.moduleAddon.findUnique({ where: { code: body.addonCode } });
        if (!addon || !addon.active) throw invalid('Choose an active add-on.', { addonCode: ['Choose an active add-on.'] });
        modules = normaliseModules(addon.modules);
        effect = 'grant';
        addonCode = addon.code;
        const dup = await tx.organisationModuleEntitlement.count({ where: { organisationId: id, addonCode: addon.code, revokedAt: null } });
        if (dup) throw conflict('This organisation already has that add-on.');
      } else {
        modules = [body.moduleId];
        effect = body.effect;
      }
      const rows = [];
      for (const moduleId of modules) rows.push(await tx.organisationModuleEntitlement.create({ data: { organisationId: id, moduleId, source: body.source, effect, addonCode, reason: why, grantedById: a.userId, grantedBy: a.name, expiresAt } }));
      const what = body.source === 'addon' ? `the ${addonCode} add-on (${modules.join(', ')})` : `${effect === 'grant' ? 'access to' : 'removal of'} ${modules[0]}`;
      await platformAudit(tx, a, 'entitlement_granted', id, `Recorded ${what} for ${org.name}${expiresAt ? ` until ${body.expiresOn}` : ''}. Reason: ${why}`);
      await writeAccessAudit(tx, req, { organisationId: id, action: body.source === 'addon' ? 'addon_granted' : effect === 'grant' ? 'entitlement_override_granted' : 'entitlement_override_revoked_module', resourceType: 'organisation_entitlements', resourceId: id, before: null, after: rows.map(rowDto), reason: why });
      return rows.map(rowDto);
    });
    res.status(201).json({ data: created });
  });

  r.post('/organisations/:id/entitlements/:entitlementId/revoke', async (req, res) => {
    const a = requirePlatform(req, 'platform:subscriptions:manage');
    const id = parse(uuid, req.params.id);
    const entitlementId = parse(uuid, req.params.entitlementId);
    const why = requireReason(parse(z.object({ reason: z.string() }), req.body).reason);
    const out = await serial(db, async (tx) => {
      const row = await tx.organisationModuleEntitlement.findFirst({ where: { id: entitlementId, organisationId: id } });
      if (!row) throw notFound('Entitlement');
      if (row.revokedAt) throw conflict('This entitlement has already ended.');
      // Ending an add-on ends every module it granted.
      const targets = row.addonCode ? await tx.organisationModuleEntitlement.findMany({ where: { organisationId: id, addonCode: row.addonCode, revokedAt: null } }) : [row];
      const now = new Date();
      await tx.organisationModuleEntitlement.updateMany({ where: { id: { in: targets.map((x) => x.id) } }, data: { revokedAt: now, revokedById: a.userId, revokedBy: a.name, revokeReason: why } });
      await platformAudit(tx, a, 'entitlement_revoked', id, `Ended ${row.addonCode ? `the ${row.addonCode} add-on` : `the ${row.effect} override for ${row.moduleId}`}. Reason: ${why}`);
      await writeAccessAudit(tx, req, { organisationId: id, action: row.addonCode ? 'addon_revoked' : 'entitlement_override_ended', resourceType: 'organisation_entitlements', resourceId: id, before: targets.map(rowDto), after: { revokedAt: now.toISOString() }, reason: why });
      return (await tx.organisationModuleEntitlement.findMany({ where: { id: { in: targets.map((x) => x.id) } } })).map(rowDto);
    });
    res.json({ data: out });
  });

  /** The subscription lifecycle access policy (src/domain/access.ts). */
  r.put('/access-policy', async (req, res) => {
    const a = requirePlatform(req, 'platform:config:manage');
    const body = parse(
      z.object({
        modes: z.object({ trialing: MODE, active: MODE, past_due: MODE, suspended: MODE, cancelled: MODE, expired: MODE }),
        accountSuspended: MODE,
        retainedModules: z.array(PLAN_MODULE).max(PLAN_MODULES.length),
        exportsWhenRestricted: z.boolean(),
        reason: z.string(),
      }),
      req.body,
    );
    const why = requireReason(body.reason);
    if (body.modes.active !== 'full' || body.modes.trialing !== 'full') throw invalid('Active and trial subscriptions always have full access.');
    const out = await serial(db, async (tx) => {
      const cur = await tx.commercialSettings.upsert({ where: { id: 'default' }, create: { id: 'default' }, update: {} });
      const before = lifecyclePolicyOf(cur.accessPolicy);
      const next: LifecyclePolicy = { modes: body.modes, accountSuspended: body.accountSuspended, retainedModules: normaliseModules(body.retainedModules), exportsWhenRestricted: body.exportsWhenRestricted };
      if (JSON.stringify(before) === JSON.stringify(next)) throw invalid('Nothing has changed.');
      await tx.commercialSettings.update({ where: { id: 'default' }, data: { accessPolicy: next as unknown as Prisma.InputJsonValue, version: { increment: 1 }, updatedBy: a.name } });
      await platformAudit(tx, a, 'access_policy_changed', null, `Changed the subscription access policy. Reason: ${why}`);
      await writeAccessAudit(tx, req, { action: 'access_policy_changed', resourceType: 'access_policy', resourceId: 'default', before, after: next, reason: why });
      return next;
    });
    res.json({ data: out });
  });

  /** Entitlement and access history across the platform, newest first. */
  r.get('/access-audit', async (req, res) => {
    requirePlatform(req, 'platform:audit:read');
    const q = parse(z.object({ organisationId: uuid.optional(), outcome: z.enum(['success', 'denied']).optional() }), req.query);
    const rows = await db.accessAuditEvent.findMany({ where: { ...(q.organisationId ? { organisationId: q.organisationId } : {}), ...(q.outcome ? { outcome: q.outcome } : {}) }, orderBy: { at: 'desc' }, take: 300 });
    res.json({ data: rows.map(accessAuditDto) });
  });

  return r;
}
