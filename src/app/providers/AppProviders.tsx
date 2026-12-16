import { ReauthDialog } from '@/features/auth/components/ReauthDialog';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiError } from '@/services/api/errors';
import { AuthProvider } from '@/app/contexts/AuthContext';
import { OrganisationProvider } from '@/app/contexts/OrganisationContext';
import { ToastProvider } from '@/components/feedback/ToastProvider';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: (failureCount, error) => {
        // Retry only what may be transient: network failures and server errors.
        // Client errors and "not available on this server" (501) will not change on retry.
        if (error instanceof ApiError && error.status > 0 && (error.status < 500 || error.status === 501)) return false;
        return failureCount < 2;
      },
    },
  },
});

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthProvider>
          <OrganisationProvider>{children}</OrganisationProvider>
          <ReauthDialog />
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
}
