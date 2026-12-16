import { useState } from 'react';
import { Link } from 'react-router';
import { Info } from 'lucide-react';
import { ROUTES } from '@/constants/routes';
import { Section, TrialBand } from '../MarketingLayout';
import { FaqList, PlanCards, PlanComparison, Segmented, usePublicPlans, zwgAvailable, type BillingView, type CurrencyView } from '../components';
import { TRIAL_FAQS, type MarketingFaq } from '../content';
import { MARKETING_PAGES, faqJsonLd, useSeo } from '../seo';

const PRICING_FAQS: MarketingFaq[] = [
  { q: 'How does annual billing work?', a: ['Annual billing is 12 months of the monthly price less a 10% discount, applied once. For example, Essential is US$59 a month or US$637.20 a year.'] },
  { q: 'What does the onboarding fee cover?', a: ['A one-off fee, charged once when a paid subscription starts, for setting up your organisation, importing your vehicles and drivers, and training your administrators. It is not charged during the free trial.'] },
  { q: 'What if we have more vehicles than our plan includes?', a: ['Each additional vehicle is charged per month at the rate shown for your plan, or you can move to a larger plan at any time.'] },
  { q: 'Is PayMyFines an add-on?', a: ['No. PayMyFines management, historical driver-fine attribution, fine verification and disputes, and bulk fine processing are included in Professional, Business and Enterprise. Essential includes the basic traffic fines register.'] },
  { q: 'Can we pay in ZWG?', a: ['USD is the reference pricing currency. ZWG prices are shown only once CHENGETA has approved them; until then the website says ZWG pricing is not available, and we never convert with an assumed exchange rate.'] },
  { q: 'Do price changes affect existing customers?', a: ['No. A paying customer keeps the price agreed when their subscription started or changed, and invoices already issued never change.'] },
  ...TRIAL_FAQS.filter((f) => ['Is a payment card required?', 'What happens when the trial expires?', 'Can I upgrade?'].includes(f.q)),
];
const JSON_LD = faqJsonLd(PRICING_FAQS);

export default function PricingPage() {
  useSeo(MARKETING_PAGES.pricing, JSON_LD);
  const [period, setPeriod] = useState<BillingView>('monthly');
  const [currency, setCurrency] = useState<CurrencyView>('USD');
  const plans = usePublicPlans();
  const zwg = zwgAvailable(plans.data);
  const discount = plans.data?.[0]?.annualDiscountPercent ?? 10;
  return (
    <>
      <section className="bg-workspace">
        <div className="mx-auto max-w-6xl px-5 pb-6 pt-16 text-center md:pt-20">
          <p className="text-xs font-medium uppercase tracking-[0.16em] text-brand">Pricing</p>
          <h1 className="mx-auto mt-3 max-w-3xl text-4xl font-semibold tracking-tight text-ink md:text-5xl md:leading-[1.1]">Simple, transparent pricing that grows with your fleet.</h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg leading-relaxed text-ink-subtle">Choose the plan that matches your organisation&apos;s fleet size and operational requirements.</p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Segmented
              label="Billing period"
              value={period}
              onChange={setPeriod}
              options={[
                { value: 'monthly', label: 'Monthly' },
                {
                  value: 'annual',
                  label: (
                    <>
                      Annual <span className={period === 'annual' ? 'text-[#D1FF42]' : 'text-success-text'}>save {discount}%</span>
                    </>
                  ),
                },
              ]}
            />
            <Segmented
              label="Currency"
              value={currency}
              onChange={setCurrency}
              options={[
                { value: 'USD', label: 'USD' },
                { value: 'ZWG', label: 'ZWG', disabled: !zwg, hint: zwg ? undefined : 'ZWG pricing is not currently available' },
              ]}
            />
          </div>
          {!zwg && (
            <p className="mx-auto mt-4 flex max-w-xl items-center justify-center gap-1.5 text-xs text-ink-subtle" data-testid="zwg-unavailable">
              <Info className="h-3.5 w-3.5" aria-hidden />
              ZWG pricing is not currently available. Prices are in US dollars, our reference currency.
            </p>
          )}
        </div>
      </section>
      <Section tone="tint" className="[&>div]:flow-root [&>div]:pt-0 md:[&>div]:pt-0">
        {plans.isPending ? <p className="mt-12 text-sm text-ink-subtle" role="status">Loading plans…</p> : <PlanCards period={period} currency={currency} plans={plans.data} />}
        <div className="mt-8 grid gap-6 text-sm leading-relaxed text-ink-subtle md:grid-cols-3">
          <p>
            <span className="font-medium text-ink">14-day free trial on every self-service plan.</span> No credit card required, and nothing is charged automatically when the trial ends.
          </p>
          <p>
            <span className="font-medium text-ink">Annual billing saves {discount}%.</span> One-off onboarding fees and additional vehicles are shown on each plan. Taxes, where they apply, are shown on invoices.
          </p>
          <p>
            <span className="font-medium text-ink">Software only.</span> Licence fees, premiums, tolls and fines are paid to those parties and are never included or marked up. <Link to={`${ROUTES.contact}?type=enterprise_sales&plan=enterprise`} className="text-brand underline underline-offset-2">Need a quotation?</Link>
          </p>
        </div>
        {plans.data && plans.data.length > 0 && <PlanComparison plans={plans.data} />}
        {plans.data?.some((p) => !p.pricesPublished) && (
          <p className="mt-6 text-sm text-ink-subtle" role="note">
            Prices are being finalised and will be published here. Contact us for a quotation in the meantime.
          </p>
        )}
      </Section>
      <Section>
        <h2 className="text-2xl font-semibold tracking-tight text-ink">Pricing questions</h2>
        <FaqList items={PRICING_FAQS} />
      </Section>
      <TrialBand />
    </>
  );
}
