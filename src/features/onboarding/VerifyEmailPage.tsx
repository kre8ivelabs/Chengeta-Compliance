import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';
import { useMutation } from '@tanstack/react-query';
import { CircleCheck, Hourglass, Link2Off, Loader2, MailCheck } from 'lucide-react';
import { authService } from '@/services/auth/authService';
import { errorMessage } from '@/services/api/errors';
import { ROUTES } from '@/constants/routes';
import { isDemonstrationMode } from '@/config/env';
import { ButtonLink } from '@/components/ui/ButtonLink';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/forms/Input';
import { AuthAlert, AuthLayout } from '@/features/auth/components/AuthLayout';
import { AuthStatus } from '@/features/auth/components/AuthStatus';
import { formatLocalDateTime } from './trialFormat';

interface RegisteredState {
  email?: string;
  organisation?: string;
  link?: string | null;
  trialDays?: number;
  replayed?: boolean;
}

/** After registration: "check your email", with a way to ask for a new link. */
function CheckEmail({ state }: { state: RegisteredState }) {
  const [email, setEmail] = useState(state.email ?? '');
  const resend = useMutation({ mutationFn: (e: string) => authService.resendVerificationFor(e) });
  const link = resend.data?.link ?? state.link ?? null;
  // A link is returned only by a development server without an email provider, or by the demonstration.
  const local = link ? link.replace(/^https?:\/\/[^/]+/, '') : null;
  return (
    <AuthLayout title="Confirm your email address" subtitle={state.organisation ? `${state.organisation} is registered. One step to go.` : undefined}>
      <AuthStatus icon={<MailCheck className="h-6 w-6" />}>
        <p>
          We have recorded a confirmation link for <strong className="text-white">{state.email ?? 'your work email'}</strong>. Open it to activate your organisation. Your {state.trialDays ?? 14}-day free trial starts the moment you confirm, not before.
        </p>
        <p className="mt-2">The link expires. If it has, or it has not arrived, ask for a new one below.</p>
      </AuthStatus>
      {local && (
        <AuthAlert tone="info">
          {isDemonstrationMode ? 'Demonstration: no email is sent.' : 'No email provider is configured on this server, so the email was not sent.'}{' '}
          <Link to={local} className="font-medium underline">
            Open the confirmation link
          </Link>
        </AuthAlert>
      )}
      <form
        className="mt-6 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (email.trim()) resend.mutate(email.trim());
        }}
      >
        <label htmlFor="resend-email" className="sr-only">
          Work email
        </label>
        <Input id="resend-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" placeholder="Work email" className="bg-white" />
        <Button type="submit" variant="inverse" loading={resend.isPending}>
          Send a new link
        </Button>
      </form>
      {resend.isSuccess && <AuthAlert tone="info">If an unconfirmed registration exists for that address, a confirmation link has been recorded (at most one new link every two minutes). Use the most recent link.</AuthAlert>}
      {resend.isError && <AuthAlert tone="error">{errorMessage(resend.error)}</AuthAlert>}
      <p className="mt-8 text-sm text-white/80">
        Already confirmed?{' '}
        <Link to={ROUTES.login} className="font-medium text-white underline">
          Sign in
        </Link>
      </p>
    </AuthLayout>
  );
}

/** Opens the confirmation link: confirms the email and, for a new organisation, starts the free trial (server decision). */
export default function VerifyEmailPage() {
  const [params] = useSearchParams();
  const location = useLocation();
  const token = params.get('token') ?? '';
  const activation = useMutation({ mutationFn: (t: string) => authService.activateAccount(t) });
  const { mutate } = activation;
  // A link is single-use: send it once, even when React runs effects twice in development.
  const sent = useRef<string | null>(null);

  useEffect(() => {
    if (token && sent.current !== token) {
      sent.current = token;
      mutate(token);
    }
  }, [token, mutate]);

  if (!token) return <CheckEmail state={(location.state as RegisteredState | null) ?? {}} />;

  if (activation.isError) {
    return (
      <AuthLayout title="Activation failed">
        <AuthStatus icon={<Link2Off className="h-6 w-6" />} tone="danger">
          {errorMessage(activation.error)}
        </AuthStatus>
        <ButtonLink to={ROUTES.registerVerify} variant="inverse" className="mt-6">
          Ask for a new link
        </ButtonLink>
      </AuthLayout>
    );
  }

  if (activation.isSuccess) {
    const org = activation.data.organisation;
    if (org?.status === 'pending_review') {
      return (
        <AuthLayout title="Email confirmed">
          <AuthStatus icon={<Hourglass className="h-6 w-6" />}>
            Thank you. Before the free trial starts, CHENGETA reviews this registration. Your details are kept, and CHENGETA will contact you. Nothing is charged.
          </AuthStatus>
          <ButtonLink to={ROUTES.contact} variant="inverse" className="mt-6">
            Contact CHENGETA
          </ButtonLink>
        </AuthLayout>
      );
    }
    if (org?.trial) {
      return (
        <AuthLayout title="Your free trial has started">
          <AuthStatus icon={<CircleCheck className="h-6 w-6" />} tone="success">
            <p>
              Your organisation is active on the <strong className="text-white">{org.trial.planName}</strong> plan for {org.trial.days} days.
            </p>
            <p className="mt-2" data-testid="trial-dates">
              Started {formatLocalDateTime(org.trial.startsAt)}. Ends {formatLocalDateTime(org.trial.endsAt)} (your time).
            </p>
            <p className="mt-2">Sign in to set up your organisation. No payment card is needed.</p>
          </AuthStatus>
          <ButtonLink to={ROUTES.login} state={{ from: ROUTES.onboarding }} variant="inverse" className="mt-6">
            Sign in and start onboarding
          </ButtonLink>
        </AuthLayout>
      );
    }
    return (
      <AuthLayout title="Account activated">
        <AuthStatus icon={<CircleCheck className="h-6 w-6" />} tone="success">
          Your email address is confirmed. You can now sign in.
        </AuthStatus>
        <ButtonLink to={ROUTES.login} variant="inverse" className="mt-6">
          Continue to sign in
        </ButtonLink>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Activating your account">
      <AuthStatus icon={<Loader2 className="h-6 w-6 animate-spin" />}>Please wait while we confirm your link…</AuthStatus>
    </AuthLayout>
  );
}
