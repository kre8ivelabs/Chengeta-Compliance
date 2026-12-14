import { Router, type Request } from 'express';
import { z } from 'zod';
import type { Db } from '../db.ts';
import type { Env } from '../env.ts';
import type { Prisma } from '../../generated/client.ts';
import { HttpError, invalid, notFound } from '../errors.ts';
import { hashPassword, newToken, sha256 } from '../security.ts';
import { rateLimit } from '../middleware/security.ts';
import { parse } from '../validation.ts';
import { queueEmail } from '../email.ts';
import { serial, type Tx } from '../payments/engine.ts';
import { subEvent } from '../commercial.ts';
import { ROLE_LABEL } from '../context.ts';
import { createDefaultSettings } from '../../../src/domain/settings.ts';
import { INDUSTRIES, type OrganisationSettings } from '../../../src/types/settings.ts';
import type { Organisation } from '../../../src/types/organisation.ts';
import type { InvitationDetails, OrganisationRole } from '../../../src/types/auth.ts';

const DAY = 86_400_000;
export const normaliseName = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
const normaliseRegNo = (s: string) => s.trim().replace(/\s+/g, '').toUpperCase();
const PASSWORD = z.string().min(12, 'Use at least 12 characters.').max(200);
const text = (max: number) => z.string().trim().max(max);
const req = (max: number, msg: string) => z.string().trim().min(1, msg).max(max);

/**
 * Public registration body. Unknown fields (for example an attempt to set a
 * platform role) are stripped by zod and never reach the database.
 */
const registration = z.object({
  organisation: z.object({
    legalName: z.string().trim().min(3, 'Enter the registered name.').max(160),
    tradingName: text(160).default(''),
    shortName: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{2,4}$/, 'Use 2–4 letters or digits.'),
    registrationNumber: text(60).default(''),
    taxNumber: text(60).default(''),
    industry: z.enum(INDUSTRIES),
    address: text(300).default(''),
    city: req(80, 'Enter the city.'),
    country: text(80).default('Zimbabwe'),
    phone: text(40).default(''),
    email: z.email('Enter a valid email address.'),
    fleetSize: z.enum(['small', 'medium', 'large', 'enterprise']),
    departments: z.array(text(80)).max(50).default([]),
    branches: z.array(text(80)).max(50).default([]),
  }),
  administrator: z.object({
    firstName: req(60, 'Enter the administrator’s first name.'),
    lastName: req(60, 'Enter the administrator’s last name.'),
    email: z.email('Enter a valid email address.').transform((e) => e.trim().toLowerCase()),
    jobTitle: text(80).default(''),
    password: PASSWORD,
  }),
  planCode: z.enum(['starter', 'professional', 'business', 'enterprise']),
});

function orgDto(o: { id: string; name: string; shortName: string; industry: string; city: string; country: string; fleetSize: string }, planName: string): Organisation {
  return { id: o.id, name: o.name, shortName: o.shortName, industry: o.industry, city: o.city, country: o.country, fleetSize: o.fleetSize as Organisation['fleetSize'], planName };
}

async function newVerificationToken(tx: Tx, env: Env, user: { id: string; email: string }, organisationId: string | null) {
  const token = newToken();
  await tx.emailToken.updateMany({ where: { userId: user.id, purpose: 'verify_email', usedAt: null }, data: { usedAt: new Date() } });
  await tx.emailToken.create({ data: { userId: user.id, purpose: 'verify_email', tokenHash: sha256(token), expiresAt: new Date(Date.now() + env.VERIFICATION_TTL_HOURS * 3_600_000) } });
  return queueEmail(tx, env, { to: user.email, template: 'verify_email', subject: 'Confirm your CHENGETA Compliance account', organisationId, link: `${env.WEB_ORIGIN}/activate?token=${token}` });
}

