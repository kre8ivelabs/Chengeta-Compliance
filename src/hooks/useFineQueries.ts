import { useMutation, useQuery } from '@tanstack/react-query';
import { fineService } from '@/services/finesService';
import type { FineFilters } from '@/services/mock/fines.mock';
import type { Currency } from '@/types/compliance';
import type { FineNoticeInput } from '@/types/fines';
import { useInvalidateFleet, useOrgId } from './useFleetQueries';

function useOrgMutation<A, R>(fn: (org: string, args: A) => Promise<R>) {
  const org = useOrgId();
  const invalidate = useInvalidateFleet();
  return useMutation({ mutationFn: (args: A) => fn(org, args), onSuccess: invalidate });
}

export function useFineSummary() {
  const org = useOrgId();
  return useQuery({ queryKey: ['fines', org, 'summary'], queryFn: () => fineService.summary(org), enabled: !!org });
}
export function useFineNotices(filters: FineFilters = {}) {
  const org = useOrgId();
  return useQuery({ queryKey: ['fines', org, 'notices', filters], queryFn: () => fineService.list(org, filters), enabled: !!org });
}
export function useFineNotice(id: string | null) {
  const org = useOrgId();
  return useQuery({ queryKey: ['fines', org, 'notice', id], queryFn: () => fineService.get(org, id!), enabled: !!org && !!id });
}
export function useFinePayments() {
  const org = useOrgId();
  return useQuery({ queryKey: ['fines', org, 'payments'], queryFn: () => fineService.payments(org), enabled: !!org });
}
export function useFineProviders() {
  const org = useOrgId();
  return useQuery({ queryKey: ['fines', org, 'providers'], queryFn: () => fineService.providers(org), enabled: !!org });
}

export const useCreateFine = () => useOrgMutation((org, input: FineNoticeInput) => fineService.create(org, input));
export const useUpdateFine = () => useOrgMutation((org, a: { id: string; input: FineNoticeInput }) => fineService.update(org, a.id, a.input));
export const useImportFines = () => useOrgMutation((org, a: { csv: string; dryRun: boolean }) => fineService.importCsv(org, a.csv, a.dryRun));
export const useVerifyFine = () => useOrgMutation((org, a: { id: string; amountVerified: boolean; driverId?: string | null; note?: string }) => fineService.verify(org, a.id, { amountVerified: a.amountVerified, driverId: a.driverId, note: a.note }));
export const useCancelFine = () => useOrgMutation((org, a: { id: string; reason: string }) => fineService.cancel(org, a.id, a.reason));
export const useStartFinePayment = () => useOrgMutation((org, a: { id: string; idempotencyKey: string }) => fineService.startPayment(org, a.id, a.idempotencyKey));
export const useSetFineAttempt = () => useOrgMutation((org, a: { attemptId: string; status: 'awaiting_receipt' | 'failed' | 'cancelled'; note?: string }) => fineService.setAttemptStatus(org, a.attemptId, a.status, a.note));
export const useRecordFineReceipt = () =>
  useOrgMutation((org, a: { id: string; receiptNumber: string; amount: { amount: number; currency: Currency }; paidAt: string; documentId?: string; attemptId?: string }) => {
    const { id, ...body } = a;
    return fineService.recordReceipt(org, id, body);
  });
export const useReviewFineReceipt = () => useOrgMutation((org, a: { receiptId: string; decision: 'verified' | 'rejected'; reason?: string }) => fineService.reviewReceipt(org, a.receiptId, a.decision, a.reason));
export const useOpenFineDispute = () => useOrgMutation((org, a: { id: string; reason: string; officialReference?: string }) => fineService.openDispute(org, a.id, a.reason, a.officialReference));
export const useSetFineDispute = () => useOrgMutation((org, a: { disputeId: string; status: 'under_review' | 'upheld' | 'rejected' | 'withdrawn'; note: string; officialReference?: string }) => fineService.setDisputeStatus(org, a.disputeId, { status: a.status, note: a.note, officialReference: a.officialReference }));
export const useUpdateFineConnection = () => useOrgMutation((org, a: { code: string; requestReview?: boolean; evidence?: string; credential?: string }) => fineService.updateConnection(org, a.code, { requestReview: a.requestReview, evidence: a.evidence, credential: a.credential }));
export const useCheckFineProvider = () => useOrgMutation((org, code: string) => fineService.checkHealth(org, code));
