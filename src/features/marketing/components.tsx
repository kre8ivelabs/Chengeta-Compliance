import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Check, ChevronDown, Minus } from 'lucide-react';
import { ButtonLink } from '@/components/ui/ButtonLink';
import { ROUTES } from '@/constants/routes';
import { MODULES, type ModuleId } from '@/domain/modules';
import { publicService } from '@/services/trialService';
import type { PublicPlan } from '@/types/commercial';
import { cn } from '@/utils/cn';
import { CAPABILITIES, INDUSTRY_LIST, NOT_LIVE, STEPS, type MarketingFaq } from './content';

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
          <p className="mt-1.5 text-sm leading-relaxed text-ink-secondary">{c.body}</p>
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
      <p className="mt-1 text-sm text-ink-secondary">These depend on agreements, authorised access or configuration. The application never shows them as connected until they are.</p>
      <ul className="mt-5 grid gap-5 md:grid-cols-2">
        {NOT_LIVE.map((n) => (
          <li key={n.title} className="flex gap-3">
            <Minus className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted" aria-hidden />
            <div>
              <p className="text-sm font-medium text-ink">{n.title}</p>
              <p className="mt-0.5 text-sm leading-relaxed text-ink-secondary">{n.body}</p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function HowItWorks() {
  return (
    <ol className="mt-12 grid gap-8 md:grid-cols-3">
      {STEPS.map((s, i) => (
        <li key={s.title} className="relative">
          <span className="text-sm font-medium text-brand-secondary">Step {i + 1}</span>
          <h3 className="mt-2 text-lg font-medium text-ink">{s.title}</h3>
          <p className="mt-2 text-sm leading-relaxed text-ink-secondary">{s.body}</p>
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
          <p className="mt-2 text-sm leading-relaxed text-ink-secondary">{i.body}</p>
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
    <figure className="relative">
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
      <figcaption className="mt-3 text-xs text-ink-secondary">Application screenshot with demonstration data. No customer data is shown.</figcaption>
    </figure>
  );
}

function priceText(p: PublicPlan): { amount: string; note: string } {
  if (p.customAgreement) return { amount: 'Contact us', note: 'Agreed with CHENGETA' };
  if (p.pricesPublished && p.monthlyPriceMinor != null && p.currency) {
    const amount = new Intl.NumberFormat(undefined, { style: 'currency', currency: p.currency, maximumFractionDigits: 2 }).format(p.monthlyPriceMinor / 100);
    return { amount, note: 'per month, excluding taxes' };
  }
  return { amount: 'Pricing to be confirmed', note: 'Contact us for a quotation' };
}

const limitText = (n: number | null, what: string) => (n == null ? `Unlimited ${what}` : `${n} ${what} included`);

/** Plans from the live catalogue (GET /public/plans). Prices appear only once CHENGETA publishes them. */
export function PlanCards({ showMatrix = false }: { showMatrix?: boolean }) {
  const plans = useQuery({ queryKey: ['public-plans'], queryFn: () => publicService.plans(), staleTime: 300_000 });
  if (plans.isPending) return <p className="mt-12 text-sm text-ink-secondary">Loading plans…</p>;
  if (plans.isError || !plans.data.length)
    return (
      <p className="mt-12 text-sm text-ink-secondary">
        Plans could not be loaded just now. <Link to={ROUTES.contact} className="text-brand underline">Contact us</Link> for details, or <Link to={ROUTES.register} className="text-brand underline">start a free trial</Link>.
      </p>
    );
  const list = plans.data;
  return (
    <>
      <ul className="mt-12 grid gap-5 md:grid-cols-2 xl:grid-cols-4">
        {list.map((p) => {
          const price = priceText(p);
          const featured = p.code === 'professional';
          return (
            <li key={p.code} className={cn('flex flex-col rounded-card bg-white p-6 shadow-card', featured && 'ring-2 ring-brand-secondary')}>
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-medium text-ink">{p.name}</h3>
                {featured && <span className="rounded-full bg-[#D1FF42] px-2.5 py-0.5 text-2xs font-medium text-brand-deeper">Most complete trial</span>}
              </div>
              <p className="mt-2 min-h-[3rem] text-sm leading-relaxed text-ink-secondary">{p.description}</p>
              <p className={cn('mt-5 font-semibold tracking-tight text-ink', price.amount.length > 12 ? 'text-lg' : 'text-3xl')}>{price.amount}</p>
              <p className="text-xs text-ink-secondary">{price.note}</p>
              <ul className="mt-5 space-y-2 text-sm text-ink">
                <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-secondary" aria-hidden />{limitText(p.includedVehicles, 'vehicles')}</li>
                <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-secondary" aria-hidden />{limitText(p.includedUsers, 'users')}</li>
                <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-secondary" aria-hidden />{p.modules.length} modules</li>
                <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-secondary" aria-hidden />{p.selfServiceTrial ? `${p.trialDays}-day free trial` : 'Guided evaluation on request'}</li>
              </ul>
              <div className="mt-auto pt-6">
                {p.selfServiceTrial ? (
                  <ButtonLink to={`${ROUTES.register}?plan=${p.code}`} variant={featured ? 'primary' : 'secondary'} className="w-full">
                    Start free trial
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
      {showMatrix && <ModuleMatrix plans={list} />}
    </>
  );
}

const MATRIX_GROUPS: { title: string; category: string }[] = [
  { title: 'Core records', category: 'core' },
  { title: 'Regulatory and payments', category: 'regulatory' },
  { title: 'Management', category: 'management' },
  { title: 'Integration', category: 'integration' },
];

function ModuleMatrix({ plans }: { plans: PublicPlan[] }) {
  const ids = Object.values(MODULES).filter((m) => !m.alwaysAvailable);
  return (
    <div className="mt-16">
      <h3 className="text-xl font-medium text-ink">Modules by plan</h3>
      <p className="mt-1 text-sm text-ink-secondary">Read from the live plan catalogue. Organisation settings, users and roles, subscription and billing, notifications and support are included in every plan.</p>
      <div className="mt-6 overflow-x-auto rounded-card bg-white shadow-card">
        <table className="w-full min-w-[40rem] text-left text-sm">
          <caption className="sr-only">Modules included in each plan</caption>
          <thead>
            <tr className="border-b border-line">
              <th scope="col" className="px-4 py-3 font-medium text-ink">Module</th>
              {plans.map((p) => (
                <th key={p.code} scope="col" className="px-4 py-3 text-center font-medium text-ink">{p.name}</th>
              ))}
            </tr>
          </thead>
          {MATRIX_GROUPS.map((g) => (
            <tbody key={g.category}>
              <tr>
                <th colSpan={plans.length + 1} scope="colgroup" className="bg-workspace px-4 py-2 text-xs font-medium uppercase tracking-wide text-ink-secondary">{g.title}</th>
              </tr>
              {ids
                .filter((m) => m.category === g.category)
                .map((m) => (
                  <tr key={m.id} className="border-b border-line/60 last:border-0">
                    <th scope="row" className="px-4 py-2.5 font-normal text-ink">
                      {m.label}
                      {(['enterprise_api', 'webhooks', 'developer_portal'] as ModuleId[]).includes(m.id) && <span className="ml-2 text-xs text-ink-secondary">(planned, not available yet)</span>}
                    </th>
                    {plans.map((p) => (
                      <td key={p.code} className="px-4 py-2.5 text-center">
                        {p.modules.includes(m.id) ? <Check className="mx-auto h-4 w-4 text-brand-secondary" aria-label="Included" /> : <Minus className="mx-auto h-4 w-4 text-line-strong" aria-label="Not included" />}
                      </td>
                    ))}
                  </tr>
                ))}
            </tbody>
          ))}
        </table>
      </div>
    </div>
  );
}

export function FaqList({ items }: { items: MarketingFaq[] }) {
  return (
    <div className="mt-10 divide-y divide-line border-y border-line">
      {items.map((f) => (
        <details key={f.q} className="group">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5 text-left text-base font-medium text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-secondary [&::-webkit-details-marker]:hidden">
            {f.q}
            <ChevronDown className="h-4 w-4 shrink-0 text-ink-secondary transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <div className="space-y-3 pb-6 pr-8 text-sm leading-relaxed text-ink-secondary">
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
        <p className="text-xs font-medium uppercase tracking-[0.16em] text-brand-secondary">{eyebrow}</p>
        <h1 className="mt-3 max-w-3xl text-4xl font-semibold tracking-tight text-ink md:text-5xl md:leading-[1.1]">{title}</h1>
        <p className="mt-5 max-w-2xl text-lg leading-relaxed text-ink-secondary">{body}</p>
        {children}
      </div>
    </section>
  );
}
