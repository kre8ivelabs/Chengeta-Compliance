import type { Request } from 'express';
import { authOf, type AuthContext } from './context.ts';
import { forbidden, invalid } from './errors.ts';
import { platformAccessHas, type PlatformPermission, isPlatformStaffRole, PLATFORM_ROLE_LABEL } from '../../src/domain/platformPermissions.ts';

type Tx = { platformAuditEvent: { create: (args: { data: { actorId: string; actor: string; action: string; organisationId: string | null; summary: string } }) => Promise<unknown> } };

/** CHENGETA staff only, with the given platform permission. Enforced on the server for every /platform route. */
export function requirePlatform(req: Request, permission: PlatformPermission): AuthContext {
  const auth = authOf(req);
  if (!auth.platformAdmin || !isPlatformStaffRole(auth.platformRole)) throw forbidden('CHENGETA staff only.');
  if (!platformAccessHas(auth.platformRole, auth.elevated, permission)) throw forbidden(`Your platform role (${PLATFORM_ROLE_LABEL[auth.platformRole]}) does not allow this action.`);
  return auth;
}

/** Sensitive platform actions need a written reason, which goes into the platform audit trail. */
export function requireReason(reason: unknown): string {
  const r = typeof reason === 'string' ? reason.trim() : '';
  if (r.length < 10) throw invalid('Give a reason for this action (at least 10 characters). It is recorded in the audit trail.', { reason: ['Give a reason (at least 10 characters).'] });
  if (r.length > 500) throw invalid('Keep the reason under 500 characters.', { reason: ['Keep the reason under 500 characters.'] });
  return r;
}

/** Appends to the platform audit trail (append-only at the database level). */
export async function platformAudit(tx: Tx, auth: Pick<AuthContext, 'userId' | 'name'>, action: string, organisationId: string | null, summary: string): Promise<void> {
  await tx.platformAuditEvent.create({ data: { actorId: auth.userId, actor: auth.name, action, organisationId, summary } });
}
