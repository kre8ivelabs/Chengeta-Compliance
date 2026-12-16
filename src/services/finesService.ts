import { isDemonstrationMode } from '@/config/env';
import { apiClient, apiUrl, baseHeaders } from '@/services/api/client';
import { ApiError } from '@/services/api/errors';
import type { ApiResponse } from '@/types/api';
import { mockFineService, type FineFilters } from '@/services/mock/fines.mock';

export type FineService = { [K in keyof typeof mockFineService]: (typeof mockFineService)[K] };
type R<K extends keyof FineService> = Awaited<ReturnType<FineService[K]>>;

const enc = encodeURIComponent;
const query = (f: FineFilters = {}) => {
  const p = new URLSearchParams(Object.entries(f).filter((e): e is [string, string] => typeof e[1] === 'string' && e[1] !== ''));
  const s = p.toString();
  return s ? `?${s}` : '';
};

const http: FineService = {
  summary: async () => (await apiClient.get<ApiResponse<R<'summary'>>>('/fines/summary')).data,
  list: async (_o, f) => (await apiClient.get<ApiResponse<R<'list'>>>(`/fines/notices${query(f)}`)).data,
  get: async (_o, id) => (await apiClient.get<ApiResponse<R<'get'>>>(`/fines/notices/${enc(id)}`)).data,
  create: async (_o, input) => (await apiClient.post<ApiResponse<R<'create'>>>('/fines/notices', input)).data,
  importCsv: async (_o, csv, dryRun) => (await apiClient.post<ApiResponse<R<'importCsv'>>>('/fines/notices/import', { csv, dryRun })).data,
  update: async (_o, id, input) => (await apiClient.patch<ApiResponse<R<'update'>>>(`/fines/notices/${enc(id)}`, input)).data,
  verify: async (_o, id, body) => (await apiClient.post<ApiResponse<R<'verify'>>>(`/fines/notices/${enc(id)}/verify`, body)).data,
  cancel: async (_o, id, reason) => (await apiClient.post<ApiResponse<R<'cancel'>>>(`/fines/notices/${enc(id)}/cancel`, { reason })).data,
  startPayment: async (_o, id, key) => (await apiClient.post<ApiResponse<R<'startPayment'>>>(`/fines/notices/${enc(id)}/payments`, {}, { headers: { 'Idempotency-Key': key } })).data,
  setAttemptStatus: async (_o, id, status, note) => (await apiClient.post<ApiResponse<R<'setAttemptStatus'>>>(`/fines/attempts/${enc(id)}/status`, { status, ...(note ? { note } : {}) })).data,
  recordReceipt: async (_o, id, body) => (await apiClient.post<ApiResponse<R<'recordReceipt'>>>(`/fines/notices/${enc(id)}/receipts`, body)).data,
  reviewReceipt: async (_o, id, decision, reason) => (await apiClient.post<ApiResponse<R<'reviewReceipt'>>>(`/fines/receipts/${enc(id)}/verification`, { decision, ...(reason ? { reason } : {}) })).data,
  openDispute: async (_o, id, reason, officialReference) => (await apiClient.post<ApiResponse<R<'openDispute'>>>(`/fines/notices/${enc(id)}/disputes`, { reason, ...(officialReference ? { officialReference } : {}) })).data,
  setDisputeStatus: async (_o, id, body) => (await apiClient.post<ApiResponse<R<'setDisputeStatus'>>>(`/fines/disputes/${enc(id)}/status`, body)).data,
  startBulkPayment: async (_o, noticeIds, key) => (await apiClient.post<ApiResponse<R<'startBulkPayment'>>>('/fines/payments/bulk', { noticeIds }, { headers: { 'Idempotency-Key': key } })).data,
  decideAttribution: async (_o, id, body) => (await apiClient.post<ApiResponse<R<'decideAttribution'>>>(`/fines/notices/${enc(id)}/attribution`, body)).data,
  rematchAll: async () => (await apiClient.post<ApiResponse<R<'rematchAll'>>>('/fines/attribution/rematch', {})).data,
  attributionRequests: async (_o, status) => (await apiClient.get<ApiResponse<R<'attributionRequests'>>>(`/fines/attribution-requests${status ? `?status=${enc(status)}` : ''}`)).data,
  requestAttribution: async (_o, id, body) => (await apiClient.post<ApiResponse<R<'requestAttribution'>>>(`/fines/notices/${enc(id)}/attribution-requests`, body)).data,
  decideAttributionRequest: async (_o, id, body) => (await apiClient.post<ApiResponse<R<'decideAttributionRequest'>>>(`/fines/attribution-requests/${enc(id)}/decision`, body)).data,
  withdrawAttributionRequest: async (_o, id) => {
    await apiClient.post(`/fines/attribution-requests/${enc(id)}/withdraw`, {});
  },
  driverFines: async (_o, id) => (await apiClient.get<ApiResponse<R<'driverFines'>>>(`/fines/drivers/${enc(id)}`)).data,
  payments: async () => (await apiClient.get<ApiResponse<R<'payments'>>>('/fines/payments')).data,
  // The export is recorded in the audit trail by the server, so it is fetched from there.
  exportCsv: async () => {
    const res = await fetch(apiUrl('/fines/export.csv'), { credentials: 'include', headers: baseHeaders() });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { code?: string; message?: string };
      throw new ApiError(res.status, { code: body.code ?? 'error', message: body.message ?? 'The export could not be downloaded.' });
    }
    return res.text();
  },
  providers: async () => (await apiClient.get<ApiResponse<R<'providers'>>>('/fines/providers')).data,
  updateConnection: async (_o, code, body) => (await apiClient.put<ApiResponse<R<'updateConnection'>>>(`/fines/providers/${enc(code)}/connection`, body)).data,
  checkHealth: async (_o, code) => (await apiClient.post<ApiResponse<R<'checkHealth'>>>(`/fines/providers/${enc(code)}/health`, {})).data,
};

export const fineService: FineService = isDemonstrationMode ? mockFineService : http;
