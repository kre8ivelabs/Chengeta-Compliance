import { isDemonstrationMode } from '@/config/env';
import { apiClient } from '@/services/api/client';
import type { ApiResponse } from '@/types/api';
import type {
  AcceptInvitationPayload,
  InvitationDetails,
  LoginCredentials,
  PasswordResetPayload,
  Session,
} from '@/types/auth';
import { mockAuthService } from '@/services/mock/auth.mock';

/**
 * Authentication contract. The production implementation relies on the API
 * issuing an httpOnly, Secure, SameSite session cookie: no token is ever
 * readable from JavaScript or persisted in web storage.
 */
export interface AuthService {
  getSession(): Promise<Session | null>;
  login(credentials: LoginCredentials): Promise<Session>;
  logout(): Promise<void>;
  requestPasswordReset(email: string): Promise<void>;
  resetPassword(payload: PasswordResetPayload): Promise<void>;
  getInvitation(token: string): Promise<InvitationDetails>;
  acceptInvitation(payload: AcceptInvitationPayload): Promise<void>;
  activateAccount(token: string): Promise<void>;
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
    return (await apiClient.post<ApiResponse<Session>>('/auth/login', credentials)).data;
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
    await apiClient.post('/auth/activate', { token });
  },
  async resendVerification() {
    return (await apiClient.post<ApiResponse<{ emailSent: boolean; link: string | null }>>('/auth/verification')).data;
  },
};

export const authService: AuthService = isDemonstrationMode ? mockAuthService : httpAuthService;
