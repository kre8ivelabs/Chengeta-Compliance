import { Section, SectionHeading, TrialBand } from '../MarketingLayout';
import { IndustryGrid, PageHero } from '../components';
import { AUDIENCES } from '../content';
import { MARKETING_PAGES, useSeo } from '../seo';
import { SCENARIOS } from '../../../../site/src/content';

export default function SolutionsPage() {
  useSeo(MARKETING_PAGES.solutions);
  return (
    <>
      <PageHero eyebrow="Solutions" title="For every team that touches a vehicle" body="Compliance, fleet, finance and audit teams work from the same records, each with the access their role needs." />
      <Section>
        <SectionHeading title="By team" />
        <ul className="mt-12 grid gap-6 md:grid-cols-2">
          {AUDIENCES.map((a) => (
            <li key={a.who} className="rounded-card bg-workspace p-6">
              <p className="text-xs font-medium uppercase tracking-[0.14em] text-brand-secondary">{a.who}</p>
              <h3 className="mt-2 text-lg font-medium text-ink">{a.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-secondary">{a.body}</p>
            </li>
          ))}
        </ul>
      </Section>
      <Section tone="tint">
        <SectionHeading title="By industry" />
        <IndustryGrid />
      </Section>
      <Section>
        <SectionHeading title="Illustrative scenarios" body="These are examples of how a fleet could use CHENGETA Compliance. They are not client case studies and describe no results achieved." />
        <ul className="mt-12 grid gap-6 lg:grid-cols-3">
          {SCENARIOS.map((s) => (
            <li key={s.title} className="flex flex-col rounded-card border border-line p-6">
              <p className="text-2xs font-medium uppercase tracking-[0.14em] text-ink-secondary">Illustrative</p>
              <h3 className="mt-2 text-base font-medium text-ink">{s.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-secondary">{s.situation}</p>
              <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-ink-secondary">
                {s.approach.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
              <p className="mt-4 text-sm text-ink">{s.outcome}</p>
            </li>
          ))}
        </ul>
      </Section>
      <TrialBand />
    </>
  );
}
