import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Mail } from 'lucide-react';
import { useAuth } from '@/app/contexts/AuthContext';
import { loginSchema, type LoginFormValues } from '@/schemas/auth';
import { ROUTES } from '@/constants/routes';
import { isDemonstrationMode } from '@/config/env';
import { errorMessage } from '@/services/api/errors';
import { FormField } from '@/components/forms/FormField';
import { Input } from '@/components/forms/Input';
import { PasswordInput } from '@/components/forms/PasswordInput';
import { Checkbox } from '@/components/forms/Checkbox';
import { Button } from '@/components/ui/Button';
import { AuthAlert, AuthLayout } from '../components/AuthLayout';

export default function LoginPage() {
  const { login, status } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [formError, setFormError] = useState<string | null>(null);
  const from = (location.state as { from?: string } | null)?.from ?? ROUTES.dashboard;

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '', rememberMe: false },
  });

  if (status === 'authenticated') return <Navigate to={from} replace />;

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await login(values);
      navigate(from, { replace: true });
    } catch (e) {
      setFormError(errorMessage(e));
    }
  });

  return (
    <AuthLayout title="Welcome to CHENGETA Compliance" subtitle="Sign in to manage your fleet’s compliance records.">
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        {formError && <AuthAlert tone="error">{formError}</AuthAlert>}
        <FormField label="Email address" error={errors.email?.message} appearance="onBrand">
          {({ id, describedBy, invalid }) => (
            <Input
              id={id}
              type="email"
              autoComplete="username"
              placeholder="name@organisation.co.zw"
              appearance="onBrand"
              leadingIcon={<Mail className="h-4 w-4" />}
              aria-describedby={describedBy}
              invalid={invalid}
              {...register('email')}
            />
          )}
        </FormField>
        <FormField
          label="Password"
          error={errors.password?.message}
          appearance="onBrand"
          trailingLabel={
            <Link to={ROUTES.forgotPassword} className="text-2xs text-white/80 underline-offset-2 hover:text-white hover:underline">
              Forgot password?
            </Link>
          }
        >
          {({ id, describedBy, invalid }) => (
            <PasswordInput
              id={id}
              autoComplete="current-password"
              placeholder="Enter your password"
              appearance="onBrand"
              aria-describedby={describedBy}
              invalid={invalid}
              {...register('password')}
            />
          )}
        </FormField>
        <Checkbox label="Keep me signed in on this device" appearance="onBrand" {...register('rememberMe')} />
        <Button type="submit" variant="inverse" size="lg" className="w-full" loading={isSubmitting}>
          {isSubmitting ? 'Signing in…' : 'Sign in'}
        </Button>
        <p className="text-center text-sm text-white/80">
          New to CHENGETA Compliance?{' '}
          <Link to={ROUTES.register} className="font-medium text-white underline-offset-2 hover:underline">
            Register your organisation
          </Link>
        </p>
        {isDemonstrationMode && (
          <AuthAlert tone="info">
            <span className="font-medium">Demonstration environment.</span> No real accounts exist here — sign in with any email
            address and a password of at least 8 characters to explore with sample data.
          </AuthAlert>
        )}
      </form>
    </AuthLayout>
  );
}
