import type { Request } from 'express';
import type { Db } from '../db.ts';

type Writer = Pick<Db, 'accessAuditEvent' | 'securityEvent'>;

/** Role and permission changes are also security events (src/auth/events.ts). */
const SECURITY_MIRRORED: Record<string, 'role_changed' | 'account_status_changed'> = {
  member_role_changed: 'role_changed',
  member_deactivated: 'account_status_changed',
  member_reactivated: 'account_status_changed',
  role_created: 'role_changed',
  role_permissions_changed: 'role_changed',
  role_retired: 'role_changed',
};

export type AccessActorType = 'user' | 'platform_staff' | 'support' | 'system';

export interface AccessAuditInput {
  action: string;
  resourceType: string;
  resourceId?: string | null;
  organisationId?: string | null;
  before?: unknown;
  after?: unknown;
  reason?: string | null;
  outcome?: 'success' | 'denied';
}

/** Keys never written to the access audit trail, wherever they appear. */
const SECRET_KEYS = /pass(word)?|secret|token|credential|api[-_]?key|authori[sz]ation|cookie|signature/i;

/** Removes secret-looking keys so an audit record can never hold one. */
export function redact(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined || depth > 6) return value ?? null;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = SECRET_KEYS.test(k) ? '[redacted]' : redact(v, depth + 1);
    return out;
  }
  return value;
}

export function actorOf(req: Request): { actorType: AccessActorType; actorId: string | null; actor: string } {
  if (!req.auth) return { actorType: 'system', actorId: null, actor: 'Anonymous request' };
  const actorType: AccessActorType = req.tenant?.support ? 'support' : req.auth.platformRole && !req.tenant ? 'platform_staff' : 'user';
  return { actorType, actorId: req.auth.userId, actor: req.auth.name };
}

/**
 * Appends to the access audit trail (append-only at the database level).
 * Use inside the transaction that makes the change, so the change and its
 * record commit together.
 */
export async function writeAccessAudit(db: Writer, req: Request | null, e: AccessAuditInput, actorOverride?: { actorType: AccessActorType; actorId: string | null; actor: string }): Promise<void> {
  const actor = actorOverride ?? (req ? actorOf(req) : { actorType: 'system' as const, actorId: null, actor: 'System' });
  await db.accessAuditEvent.create({
    data: {
      ...actor,
      organisationId: e.organisationId ?? req?.tenant?.orgId ?? null,
      action: e.action,
      resourceType: e.resourceType,
      resourceId: e.resourceId ?? null,
      before: e.before === undefined ? undefined : (redact(e.before) as object),
      after: e.after === undefined ? undefined : (redact(e.after) as object),
      reason: e.reason ?? null,
      outcome: e.outcome ?? 'success',
      requestId: req?.requestId ?? null,
      ip: req?.ip ?? null,
    },
  });
  const mirrored = SECURITY_MIRRORED[e.action];
  if (mirrored) {
    await db.securityEvent.create({
      data: {
        type: mirrored,
        severity: 'warning',
        summary: `${actor.actor} — ${e.action.replace(/_/g, ' ')} (${e.resourceType}${e.resourceId ? ` ${e.resourceId}` : ''}) in organisation ${e.organisationId ?? req?.tenant?.orgId ?? 'n/a'}.`.slice(0, 500),
        actorId: actor.actorId,
        ip: req?.ip ?? null,
        requestId: req?.requestId ?? null,
        detail: { action: e.action, before: redact(e.before ?? null), after: redact(e.after ?? null) } as object,
      },
    });
  }
}

/** Records a refused request. Never throws: a failure to record is logged and the refusal still stands. */
export async function recordDenial(db: Db, req: Request, status: number, code: string, log: (event: string, data: Record<string, unknown>) => void = () => {}): Promise<void> {
  if (!req.auth) return;
  try {
    await writeAccessAudit(db, req, {
      action: status === 402 ? 'subscription_access_denied' : 'authorisation_denied',
      resourceType: 'api_route',
      resourceId: `${req.method} ${req.baseUrl}${req.path}`.slice(0, 300),
      organisationId: req.tenant?.orgId ?? (typeof req.header('x-organisation-id') === 'string' && /^[0-9a-f-]{36}$/i.test(req.header('x-organisation-id')!) ? req.header('x-organisation-id')! : null),
      after: { status, code },
      outcome: 'denied',
    });
  } catch (err) {
    log('access_audit_failed', { requestId: req.requestId, error: err instanceof Error ? err.message : String(err) });
  }
}
