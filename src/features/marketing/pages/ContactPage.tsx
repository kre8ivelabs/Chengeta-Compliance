import { useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { CheckCircle2, Mail, Phone } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/forms/FormField';
import { Input } from '@/components/forms/Input';
import { Select } from '@/components/forms/Select';
import { Textarea } from '@/components/forms/Textarea';
import { ROUTES } from '@/constants/routes';
import { useSubmitEnquiry } from '@/hooks/useEnquiries';
import { errorMessage } from '@/services/api/errors';
import { ENQUIRY_TYPES, ENQUIRY_TYPE_LABEL, type EnquiryReceipt, type EnquiryType } from '@/types/commercial';
import { Section } from '../MarketingLayout';
import { PageHero } from '../components';
import { MARKETING_PAGES, useSeo } from '../seo';
import { siteConfig } from '../siteConfig';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TOPICS: { type: EnquiryType; body: string }[] = [
  { type: 'general', body: 'Questions about CHENGETA Compliance or CHENGETA TECHNOLOGIES.' },
  { type: 'enterprise_sales', body: 'Large or complex fleets: custom allowances, entities, workflows and a quotation.' },
  { type: 'demonstration', body: 'A walkthrough of the platform using your fleet’s situation.' },
  { type: 'integration', body: 'Connecting CHENGETA to your systems, or to providers you are authorised to use.' },
  { type: 'support', body: 'Existing customers: Help & Support inside the application is the fastest route.' },
];

interface Form {
  type: EnquiryType;
  fullName: string;
  organisation: string;
  email: string;
  phone: string;
  message: string;
  website: string;
}

function validate(f: Form): Partial<Record<keyof Form, string>> {
  const e: Partial<Record<keyof Form, string>> = {};
  if (f.fullName.trim().length < 2) e.fullName = 'Enter your full name.';
  if (f.organisation.trim().length < 2) e.organisation = 'Enter your organisation.';
  if (!EMAIL.test(f.email.trim())) e.email = 'Enter a valid business email address.';
  if (f.phone.replace(/[^\d]/g, '').length < 6) e.phone = 'Enter a phone number we can reach you on.';
  if (f.message.trim().length < 10) e.message = 'Tell us a little more (at least 10 characters).';
  return e;
}

/** Enquiry form: stored by the CHENGETA API and handled in the Control Centre. Nothing claims an email was sent. */
function EnquiryForm() {
  const [params] = useSearchParams();
  const initialType = (ENQUIRY_TYPES as readonly string[]).includes(params.get('type') ?? '') ? (params.get('type') as EnquiryType) : 'general';
  const plan = params.get('plan');
  const [f, setF] = useState<Form>({ type: initialType, fullName: '', organisation: '', email: '', phone: '', message: '', website: '' });
  const [errors, setErrors] = useState<Partial<Record<keyof Form, string>>>({});
  const [receipt, setReceipt] = useState<EnquiryReceipt | null>(null);
  const key = useRef(`enq-${crypto.randomUUID()}`);
  const submit = useSubmitEnquiry();
  const set = (k: keyof Form) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const v = validate(f);
    setErrors(v);
    if (Object.keys(v).length) {
      (e.currentTarget as HTMLFormElement).querySelector<HTMLElement>(`[name="${Object.keys(v)[0]}"]`)?.focus();
      return;
    }
    submit.mutate(
      { input: { ...f, planCode: plan, fleetSize: null }, key: key.current },
      { onSuccess: (r) => setReceipt(r) },
    );
  };

  if (receipt)
    return (
      <div role="status" className="rounded-card bg-success-soft p-6" data-testid="enquiry-received">
        <p className="flex items-center gap-2 text-base font-medium text-success-text">
          <CheckCircle2 className="h-5 w-5" aria-hidden />
          Enquiry recorded: {receipt.reference}
        </p>
        <p className="mt-2 text-sm leading-relaxed text-ink">
          Thank you. Your enquiry is stored with CHENGETA and our team will reply to {f.email.trim()}. Please keep the reference.
        </p>
        <p className="mt-2 text-sm leading-relaxed text-ink-subtle">No confirmation email is sent automatically.</p>
      </div>
    );

  return (
    <form className="grid gap-4 sm:grid-cols-2" onSubmit={onSubmit} noValidate aria-describedby="enquiry-note">
      <FormField label="Enquiry type" required className="sm:col-span-2">
        {(ids) => <Select id={ids.id} value={f.type} onChange={set('type')} options={ENQUIRY_TYPES.map((t) => ({ value: t, label: ENQUIRY_TYPE_LABEL[t] }))} />}
      </FormField>
      <FormField label="Full name" required error={errors.fullName}>
        {(ids) => <Input id={ids.id} name="fullName" aria-describedby={ids.describedBy} invalid={ids.invalid} value={f.fullName} onChange={set('fullName')} autoComplete="name" />}
      </FormField>
      <FormField label="Organisation" required error={errors.organisation}>
        {(ids) => <Input id={ids.id} name="organisation" aria-describedby={ids.describedBy} invalid={ids.invalid} value={f.organisation} onChange={set('organisation')} autoComplete="organization" />}
      </FormField>
      <FormField label="Business email" required error={errors.email}>
        {(ids) => <Input id={ids.id} name="email" type="email" aria-describedby={ids.describedBy} invalid={ids.invalid} value={f.email} onChange={set('email')} autoComplete="email" />}
      </FormField>
      <FormField label="Phone number" required error={errors.phone}>
        {(ids) => <Input id={ids.id} name="phone" type="tel" aria-describedby={ids.describedBy} invalid={ids.invalid} value={f.phone} onChange={set('phone')} autoComplete="tel" />}
      </FormField>
      <FormField label="Message" required error={errors.message} className="sm:col-span-2" hint={plan === 'enterprise' ? 'For a quotation, tell us roughly how many vehicles, users and entities you manage.' : undefined}>
        {(ids) => <Textarea id={ids.id} name="message" aria-describedby={ids.describedBy} invalid={ids.invalid} rows={5} value={f.message} onChange={set('message')} />}
      </FormField>
      {/* Spam trap: hidden from people and assistive technology. */}
      <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label>
          Website
          <input tabIndex={-1} autoComplete="off" value={f.website} onChange={set('website')} />
        </label>
      </div>
      <div className="sm:col-span-2">
        <Button type="submit" loading={submit.isPending}>
          Send enquiry
        </Button>
        {submit.isError && (
          <p role="alert" className="mt-3 text-sm text-danger-text">
            {errorMessage(submit.error)} Your message has not been recorded; please try again.
          </p>
        )}
        <p id="enquiry-note" className="mt-3 text-xs text-ink-subtle">
          We use these details only to reply to your enquiry. See the <Link to={ROUTES.privacy} className="underline">privacy notice</Link>.
        </p>
      </div>
    </form>
  );
}

