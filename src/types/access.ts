import type { AccessMode, FeatureId, ModuleState } from '../domain/access';
import type { ModuleCategory, ModuleId } from '../domain/modules';
import type { Permission, PermissionKind } from '../domain/permissions';
import type { OrganisationRole } from './auth';
import type { SubscriptionStatus } from './commercial';

/** What the signed-in member may do in the current organisation (GET /access/me). For the interface only; the API enforces it. */
export interface AccessProfile {
  organisationId: string;
  role: OrganisationRole;
  roleLabel: string;
  customRole: { id: string; name: string } | null;
  permissions: Permission[];
  plan: { code: string; name: string } | null;
  subscriptionStatus: SubscriptionStatus | null;
  mode: AccessMode;
  modules: Record<ModuleId, ModuleState>;
  restrictions: string[];
  exportsAllowed: boolean;
  /** Features available on the plan (Professional and above add the tiered PayMyFines features). */
  features: FeatureId[];
  supportAccess: boolean;
}

export interface PermissionCatalogueEntry {
  id: Permission;
  label: string;
  module: ModuleId;
  moduleLabel: string;
  category: ModuleCategory;
  kind: PermissionKind;
}

export interface RoleView {
  /** A default role's key, or a custom role's id. */
  id: string;
  kind: 'system' | 'custom';
  name: string;
  description: string;
  permissions: Permission[];
  status: 'active' | 'retired';
  members: number;
  createdBy?: string;
  createdAt?: string;
  updatedAt?: string;
  updatedBy?: string;
  version?: number;
}

export interface RoleInput {
  name: string;
  description: string;
  permissions: Permission[];
}

export interface AccessAuditEntry {
  id: string;
  at: string;
  actorType: 'user' | 'platform_staff' | 'support' | 'system';
  actor: string;
  action: string;
  resourceType: string;
  resourceId: string | null;
  before: unknown;
  after: unknown;
  reason: string | null;
  outcome: 'success' | 'denied';
  requestId: string | null;
}

/** A member's effective access, for the administrator's "effective access" view. */
export interface MemberAccessView {
  memberId: string;
  name: string;
  roleLabel: string;
  granted: Permission[];
  denied: Permission[];
  modules: Record<ModuleId, ModuleState>;
}

export interface ModuleEntitlementRow {
  id: string;
  moduleId: string;
  source: 'addon' | 'override';
  effect: 'grant' | 'revoke';
  addonCode: string | null;
  reason: string;
  grantedBy: string;
  createdAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
  revokedBy: string | null;
  revokeReason: string | null;
}

export interface ModuleAddonView {
  code: string;
  name: string;
  description: string;
  modules: ModuleId[];
  active: boolean;
  version: number;
  updatedAt: string;
  updatedBy: string;
}

export interface OrganisationEntitlementsView {
  organisationId: string;
  plan: { code: string; name: string } | null;
  subscriptionStatus: SubscriptionStatus | null;
  mode: AccessMode;
  states: Record<ModuleId, ModuleState>;
  sources: Partial<Record<ModuleId, 'always' | 'plan' | 'addon' | 'override'>>;
  restrictions: string[];
  rows: ModuleEntitlementRow[];
}
