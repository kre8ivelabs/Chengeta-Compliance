/**
 * Phase 5 services: intelligence, finance and workflows. The demonstration
 * implementation defines the contract; the HTTP implementation calls server/.
 */
import { isDemonstrationMode } from '@/config/env';
import { apiClient } from '@/services/api/client';
import type { ApiResponse } from '@/types/api';
import { mockFinanceService, mockIntelligenceService, mockWorkflowService } from '@/services/mock/analytics.mock';
import { mockReportService } from '@/services/mock/reports.mock';

type Svc<T> = { [K in keyof T]: T[K] };
const data = async <T,>(p: Promise<ApiResponse<T>>): Promise<T> => (await p).data;
const qs = (o: object) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
};
const demo = isDemonstrationMode;

export type IntelligenceService = Svc<typeof mockIntelligenceService>;
const httpIntelligenceService: IntelligenceService = {
  overview: (_o, f) => data(apiClient.get(`/intelligence/overview${qs(f)}`)),
};

export type FinanceService = Svc<typeof mockFinanceService>;
const httpFinanceService: FinanceService = {
  overview: (_o, f) => data(apiClient.get(`/finance/overview${qs(f)}`)),
  recordExchangeRate: (_o, input) => data(apiClient.post('/finance/exchange-rates', input)),
};

export type WorkflowService = Svc<typeof mockWorkflowService>;
const httpWorkflowService: WorkflowService = {
  templates: () => data(apiClient.get('/workflows/templates')),
  updateTemplate: (_o, id, patch) => data(apiClient.patch(`/workflows/templates/${encodeURIComponent(id)}`, patch)),
  list: () => data(apiClient.get('/workflows')),
  start: (_o, input) => data(apiClient.post('/workflows', input)),
  completeStep: (_o, id, input) => data(apiClient.post(`/workflows/${encodeURIComponent(id)}/steps`, input)),
  cancel: (_o, id, reason) => data(apiClient.post(`/workflows/${encodeURIComponent(id)}/cancel`, { reason })),
};

export const intelligenceService: IntelligenceService = demo ? mockIntelligenceService : httpIntelligenceService;
export const financeService: FinanceService = demo ? mockFinanceService : httpFinanceService;
export const workflowService: WorkflowService = demo ? mockWorkflowService : httpWorkflowService;

export type ReportService = Svc<typeof mockReportService>;
const httpReportService: ReportService = {
  run: (_o, id, params) => data(apiClient.get(`/reports/${encodeURIComponent(id)}${qs(params)}`)),
  recordExport: async (_o, id, format, rows) => {
    await apiClient.post(`/reports/${encodeURIComponent(id)}/exports`, { format, rows });
  },
};
export const reportService: ReportService = demo ? mockReportService : httpReportService;
