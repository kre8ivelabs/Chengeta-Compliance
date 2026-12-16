/**
 * Phase 4 services. Each has a demonstration implementation (in-memory, used
 * when VITE_DATA_SOURCE is "mock") and an HTTP implementation for the API in
 * server/. The demonstration implementation defines the contract.
 */
import { isDemonstrationMode } from '@/config/env';
import { apiClient } from '@/services/api/client';
import type { ApiResponse } from '@/types/api';
import type { ComplianceCategory } from '@/types/compliance';
import {
  mockAlertService,
  mockInspectionService,
  mockInsuranceService,
  mockMemberService,
  mockRecordQueryService,
  mockSettingsService,
  mockTollService,
} from '@/services/mock/operations.mock';
import { mockIntegrationService } from '@/services/mock/integrations.mock';

export type { RecordRow } from '@/services/mock/operations.mock';

type Svc<T> = { [K in keyof T]: T[K] };
const data = async <T,>(p: Promise<ApiResponse<T>>): Promise<T> => (await p).data;
const qs = (o: object) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') p.set(k, Array.isArray(v) ? v.join(',') : String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
};

export type RecordQueryService = Svc<typeof mockRecordQueryService>;
const httpRecordQueryService: RecordQueryService = {
  list: (_o, q: { categories: ComplianceCategory[]; includeHistory?: boolean }) => data(apiClient.get(`/compliance/records${qs(q)}`)),
};

export type MemberService = Svc<typeof mockMemberService>;
const httpMemberService: MemberService = { list: () => data(apiClient.get('/members')) };

export type SettingsService = Svc<typeof mockSettingsService>;
const httpSettingsService: SettingsService = {
  get: () => data(apiClient.get('/settings')),
  update: (_o, patch, summary) => data(apiClient.patch('/settings', { patch, summary })),
  savePermitCategory: (_o, c) => data(c.id ? apiClient.put(`/settings/permit-categories/${c.id}`, c) : apiClient.post('/settings/permit-categories', c)),
};

export type AlertService = Svc<typeof mockAlertService>;
const httpAlertService: AlertService = {
  list: (_o, f = {}) => data(apiClient.get(`/alerts${qs(f)}`)),
  summary: () => data(apiClient.get('/alerts/summary')),
  get: (_o, id) => data(apiClient.get(`/alerts/${id}`)),
  acknowledge: (_o, id) => data(apiClient.post(`/alerts/${id}/acknowledge`)),
  update: (_o, id, patch) => data(apiClient.patch(`/alerts/${id}`, patch)),
  comment: (_o, id, text) => data(apiClient.post(`/alerts/${id}/comments`, { text })),
  notificationLog: () => data(apiClient.get('/notifications/log')),
  updateRules: (_o, rules) => data(apiClient.put('/alerts/rules', { rules })),
};

export type InsuranceService = Svc<typeof mockInsuranceService>;
const httpInsuranceService: InsuranceService = {
  insurers: () => data(apiClient.get('/insurance/insurers')),
  brokers: () => data(apiClient.get('/insurance/brokers')),
  saveInsurer: (_o, i) => data(i.id ? apiClient.put(`/insurance/insurers/${i.id}`, i) : apiClient.post('/insurance/insurers', i)),
  saveBroker: (_o, b) => data(b.id ? apiClient.put(`/insurance/brokers/${b.id}`, b) : apiClient.post('/insurance/brokers', b)),
  claims: () => data(apiClient.get('/insurance/claims')),
  createClaim: (_o, input) => data(apiClient.post('/insurance/claims', input)),
  updateClaimStatus: (_o, id, input) => data(apiClient.post(`/insurance/claims/${id}/status`, input)),
};

export type TollService = Svc<typeof mockTollService>;
const httpTollService: TollService = {
  accounts: () => data(apiClient.get('/tolls/accounts')),
  createAccount: (_o, input) => data(apiClient.post('/tolls/accounts', input)),
  transactions: () => data(apiClient.get('/tolls/transactions')),
  createTransaction: (_o, input) => data(apiClient.post('/tolls/transactions', input)),
  importCsv: (_o, accountId, csv, dryRun) => data(apiClient.post('/tolls/transactions/import', { accountId, csv, dryRun })),
  reconcile: (_o, ids, input) => data(apiClient.post('/tolls/transactions/reconcile', { ids, ...input })),
};

export type InspectionService = Svc<typeof mockInspectionService>;
const httpInspectionService: InspectionService = {
  list: () => data(apiClient.get('/inspections')),
  book: (_o, input) => data(apiClient.post('/inspections', input)),
  recordOutcome: (_o, id, input) => data(apiClient.post(`/inspections/${id}/outcome`, input)),
  cancel: (_o, id, status, reason) => data(apiClient.post(`/inspections/${id}/cancel`, { status, reason })),
  completeAction: (_o, id, actionId, note) => data(apiClient.post(`/inspections/${id}/actions/${actionId}/complete`, { note })),
};

export type IntegrationService = Svc<typeof mockIntegrationService>;
const httpIntegrationService: IntegrationService = {
  list: () => data(apiClient.get('/integrations')),
  configure: (_o, id, input) => data(apiClient.put(`/integrations/${id}`, input)),
  sync: (_o, id) => data(apiClient.post(`/integrations/${id}/sync`)),
  setEnabled: (_o, id, enabled) => data(apiClient.post(`/integrations/${id}/${enabled ? 'enable' : 'disable'}`)),
};

const demo = isDemonstrationMode;
export const recordQueryService: RecordQueryService = demo ? mockRecordQueryService : httpRecordQueryService;
export const memberService: MemberService = demo ? mockMemberService : httpMemberService;
export const settingsService: SettingsService = demo ? mockSettingsService : httpSettingsService;
export const alertService: AlertService = demo ? mockAlertService : httpAlertService;
export const insuranceService: InsuranceService = demo ? mockInsuranceService : httpInsuranceService;
export const tollService: TollService = demo ? mockTollService : httpTollService;
export const inspectionService: InspectionService = demo ? mockInspectionService : httpInspectionService;
export const integrationService: IntegrationService = demo ? mockIntegrationService : httpIntegrationService;
