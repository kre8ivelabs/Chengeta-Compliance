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
import { writeAccessAudit } from '../access/audit.ts';
import { isFullAdministrator } from '../access/rbac.ts';
import { effectivePermissions, escalationsIn, ROLE_PERMISSIONS } from '../../../src/domain/permissions.ts';
import type { OrganisationMember } from '../../../src/types/users.ts';
import type { OrganisationRole } from '../../../src/types/auth.ts';
import type { Permission } from '../../../src/domain/permissions.ts';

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

function memberDto(m: { userId: string; organisationId: string; role: string; status: string; department: string | null; createdAt: Date; customRole?: { id: string; name: string } | null; user: { firstName: string; lastName: string; email: string; lastSignInAt: Date | null } }): OrganisationMember {
  return {
    id: m.userId,
    organisationId: m.organisationId,
    name: `${m.user.firstName} ${m.user.lastName}`.trim(),
    email: m.user.email,
    role: m.role as OrganisationRole,
    customRole: m.customRole ? { id: m.customRole.id, name: m.customRole.name } : null,
    status: m.status as OrganisationMember['status'],
    department: m.department ?? undefined,
    invitedAt: m.createdAt.toISOString(),
    lastActiveAt: m.user.lastSignInAt?.toISOString() ?? null,
  };
}

