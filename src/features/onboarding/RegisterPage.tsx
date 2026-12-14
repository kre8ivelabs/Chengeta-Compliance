import { useMemo, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';
import { Check, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/app/contexts/AuthContext';
import { ROUTES } from '@/constants/routes';
import { isDemonstrationMode } from '@/config/env';
import { registrationService } from '@/services/commercialService';
import { ApiError, errorMessage } from '@/services/api/errors';
import { Button } from '@/components/ui/Button';
import { Card, CardBody } from '@/components/ui/Card';
import { FormField } from '@/components/forms/FormField';
import { Input } from '@/components/forms/Input';
import { PasswordInput } from '@/components/forms/PasswordInput';
import { Select } from '@/components/forms/Select';
import { Textarea } from '@/components/forms/Textarea';
import { Checkbox } from '@/components/forms/Checkbox';
import { INDUSTRIES, type Industry } from '@/types/settings';
import type { FleetSize } from '@/types/organisation';
import type { PlanCode, RegistrationInput } from '@/types/commercial';
import { ONBOARDING_STEPS } from '@/types/commercial';

const FLEET_SIZE_OPTIONS: { value: FleetSize; label: string }[] = [
  { value: 'small', label: 'Up to 10 vehicles' },
  { value: 'medium', label: '11 to 50 vehicles' },
  { value: 'large', label: '51 to 200 vehicles' },
  { value: 'enterprise', label: 'More than 200 vehicles' },
];
const TRIAL_PLANS: { value: PlanCode; label: string; hint: string }[] = [
  { value: 'starter', label: 'Starter', hint: 'Core compliance register for small fleets' },
  { value: 'professional', label: 'Professional', hint: 'Adds operations modules and reporting' },
  { value: 'business', label: 'Business', hint: 'Adds finance, intelligence and workflows' },
];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const STEPS = ONBOARDING_STEPS.slice(0, 6);

type Org = RegistrationInput['organisation'];
type Admin = RegistrationInput['administrator'];

const splitList = (s: string) =>
  s
    .split(/[\n,]/)
    .map((x) => x.trim())
    .filter(Boolean);

/** Client checks per step, for quick feedback. The service validates everything again. */
function validateStep(step: number, o: Org, a: Admin, lists: { departments: string; branches: string }, agreed: boolean, confirm: string): Record<string, string> {
  const e: Record<string, string> = {};
  if (step === 0) {
    if (o.legalName.trim().length < 3) e['organisation.legalName'] = 'Enter the registered name.';
    if (!/^[A-Za-z0-9]{2,4}$/.test(o.shortName.trim())) e['organisation.shortName'] = 'Use 2–4 letters or digits.';
  }
  if (step === 1 && splitList(lists.departments).length === 0) e['organisation.departments'] = 'Add at least one department.';
  if (step === 2) {
    if (!EMAIL.test(o.email.trim())) e['organisation.email'] = 'Enter a valid email address.';
    if (!o.city.trim()) e['organisation.city'] = 'Enter the city.';
  }
  if (step === 5) {
    if (!a.firstName.trim() || !a.lastName.trim()) e['administrator.firstName'] = 'Enter the administrator’s name.';
    if (!EMAIL.test(a.email.trim())) e['administrator.email'] = 'Enter a valid email address.';
    if (a.password.length < 12) e['administrator.password'] = 'Use at least 12 characters.';
    if (confirm !== a.password) e.confirm = 'The passwords do not match.';
    if (!agreed) e.agreed = 'Confirm you are authorised to register this organisation.';
  }
  return e;
}

const STEP_OF_FIELD: Record<string, number> = {
  'organisation.legalName': 0,
  'organisation.shortName': 0,
  'organisation.departments': 1,
  'organisation.email': 2,
  'organisation.city': 2,
  'administrator.firstName': 5,
  'administrator.email': 5,
  'administrator.password': 5,
};

export default function RegisterPage() {
  const { status, login } = useAuth();
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [org, setOrg] = useState<Org>({ legalName: '', tradingName: '', shortName: '', registrationNumber: '', taxNumber: '', industry: INDUSTRIES[0], address: '', city: '', country: 'Zimbabwe', phone: '', email: '', fleetSize: 'small', departments: [], branches: [] });
  const [lists, setLists] = useState({ departments: 'Operations\nFinance', branches: '' });
  const [admin, setAdmin] = useState<Admin>({ firstName: '', lastName: '', email: '', jobTitle: '', password: '' });
  const [confirm, setConfirm] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [plan, setPlan] = useState<PlanCode>('starter');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (status === 'authenticated' && !submitting) return <Navigate to={ROUTES.dashboard} replace />;

  const o = (k: keyof Org) => (v: string) => setOrg((s) => ({ ...s, [k]: v }));
  const ad = (k: keyof Admin) => (v: string) => setAdmin((s) => ({ ...s, [k]: v }));
  const err = (k: string) => errors[k];

  // One key per administrator email: a retried submission (double click, lost
  // response) returns the organisation already created instead of a duplicate.
  const adminEmail = admin.email.trim().toLowerCase();
  const idempotencyKey = useMemo(() => `reg-${adminEmail.length}-${crypto.randomUUID()}`, [adminEmail]);

  const next = () => {
    const e = validateStep(step, org, admin, lists, agreed, confirm);
    setErrors(e);
    if (Object.keys(e).length === 0) setStep((s) => s + 1);
  };

  const submit = async () => {
    const e = validateStep(5, org, admin, lists, agreed, confirm);
    setErrors(e);
    if (Object.keys(e).length) return;
    setFormError(null);
    setSubmitting(true);
    try {
      await registrationService.register({ organisation: { ...org, departments: splitList(lists.departments), branches: splitList(lists.branches) }, administrator: admin, planCode: plan }, idempotencyKey);
      await login({ email: admin.email.trim().toLowerCase(), password: admin.password, rememberMe: false });
      navigate(ROUTES.onboarding, { replace: true });
    } catch (x) {
      setSubmitting(false);
      if (x instanceof ApiError && x.details) {
        const fe = Object.fromEntries(Object.entries(x.details).map(([k, v]) => [k, v[0] ?? '']));
        setErrors(fe);
        const first = Object.keys(fe).map((k) => STEP_OF_FIELD[k]).filter((n): n is number => n != null);
        if (first.length) setStep(Math.min(...first));
      }
      setFormError(errorMessage(x));
    }
  };

  return (
    <div className="min-h-screen bg-workspace">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
          <span className="flex items-center gap-2 font-semibold text-brand">
            <ShieldCheck className="h-5 w-5" aria-hidden /> CHENGETA Compliance
          </span>
          <Link to={ROUTES.login} className="text-sm font-medium text-brand-secondary hover:underline">
            Already registered? Sign in
          </Link>
        </div>
      </header>
      <main className="mx-auto grid max-w-5xl gap-6 px-4 py-8 lg:grid-cols-[15rem_1fr]">
        <nav aria-label="Registration steps">
          <ol className="space-y-1">
            {STEPS.map((label, i) => (
              <li key={label} aria-current={i === step ? 'step' : undefined} className={`flex items-center gap-2 rounded-md px-3 py-2 text-sm ${i === step ? 'bg-white font-semibold text-ink shadow-sm' : i < step ? 'text-ink-secondary' : 'text-ink-muted'}`}>
                <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs ${i < step ? 'bg-success text-white' : i === step ? 'bg-brand text-white' : 'border border-line bg-white'}`}>{i < step ? <Check className="h-3.5 w-3.5" aria-hidden /> : i + 1}</span>
                {label}
                {i < step && <span className="sr-only">(completed)</span>}
              </li>
            ))}
          </ol>
          <p className="mt-4 px-3 text-xs text-ink-muted">Steps 7 to 11 (inviting users, subscription, vehicle import, compliance set-up and checklist) follow once you are signed in.</p>
        </nav>

        <Card>
          <CardBody className="space-y-5">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-ink-muted">
                Step {step + 1} of 11
              </p>
              <h1 className="text-xl font-semibold text-ink">{STEPS[step]}</h1>
            </div>
            {isDemonstrationMode && (
              <p className="rounded-md border border-warning-soft bg-warning-soft px-3 py-2 text-sm text-warning-text">
                Demonstration environment: the organisation is kept in this browser only and no email is sent.
              </p>
            )}

            {step === 0 && (
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="Registered company name" required className="sm:col-span-2" error={err('organisation.legalName')}>
                  {(ids) => <Input id={ids.id} invalid={ids.invalid} aria-describedby={ids.describedBy} value={org.legalName} onChange={(e) => o('legalName')(e.target.value)} autoComplete="organization" />}
                </FormField>
                <FormField label="Trading name" hint="If different from the registered name.">
                  {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} value={org.tradingName} onChange={(e) => o('tradingName')(e.target.value)} />}
                </FormField>
                <FormField label="Short code" required hint="2–4 letters or digits, shown in the app." error={err('organisation.shortName')}>
                  {(ids) => <Input id={ids.id} invalid={ids.invalid} aria-describedby={ids.describedBy} maxLength={4} value={org.shortName} onChange={(e) => o('shortName')(e.target.value.toUpperCase())} />}
                </FormField>
                <FormField label="Company registration number">{(ids) => <Input id={ids.id} value={org.registrationNumber} onChange={(e) => o('registrationNumber')(e.target.value)} />}</FormField>
                <FormField label="Tax number (BP / TIN)">{(ids) => <Input id={ids.id} value={org.taxNumber} onChange={(e) => o('taxNumber')(e.target.value)} />}</FormField>
              </div>
            )}

            {step === 1 && (
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="Departments" required hint="One per line. Vehicles and drivers are assigned to these." error={err('organisation.departments')}>
                  {(ids) => <Textarea id={ids.id} invalid={ids.invalid} aria-describedby={ids.describedBy} rows={5} value={lists.departments} onChange={(e) => setLists((s) => ({ ...s, departments: e.target.value }))} />}
                </FormField>
                <FormField label="Branches or depots" hint="One per line. Optional.">
                  {(ids) => <Textarea id={ids.id} aria-describedby={ids.describedBy} rows={5} value={lists.branches} onChange={(e) => setLists((s) => ({ ...s, branches: e.target.value }))} />}
                </FormField>
              </div>
            )}

            {step === 2 && (
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="Company email" required error={err('organisation.email')}>
                  {(ids) => <Input id={ids.id} type="email" invalid={ids.invalid} aria-describedby={ids.describedBy} value={org.email} onChange={(e) => o('email')(e.target.value)} />}
                </FormField>
                <FormField label="Phone">{(ids) => <Input id={ids.id} type="tel" value={org.phone} onChange={(e) => o('phone')(e.target.value)} />}</FormField>
                <FormField label="Physical address" className="sm:col-span-2">
                  {(ids) => <Input id={ids.id} value={org.address} onChange={(e) => o('address')(e.target.value)} autoComplete="street-address" />}
                </FormField>
                <FormField label="City" required error={err('organisation.city')}>
                  {(ids) => <Input id={ids.id} invalid={ids.invalid} aria-describedby={ids.describedBy} value={org.city} onChange={(e) => o('city')(e.target.value)} />}
                </FormField>
                <FormField label="Country">{(ids) => <Input id={ids.id} value={org.country} onChange={(e) => o('country')(e.target.value)} />}</FormField>
              </div>
            )}

            {step === 3 && (
              <FormField label="Industry" hint="Used to suggest the compliance requirements that usually apply. You can change them later.">
                {(ids) => <Select id={ids.id} aria-describedby={ids.describedBy} value={org.industry} onChange={(e) => o('industry')(e.target.value as Industry)} options={INDUSTRIES.map((x) => ({ value: x, label: x }))} />}
              </FormField>
            )}

            {step === 4 && (
              <div className="space-y-4">
                <FormField label="Fleet size">{(ids) => <Select id={ids.id} value={org.fleetSize} onChange={(e) => o('fleetSize')(e.target.value as FleetSize)} options={FLEET_SIZE_OPTIONS} />}</FormField>
                <fieldset>
                  <legend className="text-sm font-medium text-ink">Plan for your free trial</legend>
                  <p className="text-xs text-ink-secondary">Current prices and limits are shown under Subscription after you sign in. Nothing is charged during the trial. Enterprise is arranged with CHENGETA directly.</p>
                  <div className="mt-2 grid gap-2 sm:grid-cols-3">
                    {TRIAL_PLANS.map((p) => (
                      <label key={p.value} className={`cursor-pointer rounded-card border p-3 text-sm ${plan === p.value ? 'border-brand-secondary bg-brand-light' : 'border-line bg-white'}`}>
                        <input type="radio" name="plan" className="sr-only" value={p.value} checked={plan === p.value} onChange={() => setPlan(p.value)} />
                        <span className="block font-semibold text-ink">{p.label}</span>
                        <span className="block text-xs text-ink-secondary">{p.hint}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              </div>
            )}

            {step === 5 && (
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="First name" required error={err('administrator.firstName')}>
                  {(ids) => <Input id={ids.id} invalid={ids.invalid} aria-describedby={ids.describedBy} value={admin.firstName} onChange={(e) => ad('firstName')(e.target.value)} autoComplete="given-name" />}
                </FormField>
                <FormField label="Last name" required>{(ids) => <Input id={ids.id} value={admin.lastName} onChange={(e) => ad('lastName')(e.target.value)} autoComplete="family-name" />}</FormField>
                <FormField label="Work email" required error={err('administrator.email')}>
                  {(ids) => <Input id={ids.id} type="email" invalid={ids.invalid} aria-describedby={ids.describedBy} value={admin.email} onChange={(e) => ad('email')(e.target.value)} autoComplete="email" />}
                </FormField>
                <FormField label="Job title">{(ids) => <Input id={ids.id} value={admin.jobTitle} onChange={(e) => ad('jobTitle')(e.target.value)} autoComplete="organization-title" />}</FormField>
                <FormField label="Password" required hint="At least 12 characters." error={err('administrator.password')}>
                  {(ids) => <PasswordInput id={ids.id} invalid={ids.invalid} aria-describedby={ids.describedBy} value={admin.password} onChange={(e) => ad('password')(e.target.value)} autoComplete="new-password" />}
                </FormField>
                <FormField label="Confirm password" required error={err('confirm')}>
                  {(ids) => <PasswordInput id={ids.id} invalid={ids.invalid} aria-describedby={ids.describedBy} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />}
                </FormField>
                <div className="sm:col-span-2">
                  <Checkbox label="I am authorised to register this organisation, and I understand CHENGETA keeps compliance records and does not replace any regulatory authority, insurer or payment provider." checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
                  {err('agreed') && (
                    <p role="alert" className="mt-1 text-xs font-medium text-danger-text">
                      {err('agreed')}
                    </p>
                  )}
                </div>
              </div>
            )}

            {formError && (
              <p role="alert" className="text-sm font-medium text-danger-text">
                {formError}
              </p>
            )}

            <div className="flex justify-between border-t border-line pt-4">
              <Button variant="secondary" disabled={step === 0 || submitting} onClick={() => setStep((s) => s - 1)}>
                Back
              </Button>
              {step < 5 ? (
                <Button onClick={next}>Continue</Button>
              ) : (
                <Button loading={submitting} onClick={() => void submit()}>
                  Create organisation
                </Button>
              )}
            </div>
          </CardBody>
        </Card>
      </main>
    </div>
  );
}
