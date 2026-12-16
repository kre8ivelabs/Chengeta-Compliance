import { Router } from 'express';
import { z } from 'zod';
import type { Db } from '../db.ts';
import type { Env } from '../env.ts';
import { conflict, forbidden, notFound } from '../errors.ts';
import { parse, uuid } from '../validation.ts';
import { platformAudit, requirePlatform, requireReason } from '../platform.ts';
import { requireRecentAuth } from '../middleware/auth.ts';
import { securityEvent, type SecuritySeverity } from '../auth/events.ts';
import { queueSecurityNotice } from '../email.ts';
import { serial } from '../payments/engine.ts';
import { ELEVATABLE_PERMISSIONS, ELEVATION_MAX_MINUTES, ELEVATION_MIN_MINUTES, PLATFORM_ROLE_LABEL, isPlatformStaffRole, platformAccessHas } from '../../../src/domain/platformPermissions.ts';
import type { ElevationStatus, ElevationView, SecurityEventView, StaffSecurityRow, TechnicalStatus } from '../../../src/types/security.ts';

const SEVERITIES = ['info', 'warning', 'high', 'critical'] as const;

/**
 * Security monitoring and controls for the CHENGETA control centre:
 * sign-in and MFA events, staff MFA status, staff MFA reset and session
 * revocation, the Platform Developer elevation workflow and technical status.
 * Every route checks its platform permission on the server.
 */
