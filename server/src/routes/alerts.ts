import { Router, type Request } from 'express';
import { z } from 'zod';
import type { Db } from '../db.ts';
import { requirePermission, tenantOf } from '../context.ts';
import { writeAudit } from '../audit.ts';
import { conflict, invalid, notFound } from '../errors.ts';
import { assertModule } from '../commercial.ts';
import { alertData, alertFromRow, syncAlerts, type ChannelProviders } from '../alerts.ts';
import { loadSettings } from '../evaluation.ts';
import { isoDate, parse, uuid } from '../validation.ts';
import { ALERT_KINDS, type Alert, type AlertPriority, type AutomationRule } from '../../../src/domain/alerts.ts';
import { reminderStageLabel } from '../../../src/domain/compliance/status.ts';
import { ROUTES } from '../../../src/constants/routes.ts';
import type { AlertSummary, AlertView, NotificationLogEntry } from '../../../src/types/operations.ts';
import type { AppNotification } from '../../../src/types/notification.ts';
import type { Prisma } from '../../generated/client.ts';

const PRIORITY_RANK: Record<AlertPriority, number> = { critical: 0, high: 1, medium: 2, low: 3 };

function linkFor(a: Alert): string | null {
  if (a.kind === 'unmatched_transaction') return `${ROUTES.tolls}?tab=reconciliation`;
  if (a.kind === 'outstanding_fine') return `${ROUTES.trafficFines}?notice=${a.sourceId.replace(/^fine:/, '')}`;
  if (a.kind === 'failed_inspection') return `${ROUTES.inspections}?tab=actions`;
  if (a.vehicleId) return `${ROUTES.complianceProfiles}/${a.vehicleId}${a.kind === 'missing_requirement' ? '' : `?record=${a.sourceId}`}`;
  if (a.driverId) return `${ROUTES.drivers}/${a.driverId}?tab=licences`;
  return null;
}

const patchInput = z.object({
  status: z.enum(['open', 'acknowledged', 'in_progress', 'resolved']).optional(),
  assigneeId: uuid.nullable().optional(),
  priority: z.enum(['critical', 'high', 'medium', 'low']).optional(),
  dueDate: isoDate.optional(),
  note: z.string().trim().max(1000).optional(),
});

const rulesInput = z.object({
  rules: z
    .array(
      z.object({
        kind: z.enum(ALERT_KINDS as unknown as [string, ...string[]]),
        enabled: z.boolean(),
        priority: z.enum(['critical', 'high', 'medium', 'low']).nullable(),
        assigneeRole: z.enum(['organisation_admin', 'compliance_manager', 'fleet_manager', 'finance_officer', 'operations_manager', 'auditor']).nullable(),
        escalateAfterDays: z.number().int().min(1, 'Escalation must be between 1 and 90 days.').max(90, 'Escalation must be between 1 and 90 days.').nullable(),
        channels: z.array(z.enum(['in_app', 'email', 'sms', 'whatsapp'])).max(4),
      }),
    )
    .max(ALERT_KINDS.length),
});

/**
 * Alerts, renewals queue and notifications. Alerts are reconciled from current
 * data before each read; an email, SMS or WhatsApp attempt with no configured
 * provider is logged as "not sent", never as delivered.
 */
