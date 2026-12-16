import { isDemonstrationMode } from '@/config/env';
import { apiClient } from '@/services/api/client';
import type { ApiResponse } from '@/types/api';
import { mockAssignmentService } from '@/services/mock/assignments.mock';

/** Vehicle assignment history: who drove which vehicle, and when. */
export type AssignmentService = { [K in keyof typeof mockAssignmentService]: (typeof mockAssignmentService)[K] };
type R<K extends keyof AssignmentService> = Awaited<ReturnType<AssignmentService[K]>>;
const enc = encodeURIComponent;

const http: AssignmentService = {
  forVehicle: async (_o, vehicleId) => (await apiClient.get<ApiResponse<R<'forVehicle'>>>(`/vehicles/${enc(vehicleId)}/assignments`)).data,
  forDriver: async (_o, driverId) => (await apiClient.get<ApiResponse<R<'forDriver'>>>(`/drivers/${enc(driverId)}/assignments`)).data,
  record: async (_o, vehicleId, input) => (await apiClient.post<ApiResponse<R<'record'>>>(`/vehicles/${enc(vehicleId)}/assignments`, input)).data,
  end: async (_o, vehicleId, id, body) => (await apiClient.post<ApiResponse<R<'end'>>>(`/vehicles/${enc(vehicleId)}/assignments/${enc(id)}/end`, body)).data,
  void: async (_o, vehicleId, id, reason) => (await apiClient.post<ApiResponse<R<'void'>>>(`/vehicles/${enc(vehicleId)}/assignments/${enc(id)}/void`, { reason })).data,
  confirmStart: async (_o, vehicleId, id, body) => (await apiClient.post<ApiResponse<R<'confirmStart'>>>(`/vehicles/${enc(vehicleId)}/assignments/${enc(id)}/confirm-start`, body)).data,
};

export const assignmentService: AssignmentService = isDemonstrationMode ? mockAssignmentService : http;
