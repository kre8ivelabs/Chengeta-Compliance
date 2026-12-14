import { Router } from 'express';
import { z } from 'zod';
import type { Db } from '../db.ts';
import type { Env } from '../env.ts';
import { requirePermission, ROLE_LABEL } from '../context.ts';
import { writeAudit } from '../audit.ts';
import { conflict, forbidden, HttpError, invalid, notFound } from '../errors.ts';
import { newToken, sha256 } from '../security.ts';
import { parse, uuid } from '../validation.ts';
import { serial } from '../payments/engine.ts';
import { assertCapacity } from '../commercial.ts';
import type { OrganisationMember } from '../../../src/types/users.ts';
import type { OrganisationRole } from '../../../src/types/auth.ts';

const ROLES = ['organisation_admin', 'compliance_manager', 'fleet_manager', 'finance_officer', 'operations_manager', 'auditor'] as const;
/** A password hash that no password matches. Invited accounts cannot sign in until they accept. */
const UNUSABLE = 'invited$no-password';

const inviteBody = z.object({
  invitations: z
    .array(
      z.object({
        email: z.email('Enter a valid email address.').transform((e) => e.trim().toLowerCase()),
        name: z.string().trim().min(2, 'Enter the person’s name.').max(120),
        role: z.enum(ROLES),
        department: z.string().trim().max(80).optional(),
      }),
    )
    .min(1, 'Add at least one person to invite.')
    .max(25, 'Invite at most 25 people at a time.'),
});

function memberDto(m: { userId: string; organisationId: string; role: string; status: string; department: string | null; createdAt: Date; user: { firstName: string; lastName: string; email: string; lastSignInAt: Date | null } }): OrganisationMember {
  return {
    id: m.userId,
    organisationId: m.organisationId,
    name: `${m.user.firstName} ${m.user.lastName}`.trim(),
    email: m.user.email,
    role: m.role as OrganisationRole,
    status: m.status as OrganisationMember['status'],
    department: m.department ?? undefined,
    invitedAt: m.createdAt.toISOString(),
    lastActiveAt: m.user.lastSignInAt?.toISOString() ?? null,
  };
}

