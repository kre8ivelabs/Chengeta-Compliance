/**
 * Control-centre security: sign-in monitoring, staff two-step status, staff
 * session and MFA controls, the Platform Developer elevation workflow and
 * technical status. The API enforces every permission; the demonstration
 * implementation keeps its sample data in mock/data/security.ts.
 */
import { isDemonstrationMode } from '@/config/env';
import { apiClient } from '@/services/api/client';
import { ApiError } from '@/services/api/errors';
import type { ApiResponse } from '@/types/api';
import type { ElevationView, SecurityEventView, StaffSecurityRow, TechnicalStatus } from '@/types/security';
import { MOCK_SECURITY_EVENTS, MOCK_TECHNICAL_STATUS } from './mock/data/security';
import { MOCK_STAFF } from './mock/data/platformStaff';
import { PLATFORM_ROLE_LABEL } from '@/domain/platformPermissions';
import { readMockSession } from './mock/auth.mock';
import { mockDelay } from './mock/delay';

export interface SecurityService {
  events(filter?: { severity?: string; type?: string; email?: string }): Promise<SecurityEventView[]>;
  staff(): Promise<StaffSecurityRow[]>;
  resetStaffMfa(userId: string, reason: string): Promise<void>;
  revokeStaffSessions(userId: string, reason: string): Promise<number>;
  elevations(): Promise<ElevationView[]>;
  requestElevation(input: { permissions: string[]; minutes: number; reason: string }): Promise<ElevationView>;
  approveElevation(id: string, note?: string): Promise<ElevationView>;
  rejectElevation(id: string, reason: string): Promise<ElevationView>;
  revokeElevation(id: string, reason: string): Promise<ElevationView>;
  technical(): Promise<TechnicalStatus>;
}

const data = async <T>(p: Promise<ApiResponse<T>>) => (await p).data;

const httpSecurityService: SecurityService = {
  events: (f = {}) => data(apiClient.get('/platform/security/events', { query: f })),
  staff: () => data(apiClient.get('/platform/security/staff')),
  resetStaffMfa: async (id, reason) => {
    await apiClient.post(`/platform/security/staff/${encodeURIComponent(id)}/reset-mfa`, { reason });
  },
  revokeStaffSessions: async (id, reason) => (await data(apiClient.post<ApiResponse<{ revoked: number }>>(`/platform/security/staff/${encodeURIComponent(id)}/revoke-sessions`, { reason }))).revoked,
  elevations: () => data(apiClient.get('/platform/elevations')),
  requestElevation: (input) => data(apiClient.post('/platform/elevations', input)),
  approveElevation: (id, note) => data(apiClient.post(`/platform/elevations/${encodeURIComponent(id)}/approve`, note ? { note } : {})),
  rejectElevation: (id, reason) => data(apiClient.post(`/platform/elevations/${encodeURIComponent(id)}/reject`, { reason })),
  revokeElevation: (id, reason) => data(apiClient.post(`/platform/elevations/${encodeURIComponent(id)}/revoke`, { reason })),
  technical: () => data(apiClient.get('/platform/technical')),
};

// ---------------------------------------------------------------- demonstration

const demoElevations: ElevationView[] = [];
const demoOnly = (what: string) => new ApiError(400, { code: 'demonstration', message: `${what} is not available in the demonstration environment.` });
const reasonOk = (r: string) => {
  if (r.trim().length < 10) throw new ApiError(422, { code: 'validation_error', message: 'Give a reason (at least 10 characters).' });
};

const mockSecurityService: SecurityService = {
  events: (f = {}) => mockDelay(MOCK_SECURITY_EVENTS.filter((e) => (!f.severity || e.severity === f.severity) && (!f.email || e.email?.includes(f.email.toLowerCase())))),
  staff: () =>
    mockDelay(
      MOCK_STAFF.map((s) => ({ id: s.id, name: `${s.firstName} ${s.lastName}`, email: s.email, role: s.role, roleLabel: PLATFORM_ROLE_LABEL[s.role], status: s.status, mfaEnrolled: s.status === 'active', mfaConfirmedAt: null, recoveryCodesRemaining: 0, activeSessions: 0, lastSignInAt: null })),
    ),
  resetStaffMfa: async () => {
    throw demoOnly('Resetting two-step verification');
  },
  revokeStaffSessions: async () => {
    throw demoOnly('Ending staff sessions');
  },
  elevations: () => mockDelay([...demoElevations]),
  requestElevation: async (input) => {
    reasonOk(input.reason);
    const me = readMockSession()?.user;
    const e: ElevationView = { id: `elv-${Date.now()}`, userId: me?.id ?? 'demo', requestedBy: me ? `${me.firstName} ${me.lastName}` : 'Demo', requestedByEmail: me?.email ?? '', permissions: input.permissions, minutes: input.minutes, reason: input.reason, status: 'pending', requestedAt: new Date().toISOString(), decidedBy: null, decidedAt: null, decisionNote: null, startsAt: null, expiresAt: null };
    demoElevations.unshift(e);
    return mockDelay(e);
  },
  approveElevation: async () => {
    throw demoOnly('Approving elevated access');
  },
  rejectElevation: async () => {
    throw demoOnly('Rejecting elevated access');
  },
  revokeElevation: async (id, reason) => {
    reasonOk(reason);
    const e = demoElevations.find((x) => x.id === id);
    if (!e) throw new ApiError(404, { code: 'not_found', message: 'Elevation request was not found.' });
    e.status = 'revoked';
    return mockDelay({ ...e });
  },
  technical: () => mockDelay(MOCK_TECHNICAL_STATUS),
};

export const securityService: SecurityService = isDemonstrationMode ? mockSecurityService : httpSecurityService;
