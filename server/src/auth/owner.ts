import type { Db } from '../db.ts';
import type { Env } from '../env.ts';
import { serial } from '../payments/engine.ts';
import { newToken, sha256 } from '../security.ts';
import { securityEvent } from './events.ts';
import { queueEmail, queueSecurityNotice } from '../email.ts';

/**
 * Owner (CHENGETA Super Admin) provisioning. There is no HTTP endpoint that
 * creates or recovers a Super Admin: these functions run only from the
 * deployment command (src/scripts/owner.ts), by someone with server access.
 *
 * The owner proves possession of the one-time link, sets a password (which
 * also confirms the email address) and must enrol a second factor at first
 * sign-in. Every step is in the platform audit trail and the security trail.
 */
export const OWNER_LINK_HOURS = 24;
const ACTOR_ID = 'deployment-command';

export interface OwnerInput {
  email: string;
  firstName: string;
  lastName: string;
  /** Who ran the command (name), recorded in the audit trail. */
  operator: string;
}

export class OwnerCommandError extends Error {}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function checkOperator(operator: string) {
  if (operator.trim().length < 3) throw new OwnerCommandError('Give --operator (your name, at least 3 characters). It is recorded in the audit trail.');
}

function needsMfaKey(env: Env) {
  if (!env.MFA_SECRET_KEY) throw new OwnerCommandError('MFA_SECRET_KEY is not configured. The owner must enrol two-step verification at first sign-in, so set it first.');
}

/** First owner. Refuses if any super administrator already exists. */
export async function bootstrapOwner(db: Db, env: Env, input: OwnerInput): Promise<{ userId: string; setPasswordUrl: string; expiresAt: Date }> {
  const email = input.email.trim().toLowerCase();
  if (!EMAIL.test(email)) throw new OwnerCommandError('Give a valid --email.');
  if (!input.firstName.trim() || !input.lastName.trim()) throw new OwnerCommandError('Give --first-name and --last-name.');
  checkOperator(input.operator);
  needsMfaKey(env);
  const token = newToken();
  const expiresAt = new Date(Date.now() + OWNER_LINK_HOURS * 3_600_000);
  const userId = await serial(db, async (tx) => {
    const supers = await tx.user.findMany({ where: { platformRole: 'super_admin' } });
    const pending = supers.find((u) => u.email === email && u.status === 'invited');
    if (supers.length && !(supers.length === 1 && pending)) {
      throw new OwnerCommandError('A super administrator already exists. Bootstrap runs only once; use "owner:recover" to restore access to an existing owner.');
    }
    let id: string;
    if (pending) {
      // The first link was never used: issue a new one and invalidate the old.
      await tx.emailToken.updateMany({ where: { userId: pending.id, usedAt: null }, data: { usedAt: new Date() } });
      id = pending.id;
    } else {
      if (await tx.user.findUnique({ where: { email } })) throw new OwnerCommandError('An account with this email already exists. Customer accounts cannot become staff accounts; use a different address.');
      const u = await tx.user.create({
        data: { email, firstName: input.firstName.trim(), lastName: input.lastName.trim(), jobTitle: 'CHENGETA Super Admin / Owner', passwordHash: 'invited$no-password', status: 'invited', platformAdmin: true, platformRole: 'super_admin' },
      });
      id = u.id;
    }
    await tx.emailToken.create({ data: { userId: id, purpose: 'set_password', tokenHash: sha256(token), expiresAt } });
    await queueEmail(tx, env, { to: email, template: 'owner_bootstrap', subject: 'Your CHENGETA owner account', link: '' });
    await tx.platformAuditEvent.create({ data: { actorId: ACTOR_ID, actor: `Deployment command (${input.operator.trim()})`, action: pending ? 'owner_bootstrap_reissued' : 'owner_bootstrapped', organisationId: null, summary: `${pending ? 'Reissued the set-up link for' : 'Provisioned'} the CHENGETA owner account ${email}. Password and two-step enrolment pending.` } });
    await securityEvent(tx, null, { type: 'owner_bootstrapped', severity: 'critical', summary: `Owner account ${email} ${pending ? 'set-up link reissued' : 'provisioned'} by deployment command (operator: ${input.operator.trim()}).`, userId: id, email, actorId: ACTOR_ID });
    return id;
  });
  return { userId, setPasswordUrl: `${env.WEB_ORIGIN}/reset-password?token=${token}`, expiresAt };
}

/**
 * Owner recovery: for a super administrator who has lost their password or
 * authenticator. Removes their factors and recovery codes, ends every session,
 * disables the old password and issues a one-time link. They enrol a new
 * factor at next sign-in. Needs a written reason.
 */
export async function recoverOwner(db: Db, env: Env, input: { email: string; reason: string; operator: string }): Promise<{ setPasswordUrl: string; expiresAt: Date }> {
  const email = input.email.trim().toLowerCase();
  checkOperator(input.operator);
  const reason = input.reason.trim();
  if (reason.length < 10) throw new OwnerCommandError('Give --reason (at least 10 characters). It is recorded in the audit trail.');
  needsMfaKey(env);
  const token = newToken();
  const expiresAt = new Date(Date.now() + OWNER_LINK_HOURS * 3_600_000);
  await serial(db, async (tx) => {
    const u = await tx.user.findUnique({ where: { email } });
    if (!u || !u.platformAdmin || u.platformRole !== 'super_admin') throw new OwnerCommandError('No super administrator has this email. Recovery is only for owner accounts; other staff are recovered by a super administrator in the control centre.');
    if (u.status === 'deactivated') throw new OwnerCommandError('This owner account is deactivated. Reactivation needs another super administrator.');
    const now = new Date();
    await tx.mfaFactor.updateMany({ where: { userId: u.id, disabledAt: null }, data: { disabledAt: now } });
    await tx.mfaRecoveryCode.deleteMany({ where: { userId: u.id } });
    const ended = await tx.session.updateMany({ where: { userId: u.id, revokedAt: null }, data: { revokedAt: now } });
    await tx.emailToken.updateMany({ where: { userId: u.id, usedAt: null }, data: { usedAt: now } });
    await tx.user.update({ where: { id: u.id }, data: { passwordHash: 'recovery$no-password', failedLogins: 0, lockedUntil: null } });
    await tx.emailToken.create({ data: { userId: u.id, purpose: 'set_password', tokenHash: sha256(token), expiresAt } });
    await tx.platformAuditEvent.create({ data: { actorId: ACTOR_ID, actor: `Deployment command (${input.operator.trim()})`, action: 'owner_recovered', organisationId: null, summary: `Owner recovery for ${email}: two-step verification removed, ${ended.count} session(s) ended, new set-password link issued. Reason: ${reason}` } });
    await securityEvent(tx, null, { type: 'owner_recovered', severity: 'critical', summary: `Owner recovery for ${email} by deployment command (operator: ${input.operator.trim()}). Reason: ${reason}`, userId: u.id, email, actorId: ACTOR_ID });
    await queueSecurityNotice(tx, env, email, 'Owner account recovery was run for your CHENGETA account');
  });
  return { setPasswordUrl: `${env.WEB_ORIGIN}/reset-password?token=${token}`, expiresAt };
}
