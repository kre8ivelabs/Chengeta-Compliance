import { Section, SectionHeading, TrialBand } from '../MarketingLayout';
import { CapabilityGrid, NotLiveList, PageHero } from '../components';
import { MARKETING_PAGES, useSeo } from '../seo';

export default function FeaturesPage() {
  useSeo(MARKETING_PAGES.features);
  return (
    <>
      <PageHero eyebrow="Features" title="Built for the way fleet compliance actually works" body="Every capability on this page is implemented and available in the application today. Integrations that need authorised access are listed separately and are not presented as live." />
      <Section>
        <SectionHeading title="Available today" />
        <CapabilityGrid />
      </Section>
      <Section tone="tint">
        <SectionHeading title="Future integrations and external services" body="These depend on agreements, authorised access or configuration by your deployment." />
        <NotLiveList />
      </Section>
      <TrialBand />
    </>
  );
}
