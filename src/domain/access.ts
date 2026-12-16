import type { SubscriptionStatus } from '../types/commercial';
import { ALWAYS_AVAILABLE_MODULES, MODULES, isModuleId, normaliseModules, type ModuleId } from './modules';

/**
 * The central subscription lifecycle policy. One table says what each
 * subscription state allows; the API, the demonstration services and the web
 * app all read it. CHENGETA staff configure it in Platform Administration
 * (CommercialSettings.accessPolicy). Nothing here deletes data: restoring the
 * subscription restores access.
 *
 * - full: every entitled module, read and write.
 * - read_only: every entitled module can be read and exported; changes are refused (402 subscription_inactive).
 * - restricted: only the retained modules can be read (and exported, if allowed); every other plan module is refused (402 subscription_restricted).
 *
 * Always-available modules (dashboard, notifications, settings, users, billing, support)
 * are never restricted, so an account can always pay, get help and export.
 */
export type AccessMode = 'full' | 'read_only' | 'restricted';

export interface LifecyclePolicy {
  modes: Record<SubscriptionStatus, AccessMode>;
  /** Mode while CHENGETA has suspended the account itself (not for non-payment). */
  accountSuspended: AccessMode;
  /** Modules that stay readable in restricted mode, so customers keep sight of their own records. */
  retainedModules: ModuleId[];
  /** Whether exports of retained modules stay available in restricted mode. */
  exportsWhenRestricted: boolean;
}

export const ACCESS_MODE_LABEL: Record<AccessMode, string> = {
  full: 'Full access',
  read_only: 'Read-only',
  restricted: 'Restricted to core records',
};

export const DEFAULT_LIFECYCLE_POLICY: LifecyclePolicy = {
  modes: {
    trialing: 'full',
    active: 'full',
    // Within the grace period (CommercialSettings.pastDueGraceDays). After it the subscription becomes suspended.
    past_due: 'full',
    suspended: 'restricted',
    // Cancellation takes effect at the end of the paid-through period; the status only becomes cancelled then.
    cancelled: 'restricted',
    expired: 'restricted',
  },
  accountSuspended: 'read_only',
  retainedModules: ['vehicles', 'drivers', 'compliance', 'documents', 'renewals', 'alerts', 'payments'],
  exportsWhenRestricted: true,
};

const MODES: readonly AccessMode[] = ['full', 'read_only', 'restricted'];

/** Reads a stored policy, falling back to the defaults for anything missing or invalid. */
export function lifecyclePolicyOf(stored: unknown): LifecyclePolicy {
  const s = (stored && typeof stored === 'object' ? stored : {}) as Partial<LifecyclePolicy>;
  const modes = { ...DEFAULT_LIFECYCLE_POLICY.modes };
  for (const [k, v] of Object.entries(s.modes ?? {})) if (k in modes && MODES.includes(v as AccessMode)) modes[k as SubscriptionStatus] = v as AccessMode;
  return {
    modes,
    accountSuspended: MODES.includes(s.accountSuspended as AccessMode) ? (s.accountSuspended as AccessMode) : DEFAULT_LIFECYCLE_POLICY.accountSuspended,
    retainedModules: Array.isArray(s.retainedModules) ? s.retainedModules.filter(isModuleId) : DEFAULT_LIFECYCLE_POLICY.retainedModules,
    exportsWhenRestricted: typeof s.exportsWhenRestricted === 'boolean' ? s.exportsWhenRestricted : DEFAULT_LIFECYCLE_POLICY.exportsWhenRestricted,
  };
}

export function accessModeFor(policy: LifecyclePolicy, status: SubscriptionStatus | null, accountSuspended: boolean): AccessMode {
  const fromStatus = status ? policy.modes[status] : 'full';
  const fromAccount = accountSuspended ? policy.accountSuspended : 'full';
  return MODES[Math.max(MODES.indexOf(fromStatus), MODES.indexOf(fromAccount))]!;
}

