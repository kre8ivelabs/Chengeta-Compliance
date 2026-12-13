import { useEffect } from 'react';
import { useSearchParams } from 'react-router';
import { useMutation } from '@tanstack/react-query';
import { CircleCheck, Link2Off, Loader2 } from 'lucide-react';
import { authService } from '@/services/auth/authService';
import { errorMessage } from '@/services/api/errors';
import { ROUTES } from '@/constants/routes';
import { ButtonLink } from '@/components/ui/ButtonLink';
import { AuthLayout } from '../components/AuthLayout';
import { AuthStatus } from '../components/AuthStatus';

export default function ActivateAccountPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const activation = useMutation({ mutationFn: (t: string) => authService.activateAccount(t) });
  const { mutate } = activation;

  useEffect(() => {
    if (token) mutate(token);
  }, [token, mutate]);

  if (!token || activation.isError) {
    return (
      <AuthLayout title="Activation failed">
        <AuthStatus icon={<Link2Off className="h-6 w-6" />} tone="danger">
          {activation.error ? errorMessage(activation.error) : 'This activation link is invalid or has expired.'} Contact your organisation
          administrator for a new link.
        </AuthStatus>
        <ButtonLink to={ROUTES.login} variant="inverse" className="mt-6">Go to sign in</ButtonLink>
      </AuthLayout>
    );
  }

  if (activation.isSuccess) {
    return (
      <AuthLayout title="Account activated">
        <AuthStatus icon={<CircleCheck className="h-6 w-6" />} tone="success">
          Your CHENGETA Compliance account is active. You can now sign in.
        </AuthStatus>
        <ButtonLink to={ROUTES.login} variant="inverse" className="mt-6">Continue to sign in</ButtonLink>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Activating your account">
      <AuthStatus icon={<Loader2 className="h-6 w-6 animate-spin" />}>Please wait while we confirm your activation link…</AuthStatus>
    </AuthLayout>
  );
}
