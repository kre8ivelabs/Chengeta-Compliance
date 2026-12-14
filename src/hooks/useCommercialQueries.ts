import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  auditService,
  billingService,
  onboardingService,
  platformService,
  supportAccessService,
  supportService,
  userAdminService,
  type AuditQuery,
} from '@/services/commercialService';
import type { ImportKind, Invitation, NewTicketInput, PlanCode, PlanConfigInput, AccountStatus, SupportAccessScope, TicketAttachment, TicketStatus } from '@/types/commercial';
import type { OrganisationRole } from '@/types/auth';
import { useInvalidateFleet, useOrgId } from './useFleetQueries';

function useOrgMutation<A, R>(fn: (org: string, args: A) => Promise<R>) {
  const org = useOrgId();
  const invalidate = useInvalidateFleet();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: A) => fn(org, args),
    onSuccess: async () => {
      await invalidate();
      await qc.invalidateQueries({ queryKey: ['organisations'] });
    },
  });
}

// ---- Billing ----
export function useBilling() {
  const org = useOrgId();
  return useQuery({ queryKey: ['billing', org], queryFn: () => billingService.overview(org), enabled: !!org });
}
export const useChangePlan = () => useOrgMutation((org, code: PlanCode) => billingService.changePlan(org, code));
export const useCancelScheduledChange = () => useOrgMutation((org, _: void) => billingService.cancelScheduledChange(org));
export const useActivateSubscription = () => useOrgMutation((org, _: void) => billingService.activate(org));
export const useSetCancelAtPeriodEnd = () => useOrgMutation((org, cancel: boolean) => billingService.setCancelAtPeriodEnd(org, cancel));
export const useReportPayment = () => useOrgMutation((org, a: { invoiceId: string; reference: string }) => billingService.reportPayment(org, a.invoiceId, a.reference));

// ---- Onboarding and imports ----
export function useOnboarding() {
  const org = useOrgId();
  return useQuery({ queryKey: ['onboarding', org], queryFn: () => onboardingService.get(org), enabled: !!org });
}
export const useMarkOnboardingStep = () => useOrgMutation((org, a: { step: number; outcome: 'done' | 'skipped' }) => onboardingService.mark(org, a.step, a.outcome));
export const useFleetImport = () => useOrgMutation((org, a: { kind: ImportKind; csv: string; dryRun: boolean }) => onboardingService.importFleet(org, a.kind, a.csv, a.dryRun));

// ---- Users and audit ----
export const useInviteUsers = () => useOrgMutation((org, invitations: Invitation[]) => userAdminService.invite(org, invitations));
export const useChangeRole = () => useOrgMutation((org, a: { memberId: string; role: OrganisationRole }) => userAdminService.changeRole(org, a.memberId, a.role));
export const useSetMemberStatus = () => useOrgMutation((org, a: { memberId: string; status: 'active' | 'deactivated' }) => userAdminService.setStatus(org, a.memberId, a.status));
export function useAuditLog(q: AuditQuery, enabled = true) {
  const org = useOrgId();
  return useQuery({ queryKey: ['audit', org, q], queryFn: () => auditService.list(org, q), enabled: !!org && enabled });
}

// ---- Support ----
export function useKnowledgeBase() {
  return useQuery({ queryKey: ['help-articles'], queryFn: () => supportService.articles(), staleTime: Infinity });
}
export function useTickets() {
  const org = useOrgId();
  return useQuery({ queryKey: ['support', org], queryFn: () => supportService.list(org), enabled: !!org });
}
export const useCreateTicket = () => useOrgMutation((org, input: NewTicketInput) => supportService.create(org, input));
export const useCommentTicket = () => useOrgMutation((org, a: { ticketId: string; text: string; attachments: TicketAttachment[] }) => supportService.comment(org, a.ticketId, a.text, a.attachments));
export const useCloseTicket = () => useOrgMutation((org, ticketId: string) => supportService.close(org, ticketId));

export function useSupportAccess(enabled: boolean) {
  const org = useOrgId();
  return useQuery({ queryKey: ['support-access', org], queryFn: () => supportAccessService.list(org), enabled: !!org && enabled });
}
export const useDecideSupportAccess = () =>
  useOrgMutation((org, a: { requestId: string; decision: 'grant' | 'decline'; hours: number; scope: SupportAccessScope }) => supportAccessService.decide(org, a.requestId, a.decision, { hours: a.hours, scope: a.scope }));
export const useRevokeSupportAccess = () => useOrgMutation((org, grantId: string) => supportAccessService.revoke(org, grantId));

// ---- Platform administration ----
function usePlatformMutation<A, R>(fn: (args: A) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async () => {
      await qc.invalidateQueries({ predicate: (q) => ['platform', 'organisations', 'billing', 'support', 'support-access'].includes(String(q.queryKey[0])) });
    },
  });
}
export function usePlatformOverview() {
  return useQuery({ queryKey: ['platform', 'overview'], queryFn: () => platformService.overview() });
}
export function usePlatformTickets() {
  return useQuery({ queryKey: ['platform', 'tickets'], queryFn: () => platformService.tickets() });
}
export function usePlatformAccess() {
  return useQuery({ queryKey: ['platform', 'access'], queryFn: () => platformService.accessRequests() });
}
export function usePlatformAudit() {
  return useQuery({ queryKey: ['platform', 'audit'], queryFn: () => platformService.auditLog() });
}
export const useUpdatePlan = () => usePlatformMutation((a: { code: PlanCode; input: PlanConfigInput }) => platformService.updatePlan(a.code, a.input));
export const useSetPaymentInstructions = () => usePlatformMutation((text: string) => platformService.setPaymentInstructions(text));
export const useIssueInvoice = () => usePlatformMutation((orgId: string) => platformService.issueInvoice(orgId));
export const useConfirmPayment = () => usePlatformMutation((invoiceId: string) => platformService.confirmPayment(invoiceId));
export const useVoidInvoice = () => usePlatformMutation((a: { invoiceId: string; reason: string }) => platformService.voidInvoice(a.invoiceId, a.reason));
export const useSetAccountStatus = () => usePlatformMutation((a: { orgId: string; status: AccountStatus; reason: string }) => platformService.setAccountStatus(a.orgId, a.status, a.reason));
export const useUpdateTicket = () => usePlatformMutation((a: { ticketId: string; patch: { status?: TicketStatus; assignee?: string | null; resolution?: string } }) => platformService.updateTicket(a.ticketId, a.patch));
export const useReplyTicket = () => usePlatformMutation((a: { ticketId: string; text: string; awaitCustomer: boolean }) => platformService.replyToTicket(a.ticketId, a.text, a.awaitCustomer));
export const useRequestAccess = () => usePlatformMutation((a: { orgId: string; reason: string }) => platformService.requestAccess(a.orgId, a.reason));
