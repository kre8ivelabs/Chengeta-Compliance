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
        if (error instanceof ApiError && (error.isUnauthorised || error.isForbidden)) return false;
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
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
}
