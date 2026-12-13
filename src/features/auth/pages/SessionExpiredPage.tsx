import { TimerOff } from 'lucide-react';
import { ROUTES } from '@/constants/routes';
import { ButtonLink } from '@/components/ui/ButtonLink';
import { AuthLayout } from '../components/AuthLayout';
import { AuthStatus } from '../components/AuthStatus';

export default function SessionExpiredPage() {
  return (
    <AuthLayout title="Your session has expired">
      <AuthStatus icon={<TimerOff className="h-6 w-6" />}>
        For your security, you were signed out after a period of inactivity. Unsaved changes may have been lost. Sign in again to continue.
      </AuthStatus>
      <ButtonLink to={ROUTES.login} variant="inverse" className="mt-6">Sign in again</ButtonLink>
    </AuthLayout>
  );
}
