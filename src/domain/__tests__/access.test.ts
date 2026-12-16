import { describe, expect, it } from 'vitest';
import { DEFAULT_LIFECYCLE_POLICY, TIERED_FEATURES, accessModeFor, featureAvailable, featureRefusal, lifecyclePolicyOf, moduleRefusal, resolveEntitlements } from '../access';
import { DEFAULT_PLAN_MODULES, expandLegacyModules, moduleForPath, normaliseModules } from '../modules';

const base = { planModules: DEFAULT_PLAN_MODULES.starter, adjustments: [], status: 'active' as const, accountSuspended: false, policy: DEFAULT_LIFECYCLE_POLICY };

describe('module catalogue', () => {
  it('expands retired plan keys into module ids and passes ids through', () => {
    expect(expandLegacyModules(['compliance_register'])).toEqual(['vehicles', 'drivers', 'compliance']);
    expect(normaliseModules(['traffic_fines', 'api_access', 'unknown'])).toEqual(['traffic_fines', 'enterprise_api', 'webhooks', 'developer_portal']);
  });
  it('maps routes to modules by longest prefix', () => {
    expect(moduleForPath('/fines/abc')).toBe('traffic_fines');
    expect(moduleForPath('/payments/quotations')).toBe('quotations');
    expect(moduleForPath('/payments')).toBe('payments');
    expect(moduleForPath('/nowhere')).toBeNull();
  });
});

describe('entitlement resolution', () => {
  it('gives plan modules plus always-available modules', () => {
    const e = resolveEntitlements(base);
    expect(e.states.vehicles).toBe('available');
    expect(e.states.support).toBe('available');
    expect(e.states.traffic_fines).toBe('available');
    expect(e.states.workflows).toBe('not_entitled');
    expect(moduleRefusal(e, 'workflows', 'read')).toMatchObject({ status: 403, code: 'not_in_plan' });
  });
  it('keeps the tiered PayMyFines features to the plans that include them', () => {
    const essential = resolveEntitlements({ ...base, planFeatures: [] });
    expect(essential.states.traffic_fines).toBe('available');
    for (const f of TIERED_FEATURES) {
      expect(featureAvailable(essential, f)).toBe(false);
      expect(featureRefusal(essential, f, 'read', 'Essential')).toMatchObject({ status: 403 });
    }
    expect(essential.features).toContain('fleet_compliance_check');
    expect(essential.features).not.toContain('fine_driver_attribution');
    const professional = resolveEntitlements({ ...base, planModules: DEFAULT_PLAN_MODULES.professional, planFeatures: [...TIERED_FEATURES] });
    for (const f of TIERED_FEATURES) expect(featureAvailable(professional, f)).toBe(true);
    // No plan record (internal organisations): every feature its modules allow.
    expect(featureAvailable(resolveEntitlements(base), 'fine_driver_attribution')).toBe(true);
    // A feature never outlives its module.
    const noFines = resolveEntitlements({ ...base, planFeatures: [...TIERED_FEATURES], adjustments: [{ moduleId: 'traffic_fines', source: 'override', effect: 'revoke' }] });
    expect(featureAvailable(noFines, 'fine_driver_attribution')).toBe(false);
  });
  it('applies add-ons, ignores expired and revoked rows, and lets a revoking override win', () => {
    const now = new Date('2026-12-01');
    const e = resolveEntitlements({
      ...base,
      now,
      adjustments: [
        { moduleId: 'workflows', source: 'addon', effect: 'grant' },
        { moduleId: 'finance', source: 'override', effect: 'grant', expiresAt: '2026-11-01' },
        { moduleId: 'intelligence', source: 'override', effect: 'grant', revokedAt: '2026-11-15' },
        { moduleId: 'tolls', source: 'override', effect: 'revoke' },
        { moduleId: 'support', source: 'override', effect: 'revoke' },
      ],
    });
    expect(e.sources.workflows).toBe('addon');
    expect(e.states.finance).toBe('not_entitled');
    expect(e.states.intelligence).toBe('not_entitled');
    expect(e.states.tolls).toBe('not_entitled');
    expect(e.states.support).toBe('available');
  });
  it('keeps trials and past-due subscriptions in full access', () => {
    for (const status of ['trialing', 'past_due'] as const) expect(resolveEntitlements({ ...base, status }).mode).toBe('full');
  });
  it('restricts suspended, cancelled and expired subscriptions to retained modules without losing billing or support', () => {
    for (const status of ['suspended', 'cancelled', 'expired'] as const) {
      const e = resolveEntitlements({ ...base, status });
      expect(e.mode).toBe('restricted');
      expect(e.states.vehicles).toBe('read_only');
      expect(e.states.tolls).toBe('restricted');
      expect(e.states.subscription_billing).toBe('available');
      expect(moduleRefusal(e, 'tolls', 'read')).toMatchObject({ status: 402, code: 'subscription_restricted' });
      expect(moduleRefusal(e, 'vehicles', 'write')).toMatchObject({ status: 402, code: 'subscription_inactive' });
      expect(moduleRefusal(e, 'vehicles', 'export')).toBeNull();
    }
  });
  it('makes a CHENGETA account suspension read-only and takes the stricter of the two', () => {
    expect(accessModeFor(DEFAULT_LIFECYCLE_POLICY, 'active', true)).toBe('read_only');
    expect(accessModeFor(DEFAULT_LIFECYCLE_POLICY, 'expired', true)).toBe('restricted');
  });
  it('reads a configured policy and falls back on invalid values', () => {
    const p = lifecyclePolicyOf({ modes: { past_due: 'read_only', active: 'nonsense' }, retainedModules: ['vehicles', 'bogus'], exportsWhenRestricted: false });
    expect(p.modes.past_due).toBe('read_only');
    expect(p.modes.active).toBe('full');
    expect(p.retainedModules).toEqual(['vehicles']);
    const e = resolveEntitlements({ ...base, status: 'expired', policy: p });
    expect(moduleRefusal(e, 'vehicles', 'export')).toMatchObject({ status: 402 });
    expect(moduleRefusal(e, 'drivers', 'read')).toMatchObject({ code: 'subscription_restricted' });
  });
});
