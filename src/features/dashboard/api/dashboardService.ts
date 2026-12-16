import { isDemonstrationMode } from '@/config/env';
import { apiClient } from '@/services/api/client';
import type { ApiResponse } from '@/types/api';
import type { DashboardFilters, DashboardPeriod, DashboardSummary } from '@/types/dashboard';
import { buildMockDashboard } from '@/services/mock/dashboard.mock';
import { mockDelay } from '@/services/mock/delay';

export interface DashboardService {
  getSummary(organisationId: string, period: DashboardPeriod, filters: DashboardFilters, signal?: AbortSignal): Promise<DashboardSummary>;
}

export const dashboardService: DashboardService = isDemonstrationMode
  ? { getSummary: (orgId, period, filters) => mockDelay(buildMockDashboard(orgId, period, filters), 450) }
  : {
      getSummary: async (_orgId, period, filters, signal) =>
        (await apiClient.get<ApiResponse<DashboardSummary>>('/dashboard/summary', { query: { period, ...filters }, signal })).data,
    };
