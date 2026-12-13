import { useQuery } from '@tanstack/react-query';
import type { DashboardPeriod } from '@/types/dashboard';
import { useOrganisation } from '@/app/contexts/OrganisationContext';
import { dashboardService } from '../api/dashboardService';

export function useDashboardSummary(period: DashboardPeriod) {
  const { current } = useOrganisation();
  return useQuery({
    queryKey: ['dashboard', current?.id, period],
    queryFn: ({ signal }) => dashboardService.getSummary(current!.id, period, signal),
    enabled: !!current,
    staleTime: 60_000,
  });
}
