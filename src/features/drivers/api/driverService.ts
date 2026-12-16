import { isDemonstrationMode } from '@/config/env';
import { apiClient } from '@/services/api/client';
import type { ApiResponse } from '@/types/api';
import type { DriverInput, DriverSummary, NewDriverInput, SubjectEvaluation } from '@/types/fleet';
import type { AuditEvent, ComplianceRecordView, DocumentMeta } from '@/types/records';
import { mockDriverService } from '@/services/mock/fleet.mock';

export interface DriverService {
  list(orgId: string): Promise<DriverSummary[]>;
  get(orgId: string, id: string): Promise<DriverSummary>;
  create(orgId: string, input: NewDriverInput): Promise<DriverSummary>;
  update(orgId: string, id: string, input: DriverInput): Promise<DriverSummary>;
  assignVehicle(orgId: string, driverId: string, vehicleId: string): Promise<void>;
  unassignVehicle(orgId: string, vehicleId: string): Promise<void>;
  records(orgId: string, id: string): Promise<ComplianceRecordView[]>;
  documents(orgId: string, id: string): Promise<DocumentMeta[]>;
  activity(orgId: string, id: string): Promise<AuditEvent[]>;
  evaluation(orgId: string, id: string): Promise<SubjectEvaluation>;
}

const data = <T>(p: Promise<ApiResponse<T>>) => p.then((r) => r.data);

const httpDriverService: DriverService = {
  list: () => data(apiClient.get('/drivers')),
  get: (_o, id) => data(apiClient.get(`/drivers/${id}`)),
  create: (_o, input) => data(apiClient.post('/drivers', input)),
  update: (_o, id, input) => data(apiClient.put(`/drivers/${id}`, input)),
  assignVehicle: async (_o, driverId, vehicleId) => {
    await apiClient.put(`/vehicles/${vehicleId}/driver`, { driverId });
  },
  unassignVehicle: async (_o, vehicleId) => {
    await apiClient.delete(`/vehicles/${vehicleId}/driver`);
  },
  records: (_o, id) => data(apiClient.get(`/drivers/${id}/compliance-records`, { query: { includeHistory: true } })),
  documents: (_o, id) => data(apiClient.get(`/drivers/${id}/documents`)),
  activity: (_o, id) => data(apiClient.get(`/drivers/${id}/activity`)),
  evaluation: (_o, id) => data(apiClient.get(`/drivers/${id}/evaluation`)),
};

export const driverService: DriverService = isDemonstrationMode ? mockDriverService : httpDriverService;
