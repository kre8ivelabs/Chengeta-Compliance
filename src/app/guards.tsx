import type { ReactNode } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import { useAuth } from '@/app/contexts/AuthContext';
import { ROUTES } from '@/constants/routes';
import { FullScreenLoader } from '@/components/feedback/PageSkeleton';

/** Redirects unauthenticated visitors to sign-in. UX only — the API enforces access. */
export function RequireAuth() {
  const { status } = useAuth();
  const location = useLocation();
  if (status === 'loading') return <FullScreenLoader />;
  if (status === 'expired') return <Navigate to={ROUTES.sessionExpired} replace />;
  if (status !== 'authenticated') return <Navigate to={ROUTES.login} replace state={{ from: location.pathname + location.search }} />;
  return <Outlet />;
}

/** Platform Administration is for CHENGETA staff only. The API enforces this separately. */
export function RequirePlatformAdmin({ children }: { children: ReactNode }) {
  const { isPlatformAdmin } = useAuth();
  if (!isPlatformAdmin) return <Navigate to={ROUTES.accessDenied} replace />;
  return <>{children}</>;
}

