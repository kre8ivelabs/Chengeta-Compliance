import { lazy, Suspense, type ReactNode } from 'react';
import { createBrowserRouter } from 'react-router';
import { ROUTES } from '@/constants/routes';
import { ALL_NAV_ITEMS } from '@/constants/navigation';
import { AppShell } from '@/components/layout/AppShell';
import { FullScreenLoader } from '@/components/feedback/PageSkeleton';
import RouteErrorPage from '@/features/errors/RouteErrorPage';
import { RequireAuth, RequirePlatformAdmin } from './guards';
import { MarketingLayout } from '@/features/marketing/MarketingLayout';
import { LegacyControlCentreRedirect, ProductRedirect, VerifyEmailRedirect } from './LegacyRedirect';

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
const VehicleRegisterPage = lazy(() => import('@/features/vehicles/pages/VehicleRegisterPage'));
const VehicleProfilePage = lazy(() => import('@/features/vehicles/pages/VehicleProfilePage'));
const ComplianceProfilesPage = lazy(() => import('@/features/compliance/pages/ComplianceProfilesPage'));
const ComplianceProfileDetailPage = lazy(() => import('@/features/compliance/pages/ComplianceProfileDetailPage'));
const FleetCheckPage = lazy(() => import('@/features/compliance/pages/FleetCheckPage'));
const DriversPage = lazy(() => import('@/features/drivers/pages/DriversPage'));
const DriverProfilePage = lazy(() => import('@/features/drivers/pages/DriverProfilePage'));
const ZinaraPage = lazy(() => import('@/features/operations/pages/ZinaraPage'));
const PermitsPage = lazy(() => import('@/features/operations/pages/PermitsPage'));
const RenewalsPage = lazy(() => import('@/features/operations/pages/RenewalsPage'));
const InsurancePage = lazy(() => import('@/features/operations/pages/InsurancePage'));
const TollsPage = lazy(() => import('@/features/operations/pages/TollsPage'));
const TrafficFinesPage = lazy(() => import('@/features/fines/pages/TrafficFinesPage'));
const InspectionsPage = lazy(() => import('@/features/operations/pages/InspectionsPage'));
const IntegrationsPage = lazy(() => import('@/features/integrations/IntegrationsPage'));
const IntelligencePage = lazy(() => import('@/features/intelligence/IntelligencePage'));
const FinancePage = lazy(() => import('@/features/finance/FinancePage'));
const PaymentsCentrePage = lazy(() => import('@/features/payments/PaymentsCentrePage'));
const CheckoutSimulatorPage = lazy(() => import('@/features/payments/CheckoutSimulatorPage'));
const WorkflowsPage = lazy(() => import('@/features/workflows/WorkflowsPage'));
const ReportsPage = lazy(() => import('@/features/reports/ReportsPage'));
const DocumentsPage = lazy(() => import('@/features/documents/pages/DocumentsPage'));
const NotificationsPage = lazy(() => import('@/features/notifications/NotificationsPage'));
const ProfilePage = lazy(() => import('@/features/account/ProfilePage'));
const OrganisationSettingsPage = lazy(() => import('@/features/admin/OrganisationSettingsPage'));
const UsersPage = lazy(() => import('@/features/admin/UsersPage'));
const BillingPage = lazy(() => import('@/features/admin/BillingPage'));
const AuditLogPage = lazy(() => import('@/features/admin/AuditLogPage'));
const RegisterPage = lazy(() => import('@/features/onboarding/RegisterPage'));
const VerifyEmailPage = lazy(() => import('@/features/onboarding/VerifyEmailPage'));
const HomePage = lazy(() => import('@/features/marketing/pages/HomePage'));
const ProductPage = lazy(() => import('@/features/marketing/pages/ProductPage'));
const PayMyFinesPage = lazy(() => import('@/features/marketing/pages/PayMyFinesPage'));
const FeaturesPage = lazy(() => import('@/features/marketing/pages/FeaturesPage'));
const SolutionsPage = lazy(() => import('@/features/marketing/pages/SolutionsPage'));
const PricingPage = lazy(() => import('@/features/marketing/pages/PricingPage'));
const AboutPage = lazy(() => import('@/features/marketing/pages/AboutPage'));
const ContactPage = lazy(() => import('@/features/marketing/pages/ContactPage'));
const FaqPage = lazy(() => import('@/features/marketing/pages/FaqPage'));
const PrivacyPage = lazy(() => import('@/features/marketing/pages/LegalPage').then((m) => ({ default: m.PrivacyPage })));
const TermsPage = lazy(() => import('@/features/marketing/pages/LegalPage').then((m) => ({ default: m.TermsPage })));
const OnboardingPage = lazy(() => import('@/features/onboarding/OnboardingPage'));
const HelpPage = lazy(() => import('@/features/support/HelpPage'));
const PlatformPage = lazy(() => import('@/features/platform/PlatformPage'));
const PlatformSectionRedirect = lazy(() => import('@/features/platform/PlatformSectionRedirect'));
const NotFoundPage = lazy(() => import('@/features/errors/NotFoundPage'));

const standalone = (node: ReactNode) => <Suspense fallback={<FullScreenLoader />}>{node}</Suspense>;

