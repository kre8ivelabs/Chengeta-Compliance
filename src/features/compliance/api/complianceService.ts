import { isDemonstrationMode } from '@/config/env';
import { apiClient } from '@/services/api/client';
import type { ApiResponse } from '@/types/api';
import type { ComplianceProfileSummary } from '@/types/fleet';
import type { ComplianceRecordView, RecordCreateInput, RecordUpdateInput } from '@/types/records';
import { mockComplianceService } from '@/services/mock/fleet.mock';

export interface ComplianceService {
  listProfiles(orgId: string): Promise<ComplianceProfileSummary[]>;
  /** "renewal" creates a new record and supersedes the old one; "correction" edits in place. */
  updateRecord(orgId: string, recordId: string, input: RecordUpdateInput): Promise<ComplianceRecordView>;
  createRecord(orgId: string, input: RecordCreateInput): Promise<ComplianceRecordView>;
  verifyRecord(orgId: string, recordId: string, decision: 'verified' | 'rejected', reason?: string): Promise<ComplianceRecordView>;
}

const httpComplianceService: ComplianceService = {
  listProfiles: async () => (await apiClient.get<ApiResponse<ComplianceProfileSummary[]>>('/compliance/profiles')).data,
  updateRecord: async (_o, recordId, input) =>
    (await apiClient.post<ApiResponse<ComplianceRecordView>>(`/compliance/records/${recordId}/${input.mode === 'renewal' ? 'renew' : 'correct'}`, input)).data,
  createRecord: async (_o, input) => (await apiClient.post<ApiResponse<ComplianceRecordView>>('/compliance/records', input)).data,
  verifyRecord: async (_o, id, decision, reason) => (await apiClient.post<ApiResponse<ComplianceRecordView>>(`/compliance/records/${id}/verification`, { decision, reason })).data,
};

export const complianceService: ComplianceService = isDemonstrationMode ? mockComplianceService : httpComplianceService;
