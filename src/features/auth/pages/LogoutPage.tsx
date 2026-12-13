import { useState } from 'react';
import { useNavigate } from 'react-router';
import { CircleCheck, LogOut } from 'lucide-react';
import { useAuth } from '@/app/contexts/AuthContext';
import { ROUTES } from '@/constants/routes';
import { Button } from '@/components/ui/Button';
import { ButtonLink } from '@/components/ui/ButtonLink';
import { AuthLayout } from '../components/AuthLayout';
import { AuthStatus } from '../components/AuthStatus';

export default function LogoutPage() {
  const { logout, status, user } = useAuth();
  const navigate = useNavigate();
  const [signingOut, setSigningOut] = useState(false);

  if (status !== 'authenticated') {
    return (
      <AuthLayout title="You have signed out">
        <AuthStatus icon={<CircleCheck className="h-6 w-6" />} tone="success">
          Your session has ended. Close this window if you are on a shared computer.
        </AuthStatus>
        <ButtonLink to={ROUTES.login} variant="inverse" className="mt-6">Sign in again</ButtonLink>
      </AuthLayout>
    );
  }

  const confirm = async () => {
    setSigningOut(true);
    await logout();
    setSigningOut(false);
  };

  return (
    <AuthLayout title="Sign out?">
      <AuthStatus icon={<LogOut className="h-6 w-6" />}>
        You are signed in as <span className="font-medium text-white">{user?.email}</span>. Signing out ends your session on this device.
      </AuthStatus>
      <div className="mt-6 flex flex-wrap gap-2">
        <Button variant="inverse" onClick={confirm} loading={signingOut}>
          Sign out
        </Button>
        <Button variant="ghost" className="text-white hover:bg-white/10 hover:text-white" onClick={() => navigate(-1)} disabled={signingOut}>
          Cancel
        </Button>
      </div>
    </AuthLayout>
  );
}
