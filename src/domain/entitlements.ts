import type {
  BillingPeriod,
  CommercialSettings,
  CustomTerms,
  InvoiceLine,
  ModuleKey,
  PlanCode,
  PlanConfig,
  ServiceFee,
  Subscription,
  SubscriptionCharge,
  Usage,
} from '../types/commercial';

/**
 * Plans, entitlements and subscription pricing. Used by the web app, the
 * demonstration services and the API. Prices are configuration: the values
 * below are the initial proposals and are changed in Platform Administration.
 */

export const MODULE_LABEL: Record<ModuleKey, string> = {
  compliance_register: 'Vehicle register, driver directory and compliance profiles',
  documents: 'Document Centre',
  renewals: 'Renewals, alerts and reminders',
  compliance_operations: 'ZINARA, insurance, tolls, VID and permits',
  traffic_fines: 'Traffic fines and enforcement (monitoring and official-portal payment handoff)',
  workflows: 'Renewal workflows',
  finance: 'Finance analytics and reconciliation',
  reports: 'Reports and exports',
  intelligence: 'Compliance intelligence',
  integrations: 'Integrations with authorised providers',
  api_access: 'API access',
};

export const ALL_MODULES = Object.keys(MODULE_LABEL) as ModuleKey[];

const STARTER: ModuleKey[] = ['compliance_register', 'documents', 'renewals', 'compliance_operations'];
const PROFESSIONAL: ModuleKey[] = [...STARTER, 'traffic_fines', 'workflows', 'reports'];
const BUSINESS: ModuleKey[] = [...PROFESSIONAL, 'finance', 'intelligence', 'integrations'];
const ENTERPRISE: ModuleKey[] = [...BUSINESS, 'api_access'];

/** Initial proposed plans (USD). Every figure can be changed by CHENGETA without a code change. */
export const DEFAULT_PLANS: Omit<PlanConfig, 'updatedAt' | 'updatedBy'>[] = [
  {
    code: 'starter',
    name: 'Starter',
    description: 'Core compliance records, documents and renewals for small fleets.',
    currency: 'USD',
    monthlyPriceMinor: 4900,
    annualPriceMinor: null,
    includedVehicles: 10,
    includedUsers: 5,
    additionalVehicleMinor: 300,
    customAgreement: false,
    modules: STARTER,
    restrictions: ['No workflows, reports or analytics', 'No provider integrations'],
    trialDays: 30,
    active: true,
    version: 1,
  },
  {
    code: 'professional',
    name: 'Professional',
    description: 'Renewal workflows and reporting for growing fleets.',
    currency: 'USD',
    monthlyPriceMinor: 11900,
    annualPriceMinor: null,
    includedVehicles: 30,
    includedUsers: 15,
    additionalVehicleMinor: 250,
    customAgreement: false,
    modules: PROFESSIONAL,
    restrictions: ['No finance analytics or compliance intelligence', 'No provider integrations'],
    trialDays: 30,
    active: true,
    version: 1,
  },
  {
    code: 'business',
    name: 'Business',
    description: 'Finance, intelligence and provider integrations for established fleets.',
    currency: 'USD',
    monthlyPriceMinor: 24900,
    annualPriceMinor: null,
    includedVehicles: 100,
    includedUsers: 30,
    additionalVehicleMinor: 200,
    customAgreement: false,
    modules: BUSINESS,
    restrictions: ['No API access'],
    trialDays: 30,
    active: true,
    version: 1,
  },
  {
    code: 'enterprise',
    name: 'Enterprise',
    description: 'Custom fleet size, user allowance and commercial agreement, with API access.',
    currency: 'USD',
    monthlyPriceMinor: null,
    annualPriceMinor: null,
    includedVehicles: null,
    includedUsers: null,
    additionalVehicleMinor: null,
    customAgreement: true,
    modules: ENTERPRISE,
    restrictions: [],
    trialDays: 30,
    active: true,
    version: 1,
  },
];

export const DEFAULT_SERVICE_FEES: ServiceFee[] = [
  { code: 'onboarding', kind: 'onboarding', name: 'Onboarding and data set-up', amountMinor: null, currency: 'USD', unit: 'once', active: true },
  { code: 'training', kind: 'training', name: 'User training session', amountMinor: null, currency: 'USD', unit: 'per_session', active: true },
  { code: 'integration', kind: 'integration', name: 'Integration set-up', amountMinor: null, currency: 'USD', unit: 'once', active: true },
  { code: 'consulting', kind: 'service', name: 'Compliance consulting', amountMinor: null, currency: 'USD', unit: 'per_day', active: true },
];

