import type { DashboardPeriod } from '@/types/dashboard';
import type { DatePreset } from '@/components/forms/DateRangeSelector';

export const DEFAULT_DASHBOARD_PERIOD: DashboardPeriod = '90d';

export const DASHBOARD_PERIODS: DatePreset<DashboardPeriod>[] = [
  { value: '30d', label: 'Last 30 days' },
  { value: '90d', label: 'Last 90 days' },
  { value: '6m', label: 'Last 6 months' },
  { value: '12m', label: 'Last 12 months' },
];

export const PERIOD_DAYS: Record<DashboardPeriod, number> = { '30d': 30, '90d': 90, '6m': 182, '12m': 365 };
