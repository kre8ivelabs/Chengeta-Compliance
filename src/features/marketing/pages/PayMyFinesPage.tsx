import { Link } from 'react-router';
import { Scale } from 'lucide-react';
import { ButtonLink } from '@/components/ui/ButtonLink';
import { ROUTES } from '@/constants/routes';
import { Section, SectionHeading, TrialBand } from '../MarketingLayout';
import { FaqList } from '../components';
import { FinesPreview, WorkflowSteps } from '../preview';
import { PAYMYFINES_PRINCIPLES, PAYMYFINES_STEPS, type MarketingFaq } from '../content';
import { MARKETING_PAGES, faqJsonLd, useSeo } from '../seo';

const STATUSES = [
  { name: 'Matched', body: 'One driver was assigned to the vehicle at the time of the offence. The assignment record is shown as evidence.' },
  { name: 'Ambiguous', body: 'More than one assignment overlaps the offence time. A person decides, and the decision is recorded.' },
  { name: 'Unassigned', body: 'No driver was assigned at that time. The notice stays with the vehicle until someone identifies the driver.' },
  { name: 'Needs review', body: 'The notice cannot be matched safely, for example the registration is not in the register or the time is missing.' },
];

const FAQS: MarketingFaq[] = [
  { q: 'Does CHENGETA pay fines on our behalf?', a: ['No. CHENGETA does not hold customer funds. Eligible fines are paid through the official channel or an authorised provider; CHENGETA records the payment and its receipt, and treats it as complete only after verification.'] },
  { q: 'Is there a live connection to a fines system?', a: ['Not yet. Provider connections depend on authorised access and availability, and none is shown as live until it is. Today notices are captured manually or imported, and payments are made through the official channel.'] },
  { q: 'Which plans include PayMyFines?', a: ['Professional, Business and Enterprise include the PayMyFines Management Centre: driver attribution, verification and disputes, receipts and bulk processing. Essential includes the basic traffic fines register.'] },
  { q: 'Can a driver dispute an attribution?', a: ['Yes. Attributions can be reviewed, corrected or disputed by authorised users, and every change is recorded with its reason.'] },
];
const JSON_LD = faqJsonLd(FAQS);

export default function PayMyFinesPage() {
  useSeo(MARKETING_PAGES.payMyFines, JSON_LD);
  return (
    <>
      <section className="bg-workspace">
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-5 py-16 md:py-20 lg:grid-cols-[1fr_1.1fr]">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.16em] text-brand">PayMyFines Management Centre</p>
            <h1 className="mt-3 text-4xl font-semibold tracking-tight text-ink md:text-[2.75rem] md:leading-[1.12]">Know Which Drivers Have Outstanding Traffic Fines. Take Action Faster.</h1>
            <p className="mt-5 text-lg leading-relaxed text-ink-subtle">Bring every traffic fine into one register, match it to the vehicle and to the driver assigned at the time of the offence, and manage verification, disputes, payments and receipts as one controlled workflow.</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <ButtonLink to={`${ROUTES.register}?plan=professional`} size="lg">
                Start Your 14-Day Free Trial
              </ButtonLink>
              <ButtonLink to={`${ROUTES.contact}?type=demonstration`} size="lg" variant="secondary">
                Request a demonstration
              </ButtonLink>
            </div>
            <p className="mt-4 text-sm text-ink-subtle">Included in Professional, Business and Enterprise. Not a separate add-on.</p>
          </div>
          <FinesPreview />
        </div>
      </section>

      <Section>
        <SectionHeading eyebrow="The workflow" title="From notice to verified receipt, in eight steps" />
        <WorkflowSteps steps={PAYMYFINES_STEPS} />
      </Section>

      <Section tone="tint">
        <SectionHeading eyebrow="Attribution" title="Every notice carries an honest attribution status" body="Driver attribution uses your historical vehicle assignment records. The platform shows what it found and why, and leaves uncertain cases to a person." />
        <dl className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {STATUSES.map((s) => (
            <div key={s.name} className="rounded-card bg-white p-6 shadow-card">
              <dt className="text-base font-medium text-ink">{s.name}</dt>
              <dd className="mt-2 text-sm leading-relaxed text-ink-subtle">{s.body}</dd>
            </div>
          ))}
        </dl>
      </Section>

      <Section>
        <div className="grid gap-12 lg:grid-cols-[1fr_1.4fr]">
          <div>
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-light text-brand">
              <Scale className="h-5 w-5" aria-hidden />
            </span>
            <h2 className="mt-4 text-3xl font-semibold tracking-tight text-ink">Fair to drivers, careful with money</h2>
            <p className="mt-4 text-base leading-relaxed text-ink-subtle">The PayMyFines Management Centre is a managed workflow inside CHENGETA Compliance. These principles are built into how it works.</p>
          </div>
          <ul className="space-y-4">
            {PAYMYFINES_PRINCIPLES.map((p) => (
              <li key={p} className="border-l-2 border-brand-secondary pl-4 text-sm leading-relaxed text-ink">
                {p}
              </li>
            ))}
          </ul>
        </div>
      </Section>

      <Section tone="tint">
        <SectionHeading eyebrow="Questions" title="About PayMyFines" />
        <FaqList items={FAQS} />
        <p className="mt-8 text-sm">
          <Link to={ROUTES.pricing} className="font-medium text-brand underline-offset-2 hover:underline">
            Compare plans
          </Link>
        </p>
      </Section>
      <TrialBand />
    </>
  );
}
