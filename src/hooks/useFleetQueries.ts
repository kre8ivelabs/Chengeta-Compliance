import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useOrganisation } from '@/app/contexts/OrganisationContext';
import type { OperationalStatus } from '@/types/compliance';
import type { DriverInput, NewDriverInput, VehicleInput } from '@/types/fleet';
import type { DocumentUploadInput, RecordCreateInput, RecordUpdateInput } from '@/types/records';
import { vehicleService } from '@/features/vehicles/api/vehicleService';
import { driverService } from '@/features/drivers/api/driverService';
import { complianceService } from '@/features/compliance/api/complianceService';
import { documentService } from '@/services/documentService';

/** Query keys whose data depends on fleet records. Invalidated after any fleet mutation. */
/**
 * Query keys whose data depends on shared organisation data. Every module
 * reads the same store, so any mutation refreshes all of them.
 */
const FLEET_KEYS = new Set(['fines', 'assignments', 'vehicles', 'vehicle', 'drivers', 'driver', 'compliance-profiles', 'dashboard', 'search', 'documents', 'ops', 'alerts', 'intelligence', 'finance', 'reports', 'audit', 'notifications', 'settings', 'admin', 'records', 'members', 'integrations', 'workflows', 'billing', 'onboarding', 'support', 'support-access', 'access', 'roles', 'platform-entitlements']);

export function useOrgId(): string {
  const { current } = useOrganisation();
  return current?.id ?? '';
}

export function useInvalidateFleet() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ predicate: (q) => FLEET_KEYS.has(String(q.queryKey[0])) });
}

// ---- Vehicles ----
export function useVehicles() {
  const org = useOrgId();
  return useQuery({ queryKey: ['vehicles', org], queryFn: () => vehicleService.list(org), enabled: !!org });
}
export function useVehicle(id: string | undefined) {
  const org = useOrgId();
  return useQuery({ queryKey: ['vehicle', org, id], queryFn: () => vehicleService.get(org, id!), enabled: !!org && !!id, retry: false });
}
export function useVehicleRecords(id: string | undefined) {
  const org = useOrgId();
  return useQuery({ queryKey: ['vehicle', org, id, 'records'], queryFn: () => vehicleService.records(org, id!), enabled: !!org && !!id });
}
export function useVehicleDocuments(id: string | undefined) {
  const org = useOrgId();
  return useQuery({ queryKey: ['vehicle', org, id, 'documents'], queryFn: () => vehicleService.documents(org, id!), enabled: !!org && !!id });
}
export function useVehicleActivity(id: string | undefined) {
  const org = useOrgId();
  return useQuery({ queryKey: ['vehicle', org, id, 'activity'], queryFn: () => vehicleService.activity(org, id!), enabled: !!org && !!id });
}
export function useVehicleEvaluation(id: string | undefined) {
  const org = useOrgId();
  return useQuery({ queryKey: ['vehicle', org, id, 'evaluation'], queryFn: () => vehicleService.evaluation(org, id!), enabled: !!org && !!id });
}
export function useSaveVehicle() {
  const org = useOrgId();
  const invalidate = useInvalidateFleet();
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: VehicleInput }) =>
      id ? vehicleService.update(org, id, input) : vehicleService.create(org, input),
    onSuccess: invalidate,
  });
}
export function useBulkVehicleStatus() {
  const org = useOrgId();
  const invalidate = useInvalidateFleet();
  return useMutation({
    mutationFn: ({ ids, status }: { ids: string[]; status: OperationalStatus }) => vehicleService.bulkUpdateStatus(org, ids, status),
    onSuccess: invalidate,
  });
}

