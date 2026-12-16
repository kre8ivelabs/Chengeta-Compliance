import { Link, Navigate, useLocation } from 'react-router';
import { ButtonLink } from '@/components/ui/ButtonLink';
import { useAuth } from '@/app/contexts/AuthContext';
import { ROUTES } from '@/constants/routes';
import { Section, SectionHeading, TrialBand } from '../MarketingLayout';
import { CoreCapabilities, DashboardVisual, NotLiveList, SecurityList } from '../components';
import { DashboardPreview, FinesPreview } from '../preview';
import { OVERVIEW } from '../content';
import { MARKETING_PAGES, useSeo } from '../seo';

/** High-level architecture, top to bottom. */
const ARCHITECTURE = [
  { layer: 'People', items: ['Organisation administrators', 'Compliance, fleet, finance and operations teams', 'Auditors (read-only)', 'Custom roles'] },
  { layer: 'Modules', items: ['Fleet & vehicles', 'Drivers & intelligence', 'Traffic fines & PayMyFines', 'Compliance', 'Claims', 'Finance & executive intelligence'] },
  { layer: 'Shared records', items: ['One vehicle and driver register', 'Assignment history', 'Documents and evidence', 'Obligations by currency'] },
  { layer: 'Controls', items: ['Organisation-level data separation', 'Role-based permissions', 'Plan entitlements', 'Append-only audit trail'] },
];

const WORKFLOWS = [
  { title: 'Driver management', steps: ['Add drivers with licences, classes and certificates.', 'Record which driver is assigned to which vehicle, and when.', 'See each driver’s compliance status, fines and history on one profile.'] },
  { title: 'Traffic fines', steps: ['Capture or import notices.', 'Match each notice to the vehicle and the driver assigned at the time.', 'Verify, dispute or pay through the official channel, and record the receipt.'], to: ROUTES.payMyFines },
  { title: 'Compliance monitoring', steps: ['Capture licences, insurance, permits and inspections with their documents.', 'A permitted reviewer verifies each record against the original.', 'Expiry dates drive reminders, renewal lists and workflows.'] },
  { title: 'Claims', steps: ['Report an incident with its date, place and description.', 'Attach photographs, reports and correspondence as evidence.', 'Track the claim with the insurer through to settlement.'] },
  { title: 'Executive intelligence', steps: ['See the compliance position across the fleet.', 'Review fine expenditure, exposure and claims costs by currency.', 'Report by department, branch and period.'] },
];

export default function ProductPage() {
  useSeo(MARKETING_PAGES.product);
  const { search } = useLocation();
  const { isPlatformAdmin } = useAuth();
  // Control Centre links from before it moved to /control-centre (e.g. /platform?tab=users).
  if (new URLSearchParams(search).has('tab')) return <Navigate to={`${ROUTES.platform}${search}`} replace />;
  return (
    <>
      {isPlatformAdmin && (
        <div className="bg-brand-light text-sm text-ink">
          <p className="mx-auto max-w-6xl px-5 py-2.5">
            This is the public product page. The Control Centre has moved to <Link to={ROUTES.platform} className="font-medium text-brand underline">{ROUTES.platform}</Link>.
          </p>
        </div>
      )}
      <section className="bg-workspace">
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-5 py-16 md:py-20 lg:grid-cols-[1fr_1.15fr]">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.16em] text-brand">The CHENGETA Compliance platform</p>
            <h1 className="mt-3 text-4xl font-semibold tracking-tight text-ink md:text-5xl md:leading-[1.1]">One integrated platform for fleet compliance</h1>
            <p className="mt-5 text-lg leading-relaxed text-ink-subtle">{OVERVIEW.body[0]}</p>
            <p className="mt-4 text-base leading-relaxed text-ink-subtle">{OVERVIEW.body[1]}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <ButtonLink to={ROUTES.register} size="lg">
                Start Your 14-Day Free Trial
              </ButtonLink>
              <ButtonLink to={`${ROUTES.contact}?type=demonstration`} size="lg" variant="secondary">
                Request a demonstration
              </ButtonLink>
            </div>
          </div>
          <DashboardPreview />
        </div>
      </section>

      <Section>
        <SectionHeading eyebrow="Architecture" title="Every module works on the same records" body="CHENGETA Compliance is one system, not a set of separate tools. Modules share one register of vehicles and drivers, inside your organisation’s own isolated space, under the same permissions and audit trail." />
        <div className="mt-12 space-y-2" role="list" aria-label="Platform layers, from people to controls">
          {ARCHITECTURE.map((a, i) => (
            <div key={a.layer} role="listitem" className={`grid gap-3 rounded-lg p-4 md:grid-cols-[10rem_1fr] md:items-center ${i === 1 ? 'bg-brand text-white' : i === 3 ? 'bg-brand-deep text-white' : 'bg-workspace text-ink'}`}>
              <p className={`text-xs font-medium uppercase tracking-[0.14em] ${i === 1 || i === 3 ? 'text-white/80' : 'text-brand'}`}>{a.layer}</p>
              <ul className="flex flex-wrap gap-2">
                {a.items.map((it) => (
                  <li key={it} className={`rounded-md px-3 py-1.5 text-sm ${i === 1 || i === 3 ? 'bg-white/10' : 'bg-white shadow-card'}`}>
                    {it}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Section>

      <Section tone="tint">
        <SectionHeading eyebrow="Modules" title="Six capabilities, one platform" />
        <CoreCapabilities />
      </Section>

      <Section>
        <SectionHeading eyebrow="Inside the application" title="What your team works with" body="The previews below use demonstration data. The screenshot is the application itself, also running on demonstration data." />
        <div className="mt-12 grid gap-10 lg:grid-cols-2">
          <FinesPreview />
          <DashboardVisual />
        </div>
      </Section>

      <Section tone="tint">
        <SectionHeading eyebrow="Workflows" title="How the work flows through the platform" />
        <ul className="mt-12 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {WORKFLOWS.map((w) => (
            <li key={w.title} className="rounded-card bg-white p-6 shadow-card">
              <h3 className="text-base font-medium text-ink">{w.title}</h3>
              <ol className="mt-3 space-y-2 text-sm text-ink-subtle">
                {w.steps.map((s, i) => (
                  <li key={s} className="flex gap-3">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-light text-2xs font-medium text-brand">{i + 1}</span>
                    {s}
                  </li>
                ))}
              </ol>
              {w.to && (
                <Link to={w.to} className="mt-4 inline-block text-sm font-medium text-brand underline-offset-2 hover:underline">
                  The PayMyFines workflow in detail
                </Link>
              )}
            </li>
          ))}
        </ul>
      </Section>

      <Section>
        <SectionHeading eyebrow="Security" title="Controls built into the platform" />
        <SecurityList />
        <NotLiveList />
      </Section>
      <TrialBand />
    </>
  );
}
