import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Check, ChevronDown, Lock, Minus } from 'lucide-react';
import { ButtonLink } from '@/components/ui/ButtonLink';
import { ROUTES } from '@/constants/routes';
import type { ModuleId } from '@/domain/modules';
import type { FeatureId } from '@/domain/access';
import { publicService } from '@/services/trialService';
import type { PublicPlan } from '@/types/commercial';
import { cn } from '@/utils/cn';
import { CAPABILITIES, CORE_CAPABILITIES, INDUSTRY_LIST, NOT_LIVE, SECURITY_POINTS, STEPS, type MarketingFaq } from './content';

export function CapabilityGrid({ limit }: { limit?: number }) {
  const items = limit ? CAPABILITIES.slice(0, limit) : CAPABILITIES;
  return (
    <ul className="mt-12 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((c) => (
        <li key={c.title}>
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-light text-brand">
            <c.icon className="h-5 w-5" aria-hidden />
          </span>
          <h3 className="mt-4 text-base font-medium text-ink">{c.title}</h3>
          <p className="mt-1.5 text-sm leading-relaxed text-ink-subtle">{c.body}</p>
        </li>
      ))}
    </ul>
  );
}

/** Integrations and services that are not live, listed so nobody mistakes them for working connections. */
export function NotLiveList() {
  return (
    <div className="mt-12 rounded-card bg-workspace p-6 md:p-8">
      <h3 className="text-base font-medium text-ink">Not live yet, and labelled as such</h3>
      <p className="mt-1 text-sm text-ink-subtle">These depend on agreements, authorised access or configuration. The application never shows them as connected until they are.</p>
      <ul className="mt-5 grid gap-5 md:grid-cols-2">
        {NOT_LIVE.map((n) => (
          <li key={n.title} className="flex gap-3">
            <Minus className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted" aria-hidden />
            <div>
              <p className="text-sm font-medium text-ink">{n.title}</p>
              <p className="mt-0.5 text-sm leading-relaxed text-ink-subtle">{n.body}</p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function HowItWorks() {
  return (
    <ol className="mt-12 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
      {STEPS.map((s, i) => (
        <li key={s.title} className="relative">
          <span className="text-sm font-medium text-brand">Step {i + 1}</span>
          <h3 className="mt-2 text-lg font-medium text-ink">{s.title}</h3>
          <p className="mt-2 text-sm leading-relaxed text-ink-subtle">{s.body}</p>
        </li>
      ))}
    </ol>
  );
}

export function IndustryGrid() {
  return (
    <ul className="mt-12 grid gap-px overflow-hidden rounded-card bg-line sm:grid-cols-2 lg:grid-cols-4">
      {INDUSTRY_LIST.map((i) => (
        <li key={i.title} className="bg-white p-6">
          <h3 className="text-base font-medium text-ink">{i.title}</h3>
          <p className="mt-2 text-sm leading-relaxed text-ink-subtle">{i.body}</p>
        </li>
      ))}
      <li className="flex flex-col justify-between bg-brand-light p-6">
        <p className="text-sm leading-relaxed text-ink">Running a different kind of fleet? The requirements are configurable per vehicle type.</p>
        <Link to={ROUTES.contact} className="mt-4 text-sm font-medium text-brand underline-offset-2 hover:underline">
          Tell us about it
        </Link>
      </li>
    </ul>
  );
}

/** Product visual: a real screenshot of the application running on demonstration data, labelled as such. */
export function DashboardVisual() {
  return (
    <figure className="relative min-w-0">
      <div className="overflow-hidden rounded-xl bg-white shadow-overlay ring-1 ring-brand-deep/10">
        <div className="flex items-center gap-1.5 border-b border-line bg-workspace px-4 py-2.5" aria-hidden>
          <span className="h-2.5 w-2.5 rounded-full bg-line-strong" />
          <span className="h-2.5 w-2.5 rounded-full bg-line-strong" />
          <span className="h-2.5 w-2.5 rounded-full bg-line-strong" />
        </div>
        <picture>
          <source srcSet="/marketing/dashboard-demo.webp" type="image/webp" />
          <img src="/marketing/dashboard-demo.png" width={1440} height={900} alt="The CHENGETA Compliance executive dashboard: compliance position, renewals due and vehicles needing attention, shown with demonstration data." className="block h-auto w-full" fetchPriority="high" decoding="async" />
        </picture>
      </div>
      <figcaption className="mt-3 text-xs text-ink-subtle">Application screenshot with demonstration data. No customer data is shown.</figcaption>
    </figure>
  );
}

export type BillingView = 'monthly' | 'annual';
export type CurrencyView = 'USD' | 'ZWG';

/** Whole-dollar plan prices read as $59; fees and per-vehicle rates always show cents ($3.00). */
const fmt = (currency: string, minor: number, cents = minor % 100 !== 0 || minor < 1000) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: 2 }).format(minor / 100);

/** Prices for one plan in the chosen view. USD is the reference currency; ZWG only when an approved ZWG price exists. */
export function planPrice(p: PublicPlan, period: BillingView, currency: CurrencyView) {
  if (p.customAgreement) return { amount: 'Custom quotation', note: 'Agreed with CHENGETA for your organisation', extra: null, onboarding: null, saving: null };
  const z = currency === 'ZWG' ? p.zwg : null;
  if (currency === 'ZWG' && !z) return { amount: 'ZWG pricing not available', note: 'Shown in USD, the reference currency, until approved ZWG pricing is published', extra: null, onboarding: null, saving: null };
  const cur = z ? 'ZWG' : (p.currency ?? 'USD');
  const monthly = z ? z.monthlyPriceMinor : p.monthlyPriceMinor;
  const annual = z ? z.annualPriceMinor : p.annualPriceMinor;
  const extraMinor = z ? z.additionalVehicleMinor : (p.additionalVehicleMinor ?? null);
  const onboardingMinor = z ? z.onboardingFeeMinor : (p.onboardingFeeMinor ?? null);
  if (!p.pricesPublished || monthly == null) return { amount: 'Pricing to be confirmed', note: 'Contact us for a quotation', extra: null, onboarding: null, saving: null };
  const amount = period === 'monthly' ? fmt(cur, monthly) : annual != null ? fmt(cur, annual) : fmt(cur, monthly * 12);
  const saving = period === 'annual' && annual != null ? fmt(cur, monthly * 12 - annual) : null;
  return {
    amount,
    note: period === 'monthly' ? 'per month, billed monthly' : `per year, billed annually${annual != null ? ` (${fmt(cur, Math.round(annual / 12))} a month)` : ''}`,
    extra: extraMinor != null ? `${fmt(cur, extraMinor)} per additional vehicle per month` : null,
    onboarding: onboardingMinor != null ? `${fmt(cur, onboardingMinor)} one-off onboarding fee` : null,
    saving,
  };
}

const limitText = (n: number | null, what: string) => (n == null ? `Custom ${what} allowance` : `Up to ${n} ${what}`);

export function usePublicPlans() {
  return useQuery({ queryKey: ['public-plans'], queryFn: () => publicService.plans(), staleTime: 300_000 });
}

/** True when an approved ZWG price exists for at least one plan. */
export const zwgAvailable = (plans: PublicPlan[] | undefined) => !!plans?.some((p) => p.zwg);

/** A two-option segmented control (radio group). */
export function Segmented<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; disabled?: boolean; hint?: string }[] }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-lg bg-white p-1 shadow-card">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          aria-disabled={o.disabled || undefined}
          title={o.hint}
          onClick={() => !o.disabled && onChange(o.value)}
          className={cn(
            'rounded-md px-3.5 py-1.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-secondary',
            value === o.value ? 'bg-brand text-white' : 'text-ink-subtle hover:text-ink',
            o.disabled && 'cursor-not-allowed opacity-50 hover:text-ink-secondary',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

const enterpriseQuote = `${ROUTES.contact}?type=enterprise_sales&plan=enterprise`;

/** Plans from the live catalogue (GET /public/plans): one pricing source for the website and billing. */
export function PlanCards({ period = 'monthly', currency = 'USD', compact = false, plans: given }: { period?: BillingView; currency?: CurrencyView; compact?: boolean; plans?: PublicPlan[] }) {
  const query = usePublicPlans();
  const list = given ?? query.data;
  if (!given && query.isPending) return <p className="mt-12 text-sm text-ink-subtle" role="status">Loading plans…</p>;
  if (!list || !list.length)
    return (
      <p className="mt-12 text-sm text-ink-subtle">
        Plans could not be loaded just now. <Link to={ROUTES.contact} className="text-brand underline">Contact us</Link> for details, or <Link to={ROUTES.register} className="text-brand underline">start a free trial</Link>.
      </p>
    );
  return (
    <ul className="mt-12 grid gap-5 md:grid-cols-2 xl:grid-cols-4" data-testid="plan-cards">
      {list.map((p) => {
        const price = planPrice(p, period, currency);
        const featured = p.code === 'professional';
        const highlights = p.highlights ?? [];
        return (
          <li key={p.code} className={cn('flex flex-col rounded-card bg-white p-6 shadow-card', featured && 'ring-2 ring-brand')} data-plan={p.code}>
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-lg font-medium text-ink">{p.name}</h3>
              {featured && <span className="rounded-full bg-[#D1FF42] px-2.5 py-0.5 text-2xs font-medium text-brand-deeper">Recommended</span>}
            </div>
            <p className="mt-2 min-h-[3rem] text-sm leading-relaxed text-ink-subtle">{p.description}</p>
            <p className={cn('mt-5 font-semibold tracking-tight text-ink', price.amount.length > 12 ? 'text-lg' : 'text-3xl')} data-testid={`price-${p.code}`}>
              {price.amount}
            </p>
            <p className="text-xs text-ink-subtle">{price.note}</p>
            {price.saving && <p className="mt-1 text-xs font-medium text-success-text">Save {price.saving} a year (10% annual discount)</p>}
            <ul className="mt-5 space-y-2 text-sm text-ink">
              {/* Enterprise allowances are custom and already listed in its highlights. */}
              {!(p.customAgreement && !compact && highlights.length) && (
                <>
                  <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-secondary" aria-hidden />{limitText(p.includedVehicles, 'vehicles')}</li>
                  <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-secondary" aria-hidden />{limitText(p.includedUsers, 'users')}</li>
                </>
              )}
              {!compact &&
                highlights.map((h) => (
                  <li key={h.text} className="flex gap-2">
                    <Check className={cn('mt-0.5 h-4 w-4 shrink-0', h.availability === 'available' ? 'text-brand-secondary' : 'text-line-strong')} aria-hidden />
                    <span>
                      {h.text}
                      {h.availability === 'in_development' && <span className="ml-1.5 whitespace-nowrap rounded bg-workspace px-1.5 py-0.5 text-2xs text-ink-subtle">In development</span>}
                    </span>
                  </li>
                ))}
            </ul>
            {(price.extra || price.onboarding) && (
              <div className="mt-5 space-y-1 border-t border-line pt-4 text-xs text-ink-subtle">
                {price.extra && <p>{price.extra}</p>}
                {price.onboarding && <p>{price.onboarding}</p>}
              </div>
            )}
            <div className="mt-auto pt-6">
              {p.customAgreement ? (
                <ButtonLink to={enterpriseQuote} variant="secondary" className="w-full">
                  Request Enterprise Quote
                </ButtonLink>
              ) : p.selfServiceTrial ? (
                <ButtonLink to={`${ROUTES.register}?plan=${p.code}`} variant={featured ? 'primary' : 'secondary'} className="w-full">
                  Start 14-day free trial
                </ButtonLink>
              ) : (
                <ButtonLink to={ROUTES.contact} variant="secondary" className="w-full">
                  Contact us
                </ButtonLink>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

type Cell = boolean | string;
interface ComparisonRow {
  label: string;
  cell: (p: PublicPlan) => Cell;
  note?: string;
}

const has = (p: PublicPlan, m: ModuleId) => p.modules.includes(m);
const feat = (p: PublicPlan, f: FeatureId) => !!p.features?.includes(f);

/** Rows read from each plan's modules and features in the live catalogue; nothing here is a second price list. */
const COMPARISON: { title: string; rows: ComparisonRow[] }[] = [
  {
    title: 'Allowances',
    rows: [
      { label: 'Included vehicles', cell: (p) => (p.includedVehicles == null ? 'Custom' : String(p.includedVehicles)) },
      { label: 'Included users', cell: (p) => (p.includedUsers == null ? 'Custom' : String(p.includedUsers)) },
      { label: 'Additional vehicle, per month', cell: (p) => (p.customAgreement ? 'Quoted' : p.additionalVehicleMinor != null && p.currency ? fmt(p.currency, p.additionalVehicleMinor) : 'To be confirmed') },
      { label: 'One-off onboarding fee', cell: (p) => (p.customAgreement ? 'Dedicated onboarding' : p.onboardingFeeMinor != null && p.currency ? fmt(p.currency, p.onboardingFeeMinor) : 'To be confirmed') },
    ],
  },
  {
    title: 'Fleet, drivers and compliance',
    rows: [
      { label: 'Fleet and digital vehicle management', cell: (p) => has(p, 'vehicles') },
      { label: 'Driver management', cell: (p) => (has(p, 'drivers') ? (feat(p, 'fine_driver_attribution') ? 'Full' : 'Basic') : false) },
      { label: 'Insurance, licensing and tolling records', cell: (p) => has(p, 'insurance') && has(p, 'zinara') },
      { label: 'Inspections and permits', cell: (p) => has(p, 'inspections') },
      { label: 'Renewals, alerts and reminders', cell: (p) => has(p, 'renewals') },
      { label: 'Claims management', cell: (p) => (has(p, 'insurance') ? (has(p, 'workflows') ? 'Advanced (in development)' : 'Basic') : false) },
      { label: 'Renewal workflows', cell: (p) => has(p, 'workflows') },
    ],
  },
  {
    title: 'Traffic fines and PayMyFines',
    rows: [
      { label: 'Traffic fines register', cell: (p) => has(p, 'traffic_fines') },
      { label: 'PayMyFines management workflows', cell: (p) => feat(p, 'fine_portal_handoff') },
      { label: 'Historical driver-fine attribution', cell: (p) => feat(p, 'fine_driver_attribution') },
      { label: 'Fine verification, disputes and receipts', cell: (p) => feat(p, 'fine_verification_disputes') },
      { label: 'Bulk fine processing', cell: (p) => feat(p, 'fine_bulk_processing') },
    ],
  },
  {
    title: 'Finance, intelligence and integration',
    rows: [
      { label: 'Finance and payments centre', cell: (p) => has(p, 'finance') },
      { label: 'Reconciliation', cell: (p) => has(p, 'reconciliation') },
      { label: 'Compliance intelligence and executive views', cell: (p) => has(p, 'intelligence') },
      { label: 'API and integrations', cell: (p) => (has(p, 'enterprise_api') ? 'In development' : false), note: 'Planned; not available yet.' },
    ],
  },
];

export function PlanComparison({ plans }: { plans: PublicPlan[] }) {
  return (
    <div className="mt-16">
      <h2 className="text-2xl font-semibold tracking-tight text-ink">Compare plans</h2>
      <p className="mt-1 text-sm text-ink-subtle">Read from the live plan catalogue. Organisation settings, users and roles, subscription and billing, notifications and support are included in every plan.</p>
      <div role="region" aria-label="Plan comparison table" tabIndex={0} className="mt-6 overflow-x-auto rounded-card bg-white shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-secondary">
        <table className="w-full min-w-[44rem] text-left text-sm">
          <caption className="sr-only">Features included in each plan</caption>
          <thead>
            <tr className="border-b border-line">
              <th scope="col" className="px-4 py-3 font-medium text-ink">Feature</th>
              {plans.map((p) => (
                <th key={p.code} scope="col" className={cn('px-4 py-3 text-center font-medium text-ink', p.code === 'professional' && 'bg-brand-light/60')}>{p.name}</th>
              ))}
            </tr>
          </thead>
          {COMPARISON.map((g) => (
            <tbody key={g.title}>
              <tr>
                <th colSpan={plans.length + 1} scope="colgroup" className="bg-workspace px-4 py-2 text-xs font-medium uppercase tracking-wide text-ink-subtle">{g.title}</th>
              </tr>
              {g.rows.map((r) => (
                <tr key={r.label} className="border-b border-line/60 last:border-0">
                  <th scope="row" className="px-4 py-2.5 font-normal text-ink">
                    {r.label}
                    {r.note && <span className="ml-2 text-xs text-ink-subtle">{r.note}</span>}
                  </th>
                  {plans.map((p) => {
                    const v = r.cell(p);
                    return (
                      <td key={p.code} className={cn('px-4 py-2.5 text-center', p.code === 'professional' && 'bg-brand-light/30')}>
                        {v === true ? <Check className="mx-auto h-4 w-4 text-brand-secondary" aria-label="Included" /> : v === false ? <Minus className="mx-auto h-4 w-4 text-line-strong" aria-label="Not included" /> : <span className="text-xs text-ink">{v}</span>}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </div>
  );
}

export function CoreCapabilities() {
  return (
    <ul className="mt-12 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
      {CORE_CAPABILITIES.map((c) => (
        <li key={c.title} className="rounded-card bg-white p-6 shadow-card">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-light text-brand">
            <c.icon className="h-5 w-5" aria-hidden />
          </span>
          <h3 className="mt-4 text-base font-medium text-ink">{c.title}</h3>
          <ul className="mt-3 space-y-1.5 text-sm text-ink-subtle">
            {c.points.map((pt) => (
              <li key={pt} className="flex gap-2">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-secondary" aria-hidden />
                {pt}
              </li>
            ))}
          </ul>
          {c.to && (
            <Link to={c.to} className="mt-4 inline-block text-sm font-medium text-brand underline-offset-2 hover:underline">
              About the PayMyFines Management Centre
            </Link>
          )}
        </li>
      ))}
    </ul>
  );
}

export function SecurityList() {
  return (
    <ul className="mt-12 grid gap-x-8 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
      {SECURITY_POINTS.map((s) => (
        <li key={s.title} className="flex gap-3">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden />
          <div>
            <h3 className="text-base font-medium text-ink">{s.title}</h3>
            <p className="mt-1 text-sm leading-relaxed text-ink-subtle">{s.body}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function FaqList({ items }: { items: MarketingFaq[] }) {
  return (
    <div className="mt-10 divide-y divide-line border-y border-line">
      {items.map((f) => (
        <details key={f.q} className="group">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5 text-left text-base font-medium text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-secondary [&::-webkit-details-marker]:hidden">
            {f.q}
            <ChevronDown className="h-4 w-4 shrink-0 text-ink-subtle transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <div className="space-y-3 pb-6 pr-8 text-sm leading-relaxed text-ink-subtle">
            {f.a.map((p) => (
              <p key={p}>{p}</p>
            ))}
          </div>
        </details>
      ))}
    </div>
  );
}

export function PageHero({ eyebrow, title, body, children }: { eyebrow: string; title: string; body: string; children?: ReactNode }) {
  return (
    <section className="bg-workspace">
      <div className="mx-auto max-w-6xl px-5 py-16 md:py-20">
        <p className="text-xs font-medium uppercase tracking-[0.16em] text-brand">{eyebrow}</p>
        <h1 className="mt-3 max-w-3xl text-4xl font-semibold tracking-tight text-ink md:text-5xl md:leading-[1.1]">{title}</h1>
        <p className="mt-5 max-w-2xl text-lg leading-relaxed text-ink-subtle">{body}</p>
        {children}
      </div>
    </section>
  );
}