export function defaultCommercialSettings(now: string, by = 'System'): CommercialSettings {
  return { annualDiscountPercent: 10, paymentTermsDays: 14, serviceFees: structuredClone(DEFAULT_SERVICE_FEES), version: 1, updatedAt: now, updatedBy: by };
}

export const PLAN_ORDER: PlanCode[] = ['starter', 'professional', 'business', 'enterprise'];

export function planRank(code: PlanCode): number {
  return PLAN_ORDER.indexOf(code);
}

export function planIncludes(plan: Pick<PlanConfig, 'modules'>, module: ModuleKey): boolean {
  return plan.modules.includes(module);
}

/** The limits and prices that apply to one organisation: the plan, overridden by any custom terms. */
export interface EffectiveTerms {
  monthlyPriceMinor: number | null;
  annualPriceMinor: number | null;
  includedVehicles: number | null;
  includedUsers: number | null;
  additionalVehicleMinor: number | null;
  discountPercent: number;
  customAgreement: boolean;
  agreementReference: string | null;
}

export function effectiveTerms(plan: PlanConfig, custom: CustomTerms | null): EffectiveTerms {
  if (!custom) {
    return {
      monthlyPriceMinor: plan.monthlyPriceMinor,
      annualPriceMinor: plan.annualPriceMinor,
      includedVehicles: plan.includedVehicles,
      includedUsers: plan.includedUsers,
      additionalVehicleMinor: plan.additionalVehicleMinor,
      discountPercent: 0,
      customAgreement: plan.customAgreement,
      agreementReference: null,
    };
  }
  return {
    monthlyPriceMinor: custom.monthlyPriceMinor ?? plan.monthlyPriceMinor,
    annualPriceMinor: custom.annualPriceMinor ?? plan.annualPriceMinor,
    includedVehicles: custom.includedVehicles ?? plan.includedVehicles,
    includedUsers: custom.includedUsers ?? plan.includedUsers,
    additionalVehicleMinor: custom.additionalVehicleMinor ?? plan.additionalVehicleMinor,
    discountPercent: custom.discountPercent,
    customAgreement: plan.customAgreement,
    agreementReference: custom.agreementReference,
  };
}

/** Annual price: the configured annual price, or 12 months less the annual discount. Null if unpriced. */
export function annualPrice(terms: Pick<EffectiveTerms, 'monthlyPriceMinor' | 'annualPriceMinor'>, annualDiscountPercent: number): number | null {
  if (terms.annualPriceMinor != null) return terms.annualPriceMinor;
  if (terms.monthlyPriceMinor == null) return null;
  return Math.round(terms.monthlyPriceMinor * 12 * (1 - annualDiscountPercent / 100));
}

const money = (minor: number) => (minor / 100).toFixed(2);

/**
 * Charges for one billing period at the given usage. Extra vehicles are charged
 * monthly (×12 for annual periods); the annual discount applies to the plan
 * price only. A customer discount from custom terms applies to the subtotal.
 */
