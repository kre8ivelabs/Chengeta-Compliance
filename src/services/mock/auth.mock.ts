import type { AuthService } from '@/services/auth/authService';
import { DEMO_PLATFORM_ROLE_BY_WORD } from './data/platformStaff';
import type { AuthUser, MfaChallenge, OrganisationRole, Session } from '@/types/auth';
import { accountTypeOf, mfaRequiredFor, workspaceOf } from '@/domain/accountTypes';
import { ROLE_LABEL } from '@/constants/labels';
import { ApiError } from '@/services/api/errors';
import { mockDelay } from './delay';
import { MOCK_ORGANISATIONS } from './data/organisations';
import { platform } from './platformStore';

/**
 * DEMONSTRATION AUTHENTICATION — no credentials are stored or checked against
 * a user directory. Any well-formed email with a password of 8+ characters
 * starts a demonstration session. The session marker lives in web storage
 * only because there is no server; the real service uses httpOnly cookies.
 */
const STORAGE_KEY = 'chengeta.demo.session';
/** Demonstration two-step sign-in in progress (staff accounts). */
let pending: { user: AuthUser; rememberMe: boolean; expiresAt: number } | null = null;
const DEMO_CODE = /^\d{6}$/;

function storeSession(user: AuthUser, rememberMe: boolean): Session {
  const session: Session = { user, expiresAt: new Date(Date.now() + SESSION_HOURS * 3_600_000).toISOString() };
  clearStored();
  (rememberMe ? window.localStorage : window.sessionStorage).setItem(STORAGE_KEY, JSON.stringify(session));
  return session;
}

const demoOnly = (what: string) => new ApiError(400, { code: 'demonstration', message: `${what} is not available in the demonstration environment.` });
const SESSION_HOURS = 8;

/**
 * Demonstration only: an email such as auditor.jane@example.com signs in with
 * that role so role-dependent screens can be reviewed. Roles come from the API
 * in production.
 */
const DEMO_ROLE_PREFIXES: Record<string, OrganisationRole> = {
  auditor: 'auditor',
  finance: 'finance_officer',
  fleet: 'fleet_manager',
  compliance: 'compliance_manager',
  operations: 'operations_manager',
};

function titleCase(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
}

/** Server-derived fields, worked out the same way the API does. */
function withAccount(u: Omit<AuthUser, 'accountType' | 'workspace' | 'mfa'>): AuthUser {
  const accountType = accountTypeOf({ platformAdmin: !!u.platformRole, platformRole: u.platformRole, isOrganisationAdmin: u.role === 'organisation_admin' });
  const required = mfaRequiredFor(accountType);
  return { ...u, accountType, workspace: workspaceOf(accountType), mfa: { enrolled: required, required } };
}

function userFromEmail(email: string): AuthUser {
  return withAccount(baseUserFromEmail(email));
}

function baseUserFromEmail(email: string): Omit<AuthUser, 'accountType' | 'workspace' | 'mfa'> {
  // Accounts created through organisation registration belong to that organisation only.
  const registered = platform().registeredUsers.find((u) => u.email === email);
  if (registered) {
    return {
      id: `usr-${registered.organisationId}-${registered.email}`,
      firstName: registered.firstName,
      lastName: registered.lastName,
      email,
      jobTitle: registered.jobTitle,
      role: registered.role,
      organisationIds: [registered.organisationId],
      lastSignInAt: new Date().toISOString(),
    };
  }
  const local = email.split('@')[0] ?? 'user';
  const parts = local.split(/[._-]+/).filter(Boolean);
  const prefix = parts[0]?.toLowerCase() ?? '';
  const isPlatform = prefix === 'platform';
  const demoRole = DEMO_ROLE_PREFIXES[prefix];
  const nameParts = isPlatform || demoRole ? parts.slice(1) : parts;
  return {
    id: 'usr-demo-001',
    firstName: titleCase(nameParts[0] ?? 'Demo'),
    lastName: titleCase(nameParts[1] ?? 'User'),
    email,
    jobTitle: isPlatform ? 'Platform Administrator' : demoRole ? ROLE_LABEL[demoRole] : 'Compliance Manager',
    // Platform staff have no customer role. Under a customer's support grant they read as an auditor.
    role: isPlatform ? 'auditor' : (demoRole ?? 'organisation_admin'),
    platformRole: isPlatform ? (DEMO_PLATFORM_ROLE_BY_WORD[parts[1]?.toLowerCase() ?? ''] ?? 'super_admin') : undefined,
    // Platform staff belong to no customer organisation; access comes only from grants.
    organisationIds: isPlatform ? [] : MOCK_ORGANISATIONS.map((o) => o.id),
    lastSignInAt: new Date().toISOString(),
  };
}

/** Read the demonstration session (used by mock services to attribute audit events). */
export function readMockSession(): Session | null {
  return readStored();
}

function readStored(): Session | null {
  const raw = window.sessionStorage.getItem(STORAGE_KEY) ?? window.localStorage.getItem(STORAGE_KEY);
  if (!raw) return null;
  try {
    const session = JSON.parse(raw) as Session;
    if (new Date(session.expiresAt).getTime() < Date.now()) {
      clearStored();
      return null;
    }
    return session;
  } catch {
    clearStored();
    return null;
  }
}

function clearStored(): void {
  window.sessionStorage.removeItem(STORAGE_KEY);
  window.localStorage.removeItem(STORAGE_KEY);
}