export function alertRoutes(db: Db, providers: () => ChannelProviders): Router {
  const r = Router();
  r.use(['/alerts', '/notifications'], async (req, _res, next) => {
    try {
      await assertModule(db, req.tenant!.orgId, 'renewals');
      next();
    } catch (e) {
      next(e);
    }
  });

  const views = async (orgId: string, alerts: Alert[]): Promise<AlertView[]> => {
    const [vehicles, drivers, members] = await Promise.all([
      db.vehicle.findMany({ where: { organisationId: orgId }, select: { id: true, fleetNumber: true, registration: true } }),
      db.driver.findMany({ where: { organisationId: orgId }, select: { id: true, firstName: true, lastName: true } }),
      db.membership.findMany({ where: { organisationId: orgId }, include: { user: { select: { firstName: true, lastName: true } } } }),
    ]);
    const vm = new Map(vehicles.map((v) => [v.id, `${v.fleetNumber} · ${v.registration}`]));
    const dm = new Map(drivers.map((d) => [d.id, `${d.firstName} ${d.lastName}`]));
    const mm = new Map(members.map((m) => [m.userId, `${m.user.firstName} ${m.user.lastName}`]));
    return alerts.map((a) => ({
      ...a,
      subjectLabel: (a.vehicleId ? vm.get(a.vehicleId) : undefined) ?? (a.driverId ? dm.get(a.driverId) : undefined) ?? null,
      assigneeName: a.assigneeId ? (mm.get(a.assigneeId) ?? null) : null,
      link: linkFor(a),
    }));
  };

  const findAlert = async (orgId: string, id: string) => {
    const row = await db.alert.findFirst({ where: { id, organisationId: orgId } });
    if (!row) throw notFound('Alert');
    return alertFromRow(row);
  };
  const touch = (req: Request, a: Alert, action: Alert['history'][number]['action'], note?: string) => {
    a.updatedAt = new Date().toISOString();
    a.history.push({ at: a.updatedAt, actor: tenantOf(req).auth.name, action, ...(note ? { note } : {}) });
  };

  r.get('/alerts', async (req, res) => {
    const { orgId } = tenantOf(req);
    await syncAlerts(db, orgId, providers());
    const f = req.query as Record<string, string | undefined>;
    const where: Prisma.AlertWhereInput = { organisationId: orgId };
    if (f.status === 'active') where.status = { not: 'resolved' };
    else if (f.status) where.status = f.status;
    if (f.kind) where.kind = f.kind;
    if (f.priority) where.priority = f.priority;
    if (f.category) where.category = f.category;
    if (f.assigneeId === 'unassigned') where.assigneeId = null;
    else if (f.assigneeId) where.assigneeId = f.assigneeId;
    const rows = (await db.alert.findMany({ where, take: 5000 })).map(alertFromRow);
    rows.sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.dueDate.localeCompare(b.dueDate));
    res.json({ data: await views(orgId, rows) });
  });

  r.get('/alerts/summary', async (req, res) => {
    const { orgId } = tenantOf(req);
    await syncAlerts(db, orgId, providers());
    const [rows, settings, sync] = await Promise.all([
      db.alert.findMany({ where: { organisationId: orgId, status: { not: 'resolved' } } }),
      loadSettings(db, orgId),
      db.alertSync.findUnique({ where: { organisationId: orgId } }),
    ]);
    const active = rows.map(alertFromRow);
    const renewal = active.filter((a) => a.kind === 'renewal_due');
    const byKind: AlertSummary['byKind'] = {};
    active.forEach((a) => (byKind[a.kind] = (byKind[a.kind] ?? 0) + 1));
    const stages = [...[...settings.policy.reminderDays].sort((a, b) => b - a).map((d) => ({ stage: String(d), label: reminderStageLabel(d) })), { stage: 'after_expiry', label: reminderStageLabel('after_expiry') }];
    const data: AlertSummary = {
      active: active.length,
      unassigned: active.filter((a) => !a.assigneeId).length,
      critical: active.filter((a) => a.priority === 'critical').length,
      escalated: active.filter((a) => a.escalationLevel > 0).length,
      byStage: stages.map((s) => ({ ...s, count: renewal.filter((a) => String(a.stage) === s.stage).length })),
      byKind,
      lastReconciledAt: (sync?.reconciledAt ?? new Date()).toISOString(),
    };
    res.json({ data });
  });

  r.get('/alerts/:id', async (req, res) => {
    const { orgId } = tenantOf(req);
    const [v] = await views(orgId, [await findAlert(orgId, req.params.id)]);
    res.json({ data: v });
  });

  const save = async (req: Request, a: Alert, audit?: { action: string; summary: string }) => {
    await db.$transaction(async (tx) => {
      await tx.alert.update({ where: { id: a.id }, data: alertData(a) });
      if (audit) await writeAudit(tx, req, { entity: 'alert', entityId: a.id, vehicleId: a.vehicleId, driverId: a.driverId, ...audit });
    });
    return (await views(a.organisationId, [a]))[0];
  };

  r.post('/alerts/:id/acknowledge', async (req, res) => {
    const t = requirePermission(req, 'alerts:manage');
    const a = await findAlert(t.orgId, req.params.id);
    if (a.status !== 'open') throw conflict('Only open alerts can be acknowledged.');
    a.status = 'acknowledged';
    touch(req, a, 'acknowledged');
    res.json({ data: await save(req, a, { action: 'acknowledged', summary: `acknowledged the alert “${a.title}”.` }) });
  });

  r.patch('/alerts/:id', async (req, res) => {
    const t = requirePermission(req, 'alerts:manage');
    const patch = parse(patchInput, req.body);
    const a = await findAlert(t.orgId, req.params.id);
    const audits: { action: string; summary: string }[] = [];
    if (patch.assigneeId !== undefined && patch.assigneeId !== a.assigneeId) {
      const m = patch.assigneeId ? await db.membership.findFirst({ where: { organisationId: t.orgId, userId: patch.assigneeId, status: 'active' }, include: { user: true } }) : null;
      if (patch.assigneeId && !m) throw invalid('Choose an active member of this organisation.');
      const name = m ? `${m.user.firstName} ${m.user.lastName}` : null;
      a.assigneeId = patch.assigneeId;
      touch(req, a, 'assigned', name ? `Assigned to ${name}.` : 'Unassigned.');
      audits.push({ action: 'assigned', summary: name ? `assigned “${a.title}” to ${name}.` : `unassigned “${a.title}”.` });
    }
    if (patch.priority && patch.priority !== a.priority) {
      touch(req, a, 'priority_changed', `${a.priority} → ${patch.priority}`);
      a.priority = patch.priority;
    }
    if (patch.dueDate && patch.dueDate !== a.dueDate) {
      touch(req, a, 'due_changed', `${a.dueDate} → ${patch.dueDate}`);
      a.dueDate = patch.dueDate;
    }
    if (patch.status && patch.status !== a.status) {
      if (patch.status === 'resolved') {
        if (!patch.note || patch.note.length < 3) throw invalid('Add a resolution note.', { note: ['Say what was done to resolve this alert.'] });
        a.status = 'resolved';
        a.resolvedAt = new Date().toISOString();
        touch(req, a, 'resolved', patch.note);
        audits.push({ action: 'resolved', summary: `resolved the alert “${a.title}”.` });
      } else {
        const from = a.status;
        a.status = patch.status;
        if (patch.status === 'open') a.resolvedAt = undefined;
        touch(req, a, from === 'resolved' ? 'reopened' : 'status_changed', patch.note);
        audits.push({ action: 'status_changed', summary: `moved “${a.title}” to ${patch.status.replace('_', ' ')}.` });
      }
    }
    await db.$transaction(async (tx) => {
      await tx.alert.update({ where: { id: a.id }, data: alertData(a) });
      for (const x of audits) await writeAudit(tx, req, { entity: 'alert', entityId: a.id, vehicleId: a.vehicleId, driverId: a.driverId, ...x });
    });
    res.json({ data: (await views(t.orgId, [a]))[0] });
  });

  r.post('/alerts/:id/comments', async (req, res) => {
    const t = requirePermission(req, 'alerts:manage');
    const { text } = parse(z.object({ text: z.string().trim().min(2, 'Comments must be between 2 and 1,000 characters.').max(1000, 'Comments must be between 2 and 1,000 characters.') }), req.body);
    const a = await findAlert(t.orgId, req.params.id);
    a.comments.push({ id: crypto.randomUUID(), at: new Date().toISOString(), author: t.auth.name, text });
    touch(req, a, 'commented');
    res.json({ data: await save(req, a, { action: 'commented', summary: `commented on “${a.title}”.` }) });
  });

  r.put('/alerts/rules', async (req, res) => {
    const t = requirePermission(req, 'settings:manage');
    const { rules } = parse(rulesInput, req.body);
    const settings = await loadSettings(db, t.orgId);
    const changes = rules.flatMap((rule) => {
      const old = settings.automationRules.find((b) => b.kind === rule.kind);
      return old && JSON.stringify(old) !== JSON.stringify(rule) ? [{ field: rule.kind, from: JSON.stringify(old), to: JSON.stringify(rule) }] : [];
    });
    const next = { ...settings, automationRules: rules as AutomationRule[], updatedAt: new Date().toISOString(), updatedBy: t.auth.name };
    await db.$transaction(async (tx) => {
      await tx.organisationSettings.upsert({ where: { organisationId: t.orgId }, create: { organisationId: t.orgId, data: next as unknown as Prisma.InputJsonValue, updatedBy: t.auth.name }, update: { data: next as unknown as Prisma.InputJsonValue, updatedBy: t.auth.name } });
      if (changes.length) await writeAudit(tx, req, { entity: 'settings', entityId: t.orgId, action: 'settings_changed', summary: `changed ${changes.length} alert automation rule${changes.length === 1 ? '' : 's'}.`, changes });
    });
    res.json({ data: next.automationRules });
  });

  r.get('/notifications/log', async (req, res) => {
    const { orgId } = tenantOf(req);
    await syncAlerts(db, orgId, providers());
    const rows = await db.notificationAttempt.findMany({ where: { organisationId: orgId }, orderBy: { at: 'desc' }, take: 500 });
    const data: NotificationLogEntry[] = rows.map((n) => ({
      id: n.id,
      organisationId: n.organisationId,
      alertId: n.alertId ?? n.subjectId ?? '',
      alertTitle: n.alertTitle,
      channel: n.channel as NotificationLogEntry['channel'],
      recipient: n.recipient,
      status: n.status as NotificationLogEntry['status'],
      reason: n.reason,
      at: n.at.toISOString(),
    }));
    res.json({ data });
  });

  // In-app notifications for the signed-in member: alerts delivered to them, or to the organisation inbox.
  const mine = (orgId: string, userId: string): Prisma.NotificationAttemptWhereInput => ({ organisationId: orgId, channel: 'in_app', status: 'delivered', OR: [{ recipientId: userId }, { recipientId: null }] });

  r.get('/notifications', async (req, res) => {
    const t = tenantOf(req);
    await syncAlerts(db, t.orgId, providers());
    const rows = await db.notificationAttempt.findMany({ where: mine(t.orgId, t.auth.userId), orderBy: { at: 'desc' }, take: 200 });
    const alerts = new Map((await db.alert.findMany({ where: { organisationId: t.orgId, id: { in: rows.flatMap((n) => (n.alertId ? [n.alertId] : [])) } } })).map((a) => [a.id, alertFromRow(a)]));
    const data: AppNotification[] = rows.map((n) => {
      const a = n.alertId ? alerts.get(n.alertId) : undefined;
      const category: AppNotification['category'] =
        a?.kind === 'renewal_due' ? 'renewal' : a?.kind === 'failed_inspection' ? 'inspection' : a?.category === 'insurance' ? 'insurance' : a?.category === 'permit' ? 'permit' : a?.kind?.includes('document') ? 'document' : 'compliance';
      return {
        id: n.id,
        category,
        title: n.alertTitle,
        message: a?.detail ?? n.reason,
        createdAt: n.at.toISOString(),
        read: n.readAt !== null,
        severity: a?.priority === 'critical' ? 'critical' : a?.priority === 'high' || a?.priority === 'medium' ? 'warning' : 'info',
        link: a ? (linkFor(a) ?? undefined) : undefined,
      };
    });
    res.json({ data });
  });

  r.post('/notifications/read', async (req, res) => {
    const t = tenantOf(req);
    const { ids } = parse(z.object({ ids: z.array(uuid).max(500) }), req.body);
    await db.notificationAttempt.updateMany({ where: { ...mine(t.orgId, t.auth.userId), id: { in: ids }, readAt: null }, data: { readAt: new Date() } });
    res.status(204).end();
  });

  r.post('/notifications/read-all', async (req, res) => {
    const t = tenantOf(req);
    await db.notificationAttempt.updateMany({ where: { ...mine(t.orgId, t.auth.userId), readAt: null }, data: { readAt: new Date() } });
    res.status(204).end();
  });

  return r;
}
