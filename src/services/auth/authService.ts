import { isDemonstrationMode } from '@/config/env';
import { apiClient } from '@/services/api/client';
import type { ApiResponse } from '@/types/api';
import type {
  ActivationResult,
  AcceptInvitationPayload,
  InvitationDetails,
  LoginCredentials,
  LoginResult,
  MfaChallenge,
  MfaStatus,
  PasswordResetPayload,
  Session,
  SessionInfo,
  TotpEnrolment,
} from '@/types/auth';
import { mockAuthService } from '@/services/mock/auth.mock';

/**
 * Authentication contract. The production implementation relies on the API
 * issuing an httpOnly, Secure, SameSite session cookie: no token is ever
 * readable from JavaScript or persisted in web storage.
 */
export interface AuthService {
  getSession(): Promise<Session | null>;
  /** Either a full session, or a second-factor challenge (platform staff always; customers who enrolled). */
  login(credentials: LoginCredentials): Promise<LoginResult>;
  /** Completes a challenge with an authenticator code or a one-time recovery code. */
  verifyMfa(input: { code: string } | { recoveryCode: string }): Promise<Session>;
  /** Starts authenticator enrolment (pending sign-in, or signed in after re-authenticating). */
  setupTotp(): Promise<TotpEnrolment>;
  /** Confirms enrolment. Recovery codes are returned once. */
  confirmTotp(code: string): Promise<{ recoveryCodes: string[]; session: Session }>;
  mfaStatus(): Promise<MfaStatus>;
  regenerateRecoveryCodes(): Promise<string[]>;
  disableTotp(): Promise<void>;
  reauthenticate(input: { password: string; code?: string }): Promise<void>;
  listSessions(): Promise<SessionInfo[]>;
  revokeSession(id: string): Promise<void>;
  revokeOtherSessions(): Promise<number>;
  logout(): Promise<void>;
  requestPasswordReset(email: string): Promise<void>;
  resetPassword(payload: PasswordResetPayload): Promise<void>;
  getInvitation(token: string): Promise<InvitationDetails>;
  acceptInvitation(payload: AcceptInvitationPayload): Promise<void>;
  /** Confirms the email address. For the registering administrator this also starts the free trial (server decision). */
  activateAccount(token: string): Promise<ActivationResult>;
  /** Public: asks for a new confirmation link. The answer is the same whether or not the account exists. */
  resendVerificationFor(email: string): Promise<{ emailSent: boolean; link: string | null }>;
  /** Sends a new email-confirmation link. `link` is returned only by development servers with no email provider. */
  resendVerification(): Promise<{ emailSent: boolean; link: string | null }>;
}

const httpAuthService: AuthService = {
  async getSession() {
    try {
      return (await apiClient.get<ApiResponse<Session>>('/auth/session')).data;
    } catch {
      return null;
    }
  },
  async login(credentials) {
    const data = (await apiClient.post<ApiResponse<Session | { mfa: MfaChallenge }>>('/auth/login', credentials)).data;
    return 'mfa' in data ? { kind: 'mfa', challenge: data.mfa } : { kind: 'session', session: data };
  },
  async verifyMfa(input) {
    return (await apiClient.post<ApiResponse<Session>>('/auth/mfa/verify', input)).data;
  },
  async setupTotp() {
    return (await apiClient.post<ApiResponse<TotpEnrolment>>('/auth/mfa/totp/setup')).data;
  },
  async confirmTotp(code) {
    return (await apiClient.post<ApiResponse<{ recoveryCodes: string[]; session: Session }>>('/auth/mfa/totp/confirm', { code })).data;
  },
  async mfaStatus() {
    return (await apiClient.get<ApiResponse<MfaStatus>>('/auth/mfa')).data;
  },
  async regenerateRecoveryCodes() {
    return (await apiClient.post<ApiResponse<{ recoveryCodes: string[] }>>('/auth/mfa/recovery-codes')).data.recoveryCodes;
  },
  async disableTotp() {
    await apiClient.delete('/auth/mfa/totp');
  },
  async reauthenticate(input) {
    await apiClient.post('/auth/reauth', input);
  },
  async listSessions() {
    return (await apiClient.get<ApiResponse<SessionInfo[]>>('/auth/sessions')).data;
  },
  async revokeSession(id) {
    await apiClient.delete(`/auth/sessions/${encodeURIComponent(id)}`);
  },
  async revokeOtherSessions() {
    return (await apiClient.post<ApiResponse<{ revoked: number }>>('/auth/sessions/revoke-others')).data.revoked;
  },
  async logout() {
    await apiClient.post('/auth/logout');
  },
  async requestPasswordReset(email) {
    await apiClient.post('/auth/password/forgot', { email });
  },
  async resetPassword(payload) {
    await apiClient.post('/auth/password/reset', payload);
  },
  async getInvitation(token) {
    return (await apiClient.get<ApiResponse<InvitationDetails>>(`/auth/invitations/${encodeURIComponent(token)}`)).data;
  },
  async acceptInvitation(payload) {
    await apiClient.post(`/auth/invitations/${encodeURIComponent(payload.token)}/accept`, payload);
  },
  async activateAccount(token) {
    return (await apiClient.post<ApiResponse<ActivationResult>>('/auth/activate', { token })).data;
  },
  async resendVerificationFor(email) {
    return (await apiClient.post<ApiResponse<{ emailSent: boolean; link: string | null }>>('/auth/verification/resend', { email })).data;
  },
  async resendVerification() {
    return (await apiClient.post<ApiResponse<{ emailSent: boolean; link: string | null }>>('/auth/verification')).data;
  },
};

export const authService: AuthService = isDemonstrationMode ? mockAuthService : httpAuthService;