export const mockAuthService: AuthService = {
  async getSession() {
    return mockDelay(readStored(), 120);
  },
  async login({ email, password, rememberMe }) {
    await mockDelay(null, 650);
    if (password.length < 8) {
      throw new ApiError(401, { code: 'invalid_credentials', message: 'The email address or password is incorrect.' });
    }
    const user = userFromEmail(email.trim().toLowerCase());
    // As on the server: a registered organisation is usable only after its email is confirmed.
    const reg = platform().registeredUsers.find((u) => u.email === email.trim().toLowerCase());
    if (reg && platform().accountStatus[reg.organisationId] === 'pending_activation') {
      throw new ApiError(403, { code: 'activation_required', message: 'Confirm your email address to activate your organisation and start the free trial. Use the link we sent, or ask for a new one.' });
    }
    if (user.mfa.required) {
      // Demonstration: staff accounts get the code step; any six digits are accepted.
      pending = { user, rememberMe, expiresAt: Date.now() + 10 * 60_000 };
      const challenge: MfaChallenge = { stage: 'verify', expiresAt: new Date(pending.expiresAt).toISOString() };
      return { kind: 'mfa', challenge };
    }
    return { kind: 'session', session: storeSession(user, rememberMe) };
  },
  async verifyMfa(input) {
    await mockDelay(null, 400);
    if (!pending || pending.expiresAt < Date.now()) throw new ApiError(401, { code: 'no_mfa_challenge', message: 'Sign in with your password first.' });
    if ('code' in input && !DEMO_CODE.test(input.code.trim())) throw new ApiError(400, { code: 'invalid_code', message: 'Enter the six-digit code.' });
    const session = storeSession(pending.user, pending.rememberMe);
    pending = null;
    return session;
  },
  async setupTotp() {
    throw demoOnly('Setting up an authenticator app');
  },
  async confirmTotp() {
    throw demoOnly('Setting up an authenticator app');
  },
  async mfaStatus() {
    const s = readStored();
    const required = !!s?.user.mfa.required;
    return mockDelay(
      { required, totp: { enrolled: required, confirmedAt: null, lastUsedAt: null }, recoveryCodesRemaining: 0, webauthn: { available: false as const, note: 'Passkeys (WebAuthn) are not available yet. Use an authenticator app.' } },
      150,
    );
  },
  async regenerateRecoveryCodes() {
    throw demoOnly('Recovery codes');
  },
  async disableTotp() {
    throw demoOnly('Changing two-step verification');
  },
  async reauthenticate({ password }) {
    await mockDelay(null, 300);
    if (password.length < 8) throw new ApiError(400, { code: 'reauth_failed', message: 'The password is not correct.' });
  },
  async listSessions() {
    const s = readStored();
    return mockDelay(s ? [{ id: 'demo-session', createdAt: new Date().toISOString(), lastSeenAt: new Date().toISOString(), expiresAt: s.expiresAt, ip: null, userAgent: 'This browser (demonstration)', current: true }] : [], 150);
  },
  async revokeSession() {
    throw demoOnly('Signing out other sessions');
  },
  async revokeOtherSessions() {
    return mockDelay(0, 200);
  },
  async logout() {
    clearStored();
    await mockDelay(null, 200);
  },
  async requestPasswordReset() {
    // Always resolves so the UI never reveals whether an account exists.
    await mockDelay(null, 600);
  },
  async resetPassword({ token }) {
    await mockDelay(null, 600);
    if (!token) throw new ApiError(400, { code: 'invalid_token', message: 'This reset link is invalid or has expired.' });
  },
  async getInvitation(token) {
    await mockDelay(null, 400);
    if (!token) throw new ApiError(404, { code: 'invitation_not_found', message: 'This invitation is invalid or has expired.' });
    return {
      token,
      email: 'invited.user@example.com',
      organisationName: MOCK_ORGANISATIONS[0]!.name,
      role: 'fleet_manager',
      invitedBy: 'Rumbidzai Chikwanha',
      expiresAt: new Date(Date.now() + 5 * 86_400_000).toISOString(),
    };
  },
  async acceptInvitation() {
    await mockDelay(null, 700);
  },
  async activateAccount(token) {
    await mockDelay(null, 900);
    if (!token) throw new ApiError(400, { code: 'invalid_token', message: 'This activation link is invalid or has expired.' });
    const { DEMO_ACTIVATION_PREFIX, mockActivateRegistration } = await import('./commercial.mock');
    if (token.startsWith(DEMO_ACTIVATION_PREFIX)) return mockActivateRegistration(token);
    return { emailVerified: true, organisation: null };
  },
  async resendVerificationFor(email) {
    await mockDelay(null, 300);
    // Demonstration: nothing is sent. A registered, unconfirmed organisation gets its on-screen link again.
    const reg = platform().registeredUsers.find((u) => u.email === email.trim().toLowerCase());
    const { DEMO_ACTIVATION_PREFIX } = await import('./commercial.mock');
    return { emailSent: false, link: reg && platform().accountStatus[reg.organisationId] === 'pending_activation' ? `/register/verify?token=${DEMO_ACTIVATION_PREFIX}${reg.organisationId}` : null };
  },
  async resendVerification() {
    await mockDelay(null, 300);
    // Demonstration accounts are treated as confirmed; nothing is sent.
    return { emailSent: false, link: null };
  },
};
