import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import type { Db } from '../db.ts';
import type { Env } from '../env.ts';
import { isSecureEnv } from '../env.ts';
import type { Tx } from '../payments/engine.ts';
import type { AuthUser, MfaStatus, OrganisationRole, Session, SessionInfo } from '../../../src/types/auth.ts';
import { HttpError, conflict, forbidden, notFound, unauthorised } from '../errors.ts';
import { DUMMY_HASH, newToken, sha256, verifyPassword } from '../security.ts';
import { SESSION_COOKIE, requireRecentAuth } from '../middleware/auth.ts';
import { rateLimit } from '../middleware/security.ts';
import { parse, uuid } from '../validation.ts';
import { isPlatformStaffRole } from '../../../src/domain/platformPermissions.ts';
import { accountTypeOf, mfaRequiredFor, workspaceOf } from '../../../src/domain/accountTypes.ts';
import { decryptMfaSecret, encryptMfaSecret, mfaKey } from '../secrets.ts';
import { newRecoveryCodes, newTotpSecret, normaliseRecoveryCode, otpauthUri, verifyTotp } from '../auth/totp.ts';
import { pendingRefusal } from '../trial.ts';
import { securityEvent } from '../auth/events.ts';
import { queueSecurityNotice } from '../email.ts';

const loginBody = z.object({
  email: z.string().trim().toLowerCase().max(254),
  password: z.string().min(1).max(200),
  rememberMe: z.boolean().default(false),
});
const codeBody = z.object({ code: z.string().trim().max(20) });
const verifyBody = z.union([z.object({ code: z.string().trim().min(6).max(20) }), z.object({ recoveryCode: z.string().trim().min(8).max(40) })]);

/** One message for every failure, so the response never reveals whether an account exists. */
const BAD_LOGIN = () => new HttpError(401, 'invalid_credentials', 'The email or password is incorrect, or the account is temporarily locked.');
const BAD_CODE = () => new HttpError(400, 'invalid_code', 'That code is not correct or has already been used.');

const activeTotp = (db: Db | Tx, userId: string) => db.mfaFactor.findFirst({ where: { userId, type: 'totp', disabledAt: null, confirmedAt: { not: null } } });

export async function authUser(db: Db, userId: string): Promise<AuthUser> {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId }, include: { memberships: { where: { status: 'active' }, orderBy: { createdAt: 'asc' } } } });
  const platformRole = user.platformAdmin && isPlatformStaffRole(user.platformRole) ? user.platformRole : undefined;
  const accountType = accountTypeOf({ platformAdmin: user.platformAdmin, platformRole, isOrganisationAdmin: user.memberships.some((m) => m.role === 'organisation_admin') });
  const now = new Date();
  const elevated = platformRole === 'developer'
    ? (await db.platformElevation.findMany({ where: { userId, status: 'approved', revokedAt: null, startsAt: { lte: now }, expiresAt: { gt: now } } })).flatMap((e) => e.permissions)
    : [];
  return {
    id: user.id,
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email,
    jobTitle: user.jobTitle,
    // The role shown in the shell. The API checks the role per organisation on every request.
    role: (user.memberships[0]?.role ?? 'auditor') as OrganisationRole,
    platformRole,
    emailVerified: !!user.emailVerifiedAt,
    organisationIds: user.memberships.map((m) => m.organisationId),
    lastSignInAt: user.lastSignInAt?.toISOString(),
    accountType,
    workspace: workspaceOf(accountType),
    mfa: { enrolled: !!(await activeTotp(db, userId)), required: mfaRequiredFor(accountType) },
    ...(elevated.length ? { elevatedPermissions: [...new Set(elevated)] } : {}),
  };
}