/** An organisation-level grant or removal of a module, from an add-on or a recorded override. */
export interface EntitlementAdjustment {
  moduleId: string;
  source: 'addon' | 'override';
  effect: 'grant' | 'revoke';
  expiresAt?: string | Date | null;
  revokedAt?: string | Date | null;
}

export interface EntitlementInput {
  planModules: readonly string[];
  /** Tiered features the plan includes, or 'all' (organisations without a subscription record, which predate plans). */
  planFeatures?: readonly string[] | 'all';
  adjustments: readonly EntitlementAdjustment[];
  status: SubscriptionStatus | null;
  accountSuspended: boolean;
  policy: LifecyclePolicy;
  now?: Date;
}

export type ModuleState = 'available' | 'read_only' | 'restricted' | 'not_entitled';

export interface Entitlements {
  mode: AccessMode;
  status: SubscriptionStatus | null;
  /** Modules the plan, add-ons and overrides give the organisation, before the subscription state. */
  entitled: ModuleId[];
  /** Modules usable now, at least for reading. */
  available: ModuleId[];
  states: Record<ModuleId, ModuleState>;
  /** Where each entitled module comes from. */
  sources: Partial<Record<ModuleId, 'always' | 'plan' | 'addon' | 'override'>>;
  restrictions: string[];
  /** Whether exports of readable modules are allowed in the current mode. */
  exportsAllowed: boolean;
  /** Tiered features the plan includes ('all' when there is no plan record). */
  planFeatures: FeatureId[] | 'all';
  /** Features usable now. */
  features: FeatureId[];
}

const isLive = (a: EntitlementAdjustment, now: Date) => !a.revokedAt && (!a.expiresAt || new Date(a.expiresAt) > now);

/** Pure entitlement resolution: plan modules, then add-ons, then overrides (a revoking override wins), then the subscription state. */
export function resolveEntitlements(input: EntitlementInput): Entitlements {
  const now = input.now ?? new Date();
  const sources: Entitlements['sources'] = {};
  for (const m of ALWAYS_AVAILABLE_MODULES) sources[m] = 'always';
  for (const m of normaliseModules(input.planModules)) sources[m] ??= 'plan';
  const live = input.adjustments.filter((a) => isLive(a, now) && isModuleId(a.moduleId));
  for (const a of live.filter((x) => x.effect === 'grant')) sources[a.moduleId as ModuleId] ??= a.source;
  for (const a of live.filter((x) => x.effect === 'revoke')) if (!MODULES[a.moduleId as ModuleId].alwaysAvailable) delete sources[a.moduleId as ModuleId];

  const mode = accessModeFor(input.policy, input.status, input.accountSuspended);
  const states = {} as Record<ModuleId, ModuleState>;
  const entitled: ModuleId[] = [];
  const available: ModuleId[] = [];
  for (const id of Object.keys(MODULES) as ModuleId[]) {
    let state: ModuleState;
    if (!sources[id]) state = 'not_entitled';
    else if (MODULES[id].alwaysAvailable || mode === 'full') state = 'available';
    else if (mode === 'read_only') state = 'read_only';
    else state = input.policy.retainedModules.includes(id) ? 'read_only' : 'restricted';
    states[id] = state;
    if (sources[id]) entitled.push(id);
    if (state === 'available' || state === 'read_only') available.push(id);
  }

  const restrictions: string[] = [];
  if (input.accountSuspended) restrictions.push('The account is suspended by CHENGETA. Contact CHENGETA support.');
  if (mode === 'read_only') restrictions.push('Records are read-only until the subscription is restored. Billing, support and exports remain available.');
  if (mode === 'restricted') restrictions.push('Only core records can be viewed until the subscription is restored. Billing, support and exports remain available. No data has been deleted.');
  const planFeatures: FeatureId[] | 'all' = input.planFeatures === 'all' || input.planFeatures === undefined ? 'all' : input.planFeatures.filter(isFeatureId);
  const features = (Object.keys(FEATURES) as FeatureId[]).filter((f) => featureAvailable({ states, planFeatures }, f));
  return { mode, status: input.status, entitled, available, states, sources, restrictions, exportsAllowed: mode !== 'restricted' || input.policy.exportsWhenRestricted, planFeatures, features };
}

