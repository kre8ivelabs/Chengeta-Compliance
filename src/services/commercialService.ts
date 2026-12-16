/**
 * Phase 7 services: billing, registration and onboarding, user administration,
 * the audit log, support and platform administration. Each has a
 * demonstration implementation and an HTTP implementation; the demonstration
 * implementation defines the contract.
 */
import { isDemonstrationMode } from '@/config/env';
import { apiClient } from '@/services/api/client';
import { ApiError } from '@/services/api/errors';
import type { ApiResponse } from '@/types/api';
import {
  mockAuditService,
  mockBillingService,
  mockOnboardingService,
  mockPlatformService,
  mockRegistrationService,
  mockSupportAccessService,
  mockSupportService,
  mockUserAdminService,
} from '@/services/mock/commercial.mock';

export type { OnboardingView, AuditQuery, StaffAccount, StaffMember, TicketPatch } from '@/services/mock/commercial.mock';

type Svc<T> = { [K in keyof T]: T[K] };
const data = async <T,>(p: Promise<ApiResponse<T>>): Promise<T> => (await p).data;
const qs = (o: object) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
};

export type BillingService = Svc<typeof mockBillingService>;
const httpBillingService: BillingService = {
  overview: () => data(apiClient.get('/billing')),
  changePlan: (_o, planCode, billingPeriod) => data(apiClient.post('/billing/plan-change', { planCode, billingPeriod })),
  cancelScheduledChange: () => data(apiClient.delete('/billing/plan-change')),
  activate: (_o, billingPeriod) => data(apiClient.post('/billing/activate', { billingPeriod })),
  setCancelAtPeriodEnd: (_o, cancel) => data(apiClient.post('/billing/cancellation', { cancel })),
  reportPayment: (_o, id, reference) => data(apiClient.post(`/billing/invoices/${encodeURIComponent(id)}/payment-reference`, { reference })),
};

export type RegistrationService = Svc<typeof mockRegistrationService>;
const httpRegistrationService: RegistrationService = {
  register: (input, idempotencyKey) => data(apiClient.post('/registrations', input, idempotencyKey ? { headers: { 'Idempotency-Key': idempotencyKey } } : undefined)),
};

export type OnboardingService = Svc<typeof mockOnboardingService>;
const httpOnboardingService: OnboardingService = {
  get: () => data(apiClient.get('/onboarding')),
  mark: (_o, step, outcome) => data(apiClient.post(`/onboarding/steps/${step}`, { outcome })),
  importFleet: (_o, kind, csv, dryRun, opts = {}) => data(apiClient.post(`/imports/${kind}`, { csv, dryRun, ...(opts.fileName ? { fileName: opts.fileName } : {}), ...(opts.mapping && Object.keys(opts.mapping).length ? { mapping: opts.mapping } : {}) })),
  imports: (_o, kind) => data(apiClient.get(`/imports${qs({ kind })}`)),
  importBatch: (_o, id) => data(apiClient.get(`/imports/${encodeURIComponent(id)}`)),
};

export type UserAdminService = Svc<typeof mockUserAdminService>;
const httpUserAdminService: UserAdminService = {
  invite: (_o, invitations) => data(apiClient.post('/members/invitations', { invitations })),
  renewInvitation: async (_o, memberId) => {
    const list = await data(apiClient.get<ApiResponse<{ id: string; userId?: string; email: string; status: string }[]>>('/members/invitations'));
    const member = await data(apiClient.get<ApiResponse<{ id: string; email: string }[]>>('/members'));
    const email = member.find((m) => m.id === memberId)?.email;
    const inv = list.find((i) => i.email === email && (i.status === 'pending' || i.status === 'expired'));
    if (!inv) throw new ApiError(404, { code: 'not_found', message: 'No open invitation was found for this person.' });
    return data(apiClient.post(`/members/invitations/${encodeURIComponent(inv.id)}/renew`));
  },
  changeRole: (_o, id, role) => data(apiClient.patch(`/members/${encodeURIComponent(id)}`, { role })),
  setStatus: (_o, id, status) => data(apiClient.patch(`/members/${encodeURIComponent(id)}`, { status })),
};