export function authRoutes(db: Db, env: Env): Router {
  const r = Router();
  const cookieOptions = (maxAgeMs?: number) => ({
    httpOnly: true,
    secure: isSecureEnv(env),
    sameSite: (isSecureEnv(env) ? 'strict' : 'lax') as 'strict' | 'lax',
    path: '/',
    ...(maxAgeMs ? { maxAge: maxAgeMs } : {}),
  });
  const codeLimiter = rateLimit({ windowMs: 60_000, max: env.MFA_RATE_LIMIT_PER_MINUTE, key: (req) => `mfa:${req.ip}`, code: 'mfa_rate_limited' });

  /** A new device is a browser this account has not signed in from before. */
  async function noteNewDevice(tx: Tx, req: Request, user: { id: string; email: string }, sessionId: string) {
    const ua = req.get('user-agent')?.slice(0, 300) ?? null;
    const previous = await tx.session.findMany({ where: { userId: user.id, id: { not: sessionId }, stage: 'full' }, select: { userAgent: true }, take: 200, orderBy: { createdAt: 'desc' } });
    if (previous.length > 0 && !previous.some((s) => s.userAgent === ua)) {
      await securityEvent(tx, req, { type: 'new_device_sign_in', severity: 'warning', summary: `Sign-in to ${user.email} from a device or browser not seen before.`, userId: user.id, email: user.email, sessionId });
      await queueSecurityNotice(tx, env, user.email, 'New sign-in to your CHENGETA account');
    }
  }

  /** Makes a session full after its second factor, with a new token (no session fixation). */
  async function completeSession(tx: Tx, req: Request, res: Response, sessionId: string, user: { id: string; email: string; platformAdmin: boolean }, mfaVerified: boolean) {
    const token = newToken();
    const ttlHours = user.platformAdmin ? env.STAFF_SESSION_TTL_HOURS : env.SESSION_TTL_HOURS;
    const now = new Date();
    const expiresAt = new Date(now.getTime() + ttlHours * 3_600_000);
    await tx.session.update({ where: { id: sessionId }, data: { tokenHash: sha256(token), stage: 'full', mfaVerifiedAt: mfaVerified ? now : null, reauthAt: now, lastSeenAt: now, mfaFailures: 0, expiresAt } });
    await tx.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null, lastSignInAt: now } });
    await noteNewDevice(tx, req, user, sessionId);
    res.cookie(SESSION_COOKIE, token, cookieOptions(ttlHours * 3_600_000));
    return expiresAt;
  }

  /** Counts a wrong code on this session; too many ends the session. */
  async function codeFailed(req: Request, sessionId: string, user: { id: string; email: string }, type: 'mfa_failed' | 'reauth_failed') {
    const s = await db.session.update({ where: { id: sessionId }, data: { mfaFailures: { increment: 1 } } });
    await securityEvent(db, req, { type, severity: 'warning', summary: `${type === 'mfa_failed' ? 'Wrong authentication code' : 'Failed re-authentication'} for ${user.email} (${s.mfaFailures}/${env.MFA_MAX_ATTEMPTS}).`, userId: user.id, email: user.email, sessionId });
    if (s.mfaFailures >= env.MFA_MAX_ATTEMPTS) {
      await db.$transaction(async (tx) => {
        await tx.session.update({ where: { id: sessionId }, data: { revokedAt: new Date() } });
        await securityEvent(tx, req, { type: 'mfa_lockout', severity: 'high', summary: `Session for ${user.email} ended after ${s.mfaFailures} wrong codes.`, userId: user.id, email: user.email, sessionId });
      });
      throw new HttpError(401, 'mfa_locked', 'Too many wrong codes. Sign in again.');
    }
  }

  const sessionOf = async (req: Request): Promise<Session> => {
    const s = await db.session.findUniqueOrThrow({ where: { id: req.auth?.sessionId ?? req.pendingAuth!.sessionId } });
    return { user: await authUser(db, s.userId), expiresAt: s.expiresAt.toISOString() };
  };

  r.post(
    '/login',
    rateLimit({ windowMs: 60_000, max: env.LOGIN_RATE_LIMIT_PER_MINUTE, key: (req) => `login:${req.ip}`, code: 'login_rate_limited' }),
    async (req: Request, res: Response) => {
      const body = parse(loginBody, req.body);
      const user = await db.user.findUnique({ where: { email: body.email } });
      // Always run one password check so response time does not reveal unknown accounts.
      const ok = await verifyPassword(body.password, user?.passwordHash ?? DUMMY_HASH);
      const failed = (reason: string, severity: 'warning' | 'high' = 'warning') =>
        securityEvent(db, req, { type: 'login_failed', severity, summary: `Failed sign-in for ${body.email.slice(0, 254)} (${reason}).`, userId: user?.id ?? null, email: body.email.slice(0, 254), detail: { reason } });
      if (!user) {
        await failed('unknown_account');
        throw BAD_LOGIN();
      }
      if (user.status !== 'active') {
        await failed(`account_${user.status}`);
        throw BAD_LOGIN();
      }
      if (user.lockedUntil && user.lockedUntil > new Date()) {
        await failed('locked');
        throw BAD_LOGIN();
      }
      if (!ok) {
        const count = user.failedLogins + 1;
        const lock = count >= env.LOGIN_MAX_ATTEMPTS;
        await db.$transaction(async (tx) => {
          await tx.user.update({
            where: { id: user.id },
            data: { failedLogins: lock ? 0 : count, lockedUntil: lock ? new Date(Date.now() + env.LOGIN_LOCK_MINUTES * 60_000) : user.lockedUntil },
          });
          await securityEvent(tx, req, { type: 'login_failed', severity: 'warning', summary: `Failed sign-in for ${user.email} (wrong password, ${count}/${env.LOGIN_MAX_ATTEMPTS}).`, userId: user.id, email: user.email, detail: { reason: 'wrong_password' } });
          if (lock) await securityEvent(tx, req, { type: 'login_locked', severity: 'high', summary: `${user.email} locked for ${env.LOGIN_LOCK_MINUTES} minutes after ${count} failed sign-ins.`, userId: user.id, email: user.email });
        });
        throw BAD_LOGIN();
      }

      // A self-registered organisation is usable only once its administrator has
      // confirmed their email (and, when flagged, CHENGETA has reviewed it).
      if (!user.platformAdmin) {
        const memberships = await db.membership.findMany({ where: { userId: user.id, status: 'active' }, select: { organisation: { select: { accountStatus: true } } } });
        const statuses = memberships.map((m) => m.organisation.accountStatus);
        const refusal = statuses.length && statuses.every((st) => st === 'pending_activation' || st === 'pending_review') ? pendingRefusal(statuses.includes('pending_review') && user.emailVerifiedAt ? 'pending_review' : 'pending_activation') : null;
        if (refusal) {
          await securityEvent(db, req, { type: 'login_refused_pending_activation', severity: 'info', summary: `Sign-in for ${user.email} refused: ${refusal.code === 'trial_under_review' ? 'registration under review' : 'email not confirmed yet'}.`, userId: user.id, email: user.email });
          throw refusal;
        }
      }

      const factor = await activeTotp(db, user.id);
      const meta = { ip: req.ip ?? null, userAgent: req.get('user-agent')?.slice(0, 300) ?? null };
      if (user.platformAdmin || factor) {
        // Second factor needed. Fails closed (503) if the server cannot hold TOTP secrets.
        mfaKey(env);
        const token = newToken();
        const expiresAt = new Date(Date.now() + env.MFA_CHALLENGE_MINUTES * 60_000);
        const stage = factor ? 'mfa' : 'mfa_enrolment';
        await db.$transaction(async (tx) => {
          const s = await tx.session.create({ data: { tokenHash: sha256(token), userId: user.id, expiresAt, stage, ...meta } });
          await tx.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null } });
          await securityEvent(tx, req, { type: 'mfa_challenge_issued', severity: 'info', summary: `Password accepted for ${user.email}; ${factor ? 'authentication code' : 'two-step enrolment'} required.`, userId: user.id, email: user.email, sessionId: s.id });
        });
        res.cookie(SESSION_COOKIE, token, cookieOptions(env.MFA_CHALLENGE_MINUTES * 60_000));
        res.json({ data: { mfa: { stage: factor ? 'verify' : 'enrol', expiresAt: expiresAt.toISOString() } } });
        return;
      }

      const ttlHours = body.rememberMe ? Math.max(env.SESSION_TTL_HOURS, 24 * 7) : env.SESSION_TTL_HOURS;
      const token = newToken();
      const now = new Date();
      const expiresAt = new Date(now.getTime() + ttlHours * 3_600_000);
      await db.$transaction(async (tx) => {
        const s = await tx.session.create({ data: { tokenHash: sha256(token), userId: user.id, expiresAt, reauthAt: now, lastSeenAt: now, ...meta } });
        await tx.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null, lastSignInAt: now } });
        await securityEvent(tx, req, { type: 'login_succeeded', severity: 'info', summary: `${user.email} signed in.`, userId: user.id, email: user.email, sessionId: s.id });
        await noteNewDevice(tx, req, user, s.id);
      });
      res.cookie(SESSION_COOKIE, token, cookieOptions(ttlHours * 3_600_000));
      const session: Session = { user: await authUser(db, user.id), expiresAt: expiresAt.toISOString() };
      res.json({ data: session });
    },
  );

  r.get('/session', async (req, res) => {
    if (!req.auth && req.pendingAuth) throw new HttpError(401, 'mfa_required', 'Complete two-step verification to continue.', { stage: [req.pendingAuth.stage === 'mfa' ? 'verify' : 'enrol'] });
    if (!req.auth) throw unauthorised();
    res.json({ data: await sessionOf(req) });
  });

  r.post('/logout', async (req, res) => {
    const id = req.auth?.sessionId ?? req.pendingAuth?.sessionId;
    if (id) await db.session.update({ where: { id }, data: { revokedAt: new Date() } });
    res.clearCookie(SESSION_COOKIE, cookieOptions());
    res.status(204).end();
  });

  // ------------------------------------------------------------------ second factor

  /** Second factor on a pending session: a TOTP code or a one-time recovery code. */
  r.post('/mfa/verify', codeLimiter, async (req, res) => {
    const p = req.pendingAuth;
    if (!p || p.stage !== 'mfa') throw new HttpError(401, 'no_mfa_challenge', 'Sign in with your password first.');
    const body = parse(verifyBody, req.body);
    const user = await db.user.findUniqueOrThrow({ where: { id: p.userId } });
    const factor = await activeTotp(db, user.id);
    if (!factor) throw new HttpError(401, 'no_mfa_challenge', 'Sign in with your password first.');

    if ('code' in body) {
      const step = verifyTotp(decryptMfaSecret(env, factor.secretEnc), body.code, Date.now(), factor.lastUsedStep === null ? null : Number(factor.lastUsedStep));
      if (step === null) {
        await codeFailed(req, p.sessionId, user, 'mfa_failed');
        throw BAD_CODE();
      }
      await db.$transaction(async (tx) => {
        // Conditional update: two requests racing with one code cannot both succeed.
        const claimed = await tx.mfaFactor.updateMany({ where: { id: factor.id, OR: [{ lastUsedStep: null }, { lastUsedStep: { lt: BigInt(step) } }] }, data: { lastUsedStep: BigInt(step), lastUsedAt: new Date() } });
        if (claimed.count !== 1) throw BAD_CODE();
        await completeSession(tx, req, res, p.sessionId, user, true);
        await securityEvent(tx, req, { type: 'mfa_verified', severity: 'info', summary: `${user.email} completed two-step verification and signed in.`, userId: user.id, email: user.email, sessionId: p.sessionId });
        await securityEvent(tx, req, { type: 'login_succeeded', severity: 'info', summary: `${user.email} signed in (two-step verified).`, userId: user.id, email: user.email, sessionId: p.sessionId });
      });
    } else {
      const hash = sha256(normaliseRecoveryCode(body.recoveryCode));
      const row = await db.mfaRecoveryCode.findUnique({ where: { codeHash: hash } });
      if (!row || row.userId !== user.id || row.usedAt) {
        await codeFailed(req, p.sessionId, user, 'mfa_failed');
        throw BAD_CODE();
      }
      await db.$transaction(async (tx) => {
        const used = await tx.mfaRecoveryCode.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: new Date() } });
        if (used.count !== 1) throw BAD_CODE();
        await completeSession(tx, req, res, p.sessionId, user, true);
        const left = await tx.mfaRecoveryCode.count({ where: { userId: user.id, usedAt: null } });
        await securityEvent(tx, req, { type: 'recovery_code_used', severity: 'high', summary: `${user.email} signed in with a recovery code (${left} left).`, userId: user.id, email: user.email, sessionId: p.sessionId });
        await queueSecurityNotice(tx, env, user.email, 'A recovery code was used to sign in to your CHENGETA account');
      });
    }
    res.json({ data: await sessionOf(req) });
  });

  /** Starts TOTP enrolment: during sign-in for staff without a factor, or from the profile after re-authenticating. */
  r.post('/mfa/totp/setup', codeLimiter, async (req, res) => {
    const userId = enrolmentUser(req, env);
    const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
    const secret = newTotpSecret();
    await db.$transaction(async (tx) => {
      await tx.mfaFactor.deleteMany({ where: { userId, type: 'totp', confirmedAt: null } });
      await tx.mfaFactor.create({ data: { userId, type: 'totp', secretEnc: encryptMfaSecret(env, secret) } });
    });
    // The secret is shown once, to the person enrolling, and stored only encrypted.
    res.status(201).json({ data: { secret, otpauthUri: otpauthUri(secret, user.email) } });
  });

  /** Confirms enrolment with a first code. Returns ten recovery codes, once. */
  r.post('/mfa/totp/confirm', codeLimiter, async (req, res) => {
    const userId = enrolmentUser(req, env);
    const { code } = parse(codeBody, req.body);
    const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
    const pending = await db.mfaFactor.findFirst({ where: { userId, type: 'totp', confirmedAt: null, disabledAt: null, createdAt: { gt: new Date(Date.now() - 15 * 60_000) } }, orderBy: { createdAt: 'desc' } });
    if (!pending) throw new HttpError(409, 'no_enrolment', 'Start the set-up again: the enrolment has expired.');
    const step = verifyTotp(decryptMfaSecret(env, pending.secretEnc), code);
    const sessionId = req.pendingAuth?.sessionId ?? req.auth!.sessionId;
    if (step === null) {
      await codeFailed(req, sessionId, user, 'mfa_failed');
      throw BAD_CODE();
    }
    const codes = newRecoveryCodes();
    const replaced = await db.$transaction(async (tx) => {
      const old = await tx.mfaFactor.updateMany({ where: { userId, type: 'totp', disabledAt: null, confirmedAt: { not: null } }, data: { disabledAt: new Date() } });
      await tx.mfaFactor.update({ where: { id: pending.id }, data: { confirmedAt: new Date(), lastUsedStep: BigInt(step), lastUsedAt: new Date() } });
      await tx.mfaRecoveryCode.deleteMany({ where: { userId } });
      await tx.mfaRecoveryCode.createMany({ data: codes.map((c) => ({ userId, codeHash: sha256(normaliseRecoveryCode(c)) })) });
      await securityEvent(tx, req, { type: 'mfa_enrolled', severity: old.count ? 'high' : 'warning', summary: `${user.email} ${old.count ? 'replaced their authenticator app' : 'set up an authenticator app'}.`, userId, email: user.email, sessionId });
      await queueSecurityNotice(tx, env, user.email, 'Two-step verification was set up on your CHENGETA account');
      if (req.pendingAuth) {
        await completeSession(tx, req, res, sessionId, user, true);
        await securityEvent(tx, req, { type: 'login_succeeded', severity: 'info', summary: `${user.email} signed in (two-step enrolled).`, userId, email: user.email, sessionId });
      }
      return old.count > 0;
    });
    res.json({ data: { recoveryCodes: codes, replaced, session: await sessionOf(req) } });
  });

  r.get('/mfa', async (req, res) => {
    if (!req.auth) throw unauthorised();
    const factor = await activeTotp(db, req.auth.userId);
    const left = await db.mfaRecoveryCode.count({ where: { userId: req.auth.userId, usedAt: null } });
    const data: MfaStatus = {
      required: req.auth.platformAdmin,
      totp: { enrolled: !!factor, confirmedAt: factor?.confirmedAt?.toISOString() ?? null, lastUsedAt: factor?.lastUsedAt?.toISOString() ?? null },
      recoveryCodesRemaining: factor ? left : 0,
      webauthn: { available: false, note: 'Passkeys (WebAuthn) are not available yet. Use an authenticator app.' },
    };
    res.json({ data });
  });

  r.post('/mfa/recovery-codes', async (req, res) => {
    if (!req.auth) throw unauthorised();
    requireRecentAuth(req, env);
    const a = req.auth;
    if (!(await activeTotp(db, a.userId))) throw conflict('Set up an authenticator app first.');
    const codes = newRecoveryCodes();
    await db.$transaction(async (tx) => {
      await tx.mfaRecoveryCode.deleteMany({ where: { userId: a.userId } });
      await tx.mfaRecoveryCode.createMany({ data: codes.map((c) => ({ userId: a.userId, codeHash: sha256(normaliseRecoveryCode(c)) })) });
      await securityEvent(tx, req, { type: 'recovery_codes_regenerated', severity: 'warning', summary: `${a.email} generated new recovery codes; the old ones no longer work.`, userId: a.userId, email: a.email, sessionId: a.sessionId });
      await queueSecurityNotice(tx, env, a.email, 'New recovery codes were generated for your CHENGETA account');
    });
    res.json({ data: { recoveryCodes: codes } });
  });

  /** Customers may turn two-step verification off; platform accounts may not (no downgrade). */
  r.delete('/mfa/totp', async (req, res) => {
    if (!req.auth) throw unauthorised();
    const a = req.auth;
    if (a.platformAdmin) throw forbidden('Platform accounts must keep two-step verification. Use "replace authenticator" instead.');
    requireRecentAuth(req, env);
    const factor = await activeTotp(db, a.userId);
    if (!factor) throw notFound('Authenticator');
    await db.$transaction(async (tx) => {
      await tx.mfaFactor.update({ where: { id: factor.id }, data: { disabledAt: new Date() } });
      await tx.mfaRecoveryCode.deleteMany({ where: { userId: a.userId } });
      await securityEvent(tx, req, { type: 'mfa_disabled', severity: 'high', summary: `${a.email} turned off two-step verification.`, userId: a.userId, email: a.email, sessionId: a.sessionId });
      await queueSecurityNotice(tx, env, a.email, 'Two-step verification was turned off on your CHENGETA account');
    });
    res.status(204).end();
  });

  /** Confirms password (and authentication code) before sensitive actions. */
  r.post('/reauth', codeLimiter, async (req, res) => {
    if (!req.auth) throw unauthorised();
    const a = req.auth;
    const body = parse(z.object({ password: z.string().min(1).max(200), code: z.string().trim().max(20).optional() }), req.body);
    const user = await db.user.findUniqueOrThrow({ where: { id: a.userId } });
    const factor = await activeTotp(db, a.userId);
    let ok = await verifyPassword(body.password, user.passwordHash);
    let step: number | null = null;
    if (ok && factor) {
      step = body.code ? verifyTotp(decryptMfaSecret(env, factor.secretEnc), body.code, Date.now(), factor.lastUsedStep === null ? null : Number(factor.lastUsedStep)) : null;
      ok = step !== null;
    }
    if (!ok) {
      await codeFailed(req, a.sessionId, user, 'reauth_failed');
      throw new HttpError(400, 'reauth_failed', factor ? 'The password or authentication code is not correct.' : 'The password is not correct.');
    }
    const now = new Date();
    await db.$transaction(async (tx) => {
      if (factor && step !== null) {
        const claimed = await tx.mfaFactor.updateMany({ where: { id: factor.id, OR: [{ lastUsedStep: null }, { lastUsedStep: { lt: BigInt(step) } }] }, data: { lastUsedStep: BigInt(step), lastUsedAt: now } });
        if (claimed.count !== 1) throw BAD_CODE();
      }
      await tx.session.update({ where: { id: a.sessionId }, data: { reauthAt: now, mfaFailures: 0 } });
      await securityEvent(tx, req, { type: 'reauth_succeeded', severity: 'info', summary: `${a.email} confirmed their identity for a sensitive action.`, userId: a.userId, email: a.email, sessionId: a.sessionId });
    });
    res.json({ data: { reauthenticatedAt: now.toISOString(), validForMinutes: env.REAUTH_WINDOW_MINUTES } });
  });

  // ------------------------------------------------------------------ own sessions

  r.get('/sessions', async (req, res) => {
    if (!req.auth) throw unauthorised();
    const rows = await db.session.findMany({ where: { userId: req.auth.userId, revokedAt: null, stage: 'full', expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' }, take: 50 });
    const data: SessionInfo[] = rows.map((s) => ({ id: s.id, createdAt: s.createdAt.toISOString(), lastSeenAt: s.lastSeenAt?.toISOString() ?? null, expiresAt: s.expiresAt.toISOString(), ip: s.ip, userAgent: s.userAgent, current: s.id === req.auth!.sessionId }));
    res.json({ data });
  });

  r.delete('/sessions/:id', async (req, res) => {
    if (!req.auth) throw unauthorised();
    const a = req.auth;
    const id = parse(uuid, req.params.id);
    await db.$transaction(async (tx) => {
      const s = await tx.session.updateMany({ where: { id, userId: a.userId, revokedAt: null }, data: { revokedAt: new Date() } });
      if (s.count !== 1) throw notFound('Session');
      await securityEvent(tx, req, { type: 'session_revoked', severity: 'info', summary: `${a.email} signed out one of their sessions.`, userId: a.userId, email: a.email, sessionId: id, actorId: a.userId });
    });
    if (id === a.sessionId) res.clearCookie(SESSION_COOKIE, cookieOptions());
    res.status(204).end();
  });

  r.post('/sessions/revoke-others', async (req, res) => {
    if (!req.auth) throw unauthorised();
    const a = req.auth;
    const n = await db.$transaction(async (tx) => {
      const s = await tx.session.updateMany({ where: { userId: a.userId, revokedAt: null, id: { not: a.sessionId } }, data: { revokedAt: new Date() } });
      await securityEvent(tx, req, { type: 'sessions_revoked', severity: 'warning', summary: `${a.email} signed out ${s.count} other session(s).`, userId: a.userId, email: a.email, actorId: a.userId, sessionId: a.sessionId });
      return s.count;
    });
    res.json({ data: { revoked: n } });
  });

  return r;
}

/** Who may enrol: a pending sign-in that must enrol, or a signed-in person who has just re-authenticated. */
function enrolmentUser(req: Request, env: Env): string {
  if (req.pendingAuth) {
    if (req.pendingAuth.stage !== 'mfa_enrolment') throw new HttpError(401, 'mfa_required', 'Enter your authentication code first.');
    mfaKey(env);
    return req.pendingAuth.userId;
  }
  if (!req.auth) throw unauthorised();
  requireRecentAuth(req, env);
  mfaKey(env);
  return req.auth.userId;
}