export type AccessRefusal = { status: 402 | 403; code: 'not_in_plan' | 'subscription_restricted' | 'subscription_inactive'; message: string };

/** Whether an operation on a module is allowed by the entitlements. Null means allowed. */
export function moduleRefusal(e: Entitlements, module: ModuleId, operation: 'read' | 'write' | 'export', planName = 'current'): AccessRefusal | null {
  const label = MODULES[module].label;
  const state = e.states[module];
  if (state === 'not_entitled') return { status: 403, code: 'not_in_plan', message: `${label} is not included in the ${planName} plan. An administrator can upgrade under Subscription & Billing.` };
  if (state === 'restricted') return { status: 402, code: 'subscription_restricted', message: `${label} is unavailable while the subscription is ${e.status ?? 'inactive'}. Your records are kept and access returns when the subscription is restored.` };
  if (operation === 'export' && !MODULES[module].alwaysAvailable && !e.exportsAllowed) return { status: 402, code: 'subscription_restricted', message: `Exports are unavailable while the subscription is ${e.status ?? 'inactive'}.` };
  if (state === 'read_only' && operation === 'write') return { status: 402, code: 'subscription_inactive', message: `${label} is read-only while the subscription is ${e.status ?? 'inactive'}.` };
  return null;
}

/** Feature flags beyond modules. Features belong to a module and follow its entitlement. */
export const FEATURES = {
  fleet_compliance_check: 'compliance',
  bulk_import: 'vehicles',
  fine_portal_handoff: 'traffic_fines',
  fine_driver_attribution: 'traffic_fines',
  fine_bulk_processing: 'traffic_fines',
  fine_verification_disputes: 'traffic_fines',
  payment_provider_checkout: 'payments',
  scheduled_reports: 'reports',
  api_keys: 'developer_portal',
} as const satisfies Record<string, ModuleId>;

export type FeatureId = keyof typeof FEATURES;

/**
 * Features sold by plan tier, on top of their module: a plan must list them
 * (Plan.planFeatures). Every other feature comes with its module.
 */
export const TIERED_FEATURES: readonly FeatureId[] = ['fine_portal_handoff', 'fine_driver_attribution', 'fine_bulk_processing', 'fine_verification_disputes'];

export const FEATURE_LABEL: Record<FeatureId, string> = {
  fleet_compliance_check: 'Fleet compliance check',
  bulk_import: 'Bulk import',
  fine_portal_handoff: 'PayMyFines management workflow',
  fine_driver_attribution: 'Historical driver-fine attribution',
  fine_bulk_processing: 'Bulk fine processing',
  fine_verification_disputes: 'Fine verification, disputes and receipt verification',
  payment_provider_checkout: 'Provider checkout',
  scheduled_reports: 'Scheduled reports',
  api_keys: 'API keys',
};

export function isFeatureId(value: unknown): value is FeatureId {
  return typeof value === 'string' && value in FEATURES;
}

/** Whether a feature is usable: its module is available and, for a tiered feature, the plan includes it. */
export function featureAvailable(e: Pick<Entitlements, 'states' | 'planFeatures'>, feature: FeatureId): boolean {
  const state = e.states[FEATURES[feature]];
  if (state !== 'available' && state !== 'read_only') return false;
  return !TIERED_FEATURES.includes(feature) || e.planFeatures === 'all' || e.planFeatures.includes(feature);
}

/** Refusal for a feature, or null when allowed. */
export function featureRefusal(e: Entitlements, feature: FeatureId, operation: 'read' | 'write' | 'export', planName = 'current'): AccessRefusal | null {
  const m = moduleRefusal(e, FEATURES[feature], operation, planName);
  if (m) return m;
  if (!featureAvailable(e, feature)) return { status: 403, code: 'not_in_plan', message: `${FEATURE_LABEL[feature]} is not included in the ${planName} plan. An administrator can upgrade under Subscription & Billing.` };
  return null;
}
