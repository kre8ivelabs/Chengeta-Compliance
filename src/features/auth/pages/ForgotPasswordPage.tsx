import { useState } from 'react';
import { Link } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft, Mail, MailCheck } from 'lucide-react';
import { forgotPasswordSchema, type ForgotPasswordValues } from '@/schemas/auth';
import { authService } from '@/services/auth/authService';
import { errorMessage } from '@/services/api/errors';
import { ROUTES } from '@/constants/routes';
import { FormField } from '@/components/forms/FormField';
import { Input } from '@/components/forms/Input';
import { Button } from '@/components/ui/Button';
import { AuthAlert, AuthLayout } from '../components/AuthLayout';
import { AuthStatus } from '../components/AuthStatus';

export default function ForgotPasswordPage() {
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ForgotPasswordValues>({ resolver: zodResolver(forgotPasswordSchema), defaultValues: { email: '' } });

  const onSubmit = handleSubmit(async ({ email }) => {
    setFormError(null);
    try {
      await authService.requestPasswordReset(email);
      setSentTo(email);
    } catch (e) {
      setFormError(errorMessage(e));
    }
  });

  const back = (
    <Link to={ROUTES.login} className="mt-6 inline-flex items-center gap-1.5 text-xs text-white/85 hover:text-white hover:underline">
      <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> Back to sign in
    </Link>
  );

  if (sentTo) {
    return (
      <AuthLayout title="Check your email">
        <AuthStatus icon={<MailCheck className="h-6 w-6" />} tone="success">
          If an account exists for <span className="font-medium text-white">{sentTo}</span>, we have sent a link to reset your
          password. The link expires in 60 minutes.
        </AuthStatus>
        {back}
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Reset your password" subtitle="Enter the email address linked to your account and we’ll send you a reset link.">
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        {formError && <AuthAlert tone="error">{formError}</AuthAlert>}
        <FormField label="Email address" error={errors.email?.message} appearance="onBrand">
          {({ id, describedBy, invalid }) => (
            <Input
              id={id}
              type="email"
              autoComplete="email"
              appearance="onBrand"
              leadingIcon={<Mail className="h-4 w-4" />}
              placeholder="name@organisation.co.zw"
              aria-describedby={describedBy}
              invalid={invalid}
              {...register('email')}
            />
          )}
        </FormField>
        <Button type="submit" variant="inverse" size="lg" className="w-full" loading={isSubmitting}>
          Send reset link
        </Button>
      </form>
      {back}
    </AuthLayout>
  );
}
