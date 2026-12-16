import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { commercialAdminService, paymentsService, simulatorService } from '@/services/paymentsService';
import type { CommercialSettings, CustomTerms, PlanCode, PlanConfigInput, ServiceFee } from '@/types/commercial';
import type { Currency } from '@/types/compliance';
import type { ProviderMode } from '@/types/payments';
import { useOrgId } from './useFleetQueries';

type P = typeof paymentsService;
type Rest<F> = F extends (org: string, ...rest: infer R) => unknown ? R : never;

/** Everything that a payment action can change, refreshed together so screens never disagree. */
const PAYMENT_KEYS = ['payments', 'billing', 'audit', 'platform'];

function usePay<K extends keyof P>(key: K) {
  const org = useOrgId();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: Rest<P[K]>) => (paymentsService[key] as (o: string, ...a: unknown[]) => Promise<Awaited<ReturnType<P[K]>>>)(org, ...(args as unknown[])),
    onSuccess: async () => {
      await qc.invalidateQueries({ predicate: (q) => PAYMENT_KEYS.includes(String(q.queryKey[0])) });
    },
  });
}

function usePayQuery<K extends 'overview' | 'reference' | 'obligations' | 'feeSchedule' | 'quotations' | 'paymentRequests' | 'transactions' | 'refunds' | 'approvalPolicy' | 'receipts' | 'reconciliation'>(key: K, enabled = true) {
  const org = useOrgId();
  return useQuery({
    queryKey: ['payments', org, key],
    queryFn: () => (paymentsService[key] as (o: string) => Promise<Awaited<ReturnType<P[K]>>>)(org),
    enabled: !!org && enabled,
  });
}

export const usePaymentsOverview = () => usePayQuery('overview');
export const usePaymentsReference = () => usePayQuery('reference');
export const useObligations = () => usePayQuery('obligations');
export const useFeeSchedule = () => usePayQuery('feeSchedule');
export const useQuotations = () => usePayQuery('quotations');
export const usePaymentRequests = () => usePayQuery('paymentRequests');
export const useTransactions = () => usePayQuery('transactions');
export const useRefunds = () => usePayQuery('refunds');
export const useApprovalPolicy = () => usePayQuery('approvalPolicy');
export const useReceipts = () => usePayQuery('receipts');
export const useReconciliation = () => usePayQuery('reconciliation');
export function useLedger(ledger?: Parameters<P['ledger']>[1]) {
  const org = useOrgId();
  return useQuery({ queryKey: ['payments', org, 'ledger', ledger ?? 'all'], queryFn: () => paymentsService.ledger(org, ledger), enabled: !!org });
}

export const useCreateObligation = () => usePay('createObligation');
export const useImportStatement = () => usePay('importStatement');
export const useVerifyObligation = () => usePay('verifyObligation');
export const useCancelObligation = () => usePay('cancelObligation');
export const useSaveFee = () => usePay('saveFee');
export const useDeleteFee = () => usePay('deleteFee');
export const usePreviewQuotation = () => usePay('previewQuotation');
export const useCreateQuotation = () => usePay('createQuotation');
export const useIssueQuotation = () => usePay('issueQuotation');
export const useDecideQuotation = () => usePay('decideQuotation');
export const useConvertQuotation = () => usePay('convertQuotation');
export const usePayInvoice = () => usePay('payInvoice');
export const useDecidePayment = () => usePay('decidePayment');
export const useCancelPayment = () => usePay('cancelPayment');
export const useStartPayment = () => usePay('startPayment');
export const useLookupTransaction = () => usePay('lookupTransaction');
export const useRecordDirectPayment = () => usePay('recordDirectPayment');
export const useConfirmDirectPayment = () => usePay('confirmDirectPayment');
export const useRequestRefund = () => usePay('requestRefund');
export const useDecideRefund = () => usePay('decideRefund');
export const useCompleteRefund = () => usePay('completeRefund');
export const useUpdateApprovalPolicy = () => usePay('updateApprovalPolicy');
export const useReconcile = () => usePay('reconcile');

