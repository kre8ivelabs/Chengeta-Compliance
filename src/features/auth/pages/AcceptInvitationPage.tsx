import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { CircleCheck, Link2Off, Loader2 } from 'lucide-react';
import { acceptInvitationSchema, type AcceptInvitationValues } from '@/schemas/auth';
import { authService } from '@/services/auth/authService';
import { errorMessage } from '@/services/api/errors';
import { ROUTES } from '@/constants/routes';
import { ROLE_LABEL } from '@/constants/labels';
import { formatDate } from '@/utils/format';
import { FormField } from '@/components/forms/FormField';
import { Input } from '@/components/forms/Input';
import { PasswordInput } from '@/components/forms/PasswordInput';
import { Checkbox } from '@/components/forms/Checkbox';
import { Button } from '@/components/ui/Button';
import { ButtonLink } from '@/components/ui/ButtonLink';
import { AuthAlert, AuthLayout } from '../components/AuthLayout';
import { AuthStatus } from '../components/AuthStatus';
import { PasswordChecklist } from '../components/PasswordChecklist';

export default function AcceptInvitationPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [done, setDone] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const invitation = useQuery({
    queryKey: ['invitation', token],
    queryFn: () => authService.getInvitation(token),
    enabled: !!token,
    retry: false,
  });

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<AcceptInvitationValues>({
    resolver: zodResolver(acceptInvitationSchema),
    defaultValues: { firstName: '', lastName: '', password: '', confirmPassword: '', acceptTerms: false as unknown as true },
  });

  if (!token || invitation.isError) {
    return (
      <AuthLayout title="Invitation not valid">
        <AuthStatus icon={<Link2Off className="h-6 w-6" />} tone="danger">
          This invitation link is invalid, has already been used or has expired. Ask your organisation administrator to send a new invitation.
        </AuthStatus>
        <ButtonLink to={ROUTES.login} variant="inverse" className="mt-6">Go to sign in</ButtonLink>
      </AuthLayout>
    );
  }

  if (invitation.isLoading || !invitation.data) {
    return (
      <AuthLayout title="Checking your invitation…">
        <Loader2 className="h-6 w-6 animate-spin text-white/80" aria-label="Loading" />
      </AuthLayout>
    );
  }

  const inv = invitation.data;

  if (done) {
    return (
      <AuthLayout title="Your account is ready">
        <AuthStatus icon={<CircleCheck className="h-6 w-6" />} tone="success">
          You have joined <span className="font-medium text-white">{inv.organisationName}</span> as {ROLE_LABEL[inv.role]}. Sign in to get started.
        </AuthStatus>
        <ButtonLink to={ROUTES.login} variant="inverse" className="mt-6">Continue to sign in</ButtonLink>
      </AuthLayout>
    );
  }

  const onSubmit = handleSubmit(async (v) => {
    setFormError(null);
    try {
      await authService.acceptInvitation({ token, firstName: v.firstName, lastName: v.lastName, password: v.password });
      setDone(true);
    } catch (e) {
      setFormError(errorMessage(e));
    }
  });

  return (
    <AuthLayout title="Accept your invitation" subtitle={`${inv.invitedBy} invited you to join ${inv.organisationName}.`}>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        {formError && <AuthAlert tone="error">{formError}</AuthAlert>}
        <AuthAlert tone="info">
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
            <dt className="text-white/70">Email</dt>
            <dd className="font-medium">{inv.email}</dd>
            <dt className="text-white/70">Role</dt>
            <dd className="font-medium">{ROLE_LABEL[inv.role]}</dd>
            <dt className="text-white/70">Expires</dt>
            <dd>{formatDate(inv.expiresAt)}</dd>
          </dl>
        </AuthAlert>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="First name" error={errors.firstName?.message} appearance="onBrand">
            {({ id, describedBy, invalid }) => (
              <Input id={id} autoComplete="given-name" appearance="onBrand" aria-describedby={describedBy} invalid={invalid} {...register('firstName')} />
            )}
          </FormField>
          <FormField label="Last name" error={errors.lastName?.message} appearance="onBrand">
            {({ id, describedBy, invalid }) => (
              <Input id={id} autoComplete="family-name" appearance="onBrand" aria-describedby={describedBy} invalid={invalid} {...register('lastName')} />
            )}
          </FormField>
        </div>
        <FormField label="Create password" error={errors.password?.message} appearance="onBrand">
          {({ id, describedBy, invalid }) => (
            <PasswordInput id={id} autoComplete="new-password" appearance="onBrand" aria-describedby={describedBy} invalid={invalid} {...register('password')} />
          )}
        </FormField>
        <PasswordChecklist value={watch('password')} />
        <FormField label="Confirm password" error={errors.confirmPassword?.message} appearance="onBrand">
          {({ id, describedBy, invalid }) => (
            <PasswordInput id={id} autoComplete="new-password" appearance="onBrand" aria-describedby={describedBy} invalid={invalid} {...register('confirmPassword')} />
          )}
        </FormField>
        <div>
          <Checkbox appearance="onBrand" label="I accept the CHENGETA Compliance terms of use and privacy notice" {...register('acceptTerms')} />
          {errors.acceptTerms && <p role="alert" className="mt-1 text-2xs font-medium text-[#FFD9D9]">{errors.acceptTerms.message}</p>}
        </div>
        <Button type="submit" variant="inverse" size="lg" className="w-full" loading={isSubmitting}>
          Create account
        </Button>
      </form>
    </AuthLayout>
  );
}
