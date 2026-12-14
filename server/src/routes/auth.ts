import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import type { Db } from '../db.ts';
import type { Env } from '../env.ts';
import { isSecureEnv } from '../env.ts';
import type { AuthUser, OrganisationRole, Session } from '../../../src/types/auth.ts';
import { HttpError, unauthorised } from '../errors.ts';
import { DUMMY_HASH, newToken, sha256, verifyPassword } from '../security.ts';
import { SESSION_COOKIE } from '../middleware/auth.ts';
import { rateLimit } from '../middleware/security.ts';
import { parse } from '../validation.ts';

const loginBody = z.object({
  email: z.string().trim().toLowerCase().max(254),
  password: z.string().min(1).max(200),
  rememberMe: z.boolean().default(false),
});

/** One message for every failure, so the response never reveals whether an account exists. */
const BAD_LOGIN = () => new HttpError(401, 'invalid_credentials', 'The email or password is incorrect, or the account is temporarily locked.');

async function authUser(db: Db, userId: string): Promise<AuthUser> {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId }, include: { memberships: { where: { status: 'active' }, orderBy: { createdAt: 'asc' } } } });
  return {
    id: user.id,
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email,
    jobTitle: user.jobTitle,
    // The role shown in the shell. The API checks the role per organisation on every request.
    role: (user.memberships[0]?.role ?? 'auditor') as OrganisationRole,
    platformRole: user.platformAdmin ? 'platform_admin' : undefined,
    organisationIds: user.memberships.map((m) => m.organisationId),
    lastSignInAt: user.lastSignInAt?.toISOString(),
  };
}

export function authRoutes(db: Db, env: Env): Router {
  const r = Router();
  const cookieOptions = (maxAgeMs?: number) => ({
    httpOnly: true,
    secure: isSecureEnv(env),
    sameSite: 'lax' as const,
    path: '/',
    ...(maxAgeMs ? { maxAge: maxAgeMs } : {}),
  });

  r.post(
    '/login',
    rateLimit({ windowMs: 60_000, max: env.LOGIN_RATE_LIMIT_PER_MINUTE, key: (req) => `login:${req.ip}`, code: 'login_rate_limited' }),
    async (req: Request, res: Response) => {
      const body = parse(loginBody, req.body);
      const user = await db.user.findUnique({ where: { email: body.email } });
      // Always run one password check so response time does not reveal unknown accounts.
      const ok = await verifyPassword(body.password, user?.passwordHash ?? DUMMY_HASH);
      if (!user || user.status !== 'active') throw BAD_LOGIN();
      if (user.lockedUntil && user.lockedUntil > new Date()) throw BAD_LOGIN();
      if (!ok) {
        const failed = user.failedLogins + 1;
        const lock = failed >= env.LOGIN_MAX_ATTEMPTS;
        await db.user.update({
          where: { id: user.id },
          data: { failedLogins: lock ? 0 : failed, lockedUntil: lock ? new Date(Date.now() + env.LOGIN_LOCK_MINUTES * 60_000) : user.lockedUntil },
        });
        throw BAD_LOGIN();
      }
      const ttlHours = body.rememberMe ? Math.max(env.SESSION_TTL_HOURS, 24 * 7) : env.SESSION_TTL_HOURS;
      const token = newToken();
      const expiresAt = new Date(Date.now() + ttlHours * 3_600_000);
      await db.$transaction([
        db.session.create({ data: { tokenHash: sha256(token), userId: user.id, expiresAt, ip: req.ip ?? null, userAgent: req.get('user-agent')?.slice(0, 300) ?? null } }),
        db.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null, lastSignInAt: new Date() } }),
      ]);
      res.cookie(SESSION_COOKIE, token, cookieOptions(ttlHours * 3_600_000));
      const session: Session = { user: await authUser(db, user.id), expiresAt: expiresAt.toISOString() };
      res.json({ data: session });
    },
  );

  r.get('/session', async (req, res) => {
    if (!req.auth) throw unauthorised();
    const s = await db.session.findUniqueOrThrow({ where: { id: req.auth.sessionId } });
    const session: Session = { user: await authUser(db, req.auth.userId), expiresAt: s.expiresAt.toISOString() };
    res.json({ data: session });
  });

  r.post('/logout', async (req, res) => {
    if (req.auth) await db.session.update({ where: { id: req.auth.sessionId }, data: { revokedAt: new Date() } });
    res.clearCookie(SESSION_COOKIE, cookieOptions());
    res.status(204).end();
  });

  // Password reset and invitations need an email provider. Until one is
  // configured the API says so rather than pretending a message was sent.
  const notConfigured = (_req: Request, _res: Response) => {
    throw new HttpError(501, 'email_not_configured', 'Email delivery is not configured on this server. Ask your organisation administrator to reset your access.');
  };
  r.post('/password/forgot', notConfigured);
  r.post('/password/reset', notConfigured);

  return r;
}