/** Invitations, role changes and deactivation. Mounted behind requireTenant. */
export function memberRoutes(db: Db, env: Env): Router {
  const r = Router();
  const admin = async (req: Parameters<typeof requirePermission>[0]) => {
    const t = requirePermission(req, 'users:manage');
    if (t.support) throw forbidden('Support access is read-only.');
    return t;
  };

  r.post('/members/invitations', async (req, res) => {
    const t = await admin(req);
    const body = parse(inviteBody, req.body);
    const inviter = await db.user.findUniqueOrThrow({ where: { id: t.auth.userId } });
    if (!inviter.emailVerifiedAt) throw new HttpError(403, 'email_not_verified', 'Confirm your own email address before inviting others. Use the link in your activation email, or send a new one from the banner at the top of the page.');
    const emails = body.invitations.map((i) => i.email);
    if (new Set(emails).size !== emails.length) throw invalid('Each person can be invited once.', { invitations: ['The same email address appears twice.'] });
    await assertCapacity(db, t.orgId, { users: body.invitations.length });

    const errors: Record<string, string[]> = {};
    const existing = await db.user.findMany({ where: { email: { in: emails } }, include: { memberships: { where: { organisationId: t.orgId } } } });
    body.invitations.forEach((inv, i) => {
      const u = existing.find((x) => x.email === inv.email);
      if (u?.platformAdmin) errors[`invitations.${i}.email`] = ['CHENGETA staff accounts cannot be invited into a customer organisation. Use support access instead.'];
      else if (u?.memberships.length) errors[`invitations.${i}.email`] = [u.memberships[0]!.status === 'invited' ? 'This person already has a pending invitation.' : 'This person is already a member.'];
    });
    if (Object.keys(errors).length) throw invalid('Check the highlighted invitations.', errors);

    const out = await serial(db, async (tx) => {
      const invited: OrganisationMember[] = [];
      const links: { email: string; url: string }[] = [];
      for (const inv of body.invitations) {
        const [first, ...rest] = inv.name.split(/\s+/);
        const user = (await tx.user.findUnique({ where: { email: inv.email } })) ?? (await tx.user.create({ data: { email: inv.email, firstName: first!, lastName: rest.join(' '), passwordHash: UNUSABLE, status: 'invited' } }));
        const m = await tx.membership.create({ data: { userId: user.id, organisationId: t.orgId, role: inv.role, status: 'invited', department: inv.department || null }, include: { user: true } });
        const token = newToken();
        await tx.invitation.create({ data: { organisationId: t.orgId, userId: user.id, email: inv.email, name: inv.name, role: inv.role, department: inv.department || null, tokenHash: sha256(token), expiresAt: new Date(Date.now() + env.INVITATION_TTL_DAYS * 86_400_000), invitedById: t.auth.userId, invitedBy: t.auth.name } });
        await tx.outboundEmail.create({ data: { to: inv.email, template: 'invitation', subject: 'You are invited to CHENGETA Compliance', organisationId: t.orgId } });
        await writeAudit(tx, req, { entity: 'user', entityId: user.id, action: 'user_invited', summary: `invited ${inv.name} (${inv.email}) as ${ROLE_LABEL[inv.role]}.` });
        invited.push(memberDto(m));
        // The inviting administrator receives the link to pass on: no email provider is connected yet.
        links.push({ email: inv.email, url: `${env.WEB_ORIGIN}/invitation?token=${token}` });
      }
      return { invited, links, emailSent: false as const };
    });
    res.status(201).json({ data: out });
  });

  r.get('/members/invitations', async (req, res) => {
    const t = await admin(req);
    const rows = await db.invitation.findMany({ where: { organisationId: t.orgId }, orderBy: { createdAt: 'desc' }, take: 200 });
    const now = new Date();
    res.json({
      data: rows.map((i) => ({
        id: i.id,
        email: i.email,
        name: i.name,
        role: i.role,
        invitedBy: i.invitedBy,
        createdAt: i.createdAt.toISOString(),
        expiresAt: i.expiresAt.toISOString(),
        status: i.acceptedAt ? 'accepted' : i.revokedAt ? 'revoked' : i.expiresAt <= now ? 'expired' : 'pending',
      })),
    });
  });

  /** Issues a fresh link (the old one stops working) with a new expiry. */
  r.post('/members/invitations/:id/renew', async (req, res) => {
    const t = await admin(req);
    const id = parse(uuid, req.params.id);
    const inv = await db.invitation.findFirst({ where: { id, organisationId: t.orgId } });
    if (!inv) throw notFound('Invitation');
    if (inv.acceptedAt || inv.revokedAt) throw conflict('This invitation was already accepted or withdrawn.');
    const token = newToken();
    await db.$transaction(async (tx) => {
      await tx.invitation.update({ where: { id }, data: { tokenHash: sha256(token), expiresAt: new Date(Date.now() + env.INVITATION_TTL_DAYS * 86_400_000) } });
      await writeAudit(tx, req, { entity: 'user', entityId: inv.userId, action: 'user_invited', summary: `issued a new invitation link for ${inv.email}.` });
    });
    res.json({ data: { email: inv.email, url: `${env.WEB_ORIGIN}/invitation?token=${token}`, emailSent: false } });
  });

  r.post('/members/invitations/:id/revoke', async (req, res) => {
    const t = await admin(req);
    const id = parse(uuid, req.params.id);
    const inv = await db.invitation.findFirst({ where: { id, organisationId: t.orgId } });
    if (!inv) throw notFound('Invitation');
    if (inv.acceptedAt || inv.revokedAt) throw conflict('This invitation was already accepted or withdrawn.');
    await db.$transaction(async (tx) => {
      await tx.invitation.update({ where: { id }, data: { revokedAt: new Date() } });
      await tx.membership.updateMany({ where: { userId: inv.userId, organisationId: t.orgId, status: 'invited' }, data: { status: 'deactivated' } });
      await writeAudit(tx, req, { entity: 'user', entityId: inv.userId, action: 'invitation_revoked', summary: `withdrew the invitation for ${inv.email}.` });
    });
    res.status(204).end();
  });

  /** Changes a member's role or status. Cannot change yourself, and the last active administrator stays. */
  r.patch('/members/:id', async (req, res) => {
    const t = await admin(req);
    const id = parse(uuid, req.params.id);
    const body = parse(z.object({ role: z.enum(ROLES).optional(), status: z.enum(['active', 'deactivated']).optional() }).refine((b) => b.role || b.status, 'Nothing to change.'), req.body);
    if (id === t.auth.userId) throw forbidden('You cannot change your own role or status. Ask another administrator.');
    const m = await db.membership.findUnique({ where: { userId_organisationId: { userId: id, organisationId: t.orgId } }, include: { user: true } });
    if (!m) throw notFound('Member');
    if (body.status === 'active' && m.status === 'invited') throw conflict('This person has not accepted the invitation yet.');
    const losesAdmin = m.role === 'organisation_admin' && m.status === 'active' && ((body.role && body.role !== 'organisation_admin') || body.status === 'deactivated');
    if (losesAdmin) {
      const admins = await db.membership.count({ where: { organisationId: t.orgId, role: 'organisation_admin', status: 'active' } });
      if (admins <= 1) throw conflict('The organisation must keep at least one active administrator.');
    }
    if (body.status === 'active' && m.status === 'deactivated') await assertCapacity(db, t.orgId, { users: 1 });
    const updated = await db.$transaction(async (tx) => {
      const u = await tx.membership.update({ where: { id: m.id }, data: { ...(body.role ? { role: body.role } : {}), ...(body.status ? { status: body.status } : {}) }, include: { user: true } });
      // Withdrawing an invited person also cancels their link, so it cannot be accepted later.
      if (body.status === 'deactivated' && m.status === 'invited') await tx.invitation.updateMany({ where: { userId: id, organisationId: t.orgId, acceptedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
      const changes = [
        ...(body.role && body.role !== m.role ? [{ field: 'role', from: ROLE_LABEL[m.role as OrganisationRole], to: ROLE_LABEL[body.role] }] : []),
        ...(body.status && body.status !== m.status ? [{ field: 'status', from: m.status, to: body.status }] : []),
      ];
      await writeAudit(tx, req, { entity: 'user', entityId: id, action: body.status === 'deactivated' ? 'deactivated' : body.role ? 'role_changed' : 'reactivated', summary: `${body.status === 'deactivated' ? 'deactivated' : body.role ? 'changed the role of' : 'reactivated'} ${m.user.firstName} ${m.user.lastName}${body.role ? ` to ${ROLE_LABEL[body.role]}` : ''}.`, changes });
      return u;
    });
    res.json({ data: memberDto(updated) });
  });

  return r;
}
