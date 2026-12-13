import { isDemonstrationMode } from '@/config/env';
import { apiClient } from '@/services/api/client';
import type { ApiResponse } from '@/types/api';
import type { DashboardPeriod, DashboardSummary } from '@/types/dashboard';
import { buildMockDashboard } from '@/services/mock/dashboard.mock';
import { mockDelay } from '@/services/mock/delay';

export interface DashboardService {
  getSummary(organisationId: string, period: DashboardPeriod, signal?: AbortSignal): Promise<DashboardSummary>;
}

export const dashboardService: DashboardService = isDemonstrationMode
  ? { getSummary: (orgId, period) => mockDelay(buildMockDashboard(orgId, period), 450) }
  : {
      getSummary: async (_orgId, period, signal) =>
        (await apiClient.get<ApiResponse<DashboardSummary>>('/dashboard/summary', { query: { period }, signal })).data,
    };
