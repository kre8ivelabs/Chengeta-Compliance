import { Router, type Request } from 'express';
import { z } from 'zod';
import type { Db } from '../db.ts';
import type { Env } from '../env.ts';
import type { Prisma } from '../../generated/client.ts';
import { HttpError, invalid, notFound } from '../errors.ts';
import { hashPassword, newToken, sha256 } from '../security.ts';
import { rateLimit } from '../middleware/security.ts';
import { parse } from '../validation.ts';
import { queueSecurityNotice, queueEmail } from '../email.ts';
import { securityEvent } from '../auth/events.ts';
import { serial, type Tx } from '../payments/engine.ts';
import { activateRegisteredOrganisations, registrationSignals } from '../trial.ts';
import { shortCodeFor, TERMS_VERSION } from '../../../src/domain/trial.ts';
import { normaliseModules } from '../../../src/domain/modules.ts';
import type { PublicPlan } from '../../../src/types/commercial.ts';
import { commercialSettings, planDto } from '../commercial.ts';
import { PUBLIC_PLAN_CODES, publicCatalogue } from '../../../src/domain/entitlements.ts';
import { ROLE_LABEL } from '../context.ts';
import { createDefaultSettings } from '../../../src/domain/settings.ts';
import { INDUSTRIES, type OrganisationSettings } from '../../../src/types/settings.ts';
import type { Organisation } from '../../../src/types/organisation.ts';
import type { InvitationDetails, OrganisationRole } from '../../../src/types/auth.ts';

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
    // Optional: derived from the legal name when not given. Can be changed later in organisation settings.
    shortName: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{2,4}$/, 'Use 2–4 letters or digits.')
      .optional(),
    registrationNumber: text(60).default(''),
    taxNumber: text(60).default(''),
    industry: z.enum(INDUSTRIES),
    address: text(300).default(''),
    city: text(80).default(''),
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
  // The administrator confirms they may register the organisation and accepts the terms of use and privacy notice.
  acceptedTerms: z.literal(true, { error: 'Accept the terms of use and privacy notice to register.' }),
});

function orgDto(o: { id: string; name: string; shortName: string; industry: string; city: string; country: string; fleetSize: string }, planName: string): Organisation {
  return { id: o.id, name: o.name, shortName: o.shortName, industry: o.industry, city: o.city, country: o.country, fleetSize: o.fleetSize as Organisation['fleetSize'], planName };
}

async function newVerificationToken(tx: Tx, env: Env, user: { id: string; email: string }, organisationId: string | null) {
  const token = newToken();
  await tx.emailToken.updateMany({ where: { userId: user.id, purpose: 'verify_email', usedAt: null }, data: { usedAt: new Date() } });
  await tx.emailToken.create({ data: { userId: user.id, purpose: 'verify_email', tokenHash: sha256(token), expiresAt: new Date(Date.now() + env.VERIFICATION_TTL_HOURS * 3_600_000) } });
  return queueEmail(tx, env, { to: user.email, template: 'verify_email', subject: 'Confirm your CHENGETA Compliance account', organisationId, link: `${env.WEB_ORIGIN}/register/verify?token=${token}` });
}

