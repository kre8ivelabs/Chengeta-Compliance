/**
 * Finance & Payments services: arrears register, fee schedule, quotations,
 * payment requests and their payment attempts, refunds, receipts, ledgers,
 * reconciliation, and CHENGETA's commercial administration.
 *
 * In demonstration mode the browser runs the simulator in
 * services/mock/payments.mock.ts. Otherwise every call goes to the API
 * server, which holds the provider credentials and webhook secrets; none of
 * them are ever sent to the browser.
 */
import { isDemonstrationMode } from '@/config/env';
import { apiClient } from '@/services/api/client';
import type { ApiResponse } from '@/types/api';
import { mockPaymentsService, mockSimulatorService } from '@/services/mock/payments.mock';
import { mockCommercialAdminService } from '@/services/mock/commercialAdmin.mock';

export type { PaymentsCentreOverview, PaymentsReference } from '@/services/mock/payments.mock';
export type { CommercialAdminView, PaymentsAdminView } from '@/services/mock/commercialAdmin.mock';

type Svc<T> = { [K in keyof T]: T[K] };
const data = async <T,>(p: Promise<ApiResponse<T>>): Promise<T> => (await p).data;
const id = encodeURIComponent;

export type PaymentsService = Svc<typeof mockPaymentsService>;
const httpPaymentsService: PaymentsService = {
  overview: () => data(apiClient.get('/payments/overview')),
  reference: () => data(apiClient.get('/payments/reference')),
  obligations: () => data(apiClient.get('/payments/obligations')),
  createObligation: (_o, input) => data(apiClient.post('/payments/obligations', input)),
  importStatement: (_o, beneficiaryId, statementName, csv, dryRun) => data(apiClient.post('/payments/obligations/import', { beneficiaryId, statementName, csv, dryRun })),
  verifyObligation: (_o, oid, decision, note) => data(apiClient.post(`/payments/obligations/${id(oid)}/verification`, { decision, note })),
  cancelObligation: (_o, oid, reason) => data(apiClient.post(`/payments/obligations/${id(oid)}/cancel`, { reason })),
  feeSchedule: () => data(apiClient.get('/payments/fee-schedule')),
  saveFee: (_o, input) => data(apiClient.put('/payments/fee-schedule', input)),
  deleteFee: (_o, fid) => data(apiClient.delete(`/payments/fee-schedule/${id(fid)}`)),
  quotations: () => data(apiClient.get('/payments/quotations')),
  previewQuotation: (_o, sel) => data(apiClient.post('/payments/quotations/preview', sel)),
  createQuotation: (_o, input) => data(apiClient.post('/payments/quotations', input)),
  issueQuotation: (_o, qid) => data(apiClient.post(`/payments/quotations/${id(qid)}/issue`)),
  decideQuotation: (_o, qid, decision, reason) => data(apiClient.post(`/payments/quotations/${id(qid)}/decision`, { decision, reason })),
  convertQuotation: (_o, qid) => data(apiClient.post(`/payments/quotations/${id(qid)}/convert`)),
  paymentRequests: () => data(apiClient.get('/payments/requests')),
  payInvoice: (_o, iid) => data(apiClient.post(`/billing/invoices/${id(iid)}/payment-request`)),
  decidePayment: (_o, rid, decision, note) => data(apiClient.post(`/payments/requests/${id(rid)}/decision`, { decision, note })),
  cancelPayment: (_o, rid, reason) => data(apiClient.post(`/payments/requests/${id(rid)}/cancel`, { reason })),
  startPayment: (_o, rid, input) =>
    data(apiClient.post(`/payments/requests/${id(rid)}/transactions`, { providerId: input.providerId, channel: input.channel, amountMinor: input.amountMinor }, { headers: { 'Idempotency-Key': input.idempotencyKey } })),
  lookupTransaction: (_o, tid) => data(apiClient.post(`/payments/transactions/${id(tid)}/status-lookup`)),
  transactions: () => data(apiClient.get('/payments/transactions')),
  recordDirectPayment: (_o, rid, input) =>
    data(apiClient.post(`/payments/requests/${id(rid)}/direct-payments`, { amountMinor: input.amountMinor, beneficiaryReceipt: input.beneficiaryReceipt, paidOn: input.paidOn }, { headers: { 'Idempotency-Key': input.idempotencyKey } })),
  confirmDirectPayment: (_o, tid, decision, note) => data(apiClient.post(`/payments/transactions/${id(tid)}/confirmation`, { decision, note })),
  refunds: () => data(apiClient.get('/payments/refunds')),
  requestRefund: (_o, rid, amountMinor, reason) => data(apiClient.post(`/payments/requests/${id(rid)}/refunds`, { amountMinor, reason })),
  decideRefund: (_o, fid, decision, note) => data(apiClient.post(`/payments/refunds/${id(fid)}/decision`, { decision, note })),
  completeRefund: (_o, fid, note) => data(apiClient.post(`/payments/refunds/${id(fid)}/complete`, { note })),
  approvalPolicy: () => data(apiClient.get('/payments/approval-policy')),
  updateApprovalPolicy: (_o, input) => data(apiClient.put('/payments/approval-policy', input)),
  receipts: () => data(apiClient.get('/payments/receipts')),
  ledger: (_o, ledger) => data(apiClient.get(`/payments/ledger${ledger ? `?ledger=${ledger}` : ''}`)),
  reconciliation: () => data(apiClient.get('/payments/reconciliation')),
  reconcile: (_o, transactionIds, statementReference) => data(apiClient.post('/payments/reconciliation', { transactionIds, statementReference })),
};

