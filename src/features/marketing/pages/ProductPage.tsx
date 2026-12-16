import { ButtonLink } from '@/components/ui/ButtonLink';
import { ROUTES } from '@/constants/routes';
import { Section, SectionHeading, TrialBand } from '../MarketingLayout';
import { DashboardVisual, HowItWorks, NotLiveList } from '../components';
import { OVERVIEW } from '../content';
import { MARKETING_PAGES, useSeo } from '../seo';

const LAYERS = [
  { title: 'Registers', body: 'Vehicles and drivers with departments, branches and assignments. CSV import validates every row before anything is created.' },
  { title: 'Requirements and evidence', body: 'Licences, insurance, roadworthiness, permits and driver certificates, each with its documents. Uploading never makes a requirement compliant: a permitted reviewer verifies it.' },
  { title: 'Time', body: 'Expiry dates drive renewals, alerts, reminder rules and multi-step renewal workflows, so the right person acts before a vehicle falls out of compliance.' },
  { title: 'Money', body: 'Obligations, quotations and payment requests with maker-checker approval, receipts, and separate ledgers per currency. CHENGETA never holds customer funds.' },
  { title: 'People and control', body: 'Organisation roles and custom roles, invitations, module entitlements from your plan, and support access only when your administrator grants it.' },
  { title: 'Evidence on request', body: 'An executive dashboard, the one-click fleet compliance check, reports and exports, and an audit trail nobody can edit.' },
];

export default function ProductPage() {
  useSeo(MARKETING_PAGES.product);
  return (
    <>
      <section className="bg-workspace">
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-5 py-16 md:py-20 lg:grid-cols-2">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.16em] text-brand-secondary">Platform overview</p>
            <h1 className="mt-3 text-4xl font-semibold tracking-tight text-ink md:text-5xl md:leading-[1.1]">{OVERVIEW.title}</h1>
            {OVERVIEW.body.map((p) => (
              <p key={p} className="mt-5 text-lg leading-relaxed text-ink-secondary">{p}</p>
            ))}
            <div className="mt-8 flex flex-wrap gap-3">
              <ButtonLink to={ROUTES.register} size="lg">Start Your 14-Day Free Trial</ButtonLink>
              <ButtonLink to={ROUTES.features} size="lg" variant="secondary">See all features</ButtonLink>
            </div>
          </div>
          <DashboardVisual />
        </div>
      </section>
      <Section>
        <SectionHeading eyebrow="How it fits together" title="One platform, six layers" body="Every module works on the same vehicle and driver records, inside your organisation’s own isolated space." />
        <ol className="mt-12 grid gap-x-10 gap-y-10 md:grid-cols-2 lg:grid-cols-3">
          {LAYERS.map((l, i) => (
            <li key={l.title}>
              <span className="text-sm font-medium text-brand-secondary">{String(i + 1).padStart(2, '0')}</span>
              <h3 className="mt-2 text-lg font-medium text-ink">{l.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-secondary">{l.body}</p>
            </li>
          ))}
        </ol>
      </Section>
      <Section tone="tint">
        <SectionHeading eyebrow="Getting started" title="Three steps" />
        <HowItWorks />
      </Section>
      <Section>
        <SectionHeading eyebrow="Honest about scope" title="What CHENGETA does not do" />
        <NotLiveList />
      </Section>
      <TrialBand />
    </>
  );
}
