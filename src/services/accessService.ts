import { isDemonstrationMode } from '@/config/env';
import { apiClient } from '@/services/api/client';
import type { ApiResponse } from '@/types/api';
import { mockAccessService, mockPlatformEntitlementService } from '@/services/mock/access.mock';
import { mockUserAdminService } from '@/services/mock/commercial.mock';

/** Access profile, roles and entitlements. The demonstration implementation defines the contract. */
type Svc<T> = { [K in keyof T]: T[K] };
const data = async <T,>(p: Promise<ApiResponse<T>>): Promise<T> => (await p).data;
const enc = encodeURIComponent;

export type AccessService = Svc<Omit<typeof mockAccessService, 'recordMemberChange'>>;
const httpAccessService: AccessService = {
  me: () => data(apiClient.get('/access/me')),
  permissions: () => data(apiClient.get('/access/permissions')),
  audit: (_o, outcome) => data(apiClient.get(`/access/audit${outcome ? `?outcome=${outcome}` : ''}`)),
  memberAccess: (_o, id) => data(apiClient.get(`/members/${enc(id)}/access`)),
  roles: () => data(apiClient.get('/roles')),
  createRole: (_o, input) => data(apiClient.post('/roles', input)),
  updateRole: (_o, id, input) => data(apiClient.patch(`/roles/${enc(id)}`, input)),
  assignRole: (_o, id, change) => data(apiClient.patch(`/members/${enc(id)}`, change)),
};

export type PlatformEntitlementService = Svc<typeof mockPlatformEntitlementService>;
const httpPlatformEntitlementService: PlatformEntitlementService = {
  overview: () => data(apiClient.get('/platform/entitlements')),
  setPlanModules: (code, modules, version, reason) => data(apiClient.put(`/platform/plans/${enc(code)}/modules`, { modules, version, reason })),
  saveAddon: (code, input) => data(apiClient.put(`/platform/addons/${enc(code)}`, input)),
  organisation: (id) => data(apiClient.get(`/platform/organisations/${enc(id)}/entitlements`)),
  grant: (id, body) => data(apiClient.post(`/platform/organisations/${enc(id)}/entitlements`, body)),
  revoke: (id, entitlementId, reason) => data(apiClient.post(`/platform/organisations/${enc(id)}/entitlements/${enc(entitlementId)}/revoke`, { reason })),
  setPolicy: (policy, reason) => data(apiClient.put('/platform/access-policy', { ...policy, reason })),
};

const demo = isDemonstrationMode;
// In demonstration mode role changes go through the user administration mock, which also writes the organisation audit log, as the API does.
const demoAccessService: AccessService = { ...mockAccessService, assignRole: (o, id, change) => mockUserAdminService.changeRole(o, id, change.role, change.customRoleId) };
export const accessService: AccessService = demo ? demoAccessService : httpAccessService;
export const platformEntitlementService: PlatformEntitlementService = demo ? mockPlatformEntitlementService : httpPlatformEntitlementService;