/** Public account routes: registration, email verification, invitation acceptance. Mounted before requireAuth. */
export function accountRoutes(db: Db, env: Env): Router {
  const r = Router();

  /**
   * Registers an organisation, its first administrator and a trial, in one
   * transaction. Retrying with the same Idempotency-Key returns the first
   * result; a different attempt for the same organisation or administrator
   * is refused, so duplicates are never created.
   */
  r.post(
    '/registrations',
    rateLimit({ windowMs: 3_600_000, max: env.REGISTRATION_RATE_LIMIT_PER_HOUR, key: (q) => `register:${q.ip}`, code: 'registration_rate_limited' }),
    async (q: Request, res) => {
      const key = q.get('Idempotency-Key') ?? null;
      if (key !== null && !/^[A-Za-z0-9_-]{8,80}$/.test(key)) throw invalid('The Idempotency-Key header must be 8–80 letters, digits, - or _.');
      const body = parse(registration, q.body);
      const o = body.organisation;
      const a = body.administrator;

      if (key) {
        const prior = await db.registrationAttempt.findUnique({ where: { idempotencyKey: key } });
        if (prior) {
          const user = await db.user.findUnique({ where: { id: prior.userId } });
          if (!user || user.email !== a.email) throw new HttpError(409, 'idempotency_key_reused', 'This Idempotency-Key was used for a different registration.');
          const org = await db.organisation.findUniqueOrThrow({ where: { id: prior.organisationId }, include: { subscription: { include: { plan: true } } } });
          res.status(200).json({ data: { organisation: orgDto(org, org.subscription?.plan.name ?? ''), replayed: true, verification: { emailSent: false, link: null } } });
          return;
        }
      }

      const plan = await db.plan.findUnique({ where: { code: body.planCode } });
      if (!plan?.active) throw invalid('Choose an available plan.', { planCode: ['Choose an available plan.'] });
      if (plan.customAgreement) throw invalid(`${plan.name} is arranged with CHENGETA directly. Choose another plan for your trial; CHENGETA can move you to ${plan.name} once an agreement is signed.`, { planCode: ['Choose another plan for the trial.'] });

      const normalised = normaliseName(o.legalName);
      const regNo = o.registrationNumber ? normaliseRegNo(o.registrationNumber) : null;
      const duplicateErrors = async (tx: Tx | Db) => {
        const errors: Record<string, string[]> = {};
        if (await tx.user.findUnique({ where: { email: a.email } })) errors['administrator.email'] = ['An account with this email already exists. Sign in instead, or use another address.'];
        if (await tx.organisation.findUnique({ where: { normalisedName: normalised } })) errors['organisation.legalName'] = ['An organisation with this name is already registered. If it is yours, ask its administrator to invite you.'];
        if (regNo && (await tx.organisation.findUnique({ where: { registrationNumber: regNo } }))) errors['organisation.registrationNumber'] = ['An organisation with this registration number is already registered.'];
        return errors;
      };
      const early = await duplicateErrors(db);
      if (Object.keys(early).length) throw new HttpError(409, 'already_registered', 'This organisation or administrator is already registered.', early);

      const passwordHash = await hashPassword(a.password);
      const name = `${a.firstName} ${a.lastName}`;
      let result;
      try {
        result = await serial(db, async (tx) => {
          // Checked again inside the transaction: two simultaneous submissions cannot both pass.
          const late = await duplicateErrors(tx);
          if (Object.keys(late).length) throw new HttpError(409, 'already_registered', 'This organisation or administrator is already registered.', late);
          const now = new Date();
          const org = await tx.organisation.create({
            data: { name: o.legalName, shortName: o.shortName, industry: o.industry, city: o.city, country: o.country || 'Zimbabwe', fleetSize: o.fleetSize, normalisedName: normalised, registrationNumber: regNo },
          });
          const settings: OrganisationSettings = {
            ...createDefaultSettings({ legalName: o.legalName, tradingName: o.tradingName || o.legalName, registrationNumber: o.registrationNumber, taxNumber: o.taxNumber, industry: o.industry, address: o.address, city: o.city, country: o.country || 'Zimbabwe', phone: o.phone, email: o.email }, now),
            departments: [...new Set(o.departments.filter(Boolean))],
            branches: [...new Set(o.branches.filter(Boolean))],
            updatedBy: name,
            onboarding: { completedSteps: [1, 2, 3, 4, 5, 6], skippedSteps: [], completedAt: null },
          };
          await tx.organisationSettings.create({ data: { organisationId: org.id, data: settings as unknown as Prisma.InputJsonValue, updatedBy: name } });
          // A public registration never creates CHENGETA staff: platformAdmin and platformRole are fixed here.
          const user = await tx.user.create({ data: { email: a.email, firstName: a.firstName, lastName: a.lastName, jobTitle: a.jobTitle || 'Organisation Administrator', passwordHash, platformAdmin: false, platformRole: null, status: 'active', emailVerifiedAt: null } });
          await tx.membership.create({ data: { userId: user.id, organisationId: org.id, role: 'organisation_admin' } });
          const trialEnds = new Date(now.getTime() + plan.trialDays * DAY);
          await tx.subscription.create({ data: { organisationId: org.id, planId: plan.id, status: 'trialing', trialEndsAt: trialEnds, currentPeriodStart: now, currentPeriodEnd: trialEnds } });
          await subEvent(tx, org.id, name, 'trial_started', `${plan.name} trial started (${plan.trialDays} days).`);
          await tx.auditEvent.create({ data: { organisationId: org.id, entity: 'organisation', entityId: org.id, action: 'created', summary: `registered ${org.name} and started a ${plan.name} trial.`, actorId: user.id, actor: name, actorRole: ROLE_LABEL.organisation_admin, ip: q.ip ?? null } });
          await tx.platformAuditEvent.create({ data: { actorId: user.id, actor: name, action: 'organisation_registered', organisationId: org.id, summary: `Registered ${org.name} on a ${plan.name} trial.` } });
          if (key) await tx.registrationAttempt.create({ data: { idempotencyKey: key, organisationId: org.id, userId: user.id } });
          const verification = await newVerificationToken(tx, env, user, org.id);
          return { org, verification };
        });
      } catch (e) {
        if ((e as { code?: string }).code === 'P2002') throw new HttpError(409, 'already_registered', 'This organisation or administrator is already registered.');
        throw e;
      }
      res.status(201).json({ data: { organisation: orgDto(result.org, plan.name), replayed: false, verification: result.verification } });
    },
  );

  /** Confirms an email address from the activation link. Tokens are single-use and expire. */
  r.post('/auth/activate', async (q, res) => {
    const { token } = parse(z.object({ token: z.string().min(20).max(200) }), q.body);
    const row = await db.emailToken.findUnique({ where: { tokenHash: sha256(token) } });
    if (!row || row.purpose !== 'verify_email' || row.usedAt || row.expiresAt <= new Date()) throw new HttpError(400, 'invalid_token', 'This activation link is invalid or has expired. Sign in and ask for a new one.');
    await db.$transaction([db.emailToken.update({ where: { id: row.id }, data: { usedAt: new Date() } }), db.user.update({ where: { id: row.userId }, data: { emailVerifiedAt: new Date() } })]);
    res.status(204).end();
  });

  const findInvitation = async (token: string) => {
    const inv = await db.invitation.findUnique({ where: { tokenHash: sha256(token) } });
    if (!inv || inv.revokedAt || inv.acceptedAt) throw new HttpError(404, 'invitation_not_found', 'This invitation is invalid, has been used or was withdrawn.');
    if (inv.expiresAt <= new Date()) throw new HttpError(410, 'invitation_expired', 'This invitation has expired. Ask your administrator to send a new one.');
    return inv;
  };

  r.get('/auth/invitations/:token', async (q, res) => {
    const inv = await findInvitation(String(q.params.token));
    const org = await db.organisation.findUniqueOrThrow({ where: { id: inv.organisationId } });
    const data: InvitationDetails = { token: String(q.params.token), email: inv.email, organisationName: org.name, role: inv.role as OrganisationRole, invitedBy: inv.invitedBy, expiresAt: inv.expiresAt.toISOString() };
    res.json({ data });
  });

  /** Sets the invited person's name and password and activates their membership. Proves control of the email, so it also verifies it. */
  r.post('/auth/invitations/:token/accept', async (q, res) => {
    const body = parse(z.object({ firstName: req(60, 'Enter your first name.'), lastName: req(60, 'Enter your last name.'), password: PASSWORD }), q.body);
    const inv = await findInvitation(String(q.params.token));
    const user = await db.user.findUniqueOrThrow({ where: { id: inv.userId } });
    const passwordHash = user.status === 'invited' ? await hashPassword(body.password) : null;
    await serial(db, async (tx) => {
      const fresh = await tx.invitation.findUniqueOrThrow({ where: { id: inv.id } });
      if (fresh.acceptedAt || fresh.revokedAt) throw new HttpError(409, 'invitation_used', 'This invitation has already been used.');
      await tx.invitation.update({ where: { id: inv.id }, data: { acceptedAt: new Date() } });
      if (user.status === 'invited') {
        await tx.user.update({ where: { id: user.id }, data: { firstName: body.firstName, lastName: body.lastName, passwordHash: passwordHash!, status: 'active', emailVerifiedAt: new Date() } });
      }
      await tx.membership.update({ where: { userId_organisationId: { userId: user.id, organisationId: inv.organisationId } }, data: { status: 'active' } });
      await tx.auditEvent.create({ data: { organisationId: inv.organisationId, entity: 'user', entityId: user.id, action: 'invitation_accepted', summary: `accepted the invitation and joined as ${ROLE_LABEL[inv.role as OrganisationRole]}.`, actorId: user.id, actor: `${body.firstName} ${body.lastName}`, actorRole: ROLE_LABEL[inv.role as OrganisationRole], ip: q.ip ?? null } });
    });
    res.status(204).end();
  });

  /**
   * Password reset. The response is the same whether or not the account exists.
   * No email provider is connected: the link is recorded (and, in development
   * only, returned) rather than sent.
   */
  r.post(
    '/auth/password/forgot',
    rateLimit({ windowMs: 3_600_000, max: 10, key: (q) => `forgot:${q.ip}`, code: 'reset_rate_limited' }),
    async (q, res) => {
      const { email } = parse(z.object({ email: z.email().transform((e) => e.trim().toLowerCase()) }), q.body);
      const user = await db.user.findUnique({ where: { email } });
      let link: string | null = null;
      if (user && user.status === 'active') {
        const token = newToken();
        link = await serial(db, async (tx) => {
          await tx.emailToken.updateMany({ where: { userId: user.id, purpose: 'reset_password', usedAt: null }, data: { usedAt: new Date() } });
          await tx.emailToken.create({ data: { userId: user.id, purpose: 'reset_password', tokenHash: sha256(token), expiresAt: new Date(Date.now() + 3_600_000) } });
          return (await queueEmail(tx, env, { to: user.email, template: 'verify_email', subject: 'Reset your CHENGETA Compliance password', link: `${env.WEB_ORIGIN}/reset-password?token=${token}` })).link;
        });
      }
      res.status(202).json({ data: { emailSent: false, ...(env.EMAIL_LINKS_IN_RESPONSE ? { link } : {}) } });
    },
  );

  /** Sets a new password from a reset link, or a first password for a new CHENGETA staff account. Ends all sessions. */
  r.post('/auth/password/reset', async (q, res) => {
    const body = parse(z.object({ token: z.string().min(20).max(200), password: PASSWORD }), q.body);
    const row = await db.emailToken.findUnique({ where: { tokenHash: sha256(body.token) } });
    if (!row || !['reset_password', 'set_password'].includes(row.purpose) || row.usedAt || row.expiresAt <= new Date()) throw new HttpError(400, 'invalid_token', 'This reset link is invalid or has expired.');
    const hash = await hashPassword(body.password);
    await db.$transaction(async (tx) => {
      const u = await tx.user.findUniqueOrThrow({ where: { id: row.userId } });
      if (u.status === 'deactivated') throw new HttpError(400, 'invalid_token', 'This reset link is invalid or has expired.');
      await tx.emailToken.update({ where: { id: row.id }, data: { usedAt: new Date() } });
      await tx.user.update({ where: { id: u.id }, data: { passwordHash: hash, failedLogins: 0, lockedUntil: null, ...(row.purpose === 'set_password' ? { status: 'active', emailVerifiedAt: new Date() } : {}) } });
      await tx.session.updateMany({ where: { userId: u.id, revokedAt: null }, data: { revokedAt: new Date() } });
    });
    res.status(204).end();
  });

  return r;
}

/** Signed-in: send a new verification link to the current user. */
export function verificationRoutes(db: Db, env: Env): Router {
  const r = Router();
  r.post('/auth/verification', async (q, res) => {
    const auth = q.auth;
    if (!auth) throw notFound();
    const user = await db.user.findUniqueOrThrow({ where: { id: auth.userId } });
    if (user.emailVerifiedAt) throw new HttpError(409, 'already_verified', 'Your email address is already confirmed.');
    const result = await serial(db, (tx) => newVerificationToken(tx, env, user, null));
    res.status(202).json({ data: result });
  });
  return r;
}

export { newVerificationToken };
