import { useMutation, useQuery } from '@tanstack/react-query';
import type { ComplianceCategory } from '@/types/compliance';
import type { AlertFilters, ClaimInput, ClaimStatus, InspectionBookingInput, InspectionOutcomeInput, ReconciliationStatus, TollAccount, TollTransactionInput, Insurer, Broker, Money } from '@/types/operations';
import type { AlertPriority, AlertStatus, AutomationRule } from '@/domain/alerts';
import type { IntegrationConfigInput } from '@/types/integrations';
import type { OrganisationSettings, PermitCategory } from '@/types/settings';
import {
  alertService,
  inspectionService,
  insuranceService,
  integrationService,
  memberService,
  recordQueryService,
  settingsService,
  tollService,
} from '@/services/operationsService';
import { useInvalidateFleet, useOrgId } from './useFleetQueries';

function useOrgMutation<A, R>(fn: (org: string, args: A) => Promise<R>) {
  const org = useOrgId();
  const invalidate = useInvalidateFleet();
  return useMutation({ mutationFn: (args: A) => fn(org, args), onSuccess: invalidate });
}

// ---- Records, members, settings ----
export function useRecordRows(categories: ComplianceCategory[], includeHistory = false) {
  const org = useOrgId();
  return useQuery({ queryKey: ['records', org, categories.join(','), includeHistory], queryFn: () => recordQueryService.list(org, { categories, includeHistory }), enabled: !!org });
}
export function useMembers() {
  const org = useOrgId();
  return useQuery({ queryKey: ['members', org], queryFn: () => memberService.list(org), enabled: !!org, staleTime: 60_000 });
}
export function useSettings() {
  const org = useOrgId();
  return useQuery({ queryKey: ['settings', org], queryFn: () => settingsService.get(org), enabled: !!org });
}
export const useUpdateSettings = () =>
  useOrgMutation((org, a: { patch: Partial<Omit<OrganisationSettings, 'updatedAt' | 'updatedBy'>>; summary: string }) => settingsService.update(org, a.patch, a.summary));
export const useSavePermitCategory = () => useOrgMutation((org, c: Omit<PermitCategory, 'id'> & { id?: string }) => settingsService.savePermitCategory(org, c));

// ---- Alerts ----
export function useAlerts(filters: AlertFilters = {}) {
  const org = useOrgId();
  return useQuery({ queryKey: ['alerts', org, 'list', filters], queryFn: () => alertService.list(org, filters), enabled: !!org });
}
export function useAlertSummary() {
  const org = useOrgId();
  return useQuery({ queryKey: ['alerts', org, 'summary'], queryFn: () => alertService.summary(org), enabled: !!org });
}
export function useAlert(id: string | null) {
  const org = useOrgId();
  return useQuery({ queryKey: ['alerts', org, 'one', id], queryFn: () => alertService.get(org, id!), enabled: !!org && !!id });
}
export function useNotificationLog() {
  const org = useOrgId();
  return useQuery({ queryKey: ['alerts', org, 'log'], queryFn: () => alertService.notificationLog(org), enabled: !!org });
}
export const useAcknowledgeAlert = () => useOrgMutation((org, id: string) => alertService.acknowledge(org, id));
export const useUpdateAlert = () =>
  useOrgMutation((org, a: { id: string; patch: { status?: AlertStatus; assigneeId?: string | null; priority?: AlertPriority; dueDate?: string; note?: string } }) => alertService.update(org, a.id, a.patch));
export const useCommentAlert = () => useOrgMutation((org, a: { id: string; text: string }) => alertService.comment(org, a.id, a.text));
export const useUpdateAlertRules = () => useOrgMutation((org, rules: AutomationRule[]) => alertService.updateRules(org, rules));

