import { Section, TrialBand } from '../MarketingLayout';
import { FaqList, PageHero, PlanCards } from '../components';
import { TRIAL_FAQS } from '../content';
import { MARKETING_PAGES, useSeo } from '../seo';

const PRICING_FAQS = TRIAL_FAQS.filter((f) => ['Is a payment card required?', 'What happens when the trial expires?', 'Can I upgrade?', 'How long is the free trial?'].includes(f.q));

export default function PricingPage() {
  useSeo(MARKETING_PAGES.pricing);
  return (
    <>
      <PageHero eyebrow="Pricing" title="Choose the plan that fits your fleet" body="Plans, limits and modules are read from the live plan catalogue. Where CHENGETA has not yet published a price, we say so rather than show a number. Every self-service plan starts with a 14-day free trial, with no payment card." />
      <Section className="-mt-8">
        <PlanCards showMatrix />
        <p className="mt-8 max-w-3xl text-sm leading-relaxed text-ink-secondary">
          Prices cover CHENGETA software only. Licence fees, insurance premiums, tolls, fines and other third-party charges are paid to those parties and are never included or marked up. Taxes, where they apply, are shown on invoices. Changing a price never changes an invoice already issued.
        </p>
      </Section>
      <Section tone="tint">
        <h2 className="text-2xl font-semibold tracking-tight text-ink">Pricing questions</h2>
        <FaqList items={PRICING_FAQS} />
      </Section>
      <TrialBand />
    </>
  );
}
