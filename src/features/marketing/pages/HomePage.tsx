import { Navigate } from 'react-router';
import { Link } from 'react-router';
import { ArrowRight, Check } from 'lucide-react';
import { useAuth } from '@/app/contexts/AuthContext';
import { homeFor } from '@/app/workspace';
import { ButtonLink } from '@/components/ui/ButtonLink';
import { ROUTES } from '@/constants/routes';
import { FinalCta, Section, SectionHeading } from '../MarketingLayout';
import { CoreCapabilities, FaqList, HowItWorks, NotLiveList, PlanCards, SecurityList } from '../components';
import { DashboardPreview } from '../preview';
import { HERO, PROBLEMS, SOLUTION, TRIAL_FAQS, WHY } from '../content';
import { MARKETING_PAGES, faqJsonLd, organisationJsonLd, useSeo } from '../seo';

const JSON_LD = [...organisationJsonLd(), faqJsonLd(TRIAL_FAQS)];

export default function HomePage() {
  useSeo(MARKETING_PAGES.home, JSON_LD);
  const { status, user } = useAuth();
  // Signed-in people keep landing in their workspace, as before; the website is one click away in the header.
  if (status === 'authenticated' && user) return <Navigate to={homeFor(user)} replace />;

  return (
    <>
      <section className="bg-workspace">
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-5 pb-16 pt-14 md:pt-20 lg:grid-cols-[1fr_1.15fr] lg:pb-24">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.16em] text-brand">{HERO.eyebrow}</p>
            <h1 className="mt-4 text-4xl font-semibold tracking-tight text-ink md:text-[3.25rem] md:leading-[1.08]">{HERO.headline}</h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-ink-subtle">{HERO.body}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <ButtonLink to={ROUTES.register} size="lg" data-testid="hero-trial">
                {HERO.primary}
              </ButtonLink>
              <ButtonLink to={ROUTES.product} variant="secondary" size="lg">
                {HERO.secondary}
                <ArrowRight className="h-4 w-4" aria-hidden />
              </ButtonLink>
            </div>
            <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-sm text-ink-subtle">
              {HERO.reassurance.map((r) => (
                <li key={r} className="flex items-center gap-1.5">
                  <Check className="h-4 w-4 text-brand-secondary" aria-hidden />
                  {r}
                </li>
              ))}
            </ul>
            <p className="mt-8 max-w-md border-l-2 border-brand-secondary pl-4 text-sm leading-relaxed text-ink">{HERO.trust}</p>
          </div>
          <DashboardPreview />
        </div>
      </section>

      <Section>
        <SectionHeading eyebrow="The problem" title={PROBLEMS.title} body={PROBLEMS.body} />
        <ul className="mt-12 grid gap-x-8 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
          {PROBLEMS.items.map((p) => (
            <li key={p.title}>
              <h3 className="text-base font-medium text-ink">{p.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-ink-subtle">{p.body}</p>
            </li>
          ))}
        </ul>
      </Section>

      <Section tone="tint">
        <SectionHeading eyebrow="The solution" title={SOLUTION.title} body={SOLUTION.body} />
        <CoreCapabilities />
        <p className="mt-10 text-sm">
          <Link to={ROUTES.product} className="font-medium text-brand underline-offset-2 hover:underline">
            See how the platform fits together
          </Link>
        </p>
      </Section>

      <Section>
        <SectionHeading eyebrow="How it works" title="From registration to fleet-wide visibility" />
        <HowItWorks />
        <div className="mt-10">
          <ButtonLink to={ROUTES.register} size="lg">
            {HERO.primary}
          </ButtonLink>
        </div>
      </Section>

      <Section tone="tint">
        <SectionHeading eyebrow="Why CHENGETA" title="Built around how fleet compliance actually works" />
        <ul className="mt-12 grid gap-x-8 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
          {WHY.map((w) => (
            <li key={w.title} className="border-t-2 border-brand pt-4">
              <h3 className="text-base font-medium text-ink">{w.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-ink-subtle">{w.body}</p>
            </li>
          ))}
        </ul>
        <NotLiveList />
      </Section>

      <Section>
        <SectionHeading eyebrow="Security" title="Enterprise controls in the platform itself" body="What the platform does today. We do not claim certifications we have not independently obtained." />
        <SecurityList />
      </Section>

      <Section id="pricing" tone="tint">
        <SectionHeading eyebrow="Pricing" title="Plans that grow with your fleet" body="Every self-service plan starts with a 14-day free trial, with no credit card. PayMyFines management is included from Professional upwards." />
        <PlanCards compact />
        <p className="mt-6 text-sm">
          <ButtonLink to={ROUTES.pricing} variant="link">
            Compare plans and features
          </ButtonLink>
        </p>
      </Section>

      <Section>
        <SectionHeading eyebrow="FAQ" title="Questions about the free trial" />
        <FaqList items={TRIAL_FAQS} />
      </Section>

      <FinalCta />
    </>
  );
}
