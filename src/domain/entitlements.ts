import type {
  PublicPlan,
  BillingPeriod,
  CommercialSettings,
  CustomTerms,
  InvoiceLine,
  ModuleKey,
  PlanCode,
  PlanConfig,
  PlanHighlight,
  PriceLock,
  ServiceFee,
  Subscription,
  SubscriptionCharge,
  Usage,
} from '../types/commercial';
import { DEFAULT_PLAN_MODULES, MODULES, MODULE_IDS, normaliseModules } from './modules';
import { DEFAULT_TRIAL_DAYS } from './trial';
import { TIERED_FEATURES, type FeatureId } from './access';

/**
 * Plans, entitlements and subscription pricing. Used by the web app, the
 * demonstration services and the API. Prices are configuration: the values
 * below are the initial proposals and are changed in Platform Administration.
 */

/** Display labels for every module, from the module catalogue. */
export const MODULE_LABEL: Record<ModuleKey, string> = Object.fromEntries(MODULE_IDS.map((m) => [m, MODULES[m].label])) as Record<ModuleKey, string>;

/** Every module id. Plans list the modules they include; always-available modules are part of every plan. */
export const ALL_MODULES: readonly ModuleKey[] = MODULE_IDS;

const { starter: STARTER, professional: PROFESSIONAL, business: BUSINESS, enterprise: ENTERPRISE } = DEFAULT_PLAN_MODULES;

const PROFESSIONAL_FEATURES: FeatureId[] = ['fine_portal_handoff', 'fine_driver_attribution', 'fine_bulk_processing', 'fine_verification_disputes'];

const ok = (text: string): PlanHighlight => ({ text, availability: 'available' });
const soon = (text: string): PlanHighlight => ({ text, availability: 'in_development' });

/**
 * The approved plans (USD reference prices, December 2026). Seed values for new
 * environments; existing environments receive them through the audited data
 * migration 20261221090000_approved_pricing, and staff change them in the
 * Control Centre. Annual prices are not stored: they are 12 × monthly less the
 * annual discount (CommercialSettings, 10%), applied once.
 */
