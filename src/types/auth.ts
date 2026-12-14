export type OrganisationRole =
  | 'organisation_admin'
  | 'compliance_manager'
  | 'fleet_manager'
  | 'finance_officer'
  | 'operations_manager'
  | 'auditor';

/** Platform roles belong to CHENGETA TECHNOLOGIES staff, never to customers. See src/domain/platformPermissions.ts. */
export type PlatformRole = 'super_admin' | 'operations_admin' | 'finance_admin' | 'support_officer' | 'auditor';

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