export function subscriptionCharge(plan: PlanConfig, custom: CustomTerms | null, period: BillingPeriod, usage: Usage, settings: Pick<CommercialSettings, 'annualDiscountPercent'>): SubscriptionCharge {
  const t = effectiveTerms(plan, custom);
  const base = period === 'monthly' ? t.monthlyPriceMinor : annualPrice(t, settings.annualDiscountPercent);
  if (base == null) return { period, currency: plan.currency, lines: [], totalMinor: 0, priced: false };
  const lines: InvoiceLine[] = [];
  const months = period === 'monthly' ? 1 : 12;
  const discountNote = period === 'annual' && t.annualPriceMinor == null && settings.annualDiscountPercent > 0 ? ` (annual, ${settings.annualDiscountPercent}% discount)` : period === 'annual' ? ' (annual)' : ' (monthly)';
  lines.push({ description: `${plan.name} plan${discountNote}${t.agreementReference ? ` — agreement ${t.agreementReference}` : ''}`, quantity: 1, unitMinor: base, amountMinor: base });
  const extra = t.includedVehicles == null ? 0 : Math.max(0, usage.vehicles - t.includedVehicles);
  if (extra > 0 && t.additionalVehicleMinor != null) {
    const unit = t.additionalVehicleMinor * months;
    lines.push({ description: `Additional vehicles above ${t.includedVehicles} (${extra} × US$${money(t.additionalVehicleMinor)} per month${months > 1 ? ' × 12' : ''})`, quantity: extra, unitMinor: unit, amountMinor: unit * extra });
  }
  const subtotal = lines.reduce((s, l) => s + l.amountMinor, 0);
  if (t.discountPercent > 0) {
    const d = -Math.round((subtotal * t.discountPercent) / 100);
    lines.push({ description: `Agreed discount (${t.discountPercent}%)`, quantity: 1, unitMinor: d, amountMinor: d });
  }
  return { period, currency: plan.currency, lines, totalMinor: lines.reduce((s, l) => s + l.amountMinor, 0), priced: true };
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

/**
 * Null when the addition is allowed; otherwise why not. Vehicles above the
 * included number are allowed (and charged) when the plan has an
 * additional-vehicle rate. Users are a hard limit.
 */
export function capacityMessage(name: string, terms: Pick<EffectiveTerms, 'includedVehicles' | 'includedUsers' | 'additionalVehicleMinor'>, usage: Usage, adding: Partial<Usage>): string | null {
  const v = adding.vehicles ?? 0;
  const u = adding.users ?? 0;
  if (v && terms.includedVehicles != null && terms.additionalVehicleMinor == null && usage.vehicles + v > terms.includedVehicles) {
    const room = Math.max(0, terms.includedVehicles - usage.vehicles);
    return `Your ${name} plan covers up to ${terms.includedVehicles} vehicles and ${usage.vehicles} are registered, so ${room === 0 ? 'no more can be added' : `only ${room} more can be added`}. An administrator can upgrade under Subscription & Billing.`;
  }
  if (u && terms.includedUsers != null && usage.users + u > terms.includedUsers) {
    return `Your ${name} plan covers up to ${terms.includedUsers} users and ${usage.users} are active or invited. An administrator can upgrade under Subscription & Billing.`;
  }
  return null;
}

/** Vehicles above the included number, which are charged at the additional-vehicle rate. */
export function additionalVehicles(terms: Pick<EffectiveTerms, 'includedVehicles'>, usage: Usage): number {
  return terms.includedVehicles == null ? 0 : Math.max(0, usage.vehicles - terms.includedVehicles);
}

/** Reasons a downgrade cannot happen yet. Empty when it can. */
export function downgradeBlockers(target: Pick<PlanConfig, 'name' | 'includedVehicles' | 'includedUsers' | 'additionalVehicleMinor' | 'customAgreement'>, usage: Usage): string[] {
  const out: string[] = [];
  if (target.customAgreement) out.push(`${target.name} is arranged under a custom agreement. Contact CHENGETA to discuss terms.`);
  if (target.includedVehicles != null && target.additionalVehicleMinor == null && usage.vehicles > target.includedVehicles)
    out.push(`${target.name} covers ${target.includedVehicles} vehicles; you have ${usage.vehicles}. Retire or remove ${usage.vehicles - target.includedVehicles} first.`);
  if (target.includedUsers != null && usage.users > target.includedUsers) out.push(`${target.name} covers ${target.includedUsers} users; you have ${usage.users}. Deactivate ${usage.users - target.includedUsers} first.`);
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

export function formatMinorAmount(minor: number, currency: string): string {
  const n = (Math.abs(minor) / 100).toLocaleString('en-ZW', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const sign = minor < 0 ? '−' : '';
  return currency === 'USD' ? `${sign}US$${n}` : `${sign}${currency} ${n}`;
}

/** Plan price for display. Never combines currencies. */
export function formatPlanPrice(plan: PlanConfig, period: BillingPeriod, annualDiscountPercent: number): string {
  if (plan.customAgreement) return 'Custom agreement';
  const amount = period === 'monthly' ? plan.monthlyPriceMinor : annualPrice(plan, annualDiscountPercent);
  if (amount == null) return 'Price to be confirmed';
  return `${formatMinorAmount(amount, plan.currency)} per ${period === 'monthly' ? 'month' : 'year'}`;
}