export const DEFAULT_PLANS: Omit<PlanConfig, 'updatedAt' | 'updatedBy'>[] = [
  {
    code: 'starter',
    name: 'Essential',
    description: 'Core fleet compliance records, renewals and a basic fines register for small fleets.',
    currency: 'USD',
    monthlyPriceMinor: 5900,
    annualPriceMinor: null,
    includedVehicles: 10,
    includedUsers: 5,
    additionalVehicleMinor: 350,
    onboardingFeeMinor: 9900,
    customAgreement: false,
    modules: [...STARTER],
    features: [],
    highlights: [
      ok('Fleet and digital vehicle management'),
      ok('Basic driver management'),
      ok('Compliance management'),
      ok('Basic traffic fines register'),
      ok('Basic claims management'),
      ok('Tasks and reminders'),
      soon('Standard reporting'),
    ],
    restrictions: ['No PayMyFines workflow, driver-fine attribution or bulk fine processing', 'No renewal workflows or financial reporting'],
    trialDays: DEFAULT_TRIAL_DAYS,
    active: true,
    version: 1,
  },
  {
    code: 'professional',
    name: 'Professional',
    description: 'Full driver and traffic fines management with PayMyFines workflows for growing fleets.',
    currency: 'USD',
    monthlyPriceMinor: 14900,
    annualPriceMinor: null,
    includedVehicles: 30,
    includedUsers: 15,
    additionalVehicleMinor: 300,
    onboardingFeeMinor: 24900,
    customAgreement: false,
    modules: [...PROFESSIONAL],
    features: [...PROFESSIONAL_FEATURES],
    highlights: [
      ok('Everything in Essential'),
      ok('Full driver management'),
      ok('Advanced traffic fines management'),
      ok('PayMyFines management workflows'),
      ok('Historical driver-fine attribution'),
      ok('Fine verification and disputes'),
      ok('Bulk fine processing'),
      ok('Receipt verification'),
      soon('Advanced claims management'),
      soon('Compliance exposure reporting'),
      soon('Financial reporting'),
      ok('Department and branch reporting'),
    ],
    restrictions: ['No risk intelligence, executive command centre or reconciliation'],
    trialDays: DEFAULT_TRIAL_DAYS,
    active: true,
    version: 1,
  },
  {
    code: 'business',
    name: 'Business',
    description: 'Risk intelligence, executive oversight and integrations for established fleets.',
    currency: 'USD',
    monthlyPriceMinor: 34900,
    annualPriceMinor: null,
    includedVehicles: 100,
    includedUsers: 30,
    additionalVehicleMinor: 250,
    onboardingFeeMinor: 49900,
    customAgreement: false,
    modules: [...BUSINESS],
    features: [...PROFESSIONAL_FEATURES],
    highlights: [
      ok('Everything in Professional'),
      soon('Advanced driver risk and repeat-offence intelligence'),
      soon('Driver and vehicle risk trends'),
      soon('Executive Compliance Command Centre'),
      soon('Advanced financial intelligence'),
      ok('Multi-department management'),
      soon('Advanced bulk operations'),
      soon('Reconciliation'),
      soon('Advanced audit capabilities'),
      soon('API and integration capabilities'),
      ok('Priority support'),
    ],
    restrictions: [],
    trialDays: DEFAULT_TRIAL_DAYS,
    active: true,
    version: 1,
  },
  {
    code: 'enterprise',
    name: 'Enterprise',
    description: 'Designed for large organisations and complex fleet operations, under a custom quotation.',
    currency: 'USD',
    monthlyPriceMinor: null,
    annualPriceMinor: null,
    includedVehicles: null,
    includedUsers: null,
    additionalVehicleMinor: null,
    onboardingFeeMinor: null,
    customAgreement: true,
    modules: [...ENTERPRISE],
    features: [...PROFESSIONAL_FEATURES],
    highlights: [
      ok('Custom vehicle allowances'),
      ok('Custom user allowances'),
      ok('Multi-entity organisation management'),
      ok('Advanced permissions'),
      soon('Custom integrations'),
      soon('Custom workflows'),
      ok('Dedicated onboarding'),
      soon('Custom reporting'),
      ok('Enterprise support arrangements'),
    ],
    restrictions: [],
    trialDays: DEFAULT_TRIAL_DAYS,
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
  return normaliseModules(plan.modules).includes(module);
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

/**
 * The limits and prices for one organisation. Precedence: custom terms, then
 * the subscription's price lock (the price it agreed to), then the catalogue.
 */
export function effectiveTerms(catalogue: PlanConfig, custom: CustomTerms | null, lock: PriceLock | null = null): EffectiveTerms {
  const plan: PlanConfig = lock ? { ...catalogue, monthlyPriceMinor: lock.monthlyPriceMinor, annualPriceMinor: lock.annualPriceMinor, additionalVehicleMinor: lock.additionalVehicleMinor } : catalogue;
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

/** The lock recorded when a subscription becomes paid: the catalogue price it agreed to. */
export function priceLockFor(plan: Pick<PlanConfig, 'monthlyPriceMinor' | 'annualPriceMinor' | 'additionalVehicleMinor' | 'version'>, reason: string, at = new Date()): PriceLock {
  return { monthlyPriceMinor: plan.monthlyPriceMinor, annualPriceMinor: plan.annualPriceMinor, additionalVehicleMinor: plan.additionalVehicleMinor, pricingVersion: plan.version, lockedAt: at.toISOString(), reason };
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
export function subscriptionCharge(plan: PlanConfig, custom: CustomTerms | null, period: BillingPeriod, usage: Usage, settings: Pick<CommercialSettings, 'annualDiscountPercent'>, lock: PriceLock | null = null): SubscriptionCharge {
  const t = effectiveTerms(plan, custom, lock);
  const base = period === 'monthly' ? t.monthlyPriceMinor : annualPrice(t, settings.annualDiscountPercent);
  if (base == null) return { period, currency: plan.currency, lines: [], totalMinor: 0, priced: false };
  const lines: InvoiceLine[] = [];
  const months = period === 'monthly' ? 1 : 12;
  const discountNote = period === 'annual' && t.annualPriceMinor == null && settings.annualDiscountPercent > 0 ? ` (annual, ${settings.annualDiscountPercent}% discount)` : period === 'annual' ? ' (annual)' : ' (monthly)';
  lines.push({ description: `${plan.name} plan${discountNote}${t.agreementReference ? ` — agreement ${t.agreementReference}` : lock ? ` — agreed price (pricing version ${lock.pricingVersion})` : ''}`, quantity: 1, unitMinor: base, amountMinor: base });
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


/** The standard catalogue, in display order. Plans made for one customer are never public. */
export const PUBLIC_PLAN_CODES = ['starter', 'professional', 'business', 'enterprise'] as const;

/**
 * The website's view of a plan, built from the same plan record billing uses.
 * Prices appear only when the deployment has published them; the annual price
 * is derived once from the annual discount; Enterprise is always a quotation.
 * No approved ZWG pricing exists yet, so none is published.
 */
export function toPublicPlan(p: Omit<PlanConfig, 'updatedAt' | 'updatedBy'>, settings: Pick<CommercialSettings, 'annualDiscountPercent'>, published: boolean): PublicPlan {
  const priced = published && !p.customAgreement;
  return {
    code: p.code,
    name: p.name,
    description: p.description,
    currency: published ? p.currency : null,
    monthlyPriceMinor: priced ? p.monthlyPriceMinor : null,
    annualPriceMinor: priced ? annualPrice(p, settings.annualDiscountPercent) : null,
    annualDiscountPercent: settings.annualDiscountPercent,
    additionalVehicleMinor: priced ? p.additionalVehicleMinor : null,
    onboardingFeeMinor: priced ? p.onboardingFeeMinor : null,
    pricesPublished: published,
    includedVehicles: p.includedVehicles,
    includedUsers: p.includedUsers,
    modules: [...p.modules],
    features: p.customAgreement ? [...TIERED_FEATURES] : [...p.features],
    highlights: p.highlights,
    customAgreement: p.customAgreement,
    trialDays: p.customAgreement ? 0 : p.trialDays,
    selfServiceTrial: !p.customAgreement && p.trialDays > 0,
    zwg: null,
  };
}

export function publicCatalogue(plans: Omit<PlanConfig, 'updatedAt' | 'updatedBy'>[], settings: Pick<CommercialSettings, 'annualDiscountPercent'>, published: boolean): PublicPlan[] {
  const rank = (c: string) => (PUBLIC_PLAN_CODES as readonly string[]).indexOf(c);
  return plans
    .filter((p) => p.active && rank(p.code) >= 0)
    .sort((a, b) => rank(a.code) - rank(b.code))
    .map((p) => toPublicPlan(p, settings, published));
}
