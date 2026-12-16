import { Section, SectionHeading, TrialBand } from '../MarketingLayout';
import { PageHero } from '../components';
import { LIMITS } from '../content';
import { MARKETING_PAGES, useSeo } from '../seo';
import { COMPANY, TAGLINE } from '../../../../site/src/content';

const PRINCIPLES = [
  { title: 'Evidence over assertion', body: 'A record is compliant because a permitted person verified its evidence, not because a file was uploaded.' },
  { title: 'Your data stays yours', body: 'Each organisation’s data is isolated. CHENGETA staff see nothing without time-limited access your administrator grants, and every access is logged.' },
  { title: 'Honest about integrations', body: 'We connect to authorities and providers only with authorised access, and never show a connection as live until it is.' },
  { title: 'No hidden handling of money', body: 'CHENGETA does not hold customer funds. Payments are prepared, approved and recorded; settlement happens through the beneficiary or a licensed provider.' },
];

export default function AboutPage() {
  useSeo(MARKETING_PAGES.about);
  return (
    <>
      <PageHero eyebrow="About" title={`${COMPANY}`} body="We build CHENGETA Compliance, software that helps organisations keep their fleet compliance records current, evidenced and auditable, and keep control of the money that compliance costs." />
      <Section>
        <div className="grid gap-12 lg:grid-cols-2">
          <SectionHeading eyebrow={TAGLINE} title="What we believe" />
          <ul className="space-y-8">
            {PRINCIPLES.map((p) => (
              <li key={p.title}>
                <h3 className="text-base font-medium text-ink">{p.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-ink-secondary">{p.body}</p>
              </li>
            ))}
          </ul>
        </div>
      </Section>
      <Section tone="tint">
        <SectionHeading title="What CHENGETA is not" />
        <ul className="mt-8 max-w-3xl space-y-4 text-sm leading-relaxed text-ink-secondary">
          {LIMITS.map((l) => (
            <li key={l} className="border-l-2 border-brand-300 pl-4">{l}</li>
          ))}
        </ul>
      </Section>
      <TrialBand />
    </>
  );
}
