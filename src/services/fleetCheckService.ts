import { isDemonstrationMode } from '@/config/env';
import { apiClient, apiUrl, baseHeaders } from '@/services/api/client';
import { ApiError } from '@/services/api/errors';
import type { ApiResponse } from '@/types/api';
import { mockFleetCheckService } from '@/services/mock/fleetCheck.mock';

export type FleetCheckService = { [K in keyof typeof mockFleetCheckService]: (typeof mockFleetCheckService)[K] };

const http: FleetCheckService = {
  list: async () => (await apiClient.get<ApiResponse<Awaited<ReturnType<FleetCheckService['list']>>>>('/compliance/checks')).data,
  get: async (_o, id) => (await apiClient.get<ApiResponse<Awaited<ReturnType<FleetCheckService['get']>>>>(`/compliance/checks/${encodeURIComponent(id)}`)).data,
  run: async (_o, options = {}) => (await apiClient.post<ApiResponse<Awaited<ReturnType<FleetCheckService['run']>>>>('/compliance/checks', options)).data,
  // The export is recorded in the audit trail by the server, so it is fetched from there rather than built here.
  exportCsv: async (_o, id) => {
    const res = await fetch(apiUrl(`/compliance/checks/${encodeURIComponent(id)}/export.csv`), { credentials: 'include', headers: baseHeaders() });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { code?: string; message?: string };
      throw new ApiError(res.status, { code: body.code ?? 'error', message: body.message ?? 'The export could not be downloaded.' });
    }
    return res.text();
  },
};

export const fleetCheckService: FleetCheckService = isDemonstrationMode ? mockFleetCheckService : http;
