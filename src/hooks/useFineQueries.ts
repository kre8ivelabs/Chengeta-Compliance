import { useMutation, useQuery } from '@tanstack/react-query';
import { fineService } from '@/services/finesService';
import type { FineFilters } from '@/services/mock/fines.mock';
import type { Currency } from '@/types/compliance';
import type { FineAttributionAction, FineNoticeInput } from '@/types/fines';
import type { AssignmentInput } from '@/types/fleet';
import { assignmentService } from '@/services/assignmentService';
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

// ---------------- Driver attribution ----------------
export function useDriverFines(driverId: string | undefined, enabled = true) {
  const org = useOrgId();
  return useQuery({ queryKey: ['fines', org, 'driver', driverId], queryFn: () => fineService.driverFines(org, driverId!), enabled: !!org && !!driverId && enabled });
}
export function useAttributionRequests(status?: string) {
  const org = useOrgId();
  return useQuery({ queryKey: ['fines', org, 'attribution-requests', status ?? 'all'], queryFn: () => fineService.attributionRequests(org, status), enabled: !!org });
}
export const useDecideAttribution = () => useOrgMutation((org, a: { id: string; body: FineAttributionAction }) => fineService.decideAttribution(org, a.id, a.body));
export const useRematchAll = () => useOrgMutation((org, _a: void) => fineService.rematchAll(org));
export const useRequestAttribution = () => useOrgMutation((org, a: { id: string; kind: 'correction' | 'identification'; proposedDriverId?: string | null; reason: string }) => fineService.requestAttribution(org, a.id, { kind: a.kind, proposedDriverId: a.proposedDriverId, reason: a.reason }));
export const useDecideAttributionRequest = () => useOrgMutation((org, a: { requestId: string; decision: 'accepted' | 'rejected'; driverId?: string | null; reason: string }) => fineService.decideAttributionRequest(org, a.requestId, { decision: a.decision, driverId: a.driverId, reason: a.reason }));
export const useWithdrawAttributionRequest = () => useOrgMutation((org, requestId: string) => fineService.withdrawAttributionRequest(org, requestId));
export const useStartBulkFinePayment = () => useOrgMutation((org, a: { noticeIds: string[]; idempotencyKey: string }) => fineService.startBulkPayment(org, a.noticeIds, a.idempotencyKey));

// ---------------- Assignment history ----------------
export function useVehicleAssignments(vehicleId: string | undefined) {
  const org = useOrgId();
  return useQuery({ queryKey: ['assignments', org, 'vehicle', vehicleId], queryFn: () => assignmentService.forVehicle(org, vehicleId!), enabled: !!org && !!vehicleId });
}
export function useDriverAssignments(driverId: string | undefined) {
  const org = useOrgId();
  return useQuery({ queryKey: ['assignments', org, 'driver', driverId], queryFn: () => assignmentService.forDriver(org, driverId!), enabled: !!org && !!driverId });
}
export const useRecordAssignment = () => useOrgMutation((org, a: { vehicleId: string; input: AssignmentInput }) => assignmentService.record(org, a.vehicleId, a.input));
export const useEndAssignment = () => useOrgMutation((org, a: { vehicleId: string; id: string; endsAt?: string | null; reason: string }) => assignmentService.end(org, a.vehicleId, a.id, { endsAt: a.endsAt, reason: a.reason }));
export const useVoidAssignment = () => useOrgMutation((org, a: { vehicleId: string; id: string; reason: string }) => assignmentService.void(org, a.vehicleId, a.id, a.reason));
export const useConfirmAssignmentStart = () => useOrgMutation((org, a: { vehicleId: string; id: string; startsAt: string; reason: string }) => assignmentService.confirmStart(org, a.vehicleId, a.id, { startsAt: a.startsAt, reason: a.reason }));