/** Public account routes: registration, email verification, invitation acceptance. Mounted before requireAuth. */
export function accountRoutes(db: Db, env: Env): Router {
  const r = Router();

  /**
   * Public plan catalogue for the website: names, limits, modules and trial
   * length from the live plans. Prices are included only when the deployment
   * has published them (PUBLIC_PRICES_PUBLISHED); otherwise they are null and
   * the site says "Pricing to be confirmed". Nothing internal is exposed.
   */
  r.get('/public/plans', async (_q, res) => {
    const [plans, settings] = await Promise.all([db.plan.findMany({ where: { active: true, code: { in: [...PUBLIC_PLAN_CODES] } } }), commercialSettings(db)]);
    // One shared function builds the catalogue for the website and the demonstration: src/domain/entitlements.ts.
    const data: PublicPlan[] = publicCatalogue(plans.map(planDto), settings, env.PUBLIC_PRICES_PUBLISHED);
    res.set('Cache-Control', 'public, max-age=300');
    res.json({ data });
  });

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
          res.status(200).json({ data: { organisation: orgDto(org, org.subscription?.plan.name ?? ''), replayed: true, verification: { emailSent: false, link: null }, activation: { status: org.accountStatus === 'pending_activation' ? 'pending_verification' : org.accountStatus === 'pending_review' ? 'pending_review' : 'active', trialDays: null } } });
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
      const signals = await registrationSignals(db, a.email, q.ip ?? null);
      let result;
      try {
        result = await serial(db, async (tx) => {
          // Checked again inside the transaction: two simultaneous submissions cannot both pass.
          const late = await duplicateErrors(tx);
          if (Object.keys(late).length) throw new HttpError(409, 'already_registered', 'This organisation or administrator is already registered.', late);
          const now = new Date();
          // The organisation waits for the administrator to confirm their email.
          // No subscription and no trial exist until then (see trial.ts).
          const org = await tx.organisation.create({
            data: {
              name: o.legalName,
              shortName: o.shortName ?? shortCodeFor(o.legalName),
              industry: o.industry,
              city: o.city,
              country: o.country || 'Zimbabwe',
              fleetSize: o.fleetSize,
              normalisedName: normalised,
              registrationNumber: regNo,
              accountStatus: 'pending_activation',
              requestedPlanCode: plan.code,
              registrationEmailDomain: signals.domain,
              registrationIp: q.ip ?? null,
              trialRiskFlags: signals.flags,
              trialReview: signals.decision === 'review' ? 'pending' : 'none',
            },
          });
          const settings: OrganisationSettings = {
            ...createDefaultSettings({ legalName: o.legalName, tradingName: o.tradingName || o.legalName, registrationNumber: o.registrationNumber, taxNumber: o.taxNumber, industry: o.industry, address: o.address, city: o.city, country: o.country || 'Zimbabwe', phone: o.phone, email: o.email }, now),
            departments: [...new Set((o.departments.length ? o.departments : ['Operations']).filter(Boolean))],
            branches: [...new Set(o.branches.filter(Boolean))],
            updatedBy: name,
            onboarding: { completedSteps: [1, 2, 3, 4, 5, 6], skippedSteps: [], completedAt: null },
          };
          await tx.organisationSettings.create({ data: { organisationId: org.id, data: settings as unknown as Prisma.InputJsonValue, updatedBy: name } });
          // A public registration never creates CHENGETA staff: platformAdmin and platformRole are fixed here.
          const user = await tx.user.create({ data: { email: a.email, firstName: a.firstName, lastName: a.lastName, jobTitle: a.jobTitle || 'Organisation Administrator', passwordHash, platformAdmin: false, platformRole: null, status: 'active', emailVerifiedAt: null, termsAcceptedAt: new Date(), termsVersion: TERMS_VERSION } });
          await tx.membership.create({ data: { userId: user.id, organisationId: org.id, role: 'organisation_admin' } });
          await tx.auditEvent.create({ data: { organisationId: org.id, entity: 'organisation', entityId: org.id, action: 'created', summary: `registered ${org.name}. The ${plan.name} free trial starts when the administrator confirms their email address.`, actorId: user.id, actor: name, actorRole: ROLE_LABEL.organisation_admin, ip: q.ip ?? null } });
          await tx.platformAuditEvent.create({ data: { actorId: user.id, actor: name, action: 'organisation_registered', organisationId: org.id, summary: `Registered ${org.name} (${plan.name} trial requested; awaiting email confirmation${signals.flags.length ? `; review signals: ${signals.flags.join(', ')}` : ''}).` } });
          if (signals.decision === 'review') await securityEvent(tx, q, { type: 'trial_registration_flagged', severity: 'warning', summary: `Registration of ${org.name} by ${a.email} needs review before its trial starts (${signals.flags.join(', ')}).`, email: a.email, detail: { flags: signals.flags, organisationId: org.id } });
          if (key) await tx.registrationAttempt.create({ data: { idempotencyKey: key, organisationId: org.id, userId: user.id } });
          const verification = await newVerificationToken(tx, env, user, org.id);
          return { org, verification };
        });
      } catch (e) {
        if ((e as { code?: string }).code === 'P2002') throw new HttpError(409, 'already_registered', 'This organisation or administrator is already registered.');
        throw e;
      }
      res.status(201).json({ data: { organisation: orgDto(result.org, plan.name), replayed: false, verification: result.verification, activation: { status: 'pending_verification', trialDays: plan.trialDays } } });
    },
  );

  /**
   * Confirms an email address from the activation link. Tokens are single-use
   * and expire. For the administrator who registered an organisation this is
   * also the activation: the free trial starts now (server time), unless the
   * registration was flagged for review. Submitting the registration form
   * alone never starts a trial.
   */
  r.post('/auth/activate', async (q, res) => {
    const { token } = parse(z.object({ token: z.string().min(20).max(200) }), q.body);
    const result = await serial(db, async (tx) => {
      const row = await tx.emailToken.findUnique({ where: { tokenHash: sha256(token) } });
      if (!row || row.purpose !== 'verify_email' || row.usedAt || row.expiresAt <= new Date()) throw new HttpError(400, 'invalid_token', 'This activation link is invalid, has been used or has expired. Ask for a new one from the sign-in page.');
      const now = new Date();
      // Claimed with a guard so two simultaneous clicks cannot both proceed.
      const claimed = await tx.emailToken.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: now } });
      if (claimed.count !== 1) throw new HttpError(400, 'invalid_token', 'This activation link has already been used.');
      const user = await tx.user.update({ where: { id: row.userId }, data: { emailVerifiedAt: now } });
      const organisations = await activateRegisteredOrganisations(tx, user, now);
      return { organisations };
    });
    const first = result.organisations[0];
    res.json({
      data: {
        emailVerified: true,
        organisation: first
          ? { id: first.organisationId, status: first.status, trial: first.trial ? { planName: first.trial.planName, days: first.trial.days, startsAt: first.trial.startsAt.toISOString(), endsAt: first.trial.endsAt.toISOString() } : null }
          : null,
      },
    });
  });

  /**
   * Sends a new verification link to an account that has not confirmed its
   * email. The answer is the same whether or not the account exists, so the
   * form cannot be used to discover accounts.
   */
  r.post(
    '/auth/verification/resend',
    rateLimit({ windowMs: 3_600_000, max: env.REGISTRATION_RATE_LIMIT_PER_HOUR, key: (q) => `verify-resend:${q.ip}`, code: 'verification_rate_limited' }),
    async (q, res) => {
      const { email } = parse(z.object({ email: z.email('Enter a valid email address.').transform((e) => e.trim().toLowerCase()) }), q.body);
      const user = await db.user.findUnique({ where: { email } });
      let link: string | null = null;
      if (user && !user.emailVerifiedAt && !user.platformAdmin && user.status === 'active') {
        // At most one new link per account every two minutes, while that link still works.
        const now = new Date();
        const recent = await db.emailToken.findFirst({ where: { userId: user.id, purpose: 'verify_email', usedAt: null, expiresAt: { gt: now }, createdAt: { gt: new Date(now.getTime() - 120_000) } } });
        if (!recent) {
          const m = await db.membership.findFirst({ where: { userId: user.id }, select: { organisationId: true } });
          link = (await serial(db, (tx) => newVerificationToken(tx, env, user, m?.organisationId ?? null))).link;
        }
      }
      res.status(202).json({ data: { emailSent: false, link } });
    },
  );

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
          await securityEvent(tx, q, { type: 'password_reset_requested', severity: user.platformAdmin ? 'high' : 'warning', summary: `Password reset link requested for ${user.email}.`, userId: user.id, email: user.email });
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
      // Claim the token with a guarded update so two concurrent requests cannot both use it.
      const claimed = await tx.emailToken.updateMany({ where: { id: row.id, usedAt: null, expiresAt: { gt: new Date() } }, data: { usedAt: new Date() } });
      if (claimed.count !== 1) throw new HttpError(400, 'invalid_token', 'This reset link is invalid or has expired.');
      await tx.user.update({ where: { id: u.id }, data: { passwordHash: hash, failedLogins: 0, lockedUntil: null, ...(row.purpose === 'set_password' ? { status: 'active', emailVerifiedAt: new Date() } : {}) } });
      const ended = await tx.session.updateMany({ where: { userId: u.id, revokedAt: null }, data: { revokedAt: new Date() } });
      await securityEvent(tx, q, { type: 'password_reset_completed', severity: u.platformAdmin ? 'high' : 'warning', summary: `${row.purpose === 'set_password' ? 'First password set' : 'Password reset'} for ${u.email}; ${ended.count} session(s) ended.${u.platformAdmin ? ' Two-step verification is still required at sign-in.' : ''}`, userId: u.id, email: u.email });
      await queueSecurityNotice(tx, env, u.email, row.purpose === 'set_password' ? 'Your CHENGETA password was set' : 'Your CHENGETA password was changed');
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
