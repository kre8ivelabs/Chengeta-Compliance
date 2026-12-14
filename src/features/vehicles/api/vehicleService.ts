import { isDemonstrationMode } from '@/config/env';
import { apiClient } from '@/services/api/client';
import type { ApiResponse } from '@/types/api';
import type { OperationalStatus } from '@/types/compliance';
import type { SubjectEvaluation, VehicleInput, VehicleSummary } from '@/types/fleet';
import type { AuditEvent, ComplianceRecordView, DocumentMeta } from '@/types/records';
import { mockVehicleService } from '@/services/mock/fleet.mock';

export interface VehicleService {
  list(orgId: string): Promise<VehicleSummary[]>;
  get(orgId: string, id: string): Promise<VehicleSummary>;
  create(orgId: string, input: VehicleInput): Promise<VehicleSummary>;
  update(orgId: string, id: string, input: VehicleInput): Promise<VehicleSummary>;
  bulkUpdateStatus(orgId: string, ids: string[], status: OperationalStatus): Promise<void>;
  /** Current and superseded compliance records for the vehicle. */
  records(orgId: string, id: string): Promise<ComplianceRecordView[]>;
  documents(orgId: string, id: string): Promise<DocumentMeta[]>;
  activity(orgId: string, id: string): Promise<AuditEvent[]>;
  /** Compliance engine result with the reasons behind the score. */
  evaluation(orgId: string, id: string): Promise<SubjectEvaluation>;
}

const data = <T>(p: Promise<ApiResponse<T>>) => p.then((r) => r.data);

const httpVehicleService: VehicleService = {
  list: () => data(apiClient.get('/vehicles')),
  get: (_o, id) => data(apiClient.get(`/vehicles/${id}`)),
  create: (_o, input) => data(apiClient.post('/vehicles', input)),
  update: (_o, id, input) => data(apiClient.put(`/vehicles/${id}`, input)),
  bulkUpdateStatus: async (_o, ids, status) => {
    await apiClient.post('/vehicles/bulk/operational-status', { ids, status });
  },
  records: (_o, id) => data(apiClient.get(`/vehicles/${id}/compliance-records`, { query: { includeHistory: true } })),
  documents: (_o, id) => data(apiClient.get(`/vehicles/${id}/documents`)),
  activity: (_o, id) => data(apiClient.get(`/vehicles/${id}/activity`)),
  evaluation: (_o, id) => data(apiClient.get(`/vehicles/${id}/evaluation`)),
};

export const vehicleService: VehicleService = isDemonstrationMode ? mockVehicleService : httpVehicleService;
