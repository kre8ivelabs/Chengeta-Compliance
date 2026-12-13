import { ShieldX } from 'lucide-react';
import { ROUTES } from '@/constants/routes';
import { useAuth } from '@/app/contexts/AuthContext';
import { ButtonLink } from '@/components/ui/ButtonLink';
import { AuthLayout } from '../components/AuthLayout';
import { AuthStatus } from '../components/AuthStatus';

export default function AccessDeniedPage() {
  const { status } = useAuth();
  return (
    <AuthLayout title="Access denied">
      <AuthStatus icon={<ShieldX className="h-6 w-6" />} tone="danger">
        You do not have permission to view this area. If you believe this is a mistake, ask your organisation administrator to review your role.
      </AuthStatus>
      <ButtonLink to={status === 'authenticated' ? ROUTES.dashboard : ROUTES.login} variant="inverse" className="mt-6">{status === 'authenticated' ? 'Return to dashboard' : 'Go to sign in'}</ButtonLink>
    </AuthLayout>
  );
}
