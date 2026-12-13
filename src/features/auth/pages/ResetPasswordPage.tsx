import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { CircleCheck, Link2Off } from 'lucide-react';
import { resetPasswordSchema, type ResetPasswordValues } from '@/schemas/auth';
import { authService } from '@/services/auth/authService';
import { errorMessage } from '@/services/api/errors';
import { ROUTES } from '@/constants/routes';
import { FormField } from '@/components/forms/FormField';
import { PasswordInput } from '@/components/forms/PasswordInput';
import { Button } from '@/components/ui/Button';
import { ButtonLink } from '@/components/ui/ButtonLink';
import { AuthAlert, AuthLayout } from '../components/AuthLayout';
import { AuthStatus } from '../components/AuthStatus';
import { PasswordChecklist } from '../components/PasswordChecklist';

export default function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [done, setDone] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<ResetPasswordValues>({ resolver: zodResolver(resetPasswordSchema), defaultValues: { password: '', confirmPassword: '' } });

  if (!token) {
    return (
      <AuthLayout title="Link not valid">
        <AuthStatus icon={<Link2Off className="h-6 w-6" />} tone="danger">
          This password reset link is invalid or has expired. Request a new link to continue.
        </AuthStatus>
        <ButtonLink to={ROUTES.forgotPassword} variant="inverse" className="mt-6">Request a new link</ButtonLink>
      </AuthLayout>
    );
  }

  if (done) {
    return (
      <AuthLayout title="Password updated">
        <AuthStatus icon={<CircleCheck className="h-6 w-6" />} tone="success">
          Your password has been changed. For your security, other active sessions have been signed out.
        </AuthStatus>
        <ButtonLink to={ROUTES.login} variant="inverse" className="mt-6">Continue to sign in</ButtonLink>
      </AuthLayout>
    );
  }

  const onSubmit = handleSubmit(async ({ password }) => {
    setFormError(null);
    try {
      await authService.resetPassword({ token, password });
      setDone(true);
    } catch (e) {
      setFormError(errorMessage(e));
    }
  });

  return (
    <AuthLayout title="Choose a new password" subtitle="Your new password must meet the requirements below.">
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        {formError && <AuthAlert tone="error">{formError}</AuthAlert>}
        <FormField label="New password" error={errors.password?.message} appearance="onBrand">
          {({ id, describedBy, invalid }) => (
            <PasswordInput id={id} autoComplete="new-password" appearance="onBrand" aria-describedby={describedBy} invalid={invalid} {...register('password')} />
          )}
        </FormField>
        <PasswordChecklist value={watch('password')} />
        <FormField label="Confirm new password" error={errors.confirmPassword?.message} appearance="onBrand">
          {({ id, describedBy, invalid }) => (
            <PasswordInput id={id} autoComplete="new-password" appearance="onBrand" aria-describedby={describedBy} invalid={invalid} {...register('confirmPassword')} />
          )}
        </FormField>
        <Button type="submit" variant="inverse" size="lg" className="w-full" loading={isSubmitting}>
          Update password
        </Button>
      </form>
    </AuthLayout>
  );
}