export function platformSecurityRoutes(db: Db, env: Env): Router {
  const r = Router();
  const startedAt = Date.now();

  r.get('/security/events', async (req, res) => {
    requirePlatform(req, 'platform:security:read');
    const q = parse(z.object({ type: z.string().max(60).optional(), severity: z.enum(SEVERITIES).optional(), email: z.string().max(254).optional() }), req.query);
    const rows = await db.securityEvent.findMany({
      where: { ...(q.type ? { type: q.type } : {}), ...(q.severity ? { severity: q.severity } : {}), ...(q.email ? { email: { contains: q.email.toLowerCase() } } : {}) },
      orderBy: { at: 'desc' },
      take: 300,
    });
    const data: SecurityEventView[] = rows.map((e) => ({ id: e.id, at: e.at.toISOString(), type: e.type, severity: e.severity as SecuritySeverity, summary: e.summary, email: e.email, ip: e.ip, userAgent: e.userAgent }));
    res.json({ data });
  });

  r.get('/security/staff', async (req, res) => {
    requirePlatform(req, 'platform:security:read');
    const now = new Date();
    const staff = await db.user.findMany({
      where: { platformAdmin: true },
      orderBy: { createdAt: 'asc' },
      include: {
        mfaFactors: { where: { disabledAt: null, confirmedAt: { not: null } } },
        recoveryCodes: { where: { usedAt: null }, select: { id: true } },
        sessions: { where: { revokedAt: null, stage: 'full', expiresAt: { gt: now } }, select: { id: true } },
      },
    });
    const data: StaffSecurityRow[] = staff.map((u) => ({
      id: u.id,
      name: `${u.firstName} ${u.lastName}`,
      email: u.email,
      role: u.platformRole ?? '',
      roleLabel: isPlatformStaffRole(u.platformRole) ? PLATFORM_ROLE_LABEL[u.platformRole] : 'No role',
      status: u.status,
      mfaEnrolled: u.mfaFactors.length > 0,
      mfaConfirmedAt: u.mfaFactors[0]?.confirmedAt?.toISOString() ?? null,
      recoveryCodesRemaining: u.mfaFactors.length ? u.recoveryCodes.length : 0,
      activeSessions: u.sessions.length,
      lastSignInAt: u.lastSignInAt?.toISOString() ?? null,
    }));
    res.json({ data });
  });

  /** Lost authenticator: removes the person's factors and recovery codes and ends their sessions. They enrol again at next sign-in. */
  r.post('/security/staff/:id/reset-mfa', async (req, res) => {
    const a = requirePlatform(req, 'platform:security:manage');
    requireRecentAuth(req, env);
    const id = parse(uuid, req.params.id);
    const why = requireReason(parse(z.object({ reason: z.string().optional() }), req.body).reason);
    if (id === a.userId) throw forbidden('You cannot reset your own two-step verification. Ask another super administrator, or use the owner recovery procedure.');
    await serial(db, async (tx) => {
      const u = await tx.user.findUnique({ where: { id } });
      if (!u?.platformAdmin) throw notFound('Staff account');
      const now = new Date();
      await tx.mfaFactor.updateMany({ where: { userId: id, disabledAt: null }, data: { disabledAt: now } });
      await tx.mfaRecoveryCode.deleteMany({ where: { userId: id } });
      const s = await tx.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: now } });
      await securityEvent(tx, req, { type: 'mfa_reset', severity: 'critical', summary: `${a.email} reset two-step verification for ${u.email} and ended ${s.count} session(s). Reason: ${why}`, userId: id, email: u.email, actorId: a.userId });
      await platformAudit(tx, a, 'staff_mfa_reset', null, `Reset two-step verification for ${u.email}: ${why}`);
      await queueSecurityNotice(tx, env, u.email, 'Two-step verification on your CHENGETA account was reset by an administrator');
    });
    res.status(204).end();
  });

  r.post('/security/staff/:id/revoke-sessions', async (req, res) => {
    const a = requirePlatform(req, 'platform:security:manage');
    const id = parse(uuid, req.params.id);
    const why = requireReason(parse(z.object({ reason: z.string().optional() }), req.body).reason);
    if (id === a.userId) throw forbidden('Use "Sign out other sessions" on your own profile instead.');
    const count = await serial(db, async (tx) => {
      const u = await tx.user.findUnique({ where: { id } });
      if (!u?.platformAdmin) throw notFound('Staff account');
      const s = await tx.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
      await securityEvent(tx, req, { type: 'sessions_revoked', severity: 'high', summary: `${a.email} ended ${s.count} session(s) of ${u.email}. Reason: ${why}`, userId: id, email: u.email, actorId: a.userId });
      await platformAudit(tx, a, 'staff_sessions_revoked', null, `Ended ${s.count} session(s) of ${u.email}: ${why}`);
      return s.count;
    });
    res.json({ data: { revoked: count } });
  });

  // ------------------------------------------------------------------ elevation (Platform Developer)

  const statusOf = (e: { status: string; expiresAt: Date | null }): ElevationStatus => (e.status === 'approved' && e.expiresAt && e.expiresAt <= new Date() ? 'expired' : (e.status as ElevationStatus));
  const view = (e: Awaited<ReturnType<typeof loadElevations>>[number]): ElevationView => ({
    id: e.id,
    userId: e.userId,
    requestedBy: `${e.user.firstName} ${e.user.lastName}`,
    requestedByEmail: e.user.email,
    permissions: e.permissions,
    minutes: e.minutes,
    reason: e.reason,
    status: statusOf(e),
    requestedAt: e.requestedAt.toISOString(),
    decidedBy: e.decidedBy,
    decidedAt: e.decidedAt?.toISOString() ?? null,
    decisionNote: e.decisionNote,
    startsAt: e.startsAt?.toISOString() ?? null,
    expiresAt: e.expiresAt?.toISOString() ?? null,
  });
  const loadElevations = (where: { userId?: string; id?: string }) => db.platformElevation.findMany({ where, include: { user: { select: { firstName: true, lastName: true, email: true } } }, orderBy: { requestedAt: 'desc' }, take: 200 });

  r.get('/elevations', async (req, res) => {
    const a = requirePlatform(req, 'platform:health:read');
    const all = platformAccessHas(a.platformRole, a.elevated, 'platform:security:read');
    if (!all && !platformAccessHas(a.platformRole, a.elevated, 'platform:elevation:request')) throw forbidden('Your platform role does not use elevated access.');
    res.json({ data: (await loadElevations(all ? {} : { userId: a.userId })).map(view) });
  });

  r.post('/elevations', async (req, res) => {
    const a = requirePlatform(req, 'platform:elevation:request');
    const body = parse(z.object({ permissions: z.array(z.enum(ELEVATABLE_PERMISSIONS)).min(1).max(ELEVATABLE_PERMISSIONS.length), minutes: z.number().int().min(ELEVATION_MIN_MINUTES).max(ELEVATION_MAX_MINUTES), reason: z.string().optional() }), req.body);
    const why = requireReason(body.reason);
    const row = await serial(db, async (tx) => {
      const open = await tx.platformElevation.count({ where: { userId: a.userId, OR: [{ status: 'pending' }, { status: 'approved', revokedAt: null, expiresAt: { gt: new Date() } }] } });
      if (open) throw conflict('You already have an open or active elevation. Wait for it to end, or ask for it to be revoked.');
      const e = await tx.platformElevation.create({ data: { userId: a.userId, permissions: [...new Set(body.permissions)], minutes: body.minutes, reason: why } });
      await securityEvent(tx, req, { type: 'elevation_requested', severity: 'warning', summary: `${a.email} asked for ${e.permissions.join(', ')} for ${e.minutes} minutes: ${why}`, userId: a.userId, email: a.email, actorId: a.userId });
      await platformAudit(tx, a, 'elevation_requested', null, `Asked for elevated access (${e.permissions.join(', ')}, ${e.minutes} min): ${why}`);
      return e;
    });
    res.status(201).json({ data: view((await loadElevations({ id: row.id }))[0]!) });
  });

  async function decide(id: string, fn: Parameters<typeof serial>[1]) {
    return serial(db, fn).then(async () => view((await loadElevations({ id }))[0]!));
  }

  r.post('/elevations/:id/approve', async (req, res) => {
    const a = requirePlatform(req, 'platform:security:manage');
    requireRecentAuth(req, env);
    const id = parse(uuid, req.params.id);
    const note = parse(z.object({ note: z.string().trim().max(500).optional() }), req.body).note ?? null;
    const data = await decide(id, async (tx) => {
      const e = await tx.platformElevation.findUnique({ where: { id }, include: { user: true } });
      if (!e) throw notFound('Elevation request');
      if (e.userId === a.userId) throw forbidden('You cannot approve your own elevation.');
      if (e.status !== 'pending') throw conflict('This request has already been decided.');
      if (e.user.status !== 'active' || e.user.platformRole !== 'developer') throw conflict('Elevation is only for active Platform Developers.');
      const now = new Date();
      await tx.platformElevation.update({ where: { id }, data: { status: 'approved', decidedById: a.userId, decidedBy: a.name, decidedAt: now, decisionNote: note, startsAt: now, expiresAt: new Date(now.getTime() + e.minutes * 60_000) } });
      await securityEvent(tx, req, { type: 'elevation_approved', severity: 'high', summary: `${a.email} approved ${e.permissions.join(', ')} for ${e.user.email} for ${e.minutes} minutes.`, userId: e.userId, email: e.user.email, actorId: a.userId });
      await platformAudit(tx, a, 'elevation_approved', null, `Approved elevated access for ${e.user.email} (${e.permissions.join(', ')}, ${e.minutes} min)${note ? `: ${note}` : ''}`);
      await queueSecurityNotice(tx, env, e.user.email, 'Your request for elevated access was approved');
    });
    res.json({ data });
  });

  r.post('/elevations/:id/reject', async (req, res) => {
    const a = requirePlatform(req, 'platform:security:manage');
    const id = parse(uuid, req.params.id);
    const why = requireReason(parse(z.object({ reason: z.string().optional() }), req.body).reason);
    const data = await decide(id, async (tx) => {
      const e = await tx.platformElevation.findUnique({ where: { id }, include: { user: true } });
      if (!e) throw notFound('Elevation request');
      if (e.userId === a.userId) throw forbidden('You cannot decide your own elevation.');
      if (e.status !== 'pending') throw conflict('This request has already been decided.');
      await tx.platformElevation.update({ where: { id }, data: { status: 'rejected', decidedById: a.userId, decidedBy: a.name, decidedAt: new Date(), decisionNote: why } });
      await securityEvent(tx, req, { type: 'elevation_rejected', severity: 'info', summary: `${a.email} rejected the elevation request of ${e.user.email}: ${why}`, userId: e.userId, email: e.user.email, actorId: a.userId });
      await platformAudit(tx, a, 'elevation_rejected', null, `Rejected elevated access for ${e.user.email}: ${why}`);
    });
    res.json({ data });
  });

  /** Ends an elevation early: by a super administrator, or by the developer who holds it. */
  r.post('/elevations/:id/revoke', async (req, res) => {
    const a = requirePlatform(req, 'platform:health:read');
    const id = parse(uuid, req.params.id);
    const why = requireReason(parse(z.object({ reason: z.string().optional() }), req.body).reason);
    const data = await decide(id, async (tx) => {
      const e = await tx.platformElevation.findUnique({ where: { id }, include: { user: true } });
      if (!e) throw notFound('Elevation request');
      const own = e.userId === a.userId;
      if (!own && !platformAccessHas(a.platformRole, a.elevated, 'platform:security:manage')) throw forbidden('Only a super administrator or the holder can end an elevation.');
      if (!['pending', 'approved'].includes(e.status) || e.revokedAt) throw conflict('This elevation is not open.');
      await tx.platformElevation.update({ where: { id }, data: { status: 'revoked', revokedAt: new Date(), ...(own ? {} : { decisionNote: why }) } });
      await securityEvent(tx, req, { type: 'elevation_revoked', severity: 'warning', summary: `${a.email} ended the elevation of ${e.user.email}: ${why}`, userId: e.userId, email: e.user.email, actorId: a.userId });
      await platformAudit(tx, a, 'elevation_revoked', null, `Ended elevated access for ${e.user.email}: ${why}`);
    });
    res.json({ data });
  });

  // ------------------------------------------------------------------ technical status (no secrets, no customer records)

  r.get('/technical', async (req, res) => {
    requirePlatform(req, 'platform:technical:read');
    let migrations: TechnicalStatus['migrations'] = [];
    try {
      const rows = await db.$queryRaw<{ migration_name: string; finished_at: Date | null }[]>`SELECT migration_name, finished_at FROM _prisma_migrations ORDER BY started_at`;
      migrations = rows.map((m) => ({ name: m.migration_name, appliedAt: m.finished_at?.toISOString() ?? null }));
    } catch {
      migrations = [];
    }
    const yesNo = (b: boolean) => (b ? 'Configured' : 'Not configured');
    const data: TechnicalStatus = {
      environment: env.NODE_ENV,
      nodeVersion: process.version,
      uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
      migrations,
      configuration: [
        { label: 'Two-step verification key (MFA_SECRET_KEY)', value: yesNo(!!env.MFA_SECRET_KEY) },
        { label: 'Provider credential key (PROVIDER_SECRET_KEY)', value: yesNo(!!env.PROVIDER_SECRET_KEY) },
        { label: 'Email delivery provider', value: 'Not integrated (messages are recorded as not sent)' },
        { label: 'Payment simulator', value: env.PAYMENT_SIMULATOR_ENABLED ? 'Enabled (moves no money)' : 'Disabled' },
        { label: 'Subscription cycle interval', value: env.SUBSCRIPTION_CYCLE_MINUTES ? `${env.SUBSCRIPTION_CYCLE_MINUTES} minutes` : 'Off' },
        { label: 'Staff session length / idle timeout', value: `${env.STAFF_SESSION_TTL_HOURS} h / ${env.STAFF_IDLE_MINUTES} min` },
        { label: 'Re-authentication window', value: `${env.REAUTH_WINDOW_MINUTES} min` },
        { label: 'WebAuthn / passkeys', value: 'Not implemented' },
      ],
    };
    res.json({ data });
  });

  return r;
}