export default function ContactPage() {
  useSeo(MARKETING_PAGES.contact);
  const { contactEmail, phone, responseTime, address } = siteConfig;
  return (
    <>
      <PageHero eyebrow="Contact" title="Talk to CHENGETA" body="Questions about CHENGETA Compliance, a product demonstration, an Enterprise quotation or an integration. Send us an enquiry and our team will reply." />
      <Section>
        <div className="grid gap-12 lg:grid-cols-[1fr_1.4fr]">
          <div className="space-y-6 text-sm">
            <ul className="space-y-4">
              {TOPICS.map((t) => (
                <li key={t.type}>
                  <p className="font-medium text-ink">{ENQUIRY_TYPE_LABEL[t.type]}</p>
                  <p className="mt-0.5 text-ink-subtle">{t.body}</p>
                </li>
              ))}
            </ul>
            {(contactEmail || phone || address || responseTime) && (
              <div className="space-y-3 border-t border-line pt-6">
                {contactEmail && (
                  <p className="flex items-center gap-3">
                    <Mail className="h-4 w-4 text-brand" aria-hidden />
                    <a href={`mailto:${contactEmail}`} className="text-brand underline-offset-2 hover:underline">{contactEmail}</a>
                  </p>
                )}
                {phone && (
                  <p className="flex items-center gap-3">
                    <Phone className="h-4 w-4 text-brand" aria-hidden />
                    <a href={`tel:${phone.replace(/\s+/g, '')}`} className="text-brand underline-offset-2 hover:underline">{phone}</a>
                  </p>
                )}
                {address && (
                  <address className="not-italic text-ink-subtle">
                    {address.streetAddress}
                    <br />
                    {address.locality}
                    {address.region ? `, ${address.region}` : ''}
                    <br />
                    {address.country}
                  </address>
                )}
                {responseTime && <p className="text-ink-subtle">We aim to reply within {responseTime}.</p>}
              </div>
            )}
            <div className="border-t border-line pt-6 text-ink-subtle">
              <p className="font-medium text-ink">Existing customers</p>
              <p className="mt-1">Signed-in users can open a support ticket from Help & Support inside the application.</p>
              <Link to={ROUTES.login} className="mt-2 inline-block text-brand underline-offset-2 hover:underline">
                Sign in
              </Link>
            </div>
          </div>
          <div className="relative">
            <EnquiryForm />
          </div>
        </div>
      </Section>
    </>
  );
}
