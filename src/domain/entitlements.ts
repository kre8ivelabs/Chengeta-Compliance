import type { BillingPeriod, ModuleKey, PlanCode, PlanConfig, Subscription, Usage } from '../types/commercial';

/**
 * Plan entitlements. Used by the web app (to explain what a plan includes)
 * and by the services that enforce limits. Plan prices are not defined here:
 * they are configuration, set by CHENGETA staff.
 */

export const MODULE_LABEL: Record<ModuleKey, string> = {
  compliance_register: 'Vehicle register, driver directory and compliance profiles',
  documents: 'Document Centre',
  renewals: 'Renewals, alerts and reminders',
  compliance_operations: 'ZINARA, insurance, tolls, VID and permits',
  workflows: 'Renewal workflows',
  finance: 'Finance and reconciliation',
  reports: 'Reports and exports',
  intelligence: 'Compliance intelligence',
  integrations: 'Integrations with authorised providers',
  api_access: 'API access',
};

export const ALL_MODULES = Object.keys(MODULE_LABEL) as ModuleKey[];

const STARTER: ModuleKey[] = ['compliance_register', 'documents', 'renewals', 'compliance_operations'];
const PROFESSIONAL: ModuleKey[] = [...STARTER, 'workflows', 'finance', 'reports', 'intelligence'];
const ENTERPRISE: ModuleKey[] = [...PROFESSIONAL, 'integrations'];

/** Default plan structure. Prices start unset; limits and modules can be changed in Platform Administration. */
export const DEFAULT_PLANS: Omit<PlanConfig, 'updatedAt' | 'updatedBy'>[] = [
  { code: 'starter', name: 'Starter', description: 'Core compliance records for small fleets.', priceMinor: null, currency: null, billingPeriod: 'monthly', maxVehicles: 25, maxUsers: 5, modules: STARTER, trialDays: 30, active: true },
  { code: 'professional', name: 'Professional', description: 'Workflows, finance, reports and intelligence for growing fleets.', priceMinor: null, currency: null, billingPeriod: 'monthly', maxVehicles: 100, maxUsers: 20, modules: PROFESSIONAL, trialDays: 30, active: true },
  { code: 'enterprise', name: 'Enterprise', description: 'Large fleets with integrations to authorised providers.', priceMinor: null, currency: null, billingPeriod: 'annual', maxVehicles: 500, maxUsers: 100, modules: ENTERPRISE, trialDays: 30, active: true },
  { code: 'corporate', name: 'Corporate', description: 'Groups with several entities, API access and no fleet limit.', priceMinor: null, currency: null, billingPeriod: 'annual', maxVehicles: null, maxUsers: null, modules: [...ENTERPRISE, 'api_access'], trialDays: 30, active: true },
];

export const PLAN_ORDER: PlanCode[] = ['starter', 'professional', 'enterprise', 'corporate'];

export function planRank(code: PlanCode): number {
  return PLAN_ORDER.indexOf(code);
}

export function planIncludes(plan: Pick<PlanConfig, 'modules'>, module: ModuleKey): boolean {
  return plan.modules.includes(module);
}

/** Whether the organisation may change records. Reading is always allowed. */
export function isWritable(sub: Subscription, now: Date): { writable: boolean; reason: string | null } {
  if (sub.status === 'suspended') return { writable: false, reason: 'The account is suspended. Records are read-only until CHENGETA reactivates it.' };
  if (sub.status === 'cancelled') return { writable: false, reason: 'The subscription has ended. Records are read-only.' };
  if (sub.status === 'trialing' && sub.trialEndsAt && new Date(sub.trialEndsAt) < now) {
    return { writable: false, reason: 'The trial has ended. Records are read-only until an administrator activates a subscription under Billing.' };
  }
  return { writable: true, reason: null };
}

/** Null when there is room; otherwise a message saying why not. */
export function capacityMessage(plan: Pick<PlanConfig, 'name' | 'maxVehicles' | 'maxUsers'>, usage: Usage, adding: Partial<Usage>): string | null {
  const v = adding.vehicles ?? 0;
  const u = adding.users ?? 0;
  if (v && plan.maxVehicles != null && usage.vehicles + v > plan.maxVehicles) {
    const room = Math.max(0, plan.maxVehicles - usage.vehicles);
    return `Your ${plan.name} plan covers up to ${plan.maxVehicles} vehicles and ${usage.vehicles} are registered, so ${room === 0 ? 'no more can be added' : `only ${room} more can be added`}. An administrator can upgrade under Subscription & Billing.`;
  }
  if (u && plan.maxUsers != null && usage.users + u > plan.maxUsers) {
    return `Your ${plan.name} plan covers up to ${plan.maxUsers} users and ${usage.users} are active or invited. An administrator can upgrade under Subscription & Billing.`;
  }
  return null;
}

/** Reasons a downgrade cannot happen yet. Empty when it can. */
export function downgradeBlockers(target: Pick<PlanConfig, 'name' | 'maxVehicles' | 'maxUsers'>, usage: Usage): string[] {
  const out: string[] = [];
  if (target.maxVehicles != null && usage.vehicles > target.maxVehicles) out.push(`${target.name} covers ${target.maxVehicles} vehicles; you have ${usage.vehicles}. Retire or remove ${usage.vehicles - target.maxVehicles} first.`);
  if (target.maxUsers != null && usage.users > target.maxUsers) out.push(`${target.name} covers ${target.maxUsers} users; you have ${usage.users}. Deactivate ${usage.users - target.maxUsers} first.`);
  return out;
}

/** Modules lost by moving from one plan to another. */
export function modulesLost(from: Pick<PlanConfig, 'modules'>, to: Pick<PlanConfig, 'modules'>): ModuleKey[] {
  return from.modules.filter((m) => !to.modules.includes(m));
}

export function addPeriod(startIso: string, period: BillingPeriod): string {
  const d = new Date(startIso);
  if (period === 'monthly') d.setUTCMonth(d.getUTCMonth() + 1);
  else d.setUTCFullYear(d.getUTCFullYear() + 1);
  return d.toISOString();
}

/** Formats minor units for display; never combines currencies. */
export function formatPrice(plan: Pick<PlanConfig, 'priceMinor' | 'currency' | 'billingPeriod'>): string {
  if (plan.priceMinor == null || !plan.currency) return 'Price to be confirmed';
  const amount = (plan.priceMinor / 100).toLocaleString('en-ZW', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${plan.currency} ${amount} per ${plan.billingPeriod === 'monthly' ? 'month' : 'year'}`;
}
