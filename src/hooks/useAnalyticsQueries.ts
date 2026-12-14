import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import type { ExchangeRateInput, FinanceFilters, IntelligenceFilters } from '@/types/intelligence';
import { financeService, intelligenceService, reportService, workflowService } from '@/services/analyticsService';
import type { ReportId, ReportParams } from '@/types/reports';
import { useInvalidateFleet, useOrgId } from './useFleetQueries';

function useOrgMutation<A, R>(fn: (org: string, args: A) => Promise<R>) {
  const org = useOrgId();
  const invalidate = useInvalidateFleet();
  return useMutation({ mutationFn: (args: A) => fn(org, args), onSuccess: invalidate });
}

export function useIntelligence(filters: IntelligenceFilters) {
  const org = useOrgId();
  return useQuery({ queryKey: ['intelligence', org, filters], queryFn: () => intelligenceService.overview(org, filters), enabled: !!org, placeholderData: keepPreviousData });
}

export function useFinance(filters: FinanceFilters) {
  const org = useOrgId();
  return useQuery({ queryKey: ['finance', org, filters], queryFn: () => financeService.overview(org, filters), enabled: !!org, placeholderData: keepPreviousData });
}
export const useRecordExchangeRate = () => useOrgMutation((org, input: ExchangeRateInput) => financeService.recordExchangeRate(org, input));

export function useWorkflows() {
  const org = useOrgId();
  return useQuery({ queryKey: ['workflows', org], queryFn: () => workflowService.list(org), enabled: !!org });
}
export function useWorkflowTemplates() {
  const org = useOrgId();
  return useQuery({ queryKey: ['workflows', org, 'templates'], queryFn: () => workflowService.templates(org), enabled: !!org });
}
export const useStartWorkflow = () => useOrgMutation((org, a: { templateId: string; alertId: string }) => workflowService.start(org, a));
export const useCompleteWorkflowStep = () => useOrgMutation((org, a: { id: string; stepId: string; note?: string }) => workflowService.completeStep(org, a.id, { stepId: a.stepId, note: a.note }));
export const useCancelWorkflow = () => useOrgMutation((org, a: { id: string; reason: string }) => workflowService.cancel(org, a.id, a.reason));
export const useUpdateWorkflowTemplate = () => useOrgMutation((org, a: { id: string; enabled?: boolean; targetDays?: number }) => workflowService.updateTemplate(org, a.id, { enabled: a.enabled, targetDays: a.targetDays }));

export function useReport(id: ReportId | null, params: ReportParams) {
  const org = useOrgId();
  return useQuery({ queryKey: ['reports', org, id, params], queryFn: () => reportService.run(org, id!, params), enabled: !!org && !!id, placeholderData: keepPreviousData });
}
export function useRecordReportExport() {
  const org = useOrgId();
  return useMutation({ mutationFn: (a: { id: ReportId; format: 'csv' | 'pdf'; rows: number }) => reportService.recordExport(org, a.id, a.format, a.rows) });
}
