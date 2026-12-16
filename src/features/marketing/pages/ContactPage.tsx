import { useState } from 'react';
import { Link } from 'react-router';
import { Mail, Phone } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/forms/FormField';
import { Input } from '@/components/forms/Input';
import { Textarea } from '@/components/forms/Textarea';
import { ROUTES } from '@/constants/routes';
import { Section } from '../MarketingLayout';
import { PageHero } from '../components';
import { MARKETING_PAGES, useSeo } from '../seo';
import { siteConfig } from '../siteConfig';

/** Enquiry form. Shown only when a form endpoint is configured (VITE_SITE_FORM_ENDPOINT is read by site/src/config.ts). */
function EnquiryForm({ endpoint }: { endpoint: string }) {
  const [f, setF] = useState({ name: '', organisation: '', email: '', message: '' });
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));
  return (
    <form
      className="grid gap-4 sm:grid-cols-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setState('sending');
        try {
          const res = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...f, source: 'website-contact' }) });
          setState(res.ok ? 'sent' : 'error');
        } catch {
          setState('error');
        }
      }}
    >
      <FormField label="Your name" required>{(ids) => <Input id={ids.id} value={f.name} onChange={set('name')} required autoComplete="name" />}</FormField>
      <FormField label="Organisation">{(ids) => <Input id={ids.id} value={f.organisation} onChange={set('organisation')} autoComplete="organization" />}</FormField>
      <FormField label="Work email" required className="sm:col-span-2">{(ids) => <Input id={ids.id} type="email" value={f.email} onChange={set('email')} required autoComplete="email" />}</FormField>
      <FormField label="How can we help?" required className="sm:col-span-2">{(ids) => <Textarea id={ids.id} rows={5} value={f.message} onChange={set('message')} required />}</FormField>
      <div className="sm:col-span-2">
        <Button type="submit" loading={state === 'sending'}>Send enquiry</Button>
        {state === 'sent' && <p role="status" className="mt-3 text-sm text-success-text">Thank you. Your enquiry has been received.</p>}
        {state === 'error' && <p role="alert" className="mt-3 text-sm text-danger-text">The enquiry could not be sent. Please try again{siteConfig.contactEmail ? ` or email ${siteConfig.contactEmail}` : ''}.</p>}
      </div>
    </form>
  );
}

export default function ContactPage() {
  useSeo(MARKETING_PAGES.contact);
  const { contactEmail, phone, responseTime, formEndpoint, address } = siteConfig;
  const anyContact = contactEmail || phone || formEndpoint;
  return (
    <>
      <PageHero eyebrow="Contact" title="Talk to CHENGETA" body="Questions about CHENGETA Compliance, pricing, onboarding or an Enterprise agreement." />
      <Section>
        <div className="grid gap-12 lg:grid-cols-[1fr_1.3fr]">
          <div className="space-y-6 text-sm">
            {contactEmail && (
              <p className="flex items-center gap-3"><Mail className="h-4 w-4 text-brand" aria-hidden /><a href={`mailto:${contactEmail}`} className="text-brand underline-offset-2 hover:underline">{contactEmail}</a></p>
            )}
            {phone && (
              <p className="flex items-center gap-3"><Phone className="h-4 w-4 text-brand" aria-hidden /><a href={`tel:${phone.replace(/\s+/g, '')}`} className="text-brand underline-offset-2 hover:underline">{phone}</a></p>
            )}
            {address && (
              <address className="not-italic text-ink-secondary">{address.streetAddress}<br />{address.locality}{address.region ? `, ${address.region}` : ''}<br />{address.country}</address>
            )}
            {responseTime && <p className="text-ink-secondary">We aim to reply within {responseTime}.</p>}
            {!anyContact && (
              <p className="rounded-md bg-workspace p-4 text-ink-secondary" data-testid="contact-not-configured">
                Public contact details for CHENGETA TECHNOLOGIES are being finalised and will be published here. You can already <Link to={ROUTES.register} className="text-brand underline">start a free trial</Link>.
              </p>
            )}
            <div className="border-t border-line pt-6 text-ink-secondary">
              <p className="font-medium text-ink">Existing customers</p>
              <p className="mt-1">Signed-in users can open a support ticket from Help & Support inside the application.</p>
              <Link to={ROUTES.login} className="mt-2 inline-block text-brand underline-offset-2 hover:underline">Sign in</Link>
            </div>
          </div>
          <div>{formEndpoint ? <EnquiryForm endpoint={formEndpoint} /> : contactEmail ? <p className="text-sm text-ink-secondary">Email us at the address on the left; we read every enquiry.</p> : null}</div>
        </div>
      </Section>
    </>
  );
}
