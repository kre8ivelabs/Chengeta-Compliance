import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Organisation } from '@/types/organisation';
import { organisationService } from '@/services/organisationService';
import { setActiveOrganisation } from '@/services/api/client';
import { useAuth } from './AuthContext';

interface OrganisationContextValue {
  organisations: Organisation[];
  current: Organisation | null;
  isLoading: boolean;
  switchOrganisation(id: string): void;
}

const OrganisationContext = createContext<OrganisationContextValue | null>(null);
const STORAGE_KEY = 'chengeta.activeOrganisation';

/**
 * Holds the organisation the user is working in. Switching only changes which
 * tenant the UI requests; the backend must authorise every request against
 * the user's memberships.
 */
export function OrganisationProvider({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const { data, isLoading } = useQuery({
    queryKey: ['organisations', 'mine'],
    queryFn: () => organisationService.listMine(),
    enabled: status === 'authenticated',
    staleTime: Infinity,
  });
  const [currentId, setCurrentId] = useState<string | null>(() => window.localStorage.getItem(STORAGE_KEY));

  const organisations = useMemo(() => data ?? [], [data]);
  const current = organisations.find((o) => o.id === currentId) ?? organisations[0] ?? null;

  // A layout effect runs before any child's passive effects, so the first
  // tenant queries already carry the organisation header.
  useLayoutEffect(() => {
    setActiveOrganisation(current?.id ?? null);
  }, [current]);

  const switchOrganisation = useCallback((id: string) => {
    setCurrentId(id);
    window.localStorage.setItem(STORAGE_KEY, id);
  }, []);

  const value = useMemo(
    () => ({ organisations, current, isLoading, switchOrganisation }),
    [organisations, current, isLoading, switchOrganisation],
  );
  return <OrganisationContext.Provider value={value}>{children}</OrganisationContext.Provider>;
}

export function useOrganisation(): OrganisationContextValue {
  const ctx = useContext(OrganisationContext);
  if (!ctx) throw new Error('useOrganisation must be used inside <OrganisationProvider>');
  return ctx;
}