// ---- Drivers ----
export function useDrivers() {
  const org = useOrgId();
  return useQuery({ queryKey: ['drivers', org], queryFn: () => driverService.list(org), enabled: !!org });
}
export function useDriver(id: string | undefined) {
  const org = useOrgId();
  return useQuery({ queryKey: ['driver', org, id], queryFn: () => driverService.get(org, id!), enabled: !!org && !!id, retry: false });
}
export function useDriverRecords(id: string | undefined) {
  const org = useOrgId();
  return useQuery({ queryKey: ['driver', org, id, 'records'], queryFn: () => driverService.records(org, id!), enabled: !!org && !!id });
}
export function useDriverDocuments(id: string | undefined) {
  const org = useOrgId();
  return useQuery({ queryKey: ['driver', org, id, 'documents'], queryFn: () => driverService.documents(org, id!), enabled: !!org && !!id });
}
export function useDriverActivity(id: string | undefined) {
  const org = useOrgId();
  return useQuery({ queryKey: ['driver', org, id, 'activity'], queryFn: () => driverService.activity(org, id!), enabled: !!org && !!id });
}
export function useDriverEvaluation(id: string | undefined) {
  const org = useOrgId();
  return useQuery({ queryKey: ['driver', org, id, 'evaluation'], queryFn: () => driverService.evaluation(org, id!), enabled: !!org && !!id });
}
export function useCreateDriver() {
  const org = useOrgId();
  const invalidate = useInvalidateFleet();
  return useMutation({ mutationFn: (input: NewDriverInput) => driverService.create(org, input), onSuccess: invalidate });
}
export function useUpdateDriver() {
  const org = useOrgId();
  const invalidate = useInvalidateFleet();
  return useMutation({ mutationFn: ({ id, input }: { id: string; input: DriverInput }) => driverService.update(org, id, input), onSuccess: invalidate });
}
export function useAssignVehicle() {
  const org = useOrgId();
  const invalidate = useInvalidateFleet();
  return useMutation({
    mutationFn: ({ driverId, vehicleId }: { driverId: string | null; vehicleId: string }) =>
      driverId ? driverService.assignVehicle(org, driverId, vehicleId) : driverService.unassignVehicle(org, vehicleId),
    onSuccess: invalidate,
  });
}

// ---- Compliance & documents ----
export function useComplianceProfiles() {
  const org = useOrgId();
  return useQuery({ queryKey: ['compliance-profiles', org], queryFn: () => complianceService.listProfiles(org), enabled: !!org });
}
export function useUpdateRecord() {
  const org = useOrgId();
  const invalidate = useInvalidateFleet();
  return useMutation({
    mutationFn: ({ recordId, input }: { recordId: string; input: RecordUpdateInput }) => complianceService.updateRecord(org, recordId, input),
    onSuccess: invalidate,
  });
}
export function useVerifyRecord() {
  const org = useOrgId();
  const invalidate = useInvalidateFleet();
  return useMutation({
    mutationFn: ({ recordId, decision, reason }: { recordId: string; decision: 'verified' | 'rejected'; reason?: string }) =>
      complianceService.verifyRecord(org, recordId, decision, reason),
    onSuccess: invalidate,
  });
}
export function useDocuments() {
  const org = useOrgId();
  return useQuery({ queryKey: ['documents', org], queryFn: () => documentService.list(org), enabled: !!org });
}
export function useReviewDocument() {
  const org = useOrgId();
  const invalidate = useInvalidateFleet();
  return useMutation({
    mutationFn: ({ documentId, decision, reason }: { documentId: string; decision: 'verified' | 'rejected'; reason?: string }) =>
      documentService.review(org, documentId, decision, reason),
    onSuccess: invalidate,
  });
}
export function useDeleteDocument() {
  const org = useOrgId();
  const invalidate = useInvalidateFleet();
  return useMutation({ mutationFn: ({ documentId, reason }: { documentId: string; reason: string }) => documentService.remove(org, documentId, reason), onSuccess: invalidate });
}
export function useCreateRecord() {
  const org = useOrgId();
  const invalidate = useInvalidateFleet();
  return useMutation({ mutationFn: (input: RecordCreateInput) => complianceService.createRecord(org, input), onSuccess: invalidate });
}
export function useUploadDocument() {
  const org = useOrgId();
  const invalidate = useInvalidateFleet();
  return useMutation({
    mutationFn: ({ input, onProgress }: { input: DocumentUploadInput; onProgress?: (pct: number) => void }) =>
      documentService.upload(org, input, onProgress),
    onSuccess: invalidate,
  });
}
export function useDocumentDownload() {
  const org = useOrgId();
  return useMutation({ mutationFn: (documentId: string) => documentService.getDownloadUrl(org, documentId) });
}
