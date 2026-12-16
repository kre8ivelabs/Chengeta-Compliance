import { Section, TrialBand } from '../MarketingLayout';
import { FaqList, PageHero } from '../components';
import { TRIAL_FAQS } from '../content';
import { faqJsonLd, MARKETING_PAGES, useSeo } from '../seo';
import { FAQS } from '../../../../site/src/content';

const MORE = FAQS.filter((f) => !TRIAL_FAQS.some((t) => t.q === f.q) && !/^(What is CHENGETA Compliance\?|Can we try it first\?|How much does it cost\?)$/.test(f.q));
const JSON_LD = faqJsonLd([...TRIAL_FAQS, ...MORE]);

export default function FaqPage() {
  useSeo(MARKETING_PAGES.faq, JSON_LD);
  return (
    <>
      <PageHero eyebrow="FAQ" title="Frequently asked questions" body="About the free trial, your data, payments and what CHENGETA does and does not do." />
      <Section>
        <h2 className="text-xl font-medium text-ink">The free trial</h2>
        <FaqList items={TRIAL_FAQS} />
        <h2 className="mt-16 text-xl font-medium text-ink">The platform</h2>
        <FaqList items={MORE} />
      </Section>
      <TrialBand />
    </>
  );
}