/** The simulator exists only in demonstration mode. Real checkouts happen on the provider's own page. */
export type SimulatorService = Svc<typeof mockSimulatorService>;
const unavailable = async (): Promise<never> => {
  throw new Error('The payment simulator is only available in demonstration mode.');
};
const httpSimulatorService: SimulatorService = { checkout: unavailable, complete: unavailable, replay: unavailable, forge: unavailable };

export type CommercialAdminService = Svc<typeof mockCommercialAdminService>;
const httpCommercialAdminService: CommercialAdminService = {
  view: () => data(apiClient.get('/platform/commercial')),
  updatePlan: (code, input) => data(apiClient.put(`/platform/plans/${code}`, input)),
  updateSettings: (input) => data(apiClient.put('/platform/commercial/settings', input)),
  updateServiceFee: (code, input) => data(apiClient.put(`/platform/commercial/service-fees/${id(code)}`, input)),
  setCustomTerms: (orgId, terms) => data(apiClient.put(`/platform/organisations/${id(orgId)}/terms`, { terms })),
  setPaymentInstructions: (text) => data(apiClient.put('/platform/payment-instructions', { text })),
  issueSubscriptionInvoice: (orgId) => data(apiClient.post(`/platform/organisations/${id(orgId)}/invoices`, { kind: 'subscription' })),
  issueServiceInvoice: (orgId, feeCode, quantity, note) => data(apiClient.post(`/platform/organisations/${id(orgId)}/invoices`, { kind: 'service', feeCode, quantity, note })),
  confirmBankTransfer: (iid, statementReference, amountMinor) => data(apiClient.post(`/platform/invoices/${id(iid)}/confirm-payment`, { statementReference, amountMinor })),
  voidInvoice: (iid, reason) => data(apiClient.post(`/platform/invoices/${id(iid)}/void`, { reason })),
  issueCreditNote: (iid, amountMinor, reason) => data(apiClient.post(`/platform/invoices/${id(iid)}/credit-notes`, { amountMinor, reason })),
  completeChengetaRefund: (rid, bankReference) => data(apiClient.post(`/platform/refunds/${id(rid)}/complete`, { bankReference })),
  payments: () => data(apiClient.get('/platform/payments')),
  updateProvider: (pid, input) => data(apiClient.put(`/platform/payment-providers/${id(pid)}`, input)),
  recordSettlement: (input) => data(apiClient.post('/platform/settlements', input)),
};

export const paymentsService = isDemonstrationMode ? mockPaymentsService : httpPaymentsService;
export const simulatorService = isDemonstrationMode ? mockSimulatorService : httpSimulatorService;
export const commercialAdminService = isDemonstrationMode ? mockCommercialAdminService : httpCommercialAdminService;
