import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { ROUTES } from '@/constants/routes';
import { Section } from '../MarketingLayout';
import { PageHero } from '../components';
import { MARKETING_PAGES, useSeo } from '../seo';
import { siteConfig } from '../siteConfig';

function Clause({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t border-line pt-6">
      <h2 className="text-lg font-medium text-ink">{title}</h2>
      <div className="mt-2 space-y-3 text-sm leading-relaxed text-ink-secondary">{children}</div>
    </section>
  );
}

const REVIEW_NOTE = 'This notice describes how the website and CHENGETA Compliance work today. CHENGETA TECHNOLOGIES will publish its legally reviewed version before general availability; until then, contact us with any question.';
const contact = () => (siteConfig.contactEmail ? <a href={`mailto:${siteConfig.contactEmail}`} className="text-brand underline">{siteConfig.contactEmail}</a> : <Link to={ROUTES.contact} className="text-brand underline">the contact page</Link>);

export function PrivacyPage() {
  useSeo(MARKETING_PAGES.privacy);
  return (
    <>
      <PageHero eyebrow="Privacy" title="Privacy notice" body={REVIEW_NOTE} />
      <Section>
        <div className="max-w-3xl space-y-8">
          <Clause title="Who we are">
            <p>CHENGETA TECHNOLOGIES provides the CHENGETA Compliance platform and this website. For any privacy question, contact us through {contact()}.</p>
          </Clause>
          <Clause title="What we collect when you register">
            <p>The organisation’s name, type, country, business email and telephone, fleet size and chosen plan; and the administrator’s name, work email and a password. Passwords are stored only as salted hashes. We also record the time of registration and the network address it came from, to prevent abuse of the free trial.</p>
          </Clause>
          <Clause title="What your organisation keeps in the platform">
            <p>Your organisation decides what it records: vehicles, drivers, compliance records, documents and payment records. That data belongs to your organisation, is isolated from every other organisation, and is used only to provide the service.</p>
            <p>CHENGETA staff cannot see it unless your administrator grants time-limited support access; every such access is logged and visible to your administrator.</p>
          </Clause>
          <Clause title="Security">
            <p>Sign-in uses an HTTP-only session cookie. CHENGETA staff accounts require two-step verification, and customers can turn it on. Documents are stored privately and served through short-lived links. Audit history cannot be edited by ordinary users.</p>
          </Clause>
          <Clause title="Cookies and analytics">
            <p>The application sets one strictly necessary cookie to keep you signed in. The website sets no analytics cookies unless analytics is configured and you agree to it in the consent notice; you can change your mind by clearing this site’s storage in your browser.</p>
          </Clause>
          <Clause title="Emails">
            <p>We send account messages, such as email confirmation, trial reminders and security notices, only where an email provider is configured. In-app notices are always available inside the application.</p>
          </Clause>
          <Clause title="Retention and your rights">
            <p>If a trial ends without a subscription, your organisation’s data is kept so you can continue later; your administrator can ask us to delete it. You can ask for access to, correction of or deletion of your personal information through {contact()}.</p>
          </Clause>
        </div>
      </Section>
    </>
  );
}

export function TermsPage() {
  useSeo(MARKETING_PAGES.terms);
  return (
    <>
      <PageHero eyebrow="Terms" title="Terms of use and free trial terms" body={REVIEW_NOTE.replace('notice', 'page')} />
      <Section>
        <div className="max-w-3xl space-y-8">
          <Clause title="The free trial">
            <p>A self-service plan includes one free trial per organisation. It starts when the first administrator confirms their email address and lasts the number of days shown for the plan (14 days in the current catalogue), measured by CHENGETA’s server. No payment card is taken and nothing is charged automatically.</p>
            <p>CHENGETA may review a registration before the trial starts, extend a trial, or end one early where the terms are misused. Decisions are recorded with a reason.</p>
          </Clause>
          <Clause title="When the trial ends">
            <p>Your data is kept. Access follows the subscription policy shown in the application: core records can still be viewed, and billing, support and account settings stay available so you can choose a plan. Full access returns when a subscription becomes active, which happens when CHENGETA confirms payment of its first invoice.</p>
          </Clause>
          <Clause title="Who may register">
            <p>You must be authorised to register the organisation and to accept these terms for it. One organisation is registered once; a person who already has an account should sign in instead.</p>
          </Clause>
          <Clause title="What CHENGETA is and is not">
            <p>CHENGETA is a private software company. It is not a government authority, does not issue licences, permits, certificates or inspection results, and does not hold customer funds. Integrations with government and third-party systems are offered only where authorised access exists.</p>
          </Clause>
          <Clause title="Acceptable use">
            <p>Do not attempt to access another organisation’s data, share accounts, interfere with the service or upload unlawful content. Accounts that do may be suspended, with the reason recorded.</p>
          </Clause>
          <Clause title="Prices">
            <p>Prices are those shown in the application when an invoice is issued. A price change never changes an invoice already issued.</p>
          </Clause>
        </div>
      </Section>
    </>
  );
}
