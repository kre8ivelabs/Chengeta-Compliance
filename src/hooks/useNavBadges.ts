import { useDashboardSummary } from '@/features/dashboard/hooks/useDashboardSummary';
import { DEFAULT_DASHBOARD_PERIOD } from '@/features/dashboard/constants';

/** Counts shown against sidebar items. Shares the dashboard query cache. */
export function useNavBadges(): Record<string, number> {
  const { data } = useDashboardSummary(DEFAULT_DASHBOARD_PERIOD);
  if (!data) return {};
  const overdue = data.kpis.find((k) => k.id === 'overdue')?.value ?? 0;
  return { renewals: overdue };
}
