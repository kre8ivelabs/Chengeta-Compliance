import { Suspense, useEffect } from 'react';
import { EmailVerificationBanner } from '@/features/auth/EmailVerificationBanner';
import { TrialBanner } from '@/features/onboarding/TrialBanner';
import { Outlet, useLocation } from 'react-router';
import { ShellProvider, useShell } from '@/app/contexts/ShellContext';
import { useEscapeKey } from '@/hooks/useEscapeKey';
import { useBodyScrollLock } from '@/hooks/useBodyScrollLock';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';
import { GlobalSearch } from '@/components/navigation/GlobalSearch';
import { NotificationPanel } from '@/components/navigation/NotificationPanel';
import { HelpDialog } from '@/components/navigation/HelpDialog';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import { cn } from '@/utils/cn';
import { ModuleGate } from '@/app/ModuleGate';

export function AppShell() {
  return (
    <ShellProvider>
      <ShellLayout />
    </ShellProvider>
  );
}

function ShellLayout() {
  const { mobileNavOpen, setMobileNavOpen, collapsed } = useShell();
  const { pathname } = useLocation();
  useEscapeKey(() => setMobileNavOpen(false), mobileNavOpen);
  useBodyScrollLock(mobileNavOpen);

  useEffect(() => {
    setMobileNavOpen(false);
    document.getElementById('main-content')?.scrollTo({ top: 0 });
    window.scrollTo({ top: 0 });
  }, [pathname, setMobileNavOpen]);

  return (
    <div className="flex min-h-screen bg-workspace">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[80] focus:rounded-md focus:bg-white focus:px-3 focus:py-2 focus:text-sm focus:shadow-raised"
      >
        Skip to content
      </a>

      {/* Desktop sidebar */}
      <div className={cn('sticky top-0 hidden h-screen shrink-0 lg:block', collapsed ? 'w-16' : 'w-[260px]')}>
        <Sidebar />
      </div>

      {/* Mobile drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <div className="absolute inset-0 animate-fade-in bg-[#06213F]/45" onClick={() => setMobileNavOpen(false)} aria-hidden />
          <div className="absolute inset-y-0 left-0 animate-slide-in-left shadow-overlay">
            <Sidebar variant="drawer" />
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar />
        <main id="main-content" tabIndex={-1} className="min-w-0 flex-1 px-4 pb-10 pt-5 focus:outline-none sm:px-6 xl:px-8">
          <div className="mb-4 space-y-3 empty:hidden">
            <EmailVerificationBanner />
            <TrialBanner />
          </div>
          <Suspense fallback={<PageSkeleton />}>
            <ModuleGate>
              <Outlet />
            </ModuleGate>
          </Suspense>
        </main>
      </div>

      <GlobalSearch />
      <NotificationPanel />
      <HelpDialog />
    </div>
  );
}
