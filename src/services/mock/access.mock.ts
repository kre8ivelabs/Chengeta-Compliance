import { ApiError } from '@/services/api/errors';
import { getActiveOrganisation } from '@/services/api/client';
import { ROLE_LABEL } from '@/constants/labels';
import {
  DEFAULT_LIFECYCLE_POLICY,
  featureRefusal,
  lifecyclePolicyOf,
  moduleRefusal,
  type FeatureId,
  resolveEntitlements,
  type Entitlements,
  type LifecyclePolicy,
} from '@/domain/access';
import { MODULES, PLAN_MODULES, isModuleId, normaliseModules, type ModuleId } from '@/domain/modules';
import {
  ORGANISATION_ROLES,
  PERMISSIONS,
  PERMISSION_IDS,
  ROLE_PERMISSIONS,
  effectivePermissions,
  escalationsIn,
  isPermission,
  type Permission,
} from '@/domain/permissions';
import { platformRoleHas, type PlatformPermission } from '@/domain/platformPermissions';
import type {
  AccessAuditEntry,
  AccessProfile,
  MemberAccessView,
  ModuleAddonView,
  ModuleEntitlementRow,
  OrganisationEntitlementsView,
  PermissionCatalogueEntry,
  RoleInput,
  RoleView,
} from '@/types/access';
import type { OrganisationRole } from '@/types/auth';
import type { OrganisationMember } from '@/types/users';
import { readMockSession } from './auth.mock';
import { getDataset, newId } from './db';
import { mockDelay } from './delay';
import { hasActiveGrant, logPlatform, platform, savePlatform } from './platformStore';

/**
 * Demonstration stand-in for the access API (server/src/routes/access.ts,
 * roles.ts and platformEntitlements.ts). It applies the same shared rules
 * (src/domain/access.ts, permissions.ts) to the in-browser store. Nothing
 * here is a security boundary: the API is.
 */

interface MockCustomRole {
  id: string;
  name: string;
  description: string;
  permissions: Permission[];
  status: 'active' | 'retired';
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
  version: number;
}

export interface MockAccessState {
  customRoles: Record<string, MockCustomRole[]>;
  /** orgId → memberId → custom role id. */
  memberRoles: Record<string, Record<string, string>>;
  entitlements: Record<string, ModuleEntitlementRow[]>;
  addons: ModuleAddonView[];
  policy: LifecyclePolicy | null;
  audit: (AccessAuditEntry & { organisationId: string | null })[];
}

const DEFAULT_ADDONS: Omit<ModuleAddonView, 'updatedAt'>[] = [
  { code: 'traffic_fines', name: 'Traffic fines', description: 'Traffic notices, disputes and official-portal payment handoff.', modules: ['traffic_fines'], active: true, version: 1, updatedBy: 'System' },
  { code: 'reports', name: 'Reports and exports', description: 'Standard reports and scheduled exports.', modules: ['reports'], active: true, version: 1, updatedBy: 'System' },
  { code: 'finance', name: 'Finance and reconciliation', description: 'Finance analytics and reconciliation.', modules: ['finance', 'reconciliation'], active: true, version: 1, updatedBy: 'System' },
  { code: 'integrations', name: 'Provider integrations', description: 'Connections to authorised providers.', modules: ['integrations'], active: true, version: 1, updatedBy: 'System' },
];