/** Invitations, role changes and deactivation. Mounted behind requireTenant. */
export function memberRoutes(db: Db, env: Env): Router {
  const r = Router();
  const admin = async (req: Parameters<typeof requirePermission>[0], permission: Permission = 'users.update') => {
    const t = requirePermission(req, permission);
    if (t.support) throw forbidden('Support access is read-only.');
    return t;
  };

  r.post('/members/invitations', async (req, res) => {
    const t = await admin(req, 'users.invite');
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
    const over = [...new Set(body.invitations.flatMap((inv) => escalationsIn(ROLE_PERMISSIONS[inv.role], [...t.permissions])))];
    if (over.length) throw forbidden(`You can only invite people into roles whose permissions you hold yourself. Not held: ${over.join(', ')}.`);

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
        await writeAccessAudit(tx, req, { action: 'user_invited', resourceType: 'membership', resourceId: user.id, after: { email: inv.email, role: inv.role, status: 'invited' } });
        invited.push(memberDto(m));
        // The inviting administrator receives the link to pass on: no email provider is connected yet.
        links.push({ email: inv.email, url: `${env.WEB_ORIGIN}/invitation?token=${token}` });
      }
      return { invited, links, emailSent: false as const };
    });
    res.status(201).json({ data: out });
  });

  r.get('/members/invitations', async (req, res) => {
    const t = await admin(req, 'users.read');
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
    const t = await admin(req, 'users.invite');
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
    const t = await admin(req, 'users.invite');
    const id = parse(uuid, req.params.id);
    const inv = await db.invitation.findFirst({ where: { id, organisationId: t.orgId } });
    if (!inv) throw notFound('Invitation');
    if (inv.acceptedAt || inv.revokedAt) throw conflict('This invitation was already accepted or withdrawn.');
    await db.$transaction(async (tx) => {
      await tx.invitation.update({ where: { id }, data: { revokedAt: new Date() } });
      await tx.membership.updateMany({ where: { userId: inv.userId, organisationId: t.orgId, status: 'invited' }, data: { status: 'deactivated' } });
      await writeAudit(tx, req, { entity: 'user', entityId: inv.userId, action: 'invitation_revoked', summary: `withdrew the invitation for ${inv.email}.` });
      await writeAccessAudit(tx, req, { action: 'invitation_revoked', resourceType: 'membership', resourceId: inv.userId, before: { email: inv.email, status: 'invited' }, after: { status: 'deactivated' } });
    });
    res.status(204).end();
  });

  /**
   * Changes a member's role (a default role or a custom role) or status.
   * Role changes need roles.manage, status changes users.deactivate. You cannot
   * change yourself, give anyone more than you hold, or leave the organisation
   * without an active administrator.
   */
  r.patch('/members/:id', async (req, res) => {
    const id = parse(uuid, req.params.id);
    const body = parse(
      z
        .object({ role: z.enum(ROLES).optional(), customRoleId: uuid.nullable().optional(), status: z.enum(['active', 'deactivated']).optional() })
        .refine((b) => b.role || b.status || b.customRoleId !== undefined, 'Nothing to change.'),
      req.body,
    );
    const changesRole = !!body.role || body.customRoleId !== undefined;
    const t = await admin(req, changesRole ? 'roles.manage' : 'users.deactivate');
    if (changesRole && body.status) {
      if (!t.permissions.has('users.deactivate')) throw forbidden();
    }
    if (id === t.auth.userId) throw forbidden('You cannot change your own role or status. Ask another administrator.');
    const m = await db.membership.findUnique({ where: { userId_organisationId: { userId: id, organisationId: t.orgId } }, include: { user: true, customRole: true } });
    if (!m) throw notFound('Member');
    if (body.status === 'active' && m.status === 'invited') throw conflict('This person has not accepted the invitation yet.');

    const nextRole = (body.role ?? m.role) as OrganisationRole;
    const nextCustom = body.customRoleId === undefined ? m.customRole : body.customRoleId === null ? null : await db.customRole.findFirst({ where: { id: body.customRoleId, organisationId: t.orgId } });
    if (body.customRoleId && !nextCustom) throw notFound('Role');
    if (nextCustom && nextCustom.status !== 'active') throw conflict('That role is retired. Choose an active role.');
    if (changesRole) {
      const held = [...t.permissions];
      const target = effectivePermissions(nextRole, nextCustom);
      const over = escalationsIn(target, held);
      if (over.length) throw forbidden(`You can only assign a role whose permissions you hold yourself. Not held: ${over.join(', ')}.`);
      // Changing someone who holds more than you would let you remove access you could not grant.
      const current = effectivePermissions(m.role as OrganisationRole, m.customRole);
      if (escalationsIn(current, held).length) throw forbidden('This member holds permissions you do not have, so you cannot change their role.');
    }
    const nextStatus = body.status ?? m.status;
    const wasAdmin = isFullAdministrator({ role: m.role, customRoleId: m.customRoleId, status: m.status });
    const staysAdmin = isFullAdministrator({ role: nextRole, customRoleId: nextCustom?.id ?? null, status: nextStatus });
    if (body.status === 'active' && m.status === 'deactivated') await assertCapacity(db, t.orgId, { users: 1 });
    const label = (role: string, custom: { name: string } | null) => custom?.name ?? ROLE_LABEL[role as OrganisationRole];

    const updated = await serial(db, async (tx) => {
      // Checked inside the serializable transaction, so two administrators demoting each other cannot both succeed.
      if (wasAdmin && !staysAdmin) {
        const admins = (await tx.membership.findMany({ where: { organisationId: t.orgId, role: 'organisation_admin', status: 'active', customRoleId: null }, select: { userId: true } })).length;
        if (admins <= 1) throw conflict('The organisation must keep at least one active administrator.');
      }
      const u = await tx.membership.update({
        where: { id: m.id },
        data: { ...(body.role ? { role: body.role } : {}), ...(body.customRoleId !== undefined ? { customRoleId: nextCustom?.id ?? null } : {}), ...(body.status ? { status: body.status } : {}) },
        include: { user: true, customRole: true },
      });
      // Withdrawing an invited person also cancels their link, so it cannot be accepted later.
      if (body.status === 'deactivated' && m.status === 'invited') await tx.invitation.updateMany({ where: { userId: id, organisationId: t.orgId, acceptedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
      // A deactivated person with no other organisation is signed out everywhere at once.
      let sessionsRevoked = 0;
      if (body.status === 'deactivated') {
        const elsewhere = await tx.membership.count({ where: { userId: id, status: 'active', organisationId: { not: t.orgId } } });
        if (!elsewhere && !m.user.platformAdmin) sessionsRevoked = (await tx.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } })).count;
      }
      const fromLabel = label(m.role, m.customRole);
      const toLabel = label(nextRole, nextCustom);
      const changes = [
        ...(changesRole && toLabel !== fromLabel ? [{ field: 'role', from: fromLabel, to: toLabel }] : []),
        ...(body.status && body.status !== m.status ? [{ field: 'status', from: m.status, to: body.status }] : []),
      ];
      await writeAudit(tx, req, { entity: 'user', entityId: id, action: body.status === 'deactivated' ? 'deactivated' : changesRole ? 'role_changed' : 'reactivated', summary: `${body.status === 'deactivated' ? 'deactivated' : changesRole ? 'changed the role of' : 'reactivated'} ${m.user.firstName} ${m.user.lastName}${changesRole ? ` to ${toLabel}` : ''}.`, changes });
      await writeAccessAudit(tx, req, {
        action: body.status === 'deactivated' ? 'member_deactivated' : body.status === 'active' && m.status !== 'active' ? 'member_reactivated' : 'member_role_changed',
        resourceType: 'membership',
        resourceId: id,
        before: { role: m.role, customRole: m.customRole?.name ?? null, status: m.status },
        after: { role: u.role, customRole: u.customRole?.name ?? null, status: u.status, sessionsRevoked },
      });
      return u;
    });
    res.json({ data: memberDto(updated) });
  });
  return r;
}
