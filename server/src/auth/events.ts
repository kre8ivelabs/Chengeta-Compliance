import type { Request } from 'express';
import type { Prisma } from '../../generated/client.ts';

/**
 * Security monitoring trail (SecurityEvent, append-only in the database).
 * Never pass passwords, session tokens, MFA codes, TOTP secrets or recovery
 * codes: details are redacted again here as a second line of defence.
 */
export type SecuritySeverity = 'info' | 'warning' | 'high' | 'critical';

export type SecurityEventType =
  | 'login_succeeded'
  | 'login_failed'
  | 'login_locked'
  | 'mfa_challenge_issued'
  | 'mfa_verified'
  | 'mfa_failed'
  | 'mfa_lockout'
  | 'mfa_enrolled'
  | 'mfa_disabled'
  | 'mfa_reset'
  | 'recovery_code_used'
  | 'recovery_codes_regenerated'
  | 'reauth_succeeded'
  | 'reauth_failed'
  | 'new_device_sign_in'
  | 'session_revoked'
  | 'sessions_revoked'
  | 'session_idle_expired'
  | 'password_reset_requested'
  | 'password_reset_completed'
  | 'role_changed'
  | 'account_status_changed'
  | 'staff_account_created'
  | 'owner_bootstrapped'
  | 'owner_recovered'
  | 'elevation_requested'
  | 'elevation_approved'
  | 'elevation_rejected'
  | 'elevation_revoked'
  | 'elevated_access_used'
  | 'platform_access_denied'
  | 'pending_session_rejected'
  | 'trial_registration_flagged'
  | 'trial_review_decided'
  | 'login_refused_pending_activation';

type Writer = Pick<Prisma.TransactionClient, 'securityEvent'>;

const SENSITIVE = /pass(word)?|token|secret|code|otp|cookie|authorization|recovery/i;

export function redactDetail(v: unknown, depth = 0): unknown {
  if (depth > 4) return '[truncated]';
  if (Array.isArray(v)) return v.slice(0, 20).map((x) => redactDetail(x, depth + 1));
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, SENSITIVE.test(k) ? '[redacted]' : redactDetail(x, depth + 1)]));
  }
  if (typeof v === 'string') return v.slice(0, 300);
  return v;
}

export interface SecurityEventInput {
  type: SecurityEventType;
  severity: SecuritySeverity;
  summary: string;
  userId?: string | null;
  email?: string | null;
  actorId?: string | null;
  sessionId?: string | null;
  detail?: Record<string, unknown>;
}

export async function securityEvent(w: Writer, req: Request | null, e: SecurityEventInput): Promise<void> {
  await w.securityEvent.create({
    data: {
      type: e.type,
      severity: e.severity,
      summary: e.summary.slice(0, 500),
      userId: e.userId ?? null,
      email: e.email ?? null,
      actorId: e.actorId ?? null,
      sessionId: e.sessionId ?? null,
      ip: req?.ip ?? null,
      userAgent: req?.get('user-agent')?.slice(0, 300) ?? null,
      requestId: req?.requestId ?? null,
      detail: e.detail ? (redactDetail(e.detail) as Prisma.InputJsonValue) : undefined,
    },
  });
}