export function accessState(): MockAccessState {
  const p = platform() as ReturnType<typeof platform> & { access?: MockAccessState };
  p.access ??= { customRoles: {}, memberRoles: {}, entitlements: {}, addons: DEFAULT_ADDONS.map((a) => ({ ...a, updatedAt: new Date().toISOString() })), policy: null, audit: [] };
  return p.access;
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const nowIso = () => new Date().toISOString();
const forbidden = (message = 'You do not have permission to do this.') => new ApiError(403, { code: 'forbidden', message });
const invalid = (message: string, details?: Record<string, string[]>) => new ApiError(422, { code: 'validation_failed', message, details });
const conflict = (message: string) => new ApiError(409, { code: 'conflict', message });
const notFound = (what: string) => new ApiError(404, { code: 'not_found', message: `${what} was not found.` });

function actor() {
  const s = readMockSession();
  return { name: s ? `${s.user.firstName} ${s.user.lastName}` : 'Unknown user', email: s?.user.email ?? null, staff: !!s?.user.platformRole };
}

function record(organisationId: string | null, e: Pick<AccessAuditEntry, 'action' | 'resourceType'> & Partial<Pick<AccessAuditEntry, 'resourceId' | 'before' | 'after' | 'reason' | 'outcome'>>): void {
  const a = actor();
  accessState().audit.unshift({
    id: newId('acc'),
    at: nowIso(),
    actorType: a.staff ? (organisationId && !e.action.startsWith('entitlement') && !e.action.startsWith('addon') && !e.action.startsWith('plan') ? 'support' : 'platform_staff') : 'user',
    actor: a.name,
    action: e.action,
    resourceType: e.resourceType,
    resourceId: e.resourceId ?? null,
    before: e.before ?? null,
    after: e.after ?? null,
    reason: e.reason ?? null,
    outcome: e.outcome ?? 'success',
    requestId: null,
    organisationId,
  });
  savePlatform();
}

// ---------------------------------------------------------------- entitlements

export function mockLifecyclePolicy(): LifecyclePolicy {
  return lifecyclePolicyOf(accessState().policy ?? DEFAULT_LIFECYCLE_POLICY);
}

export function mockEntitlements(orgId: string): Entitlements & { plan: { code: string; name: string } | null } {
  const p = platform();
  const sub = p.subscriptions[orgId];
  const plan = sub ? p.plans.find((x) => x.code === sub.planCode) ?? null : null;
  const now = new Date();
  const status = sub ? (sub.status === 'trialing' && sub.trialEndsAt && new Date(sub.trialEndsAt) <= now ? 'expired' : sub.status) : null;
  const e = resolveEntitlements({
    planModules: plan ? plan.modules : [...PLAN_MODULES],
    // Plans stored before tiered features existed carry none: treat them as unrestricted, as the API does without a plan list.
    planFeatures: plan?.features ?? 'all',
    adjustments: accessState().entitlements[orgId] ?? [],
    status,
    accountSuspended: p.accountStatus[orgId] === 'suspended',
    policy: mockLifecyclePolicy(),
    now,
  });
  return { ...e, plan: plan ? { code: plan.code, name: plan.name } : null };
}

/** Throws as the API does when the plan does not include a tiered feature. */
export function assertFeatureAccess(orgId: string, feature: FeatureId, operation: 'read' | 'write' | 'export' = 'read'): void {
  const e = mockEntitlements(orgId);
  const r = featureRefusal(e, feature, operation, e.plan?.name);
  if (r) throw new ApiError(r.status, { code: r.code, message: r.message });
}

/** Throws as the API does when the module or the operation is not allowed. */
export function assertModuleAccess(orgId: string, module: ModuleId, operation: 'read' | 'write' | 'export' = 'read'): void {
  const e = mockEntitlements(orgId);
  const r = moduleRefusal(e, module, operation, e.plan?.name);
  if (r) throw new ApiError(r.status, { code: r.code, message: r.message });
}

// ---------------------------------------------------------------- permissions

function sessionMember(orgId: string): OrganisationMember | undefined {
  const email = readMockSession()?.user.email?.toLowerCase();
  if (!email) return undefined;
  try {
    return getDataset(orgId).members.find((m) => m.email.toLowerCase() === email);
  } catch {
    return undefined;
  }
}

function customRoleOf(orgId: string, memberId: string): MockCustomRole | null {
  const id = accessState().memberRoles[orgId]?.[memberId];
  return id ? (accessState().customRoles[orgId] ?? []).find((r) => r.id === id) ?? null : null;
}

const SUPPORT_PERMISSIONS: Permission[] = ROLE_PERMISSIONS.auditor.filter((p) => !p.endsWith('.export') && p !== 'audit.read' && p !== 'users.read' && p !== 'roles.read');

/** The signed-in person's effective permissions in an organisation. */
export function currentPermissions(orgId: string | null = getActiveOrganisation()): Permission[] {
  const s = readMockSession();
  if (!s) return [];
  if (s.user.platformRole) return orgId && hasActiveGrant(orgId, s.user.email) ? SUPPORT_PERMISSIONS : [];
  if (!orgId) return [...ROLE_PERMISSIONS[s.user.role]];
  const m = sessionMember(orgId);
  const custom = m ? customRoleOf(orgId, m.id) : null;
  return effectivePermissions(m?.role ?? s.user.role, custom);
}

export function mockHasPermission(permission: Permission, orgId?: string | null): boolean {
  return currentPermissions(orgId).includes(permission);
}

function requirePerm(orgId: string, permission: Permission): void {
  if (!currentPermissions(orgId).includes(permission)) {
    record(orgId, { action: 'authorisation_denied', resourceType: 'demo_action', resourceId: permission, outcome: 'denied', after: { status: 403, code: 'forbidden' } });
    throw forbidden();
  }
  if (readMockSession()?.user.platformRole) throw forbidden('Support access is read-only.');
}

function requireStaff(permission: PlatformPermission): void {
  const role = readMockSession()?.user.platformRole;
  if (!role || !platformRoleHas(role, permission)) throw forbidden('Your CHENGETA role does not allow this action.');
}

function requireReason(reason: string | undefined): string {
  const r = (reason ?? '').trim();
  if (r.length < 10) throw invalid('Give a reason for this action (at least 10 characters). It is recorded in the audit trail.', { reason: ['Give a reason (at least 10 characters).'] });
  return r;
}

const roleLabelOf = (role: OrganisationRole, custom: { name: string } | null) => custom?.name ?? ROLE_LABEL[role];

/** Adds the custom role to members, for lists. */
export function withCustomRoles(orgId: string, members: OrganisationMember[]): OrganisationMember[] {
  return members.map((m) => {
    const c = customRoleOf(orgId, m.id);
    return { ...m, customRole: c ? { id: c.id, name: c.name } : null };
  });
}

/** Full administrators (no custom role), for the last-administrator rule. */
export function fullAdministrators(orgId: string): OrganisationMember[] {
  return getDataset(orgId).members.filter((m) => m.role === 'organisation_admin' && m.status === 'active' && !customRoleOf(orgId, m.id));
}

export const PERMISSION_CATALOGUE: PermissionCatalogueEntry[] = PERMISSION_IDS.map((id) => ({
  id,
  label: PERMISSIONS[id].label,
  module: PERMISSIONS[id].module,
  moduleLabel: MODULES[PERMISSIONS[id].module].label,
  category: MODULES[PERMISSIONS[id].module].category,
  kind: PERMISSIONS[id].kind,
}));

export const ROLE_DESCRIPTION: Record<OrganisationRole, string> = {
  organisation_admin: 'Everything in the organisation: records, users, roles, settings and the subscription. No CHENGETA platform access.',
  compliance_manager: 'Maintains and verifies compliance records and documents, manages traffic notices and disputes.',
  fleet_manager: 'Manages vehicles, drivers and assignments, and keeps their compliance records current.',
  finance_officer: 'Payments, receipts, reconciliation and financial reports. Cannot change the plan, manage users or verify compliance.',
  operations_manager: 'Day-to-day operations: assignments, inspections, tolls, alerts and traffic notices.',
  auditor: 'Read-only access to records, reports and the audit log, with exports. Cannot change anything.',
};

function checkDelegation(orgId: string, requested: readonly string[]): Permission[] {
  const unknown = requested.filter((p) => !isPermission(p));
  if (unknown.length) throw invalid('Some permissions do not exist.', { permissions: [`Unknown: ${unknown.join(', ')}`] });
  const over = escalationsIn(requested, currentPermissions(orgId));
  if (over.length) throw forbidden(`You can only give a role permissions you hold yourself. Not held: ${over.join(', ')}.`);
  return requested as Permission[];
}

function roleView(orgId: string, r: MockCustomRole): RoleView {
  const members = Object.entries(accessState().memberRoles[orgId] ?? {}).filter(([mid, rid]) => rid === r.id && getDataset(orgId).members.some((m) => m.id === mid && m.status !== 'deactivated')).length;
  return { ...clone(r), kind: 'custom', members };
}

export const mockAccessService = {
  async me(orgId: string): Promise<AccessProfile> {
    const s = readMockSession();
    if (!s) throw new ApiError(401, { code: 'unauthorised', message: 'Sign in to continue.' });
    const e = mockEntitlements(orgId);
    const m = sessionMember(orgId);
    const custom = m ? customRoleOf(orgId, m.id) : null;
    const support = !!s.user.platformRole;
    const role = m?.role ?? s.user.role;
    return mockDelay(
      {
        organisationId: orgId,
        role,
        roleLabel: support ? 'CHENGETA Support (customer-approved access)' : roleLabelOf(role, custom),
        customRole: custom ? { id: custom.id, name: custom.name } : null,
        permissions: currentPermissions(orgId),
        plan: e.plan,
        subscriptionStatus: e.status,
        mode: e.mode,
        modules: e.states,
        restrictions: e.restrictions,
        exportsAllowed: e.exportsAllowed,
        features: e.features,
        supportAccess: support,
      },
      60,
    );
  },

  async permissions(): Promise<PermissionCatalogueEntry[]> {
    return mockDelay(PERMISSION_CATALOGUE, 40);
  },

  async audit(orgId: string, outcome?: 'success' | 'denied'): Promise<AccessAuditEntry[]> {
    requirePerm(orgId, 'audit.read');
    return mockDelay(accessState().audit.filter((a) => a.organisationId === orgId && (!outcome || a.outcome === outcome)).slice(0, 200), 120);
  },

  async memberAccess(orgId: string, memberId: string): Promise<MemberAccessView> {
    requirePerm(orgId, 'users.read');
    const m = getDataset(orgId).members.find((x) => x.id === memberId);
    if (!m) throw notFound('Member');
    const custom = customRoleOf(orgId, m.id);
    const granted = m.status === 'active' ? effectivePermissions(m.role, custom) : [];
    const e = mockEntitlements(orgId);
    return mockDelay({
      memberId,
      name: m.name,
      roleLabel: roleLabelOf(m.role, custom),
      granted: PERMISSION_IDS.filter((p) => granted.includes(p)),
      denied: PERMISSION_IDS.filter((p) => !granted.includes(p)),
      modules: Object.fromEntries(Object.entries(e.states).map(([k, v]) => [k, m.status === 'active' ? v : 'not_entitled'])) as MemberAccessView['modules'],
    }, 120);
  },

  async roles(orgId: string): Promise<RoleView[]> {
    requirePerm(orgId, 'roles.read');
    const ds = getDataset(orgId);
    const assigned = accessState().memberRoles[orgId] ?? {};
    const system: RoleView[] = ORGANISATION_ROLES.map((role) => ({
      id: role,
      kind: 'system',
      name: ROLE_LABEL[role],
      description: ROLE_DESCRIPTION[role],
      permissions: [...ROLE_PERMISSIONS[role]],
      status: 'active',
      members: ds.members.filter((m) => m.role === role && m.status !== 'deactivated' && !assigned[m.id]).length,
    }));
    return mockDelay([...system, ...(accessState().customRoles[orgId] ?? []).map((r) => roleView(orgId, r))], 120);
  },

  async createRole(orgId: string, input: RoleInput): Promise<RoleView> {
    requirePerm(orgId, 'roles.create');
    const name = input.name.trim();
    if (name.length < 3 || name.length > 60) throw invalid('Name the role (3–60 characters).', { name: ['Name the role (3–60 characters).'] });
    if (ORGANISATION_ROLES.some((r) => ROLE_LABEL[r].toLowerCase() === name.toLowerCase())) throw invalid('That name belongs to a default role.', { name: ['Choose a different name.'] });
    const list = (accessState().customRoles[orgId] ??= []);
    if (list.some((r) => r.name.toLowerCase() === name.toLowerCase())) throw new ApiError(409, { code: 'conflict', message: 'Some values are already in use.', details: { name: ['This value is already in use.'] } });
    const permissions = checkDelegation(orgId, input.permissions);
    const at = nowIso();
    const role: MockCustomRole = { id: newId('role'), name, description: input.description.trim(), permissions, status: 'active', createdBy: actor().name, createdAt: at, updatedAt: at, updatedBy: actor().name, version: 1 };
    list.push(role);
    record(orgId, { action: 'role_created', resourceType: 'role', resourceId: role.id, after: { name, permissions } });
    return mockDelay(roleView(orgId, role), 200);
  },

  async updateRole(orgId: string, id: string, input: Partial<RoleInput> & { status?: 'active' | 'retired'; version: number }): Promise<RoleView> {
    requirePerm(orgId, input.status === 'retired' ? 'roles.delete' : 'roles.update');
    const role = (accessState().customRoles[orgId] ?? []).find((r) => r.id === id);
    if (!role) throw notFound('Role');
    if (role.version !== input.version) throw conflict('Someone else changed this role. Reload it and try again.');
    const permissions = input.permissions ? checkDelegation(orgId, input.permissions) : role.permissions;
    if (input.permissions && escalationsIn(role.permissions, currentPermissions(orgId)).length) throw forbidden('This role holds permissions you do not have, so you cannot change it.');
    const view = roleView(orgId, role);
    if (input.status === 'retired' && view.members) throw conflict(`Move the ${view.members} member${view.members === 1 ? '' : 's'} with this role to another role before retiring it.`);
    const before = { name: role.name, status: role.status, permissions: [...role.permissions] };
    const added = permissions.filter((p) => !role.permissions.includes(p));
    const removed = role.permissions.filter((p) => !permissions.includes(p));
    Object.assign(role, { name: input.name?.trim() || role.name, description: input.description?.trim() ?? role.description, permissions, status: input.status ?? role.status, updatedAt: nowIso(), updatedBy: actor().name, version: role.version + 1 });
    record(orgId, { action: input.status === 'retired' && before.status !== 'retired' ? 'role_retired' : added.length || removed.length ? 'role_permissions_changed' : 'role_updated', resourceType: 'role', resourceId: id, before, after: { name: role.name, status: role.status, permissions, granted: added, revoked: removed } });
    return mockDelay(roleView(orgId, role), 200);
  },

  /** Assigns a default role (customRoleId null) or a custom role. Same rules as PATCH /members/:id. */
  async assignRole(orgId: string, memberId: string, change: { role?: OrganisationRole; customRoleId?: string | null }): Promise<OrganisationMember> {
    requirePerm(orgId, 'roles.manage');
    const ds = getDataset(orgId);
    const m = ds.members.find((x) => x.id === memberId);
    if (!m) throw notFound('Member');
    if (m.email.toLowerCase() === readMockSession()?.user.email?.toLowerCase()) throw forbidden('You cannot change your own role or status. Ask another administrator.');
    const current = customRoleOf(orgId, m.id);
    const nextRole = change.role ?? m.role;
    const nextCustom = change.customRoleId === undefined ? current : change.customRoleId === null ? null : (accessState().customRoles[orgId] ?? []).find((r) => r.id === change.customRoleId) ?? null;
    if (change.customRoleId && !nextCustom) throw notFound('Role');
    if (nextCustom && nextCustom.status !== 'active') throw conflict('That role is retired. Choose an active role.');
    const held = currentPermissions(orgId);
    const over = escalationsIn(effectivePermissions(nextRole, nextCustom), held);
    if (over.length) throw forbidden(`You can only assign a role whose permissions you hold yourself. Not held: ${over.join(', ')}.`);
    if (escalationsIn(effectivePermissions(m.role, current), held).length) throw forbidden('This member holds permissions you do not have, so you cannot change their role.');
    const wasAdmin = m.role === 'organisation_admin' && m.status === 'active' && !current;
    const staysAdmin = nextRole === 'organisation_admin' && !nextCustom;
    if (wasAdmin && !staysAdmin && fullAdministrators(orgId).length <= 1) throw conflict('The organisation must keep at least one active administrator.');
    const before = { role: m.role, customRole: current?.name ?? null };
    m.role = nextRole;
    const roles = (accessState().memberRoles[orgId] ??= {});
    if (nextCustom) roles[m.id] = nextCustom.id;
    else delete roles[m.id];
    record(orgId, { action: 'member_role_changed', resourceType: 'membership', resourceId: m.id, before, after: { role: m.role, customRole: nextCustom?.name ?? null } });
    return mockDelay({ ...clone(m), customRole: nextCustom ? { id: nextCustom.id, name: nextCustom.name } : null }, 200);
  },

  /** Records a member status change made by the user administration service. */
  recordMemberChange(orgId: string, action: string, memberId: string, before: unknown, after: unknown): void {
    record(orgId, { action, resourceType: 'membership', resourceId: memberId, before, after });
  },
};

// ---------------------------------------------------------------- platform staff

export const mockPlatformEntitlementService = {
  async overview() {
    requireStaff('platform:organisations:read');
    const p = platform();
    return mockDelay({
      modules: Object.values(MODULES),
      plans: p.plans.map((x) => ({ code: x.code, name: x.name, modules: normaliseModules(x.modules), version: x.version, updatedAt: x.updatedAt, updatedBy: x.updatedBy, active: x.active })),
      addons: clone(accessState().addons),
      policy: mockLifecyclePolicy(),
      defaultPolicy: DEFAULT_LIFECYCLE_POLICY,
      pastDueGraceDays: 14,
    }, 150);
  },

  async setPlanModules(code: string, modules: ModuleId[], version: number, reason: string) {
    requireStaff('platform:pricing:manage');
    const why = requireReason(reason);
    const plan = platform().plans.find((x) => x.code === code);
    if (!plan) throw notFound('Plan');
    if (plan.version !== version) throw conflict('This plan changed since you opened it. Reload and try again.');
    const next = normaliseModules(modules).filter((m) => PLAN_MODULES.includes(m));
    if (!next.length) throw invalid('Choose at least one module.', { modules: ['Choose at least one module.'] });
    const before = normaliseModules(plan.modules);
    if (before.join() === next.join()) throw invalid('Nothing has changed.');
    Object.assign(plan, { modules: next, version: plan.version + 1, updatedAt: nowIso(), updatedBy: actor().name });
    logPlatform('plan_entitlements_changed', null, `Changed the modules of plan ${plan.name}. Reason: ${why}`);
    record(null, { action: 'plan_entitlements_changed', resourceType: 'plan', resourceId: code, before: { modules: before }, after: { modules: next }, reason: why });
    return mockDelay({ code, modules: next, version: plan.version }, 200);
  },

  async saveAddon(code: string, input: { name: string; description: string; modules: ModuleId[]; active: boolean; reason: string }): Promise<ModuleAddonView> {
    requireStaff('platform:pricing:manage');
    const why = requireReason(input.reason);
    if (!/^[a-z][a-z0-9_]{2,39}$/.test(code)) throw invalid('Use 3–40 lower-case letters, digits and underscores.', { code: ['Use 3–40 lower-case letters, digits and underscores.'] });
    if (input.name.trim().length < 3) throw invalid('Name the add-on.', { name: ['Name the add-on.'] });
    const modules = normaliseModules(input.modules).filter((m) => PLAN_MODULES.includes(m));
    if (!modules.length) throw invalid('Choose at least one module.', { modules: ['Choose at least one module.'] });
    const list = accessState().addons;
    const cur = list.find((a) => a.code === code);
    const next: ModuleAddonView = { code, name: input.name.trim(), description: input.description.trim(), modules, active: input.active, version: (cur?.version ?? 0) + 1, updatedAt: nowIso(), updatedBy: actor().name };
    if (cur) Object.assign(cur, next);
    else list.push(next);
    logPlatform('addon_changed', null, `${cur ? 'Changed' : 'Created'} add-on ${next.name}. Reason: ${why}`);
    record(null, { action: cur ? 'addon_changed' : 'addon_created', resourceType: 'addon', resourceId: code, before: cur ? clone(cur) : null, after: next, reason: why });
    return mockDelay(clone(next), 200);
  },

  async organisation(orgId: string): Promise<OrganisationEntitlementsView & { history: AccessAuditEntry[] }> {
    requireStaff('platform:organisations:read');
    const e = mockEntitlements(orgId);
    return mockDelay({
      organisationId: orgId,
      plan: e.plan,
      subscriptionStatus: e.status,
      mode: e.mode,
      states: e.states,
      sources: e.sources,
      restrictions: e.restrictions,
      rows: clone(accessState().entitlements[orgId] ?? []).reverse(),
      history: accessState().audit.filter((a) => a.organisationId === orgId && a.actorType === 'platform_staff'),
    }, 150);
  },

  async grant(orgId: string, body: { source: 'override'; moduleId: ModuleId; effect: 'grant' | 'revoke'; expiresOn?: string; reason: string } | { source: 'addon'; addonCode: string; expiresOn?: string; reason: string }): Promise<ModuleEntitlementRow[]> {
    requireStaff('platform:subscriptions:manage');
    const why = requireReason(body.reason);
    const expiresAt = body.expiresOn ? `${body.expiresOn}T23:59:59.000Z` : null;
    if (expiresAt && new Date(expiresAt) <= new Date()) throw invalid('Choose an end date in the future.', { expiresOn: ['Choose a date in the future.'] });
    const rows = (accessState().entitlements[orgId] ??= []);
    let modules: ModuleId[];
    let effect: 'grant' | 'revoke' = 'grant';
    let addonCode: string | null = null;
    if (body.source === 'addon') {
      const addon = accessState().addons.find((a) => a.code === body.addonCode && a.active);
      if (!addon) throw invalid('Choose an active add-on.', { addonCode: ['Choose an active add-on.'] });
      if (rows.some((r) => r.addonCode === addon.code && !r.revokedAt)) throw conflict('This organisation already has that add-on.');
      modules = addon.modules;
      addonCode = addon.code;
    } else {
      if (!isModuleId(body.moduleId) || !PLAN_MODULES.includes(body.moduleId)) throw invalid('Choose a module that plans can include.', { moduleId: ['Choose a module.'] });
      modules = [body.moduleId];
      effect = body.effect;
    }
    const created = modules.map<ModuleEntitlementRow>((moduleId) => ({ id: newId('ent'), moduleId, source: body.source, effect, addonCode, reason: why, grantedBy: actor().name, createdAt: nowIso(), expiresAt, revokedAt: null, revokedBy: null, revokeReason: null }));
    rows.push(...created);
    logPlatform('entitlement_granted', orgId, `Recorded ${addonCode ? `the ${addonCode} add-on` : `${effect} of ${modules[0]}`}. Reason: ${why}`);
    record(orgId, { action: body.source === 'addon' ? 'addon_granted' : effect === 'grant' ? 'entitlement_override_granted' : 'entitlement_override_revoked_module', resourceType: 'organisation_entitlements', resourceId: orgId, after: created, reason: why });
    return mockDelay(clone(created), 200);
  },

  async revoke(orgId: string, entitlementId: string, reason: string): Promise<ModuleEntitlementRow[]> {
    requireStaff('platform:subscriptions:manage');
    const why = requireReason(reason);
    const rows = accessState().entitlements[orgId] ?? [];
    const row = rows.find((r) => r.id === entitlementId);
    if (!row) throw notFound('Entitlement');
    if (row.revokedAt) throw conflict('This entitlement has already ended.');
    const targets = row.addonCode ? rows.filter((r) => r.addonCode === row.addonCode && !r.revokedAt) : [row];
    const at = nowIso();
    for (const t of targets) Object.assign(t, { revokedAt: at, revokedBy: actor().name, revokeReason: why });
    logPlatform('entitlement_revoked', orgId, `Ended ${row.addonCode ? `the ${row.addonCode} add-on` : `the override for ${row.moduleId}`}. Reason: ${why}`);
    record(orgId, { action: row.addonCode ? 'addon_revoked' : 'entitlement_override_ended', resourceType: 'organisation_entitlements', resourceId: orgId, before: clone(targets), reason: why });
    return mockDelay(clone(targets), 200);
  },

  async setPolicy(policy: LifecyclePolicy, reason: string): Promise<LifecyclePolicy> {
    requireStaff('platform:config:manage');
    const why = requireReason(reason);
    if (policy.modes.active !== 'full' || policy.modes.trialing !== 'full') throw invalid('Active and trial subscriptions always have full access.');
    const before = mockLifecyclePolicy();
    const next = lifecyclePolicyOf(policy);
    if (JSON.stringify(before) === JSON.stringify(next)) throw invalid('Nothing has changed.');
    accessState().policy = next;
    logPlatform('access_policy_changed', null, `Changed the subscription access policy. Reason: ${why}`);
    record(null, { action: 'access_policy_changed', resourceType: 'access_policy', resourceId: 'default', before, after: next, reason: why });
    return mockDelay(next, 200);
  },
};
