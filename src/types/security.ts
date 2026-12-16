export type SecuritySeverity = 'info' | 'warning' | 'high' | 'critical';

export interface SecurityEventView {
  id: string;
  at: string;
  type: string;
  severity: SecuritySeverity;
  summary: string;
  email: string | null;
  ip: string | null;
  userAgent: string | null;
}

export interface StaffSecurityRow {
  id: string;
  name: string;
  email: string;
  role: string;
  roleLabel: string;
  status: string;
  mfaEnrolled: boolean;
  mfaConfirmedAt: string | null;
  recoveryCodesRemaining: number;
  activeSessions: number;
  lastSignInAt: string | null;
}

export type ElevationStatus = 'pending' | 'approved' | 'rejected' | 'revoked' | 'expired';

export interface ElevationView {
  id: string;
  userId: string;
  requestedBy: string;
  requestedByEmail: string;
  permissions: string[];
  minutes: number;
  reason: string;
  status: ElevationStatus;
  requestedAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  startsAt: string | null;
  expiresAt: string | null;
}

export interface TechnicalStatus {
  environment: string;
  nodeVersion: string;
  uptimeSeconds: number;
  migrations: { name: string; appliedAt: string | null }[];
  configuration: { label: string; value: string }[];
}
