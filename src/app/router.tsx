import { lazy, Suspense, type ReactNode } from 'react';
import { createBrowserRouter, Navigate } from 'react-router';
import { ROUTES } from '@/constants/routes';
import { ALL_NAV_ITEMS } from '@/constants/navigation';
import { AppShell } from '@/components/layout/AppShell';
import { FullScreenLoader } from '@/components/feedback/PageSkeleton';
import RouteErrorPage from '@/features/errors/RouteErrorPage';
import { RequireAuth, RequirePlatformAdmin } from './guards';

const LoginPage = lazy(() => import('@/features/auth/pages/LoginPage'));
const ForgotPasswordPage = lazy(() => import('@/features/auth/pages/ForgotPasswordPage'));
const ResetPasswordPage = lazy(() => import('@/features/auth/pages/ResetPasswordPage'));
const AcceptInvitationPage = lazy(() => import('@/features/auth/pages/AcceptInvitationPage'));
const ActivateAccountPage = lazy(() => import('@/features/auth/pages/ActivateAccountPage'));
const SessionExpiredPage = lazy(() => import('@/features/auth/pages/SessionExpiredPage'));
const AccessDeniedPage = lazy(() => import('@/features/auth/pages/AccessDeniedPage'));
const LogoutPage = lazy(() => import('@/features/auth/pages/LogoutPage'));

const DashboardPage = lazy(() => import('@/features/dashboard/pages/DashboardPage'));
const ModulePlannedPage = lazy(() => import('@/features/modules/ModulePlannedPage'));
const NotificationsPage = lazy(() => import('@/features/notifications/NotificationsPage'));
const ProfilePage = lazy(() => import('@/features/account/ProfilePage'));
const NotFoundPage = lazy(() => import('@/features/errors/NotFoundPage'));

const standalone = (node: ReactNode) => <Suspense fallback={<FullScreenLoader />}>{node}</Suspense>;

/** Modules not yet delivered render their planned-scope page. Replace per phase. */
const plannedModuleRoutes = ALL_NAV_ITEMS.filter((i) => i.id !== 'dashboard').map((item) => ({
  path: item.path,
  element: item.platformOnly ? (
    <RequirePlatformAdmin>
      <ModulePlannedPage />
    </RequirePlatformAdmin>
  ) : (
    <ModulePlannedPage />
  ),
}));

export const router = createBrowserRouter([
  {
    errorElement: <RouteErrorPage />,
    children: [
      { path: ROUTES.login, element: standalone(<LoginPage />) },
      { path: ROUTES.forgotPassword, element: standalone(<ForgotPasswordPage />) },
      { path: ROUTES.resetPassword, element: standalone(<ResetPasswordPage />) },
      { path: ROUTES.acceptInvitation, element: standalone(<AcceptInvitationPage />) },
      { path: ROUTES.activateAccount, element: standalone(<ActivateAccountPage />) },
      { path: ROUTES.sessionExpired, element: standalone(<SessionExpiredPage />) },
      { path: ROUTES.accessDenied, element: standalone(<AccessDeniedPage />) },
      { path: ROUTES.logout, element: standalone(<LogoutPage />) },
      {
        element: <RequireAuth />,
        children: [
          {
            element: <AppShell />,
            children: [
              { index: true, element: <Navigate to={ROUTES.dashboard} replace /> },
              { path: ROUTES.dashboard, element: <DashboardPage /> },
              ...plannedModuleRoutes,
              { path: ROUTES.notifications, element: <NotificationsPage /> },
              { path: ROUTES.profile, element: <ProfilePage /> },
              { path: '*', element: <NotFoundPage /> },
            ],
          },
        ],
      },
    ],
  },
]);
