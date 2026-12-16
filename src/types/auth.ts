export type OrganisationRole =
  | 'organisation_admin'
  | 'compliance_manager'
  | 'fleet_manager'
  | 'finance_officer'
  | 'operations_manager'
  | 'auditor';

/** Platform roles belong to CHENGETA TECHNOLOGIES staff, never to customers. See src/domain/platformPermissions.ts. */
export type PlatformRole = 'super_admin' | 'operations_admin' | 'developer' | 'finance_admin' | 'support_officer' | 'auditor';

import type { AccountType, Workspace } from '../domain/accountTypes';
export type { AccountType, Workspace };

export interface AuthUser {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  jobTitle: string;
  role: OrganisationRole;
  platformRole?: PlatformRole;
  organisationIds: string[];
  lastSignInAt?: string;
  /** False until the address is confirmed through the activation link. */
  emailVerified?: boolean;
  /** Resolved by the server from the database; never taken from the browser. */
  accountType: AccountType;
  /** Which workspace this account opens: the CHENGETA control centre or the customer app. */
  workspace: Workspace;
  mfa: { enrolled: boolean; required: boolean };
  /** Platform permissions granted for now by an approved, unexpired elevation (Platform Developer). */
  elevatedPermissions?: string[];
}

/** Password accepted; a second factor is still needed before the session works. */
export interface MfaChallenge {
  /** verify: enter a code. enrol: platform accounts without a factor must set one up first. */
  stage: 'verify' | 'enrol';
  expiresAt: string;
}

export type LoginResult = { kind: 'session'; session: Session } | { kind: 'mfa'; challenge: MfaChallenge };

export interface TotpEnrolment {
  /** Base32 secret, shown once for manual entry. */
  secret: string;
  otpauthUri: string;
}

export interface MfaStatus {
  required: boolean;
  totp: { enrolled: boolean; confirmedAt: string | null; lastUsedAt: string | null };
  recoveryCodesRemaining: number;
  webauthn: { available: false; note: string };
}

export interface SessionInfo {
  id: string;
  createdAt: string;
  lastSeenAt: string | null;
  expiresAt: string;
  ip: string | null;
  userAgent: string | null;
  current: boolean;
}

export interface Session {
  user: AuthUser;
  /** ISO timestamp. The real token lives in an httpOnly cookie set by the backend. */
  expiresAt: string;
}

export interface LoginCredentials {
  email: string;
  password: string;
  rememberMe: boolean;
}

export interface PasswordResetRequest {
  email: string;
}

export interface PasswordResetPayload {
  token: string;
  password: string;
}

export interface InvitationDetails {
  token: string;
  email: string;
  organisationName: string;
  role: OrganisationRole;
  invitedBy: string;
  expiresAt: string;
}

export interface AcceptInvitationPayload {
  token: string;
  firstName: string;
  lastName: string;
  password: string;
}

/** Result of confirming an email address. For the registering administrator this also starts the free trial. */
export interface ActivationResult {
  emailVerified: true;
  organisation: {
    id: string;
    status: 'trial_started' | 'pending_review';
    trial: { planName: string; days: number; startsAt: string; endsAt: string } | null;
  } | null;
}
