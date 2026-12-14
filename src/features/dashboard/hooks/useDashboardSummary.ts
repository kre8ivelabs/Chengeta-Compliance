import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { DashboardFilters, DashboardPeriod } from '@/types/dashboard';
import { useOrganisation } from '@/app/contexts/OrganisationContext';
import { dashboardService } from '../api/dashboardService';

export function useDashboardSummary(period: DashboardPeriod, filters: DashboardFilters = {}) {
  const { current } = useOrganisation();
  return useQuery({
    queryKey: ['dashboard', current?.id, period, filters],
    queryFn: ({ signal }) => dashboardService.getSummary(current!.id, period, filters, signal),
    enabled: !!current,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
}