export type AuditService = Svc<typeof mockAuditService>;
const httpAuditService: AuditService = {
  list: (_o, q = {}) => data(apiClient.get(`/audit${qs({ ...q, pageSize: 200 })}`)),
};

export type SupportService = Svc<typeof mockSupportService>;
const httpSupportService: SupportService = {
  articles: () => data(apiClient.get('/help/articles')),
  list: () => data(apiClient.get('/support/tickets')),
  create: (_o, input) => data(apiClient.post('/support/tickets', input)),
  comment: (_o, id, text, attachments) => data(apiClient.post(`/support/tickets/${encodeURIComponent(id)}/comments`, { text, attachments })),
  close: (_o, id) => data(apiClient.post(`/support/tickets/${encodeURIComponent(id)}/close`)),
  reopen: (_o, id, reason) => data(apiClient.post(`/support/tickets/${encodeURIComponent(id)}/reopen`, { reason })),
};

export type SupportAccessService = Svc<typeof mockSupportAccessService>;
const httpSupportAccessService: SupportAccessService = {
  list: () => data(apiClient.get('/support-access')),
  decide: async (_o, id, decision, opts) => {
    await apiClient.post(`/support-access/requests/${encodeURIComponent(id)}/${decision}`, opts);
  },
  revoke: async (_o, id) => {
    await apiClient.post(`/support-access/grants/${encodeURIComponent(id)}/revoke`);
  },
};

export type PlatformService = Svc<typeof mockPlatformService>;
const httpPlatformService: PlatformService = {
  overview: () => data(apiClient.get('/platform/overview')),
  setAccountStatus: (orgId, status, reason) => data(apiClient.post(`/platform/organisations/${encodeURIComponent(orgId)}/status`, { status, reason })),
  tickets: () => data(apiClient.get('/platform/support/tickets')),
  updateTicket: (id, patch) => data(apiClient.patch(`/platform/support/tickets/${encodeURIComponent(id)}`, patch)),
  replyToTicket: (id, text, awaitCustomer, internal = false) => data(apiClient.post(`/platform/support/tickets/${encodeURIComponent(id)}/comments`, { text, awaitCustomer, internal })),
  me: () => data(apiClient.get('/platform/me')),
  staff: () => data(apiClient.get('/platform/staff')),
  users: () => data(apiClient.get('/platform/users')),
  createUser: (input) => data(apiClient.post('/platform/users', input)),
  updateUser: async (id, patch, reason) => {
    await apiClient.patch(`/platform/users/${encodeURIComponent(id)}`, { ...patch, reason });
  },
  rejectPaymentReport: async (id, reason) => {
    await apiClient.post(`/platform/invoices/${encodeURIComponent(id)}/reject-report`, { reason });
  },
  requestAccess: (orgId, reason) => data(apiClient.post('/platform/support-access/requests', { organisationId: orgId, reason })),
  accessRequests: () => data(apiClient.get('/platform/support-access')),
  auditLog: () => data(apiClient.get('/platform/audit')),
};

export const billingService = isDemonstrationMode ? mockBillingService : httpBillingService;
export const registrationService = isDemonstrationMode ? mockRegistrationService : httpRegistrationService;
export const onboardingService = isDemonstrationMode ? mockOnboardingService : httpOnboardingService;
export const userAdminService = isDemonstrationMode ? mockUserAdminService : httpUserAdminService;
export const auditService = isDemonstrationMode ? mockAuditService : httpAuditService;
export const supportService = isDemonstrationMode ? mockSupportService : httpSupportService;
export const supportAccessService = isDemonstrationMode ? mockSupportAccessService : httpSupportAccessService;
export const platformService = isDemonstrationMode ? mockPlatformService : httpPlatformService;
