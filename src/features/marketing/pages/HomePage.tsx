import { Navigate } from 'react-router';
import { ArrowRight, Check } from 'lucide-react';
import { useAuth } from '@/app/contexts/AuthContext';
import { homeFor } from '@/app/workspace';
import { ButtonLink } from '@/components/ui/ButtonLink';
import { ROUTES } from '@/constants/routes';
import { Section, SectionHeading, TrialBand } from '../MarketingLayout';
import { CapabilityGrid, DashboardVisual, FaqList, HowItWorks, IndustryGrid, NotLiveList, PlanCards } from '../components';
import { HERO, OVERVIEW, TRIAL_FAQS } from '../content';
import { MARKETING_PAGES, organisationJsonLd, useSeo } from '../seo';

const JSON_LD = organisationJsonLd();

export default function HomePage() {
  useSeo(MARKETING_PAGES.home, JSON_LD);
  const { status, user } = useAuth();
  // Signed-in people keep landing in their workspace, as before; the website is one click away in the header.
  if (status === 'authenticated' && user) return <Navigate to={homeFor(user)} replace />;

  return (
    <>
      <section className="relative isolate overflow-hidden bg-white">
        {/* Decorative fleet photo behind the hero; the overlays keep the copy readable on every width. */}
        <img
          src="/marketing/hero-fleet.jpg"
          alt=""
          aria-hidden
          fetchPriority="high"
          decoding="async"
          className="absolute inset-0 -z-20 h-full w-full object-cover object-[center_70%]"
        />
        <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-r from-white/95 via-white/80 to-white/40" />
        <div aria-hidden className="absolute inset-x-0 bottom-0 -z-10 h-24 bg-gradient-to-b from-transparent to-white" />
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-5 pb-16 pt-14 md:pt-20 lg:grid-cols-[1fr_1.1fr] lg:pb-24">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.16em] text-brand-secondary">{HERO.eyebrow}</p>
            <h1 className="mt-4 text-4xl font-semibold tracking-tight text-ink md:text-[3.25rem] md:leading-[1.08]">{HERO.headline}</h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-ink-secondary">{HERO.body}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <ButtonLink to={ROUTES.register} size="lg" data-testid="hero-trial">
                {HERO.primary}
              </ButtonLink>
              <ButtonLink to={ROUTES.product} variant="secondary" size="lg">
                {HERO.secondary}
                <ArrowRight className="h-4 w-4" aria-hidden />
              </ButtonLink>
            </div>
            <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-sm text-ink-secondary">
              {HERO.reassurance.map((r) => (
                <li key={r} className="flex items-center gap-1.5">
                  <Check className="h-4 w-4 text-brand-secondary" aria-hidden />
                  {r}
                </li>
              ))}
            </ul>
          </div>
          <DashboardVisual />
        </div>
      </section>

      <Section>
        <div className="grid gap-12 lg:grid-cols-[1fr_1fr]">
          <SectionHeading eyebrow="Platform overview" title={OVERVIEW.title} />
          <div className="space-y-4 text-base leading-relaxed text-ink-secondary">
            {OVERVIEW.body.map((p) => (
              <p key={p}>{p}</p>
            ))}
          </div>
        </div>
        <ul className="mt-14 grid gap-6 md:grid-cols-3">
          {OVERVIEW.pillars.map((p) => (
            <li key={p.title} className="rounded-card bg-workspace p-6">
              <p className="text-xs font-medium uppercase tracking-[0.2em] text-brand">{p.title}</p>
              <p className="mt-3 text-sm leading-relaxed text-ink-secondary">{p.body}</p>
            </li>
          ))}
        </ul>
      </Section>

      <Section tone="tint">
        <SectionHeading eyebrow="Features" title="Everything your compliance team tracks, in one register" body="These capabilities are built and available in the application today." />
        <CapabilityGrid />
        <NotLiveList />
      </Section>

      <Section>
        <SectionHeading eyebrow="How it works" title="From registration to a compliant fleet" />
        <HowItWorks />
        <div className="mt-10">
          <ButtonLink to={ROUTES.register} size="lg">
            {HERO.primary}
          </ButtonLink>
        </div>
      </Section>

      <Section tone="tint">
        <SectionHeading eyebrow="Industries" title="Built for organisations that run vehicles" body="CHENGETA adapts to the vehicle types and requirements of each organisation. We do not claim partnerships or clients we do not have." />
        <IndustryGrid />
      </Section>

      <Section id="pricing">
        <SectionHeading eyebrow="Pricing" title="Plans that grow with your fleet" body="Every self-service plan starts with a 14-day free trial. Prices cover CHENGETA software only; licence fees, premiums, tolls and fines are paid to those parties and never marked up." />
        <PlanCards />
        <p className="mt-6 text-sm">
          <ButtonLink to={ROUTES.pricing} variant="link">
            Compare modules by plan
          </ButtonLink>
        </p>
      </Section>

      <Section tone="tint">
        <SectionHeading eyebrow="FAQ" title="Questions about the free trial" />
        <FaqList items={TRIAL_FAQS} />
      </Section>

      <TrialBand />
    </>
  );
}