// ---- Demonstration simulator ----
export function useSimulatorCheckout(transactionId: string) {
  const org = useOrgId();
  return useQuery({ queryKey: ['payments', org, 'simulator', transactionId], queryFn: () => simulatorService.checkout(org, transactionId), enabled: !!org && !!transactionId });
}
export function useSimulatorAction() {
  const org = useOrgId();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: { transactionId: string; action: 'succeeded' | 'failed' | 'partial' | 'processing' | 'replay' | 'forge' }) =>
      a.action === 'replay' ? simulatorService.replay(org, a.transactionId) : a.action === 'forge' ? simulatorService.forge(org, a.transactionId) : simulatorService.complete(org, a.transactionId, a.action),
    onSuccess: async () => {
      await qc.invalidateQueries({ predicate: (q) => PAYMENT_KEYS.includes(String(q.queryKey[0])) });
    },
  });
}

// ---- CHENGETA commercial administration ----
function useAdmin<A, R>(fn: (a: A) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async () => {
      await qc.invalidateQueries({ predicate: (q) => ['platform', 'billing', 'payments', 'organisations'].includes(String(q.queryKey[0])) });
    },
  });
}
export const useCommercialAdmin = () => useQuery({ queryKey: ['platform', 'commercial'], queryFn: () => commercialAdminService.view() });
export const usePaymentsAdmin = () => useQuery({ queryKey: ['platform', 'payments'], queryFn: () => commercialAdminService.payments() });
export const useUpdatePlan = () => useAdmin((a: { code: PlanCode; input: PlanConfigInput; reason: string }) => commercialAdminService.updatePlan(a.code, a.input, a.reason));
export const useUpdateCommercialSettings = () => useAdmin((a: Pick<CommercialSettings, 'annualDiscountPercent' | 'paymentTermsDays'> & { reason: string }) => commercialAdminService.updateSettings({ annualDiscountPercent: a.annualDiscountPercent, paymentTermsDays: a.paymentTermsDays }, a.reason));
export const useUpdateServiceFee = () => useAdmin((a: { code: string; input: Pick<ServiceFee, 'name' | 'amountMinor' | 'unit' | 'active'>; reason: string }) => commercialAdminService.updateServiceFee(a.code, a.input, a.reason));
export const useSetCustomTerms = () => useAdmin((a: { orgId: string; terms: Omit<CustomTerms, 'agreedBy' | 'agreedAt'> | null; reason: string }) => commercialAdminService.setCustomTerms(a.orgId, a.terms, a.reason));
export const useSetPaymentInstructions = () => useAdmin((a: { text: string; reason: string }) => commercialAdminService.setPaymentInstructions(a.text, a.reason));
export const useIssueSubscriptionInvoice = () => useAdmin((orgId: string) => commercialAdminService.issueSubscriptionInvoice(orgId));
export const useIssueServiceInvoice = () => useAdmin((a: { orgId: string; feeCode: string; quantity: number; note: string }) => commercialAdminService.issueServiceInvoice(a.orgId, a.feeCode, a.quantity, a.note));
export const useConfirmBankTransfer = () => useAdmin((a: { invoiceId: string; statementReference: string; amountMinor: number | null; reason: string }) => commercialAdminService.confirmBankTransfer(a.invoiceId, a.statementReference, a.amountMinor, a.reason));
export const useVoidInvoice = () => useAdmin((a: { invoiceId: string; reason: string }) => commercialAdminService.voidInvoice(a.invoiceId, a.reason));
export const useIssueCreditNote = () => useAdmin((a: { invoiceId: string; amountMinor: number; reason: string }) => commercialAdminService.issueCreditNote(a.invoiceId, a.amountMinor, a.reason));
export const useCompleteChengetaRefund = () => useAdmin((a: { refundId: string; bankReference: string }) => commercialAdminService.completeChengetaRefund(a.refundId, a.bankReference));
export const useUpdateProvider = () =>
  useAdmin((a: { id: string; input: { mode: ProviderMode; agreementSignedAt: string | null; certificationCompletedAt: string | null; liveTestPassedAt: string | null; feePercent: number | null; feeFixedMinor: number | null } }) => commercialAdminService.updateProvider(a.id, a.input));
export const useRecordSettlement = () =>
  useAdmin((a: { providerId: string; beneficiaryId: string; currency: Currency; transactionIds: string[]; statementReference: string; netMinor: number; note: string }) => commercialAdminService.recordSettlement(a));