/** Modules delivered so far. Everything else in the navigation renders its planned-scope page. */
const DELIVERED = new Set<string>([
  ROUTES.payments,
  ROUTES.dashboard,
  ROUTES.vehicles,
  ROUTES.complianceProfiles,
  ROUTES.fleetCheck,
  ROUTES.drivers,
  ROUTES.zinara,
  ROUTES.permits,
  ROUTES.renewals,
  ROUTES.insurance,
  ROUTES.tolls,
  ROUTES.trafficFines,
  ROUTES.inspections,
  ROUTES.documents,
  ROUTES.integrations,
  ROUTES.intelligence,
  ROUTES.finance,
  ROUTES.workflows,
  ROUTES.reports,
  ROUTES.organisation,
  ROUTES.users,
  ROUTES.audit,
  ROUTES.billing,
  ROUTES.platform,
  ROUTES.help,
]);

const plannedModuleRoutes = ALL_NAV_ITEMS.filter((i) => !DELIVERED.has(i.path)).map((item) => ({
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
      { path: ROUTES.registerVerify, element: standalone(<VerifyEmailPage />) },
      { path: ROUTES.verifyEmail, element: <VerifyEmailRedirect /> },
      { path: ROUTES.legacyProduct, element: <ProductRedirect /> },
      { path: `${ROUTES.legacyPlatform}/:section`, element: <LegacyControlCentreRedirect /> },
      // Public website: same origin and the same sign-in as the application.
      {
        element: <MarketingLayout />,
        children: [
          { path: ROUTES.home, element: standalone(<HomePage />) },
          { path: ROUTES.product, element: standalone(<ProductPage />) },
          { path: ROUTES.payMyFines, element: standalone(<PayMyFinesPage />) },
          { path: ROUTES.features, element: standalone(<FeaturesPage />) },
          { path: ROUTES.solutions, element: standalone(<SolutionsPage />) },
          { path: ROUTES.pricing, element: standalone(<PricingPage />) },
          { path: ROUTES.about, element: standalone(<AboutPage />) },
          { path: ROUTES.contact, element: standalone(<ContactPage />) },
          { path: ROUTES.faq, element: standalone(<FaqPage />) },
          { path: ROUTES.privacy, element: standalone(<PrivacyPage />) },
          { path: ROUTES.terms, element: standalone(<TermsPage />) },
          { path: ROUTES.register, element: standalone(<RegisterPage />) },
        ],
      },
      {
        element: <RequireAuth />,
        children: [
          {
            element: <AppShell />,
            children: [
              { path: ROUTES.dashboard, element: <DashboardPage /> },
              { path: ROUTES.vehicles, element: <VehicleRegisterPage /> },
              { path: `${ROUTES.vehicles}/:vehicleId`, element: <VehicleProfilePage /> },
              { path: ROUTES.complianceProfiles, element: <ComplianceProfilesPage /> },
              { path: `${ROUTES.complianceProfiles}/:vehicleId`, element: <ComplianceProfileDetailPage /> },
              { path: ROUTES.fleetCheck, element: <FleetCheckPage /> },
              { path: ROUTES.drivers, element: <DriversPage /> },
              { path: `${ROUTES.drivers}/:driverId`, element: <DriverProfilePage /> },
              { path: ROUTES.zinara, element: <ZinaraPage /> },
              { path: ROUTES.permits, element: <PermitsPage /> },
              { path: ROUTES.renewals, element: <RenewalsPage /> },
              { path: ROUTES.insurance, element: <InsurancePage /> },
              { path: ROUTES.tolls, element: <TollsPage /> },
              { path: ROUTES.trafficFines, element: <TrafficFinesPage /> },
              { path: ROUTES.inspections, element: <InspectionsPage /> },
              { path: ROUTES.documents, element: <DocumentsPage /> },
              { path: ROUTES.integrations, element: <IntegrationsPage /> },
              { path: ROUTES.help, element: <HelpPage /> },
              { path: ROUTES.onboarding, element: <OnboardingPage /> },
              {
                path: ROUTES.platform,
                element: (
                  <RequirePlatformAdmin>
                    <PlatformPage />
                  </RequirePlatformAdmin>
                ),
              },
              {
                path: `${ROUTES.platform}/:section`,
                element: (
                  <RequirePlatformAdmin>
                    <PlatformSectionRedirect />
                  </RequirePlatformAdmin>
                ),
              },
              { path: ROUTES.intelligence, element: <IntelligencePage /> },
              { path: ROUTES.finance, element: <FinancePage /> },
              { path: ROUTES.payments, element: <PaymentsCentrePage /> },
              { path: ROUTES.paymentCheckout, element: <CheckoutSimulatorPage /> },
              { path: ROUTES.workflows, element: <WorkflowsPage /> },
              { path: ROUTES.reports, element: <ReportsPage /> },
              { path: ROUTES.organisation, element: <OrganisationSettingsPage /> },
              { path: ROUTES.users, element: <UsersPage /> },
              { path: ROUTES.audit, element: <AuditLogPage /> },
              { path: ROUTES.billing, element: <BillingPage /> },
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
