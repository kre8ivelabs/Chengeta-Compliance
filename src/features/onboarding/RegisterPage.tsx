import { useMemo, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { Check } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/app/contexts/AuthContext';
import { homeFor } from '@/app/workspace';
import { ROUTES } from '@/constants/routes';
import { isDemonstrationMode } from '@/config/env';
import { registrationService } from '@/services/commercialService';
import { publicService } from '@/services/trialService';
import { ApiError, errorMessage } from '@/services/api/errors';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/forms/FormField';
import { Input } from '@/components/forms/Input';
import { PasswordInput } from '@/components/forms/PasswordInput';
import { Select } from '@/components/forms/Select';
import { Checkbox } from '@/components/forms/Checkbox';
import { INDUSTRIES, type Industry } from '@/types/settings';
import type { FleetSize } from '@/types/organisation';
import type { PlanCode, RegistrationInput } from '@/types/commercial';
import { MARKETING_PAGES, useSeo } from '@/features/marketing/seo';
import { DEFAULT_TRIAL_DAYS } from '@/domain/trial';
import { cn } from '@/utils/cn';

const FLEET_SIZE_OPTIONS: { value: FleetSize; label: string }[] = [
  { value: 'small', label: '1 to 10 vehicles' },
  { value: 'medium', label: '11 to 50 vehicles' },
  { value: 'large', label: '51 to 200 vehicles' },
  { value: 'enterprise', label: 'More than 200 vehicles' },
];
const COUNTRIES = ['Zimbabwe', 'Botswana', 'Mozambique', 'South Africa', 'Zambia', 'Malawi', 'Namibia', 'Other'];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const STEPS = ['Your organisation', 'Your administrator account'];
const SELF_SERVICE: PlanCode[] = ['starter', 'professional', 'business'];

interface OrgForm {
  legalName: string;
  industry: Industry;
  country: string;
  email: string;
  phone: string;
  fleetSize: FleetSize;
}
interface AdminForm {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
}

/** Quick checks for feedback. The server validates everything again with the same rules. */
function validate(step: number, o: OrgForm, a: AdminForm, confirm: string, agreed: boolean): Record<string, string> {
  const e: Record<string, string> = {};
  if (step === 0) {
    if (o.legalName.trim().length < 3) e['organisation.legalName'] = 'Enter the registered name of the organisation.';
    if (!EMAIL.test(o.email.trim())) e['organisation.email'] = 'Enter a valid business email address.';
    if (o.phone.trim() && !/^[+()\d\s-]{6,40}$/.test(o.phone.trim())) e['organisation.phone'] = 'Enter a valid telephone number.';
  }
  if (step === 1) {
    if (!a.firstName.trim()) e['administrator.firstName'] = 'Enter your first name.';
    if (!a.lastName.trim()) e['administrator.lastName'] = 'Enter your last name.';
    if (!EMAIL.test(a.email.trim())) e['administrator.email'] = 'Enter a valid work email address.';
    if (a.password.length < 12) e['administrator.password'] = 'Use at least 12 characters.';
    if (confirm !== a.password) e.confirm = 'The passwords do not match.';
    if (!agreed) e.agreed = 'Confirm that you may register this organisation and accept the terms.';
  }
  return e;
}

const STEP_OF_FIELD = (k: string) => (k.startsWith('organisation.') ? 0 : 1);

/**
 * Free-trial registration. Uses the existing registration API: it creates the
 * organisation and its administrator, and the trial starts only when the
 * administrator confirms their email address.
 */
export default function RegisterPage() {
  useSeo(MARKETING_PAGES.register);
  const { status, user } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const requested = params.get('plan') as PlanCode | null;
  const [step, setStep] = useState(0);
  const [org, setOrg] = useState<OrgForm>({ legalName: '', industry: INDUSTRIES[0], country: 'Zimbabwe', email: '', phone: '', fleetSize: 'small' });
  const [admin, setAdmin] = useState<AdminForm>({ firstName: '', lastName: '', email: '', password: '' });
  const [confirm, setConfirm] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [plan, setPlan] = useState<PlanCode>(requested && SELF_SERVICE.includes(requested) ? requested : 'professional');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const plans = useQuery({ queryKey: ['public-plans'], queryFn: () => publicService.plans(), staleTime: 300_000 });
  const trialPlans = (plans.data ?? []).filter((p) => p.selfServiceTrial);
  const trialDays = trialPlans.find((p) => p.code === plan)?.trialDays ?? DEFAULT_TRIAL_DAYS;
  const heading = useRef<HTMLHeadingElement>(null);

  // One key per administrator email: a retried submission (double click, lost
  // response) returns the registration already made instead of a duplicate.
  const adminEmail = admin.email.trim().toLowerCase();
  const idempotencyKey = useMemo(() => `reg-${adminEmail.length}-${crypto.randomUUID()}`, [adminEmail]);

  if (status === 'authenticated' && !submitting) return <Navigate to={homeFor(user)} replace />;

  const o = <K extends keyof OrgForm>(k: K) => (v: OrgForm[K]) => setOrg((s) => ({ ...s, [k]: v }));
  const ad = (k: keyof AdminForm) => (v: string) => setAdmin((s) => ({ ...s, [k]: v }));
  const err = (k: string) => errors[k];
  const goTo = (n: number) => {
    setStep(n);
    requestAnimationFrame(() => heading.current?.focus());
  };

  const next = () => {
    const e = validate(0, org, admin, confirm, agreed);
    setErrors(e);
    if (Object.keys(e).length === 0) {
      if (!admin.email) setAdmin((s) => ({ ...s, email: org.email.trim() }));
      goTo(1);
    }
  };

  const submit = async () => {
    if (submitting) return;
    const e = { ...validate(0, org, admin, confirm, agreed), ...validate(1, org, admin, confirm, agreed) };
    setErrors(e);
    if (Object.keys(e).length) {
      goTo(Math.min(...Object.keys(e).map(STEP_OF_FIELD)));
      return;
    }
    setFormError(null);
    setSubmitting(true);
    const input: RegistrationInput = {
      organisation: { legalName: org.legalName.trim(), tradingName: '', registrationNumber: '', taxNumber: '', industry: org.industry, address: '', city: '', country: org.country, phone: org.phone.trim(), email: org.email.trim(), fleetSize: org.fleetSize, departments: [], branches: [] },
      administrator: { firstName: admin.firstName.trim(), lastName: admin.lastName.trim(), email: adminEmail, jobTitle: '', password: admin.password },
      planCode: plan,
      acceptedTerms: true,
    };
    try {
      const res = await registrationService.register(input, idempotencyKey);
      navigate(ROUTES.registerVerify, { replace: true, state: { email: adminEmail, organisation: res.organisation.name, link: res.verification?.link ?? null, trialDays: res.activation?.trialDays ?? trialDays, replayed: !!res.replayed } });
    } catch (x) {
      setSubmitting(false);
      if (x instanceof ApiError && x.details) {
        const fe = Object.fromEntries(Object.entries(x.details).map(([k, v]) => [k, v[0] ?? '']));
        setErrors(fe);
        const steps = Object.keys(fe).map(STEP_OF_FIELD);
        if (steps.length) goTo(Math.min(...steps));
      }
      setFormError(errorMessage(x));
    }
  };

  return (
    <div className="bg-workspace">
      <div className="mx-auto grid max-w-6xl gap-10 px-5 py-12 md:py-16 lg:grid-cols-[1fr_22rem]">
        <div className="rounded-card bg-white p-6 shadow-card md:p-8">
          <ol className="flex flex-wrap items-center gap-x-6 gap-y-2" aria-label="Registration steps">
            {STEPS.map((label, i) => (
              <li key={label} aria-current={i === step ? 'step' : undefined} className={cn('flex items-center gap-2 text-sm', i === step ? 'font-medium text-ink' : 'text-ink-subtle')}>
                <span className={cn('flex h-6 w-6 items-center justify-center rounded-full text-xs', i < step ? 'bg-success text-white' : i === step ? 'bg-brand text-white' : 'bg-workspace text-ink-subtle')}>{i < step ? <Check className="h-3.5 w-3.5" aria-hidden /> : i + 1}</span>
                {label}
                {i < step && <span className="sr-only">(completed)</span>}
              </li>
            ))}
          </ol>
          <h1 ref={heading} tabIndex={-1} className="mt-6 text-2xl font-semibold tracking-tight text-ink outline-none">
            {step === 0 ? 'Experience Complete Fleet Compliance Control for 14 Days.' : 'Create your administrator account'}
          </h1>
          <p className="mt-1 text-sm text-ink-subtle">{step === 0 ? 'Explore CHENGETA Compliance with no credit card required. Tell us about your organisation; it takes about two minutes.' : 'You will be the Organisation Administrator and can invite your team once your email is confirmed.'}</p>
          {isDemonstrationMode && (
            <p className="mt-4 rounded-md bg-warning-soft px-3 py-2 text-sm text-warning-text">Demonstration environment: the organisation is kept in this browser only and no email is sent.</p>
          )}

          <form
            className="mt-6"
            noValidate
            onSubmit={(ev) => {
              ev.preventDefault();
              if (step === 0) next();
              else void submit();
            }}
          >
            {step === 0 && (
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="Organisation legal name" required className="sm:col-span-2" error={err('organisation.legalName')}>
                  {(ids) => <Input id={ids.id} invalid={ids.invalid} aria-describedby={ids.describedBy} value={org.legalName} onChange={(e) => o('legalName')(e.target.value)} autoComplete="organization" />}
                </FormField>
                <FormField label="Organisation type" required>
                  {(ids) => <Select id={ids.id} value={org.industry} onChange={(e) => o('industry')(e.target.value as Industry)} options={INDUSTRIES.map((x) => ({ value: x, label: x }))} />}
                </FormField>
                <FormField label="Country" required>
                  {(ids) => <Select id={ids.id} value={org.country} onChange={(e) => o('country')(e.target.value)} options={COUNTRIES.map((x) => ({ value: x, label: x }))} />}
                </FormField>
                <FormField label="Business email" required error={err('organisation.email')}>
                  {(ids) => <Input id={ids.id} type="email" invalid={ids.invalid} aria-describedby={ids.describedBy} value={org.email} onChange={(e) => o('email')(e.target.value)} autoComplete="email" />}
                </FormField>
                <FormField label="Business telephone" error={err('organisation.phone')}>
                  {(ids) => <Input id={ids.id} type="tel" invalid={ids.invalid} aria-describedby={ids.describedBy} value={org.phone} onChange={(e) => o('phone')(e.target.value)} autoComplete="tel" />}
                </FormField>
                <FormField label="Fleet size" required>
                  {(ids) => <Select id={ids.id} value={org.fleetSize} onChange={(e) => o('fleetSize')(e.target.value as FleetSize)} options={FLEET_SIZE_OPTIONS} />}
                </FormField>
                <fieldset className="sm:col-span-2">
                  <legend className="text-sm font-medium text-ink">Plan for your trial</legend>
                  <p className="text-xs text-ink-subtle">Your trial includes the modules of the plan you choose. You can change plan at any time. Enterprise is arranged with CHENGETA directly.</p>
                  <div className="mt-2 grid gap-2 sm:grid-cols-3">
                    {(trialPlans.length ? trialPlans : SELF_SERVICE.map((c) => ({ code: c, name: c[0]!.toUpperCase() + c.slice(1), description: '' }))).map((p) => (
                      <label key={p.code} className={cn('cursor-pointer rounded-md border p-3 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-secondary', plan === p.code ? 'border-brand-secondary bg-brand-light' : 'border-line bg-white hover:border-brand-300')}>
                        <input type="radio" name="plan" className="sr-only" value={p.code} checked={plan === p.code} onChange={() => setPlan(p.code as PlanCode)} />
                        <span className="block font-medium text-ink">{p.name}</span>
                        {p.description && <span className="mt-0.5 block text-xs text-ink-subtle">{p.description}</span>}
                      </label>
                    ))}
                  </div>
                  <Link to={ROUTES.pricing} className="mt-2 inline-block text-xs text-brand underline-offset-2 hover:underline">
                    Compare plans and modules
                  </Link>
                </fieldset>
              </div>
            )}

            {step === 1 && (
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="First name" required error={err('administrator.firstName')}>
                  {(ids) => <Input id={ids.id} invalid={ids.invalid} aria-describedby={ids.describedBy} value={admin.firstName} onChange={(e) => ad('firstName')(e.target.value)} autoComplete="given-name" />}
                </FormField>
                <FormField label="Last name" required error={err('administrator.lastName')}>
                  {(ids) => <Input id={ids.id} invalid={ids.invalid} aria-describedby={ids.describedBy} value={admin.lastName} onChange={(e) => ad('lastName')(e.target.value)} autoComplete="family-name" />}
                </FormField>
                <FormField label="Work email" required className="sm:col-span-2" hint="We send the confirmation link here. Your trial starts when you confirm it." error={err('administrator.email')}>
                  {(ids) => <Input id={ids.id} type="email" invalid={ids.invalid} aria-describedby={ids.describedBy} value={admin.email} onChange={(e) => ad('email')(e.target.value)} autoComplete="email" />}
                </FormField>
                <FormField label="Password" required hint="At least 12 characters." error={err('administrator.password')}>
                  {(ids) => <PasswordInput id={ids.id} invalid={ids.invalid} aria-describedby={ids.describedBy} value={admin.password} onChange={(e) => ad('password')(e.target.value)} autoComplete="new-password" />}
                </FormField>
                <FormField label="Confirm password" required error={err('confirm')}>
                  {(ids) => <PasswordInput id={ids.id} invalid={ids.invalid} aria-describedby={ids.describedBy} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />}
                </FormField>
                <div className="sm:col-span-2">
                  <Checkbox
                    label={
                      <>
                        I am authorised to register this organisation and accept the{' '}
                        <Link to={ROUTES.terms} className="text-brand underline-offset-2 hover:underline" target="_blank">
                          terms of use
                        </Link>{' '}
                        and{' '}
                        <Link to={ROUTES.privacy} className="text-brand underline-offset-2 hover:underline" target="_blank">
                          privacy notice
                        </Link>
                        . I understand CHENGETA keeps compliance records and does not replace any authority, insurer or payment provider.
                      </>
                    }
                    checked={agreed}
                    onChange={(e) => setAgreed(e.target.checked)}
                  />
                  {err('agreed') && (
                    <p role="alert" className="mt-1 text-xs font-medium text-danger-text">
                      {err('agreed')}
                    </p>
                  )}
                </div>
              </div>
            )}

            {formError && (
              <p role="alert" className="mt-5 rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-text">
                {formError}
                {errors['administrator.email'] && (
                  <>
                    {' '}
                    <Link to={ROUTES.login} className="font-medium underline">
                      Sign in
                    </Link>
                  </>
                )}
              </p>
            )}

            <div className="mt-6 flex items-center justify-between border-t border-line pt-5">
              {step === 0 ? (
                <Link to={ROUTES.login} className="text-sm text-brand underline-offset-2 hover:underline">
                  Already registered? Sign in
                </Link>
              ) : (
                <Button variant="secondary" disabled={submitting} onClick={() => goTo(0)}>
                  Back
                </Button>
              )}
              {step === 0 ? (
                <Button type="submit">Continue</Button>
              ) : (
                <Button type="submit" loading={submitting}>
                  Create organisation
                </Button>
              )}
            </div>
          </form>
        </div>

        <aside className="space-y-6 text-sm text-ink-subtle">
          <div>
            <h2 className="text-base font-medium text-ink">What happens next</h2>
            <ol className="mt-3 space-y-3">
              <li><span className="font-medium text-ink">1. Confirm your email.</span> We send a link to your work email. It expires, and can be sent again.</li>
              <li><span className="font-medium text-ink">2. Your trial starts.</span> {trialDays} days from the moment you confirm, on the plan you chose. The end date is set by our server.</li>
              <li><span className="font-medium text-ink">3. Set up your organisation.</span> Sign in, follow the onboarding checklist, invite your team and import your fleet.</li>
            </ol>
          </div>
          <ul className="space-y-1.5 border-t border-line pt-5">
            <li>No credit card required.</li>
            <li>Nothing is charged automatically.</li>
            <li>Your data is kept if the trial ends.</li>
          </ul>
        </aside>
      </div>
    </div>
  );
}