// ---- Insurance ----
export function useInsurers() {
  const org = useOrgId();
  return useQuery({ queryKey: ['ops', org, 'insurers'], queryFn: () => insuranceService.insurers(org), enabled: !!org });
}
export function useBrokers() {
  const org = useOrgId();
  return useQuery({ queryKey: ['ops', org, 'brokers'], queryFn: () => insuranceService.brokers(org), enabled: !!org });
}
export function useClaims() {
  const org = useOrgId();
  return useQuery({ queryKey: ['ops', org, 'claims'], queryFn: () => insuranceService.claims(org), enabled: !!org });
}
export const useSaveInsurer = () => useOrgMutation((org, i: Omit<Insurer, 'id' | 'organisationId'> & { id?: string }) => insuranceService.saveInsurer(org, i));
export const useSaveBroker = () => useOrgMutation((org, b: Omit<Broker, 'id' | 'organisationId'> & { id?: string }) => insuranceService.saveBroker(org, b));
export const useCreateClaim = () => useOrgMutation((org, input: ClaimInput) => insuranceService.createClaim(org, input));
export const useUpdateClaimStatus = () =>
  useOrgMutation((org, a: { id: string; status: ClaimStatus; note?: string; insurerReference?: string; amountSettled?: Money }) => {
    const { id, ...input } = a;
    return insuranceService.updateClaimStatus(org, id, input);
  });

// ---- Tolls ----
export function useTollAccounts() {
  const org = useOrgId();
  return useQuery({ queryKey: ['ops', org, 'toll-accounts'], queryFn: () => tollService.accounts(org), enabled: !!org });
}
export function useTollTransactions() {
  const org = useOrgId();
  return useQuery({ queryKey: ['ops', org, 'toll-transactions'], queryFn: () => tollService.transactions(org), enabled: !!org });
}
export const useCreateTollAccount = () => useOrgMutation((org, input: Pick<TollAccount, 'provider' | 'accountReference' | 'label'>) => tollService.createAccount(org, input));
export const useCreateTollTransaction = () => useOrgMutation((org, input: TollTransactionInput) => tollService.createTransaction(org, input));
export const useImportTolls = () => useOrgMutation((org, a: { accountId: string; csv: string; dryRun: boolean }) => tollService.importCsv(org, a.accountId, a.csv, a.dryRun));
export const useReconcileTolls = () =>
  useOrgMutation((org, a: { ids: string[]; status: ReconciliationStatus; vehicleId?: string | null; note?: string }) => {
    const { ids, ...input } = a;
    return tollService.reconcile(org, ids, input);
  });

// ---- Inspections ----
export function useInspections() {
  const org = useOrgId();
  return useQuery({ queryKey: ['ops', org, 'inspections'], queryFn: () => inspectionService.list(org), enabled: !!org });
}
export const useBookInspection = () => useOrgMutation((org, input: InspectionBookingInput) => inspectionService.book(org, input));
export const useRecordInspectionOutcome = () => useOrgMutation((org, a: { id: string; input: InspectionOutcomeInput }) => inspectionService.recordOutcome(org, a.id, a.input));
export const useCancelInspection = () => useOrgMutation((org, a: { id: string; status: 'cancelled' | 'missed'; reason: string }) => inspectionService.cancel(org, a.id, a.status, a.reason));
export const useCompleteCorrectiveAction = () => useOrgMutation((org, a: { inspectionId: string; actionId: string; note: string }) => inspectionService.completeAction(org, a.inspectionId, a.actionId, a.note));

// ---- Integrations ----
export function useIntegrations() {
  const org = useOrgId();
  return useQuery({ queryKey: ['integrations', org], queryFn: () => integrationService.list(org), enabled: !!org });
}
export const useConfigureIntegration = () => useOrgMutation((org, a: { id: string; input: IntegrationConfigInput }) => integrationService.configure(org, a.id, a.input));
export const useSyncIntegration = () => useOrgMutation((org, id: string) => integrationService.sync(org, id));
export const useSetIntegrationEnabled = () => useOrgMutation((org, a: { id: string; enabled: boolean }) => integrationService.setEnabled(org, a.id, a.enabled));
