import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/app/contexts/AuthContext';
import { useOrganisation } from '@/app/contexts/OrganisationContext';
import { accessService, platformEntitlementService } from '@/services/accessService';
import { FEATURES, type FeatureId, type ModuleState } from '@/domain/access';
import { MODULE_READ_PERMISSION, ROLE_PERMISSIONS, type Permission } from '@/domain/permissions';
import type { ModuleId } from '@/domain/modules';
import type { AccessProfile, RoleInput } from '@/types/access';
import type { OrganisationRole } from '@/types/auth';
import type { LifecyclePolicy } from '@/domain/access';
import { useInvalidateFleet, useOrgId } from './useFleetQueries';

/**
 * Frontend access hooks. They shape the interface only: every action is
 * authorised again by the API (server/src/access/*), which is the security
 * boundary.
 */

/** The organisation the user is working in. */
export function useCurrentOrganisation() {
  return useOrganisation().current;
}

/** The member's access profile in the current organisation (GET /access/me). */
export function useAccessProfile() {
  const { status } = useAuth();
  const org = useOrgId();
  return useQuery<AccessProfile>({ queryKey: ['access', org, 'me'], queryFn: () => accessService.me(org), enabled: status === 'authenticated' && !!org, staleTime: 30_000 });
}

/**
 * Whether the member holds a permission in the current organisation. While the
 * profile loads it falls back to the default role's permissions, so the page
 * does not flicker; the API decides either way.
 */
export function usePermission(permission: Permission): boolean {
  const { user } = useAuth();
  const profile = useAccessProfile();
  if (profile.data) return profile.data.permissions.includes(permission);
  return !!user && !user.platformRole && ROLE_PERMISSIONS[user.role].includes(permission);
}

/** Every permission the member holds (empty while unknown). */
export function usePermissions(): readonly Permission[] {
  const { user } = useAuth();
  const profile = useAccessProfile();
  if (profile.data) return profile.data.permissions;
  return user && !user.platformRole ? ROLE_PERMISSIONS[user.role as OrganisationRole] : [];
}

export interface ModuleEntitlement {
  /** Null while unknown. */
  state: ModuleState | null;
  /** The organisation may use the module now (at least to read it). */
  available: boolean;
  readOnly: boolean;
  /** The member may open it: available and they hold its read permission. */
  canOpen: boolean;
}

export function useModuleEntitlement(module: ModuleId): ModuleEntitlement {
  const profile = useAccessProfile();
  const state = profile.data?.modules[module] ?? null;
  const available = state === 'available' || state === 'read_only';
  const read = MODULE_READ_PERMISSION[module];
  return { state, available, readOnly: state === 'read_only', canOpen: available && (!read || !!profile.data?.permissions.includes(read)) };
}

/** A feature: its module, and for tiered features (PayMyFines workflows) the plan must include it. */
export function useFeatureEntitlement(feature: FeatureId): ModuleEntitlement {
  const m = useModuleEntitlement(FEATURES[feature]);
  const profile = useAccessProfile();
  const inPlan = !profile.data?.features || profile.data.features.includes(feature);
  return { ...m, available: m.available && inPlan, canOpen: m.canOpen && inPlan };
}

// ---- Roles and access administration ----

export function useRoles() {
  const org = useOrgId();
  return useQuery({ queryKey: ['roles', org], queryFn: () => accessService.roles(org), enabled: !!org });
}

export function usePermissionCatalogue() {
  return useQuery({ queryKey: ['access', 'catalogue'], queryFn: () => accessService.permissions(), staleTime: Infinity });
}

export function useAccessAudit(outcome?: 'success' | 'denied', enabled = true) {
  const org = useOrgId();
  return useQuery({ queryKey: ['access', org, 'audit', outcome ?? 'all'], queryFn: () => accessService.audit(org, outcome), enabled: !!org && enabled });
}

export function useMemberAccess(memberId: string | null) {
  const org = useOrgId();
  return useQuery({ queryKey: ['access', org, 'member', memberId], queryFn: () => accessService.memberAccess(org, memberId!), enabled: !!org && !!memberId });
}

function useAccessMutation<A, R>(fn: (org: string, args: A) => Promise<R>) {
  const org = useOrgId();
  const invalidate = useInvalidateFleet();
  return useMutation({ mutationFn: (args: A) => fn(org, args), onSuccess: () => invalidate() });
}

export const useCreateRole = () => useAccessMutation((org, input: RoleInput) => accessService.createRole(org, input));
export const useUpdateRole = () => useAccessMutation((org, a: { id: string; input: Partial<RoleInput> & { status?: 'active' | 'retired'; version: number } }) => accessService.updateRole(org, a.id, a.input));
export const useAssignRole = () => useAccessMutation((org, a: { memberId: string; role?: OrganisationRole; customRoleId?: string | null }) => accessService.assignRole(org, a.memberId, { role: a.role, customRoleId: a.customRoleId }));

// ---- Platform staff ----

export function usePlatformEntitlements() {
  return useQuery({ queryKey: ['platform-entitlements'], queryFn: () => platformEntitlementService.overview() });
}

export function useOrganisationEntitlements(orgId: string | null) {
  return useQuery({ queryKey: ['platform-entitlements', 'org', orgId], queryFn: () => platformEntitlementService.organisation(orgId!), enabled: !!orgId });
}

function usePlatformMutation<A, R>(fn: (args: A) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ predicate: (q) => ['platform-entitlements', 'platform', 'access'].includes(String(q.queryKey[0])) }) });
}

export const useSetPlanModules = () => usePlatformMutation((a: { code: string; modules: ModuleId[]; version: number; reason: string }) => platformEntitlementService.setPlanModules(a.code, a.modules, a.version, a.reason));
export const useGrantEntitlement = () => usePlatformMutation((a: { orgId: string; body: Parameters<typeof platformEntitlementService.grant>[1] }) => platformEntitlementService.grant(a.orgId, a.body));
export const useRevokeEntitlement = () => usePlatformMutation((a: { orgId: string; id: string; reason: string }) => platformEntitlementService.revoke(a.orgId, a.id, a.reason));
export const useSetAccessPolicy = () => usePlatformMutation((a: { policy: LifecyclePolicy; reason: string }) => platformEntitlementService.setPolicy(a.policy, a.reason));
export const useSaveAddon = () => usePlatformMutation((a: { code: string; input: Parameters<typeof platformEntitlementService.saveAddon>[1] }) => platformEntitlementService.saveAddon(a.code, a.input));
