import type { Db } from './db.ts';
import type { Alert as AlertRow, Prisma } from '../generated/client.ts';
import { reconcileAlerts, type Alert, type NotificationChannel } from '../../src/domain/alerts.ts';
import { buildAlertCandidates, type CandidateFine, type CandidateInspection, type CandidateRecord, type CandidateUnmatched } from '../../src/domain/alertCandidates.ts';
import { evaluate } from '../../src/domain/compliance/evaluate.ts';
import { driverRequirementLevels, vehicleRequirementLevels } from '../../src/domain/compliance/policy.ts';
import { COMPLIANCE_CATEGORY_LABEL } from '../../src/domain/labels.ts';
import type { ComplianceCategory, RequirementLevel, VehicleType } from '../../src/types/compliance.ts';
import type { CorrectiveAction, NotificationDeliveryStatus } from '../../src/types/operations.ts';
import { loadSettings, withDocumentCounts } from './evaluation.ts';
import { hasModule } from './commercial.ts';
import type { ReminderStage } from '../../src/domain/compliance/status.ts';

/**
 * Server-side alert reconciliation. The candidates and the reconciliation are
 * the same pure functions the demonstration build runs (src/domain), so an
 * alert means the same thing in both. Runs on read and from the scheduled job,
 * serialised per organisation with a transaction-scoped advisory lock.
 */

const labelOf = (c: ComplianceCategory) => COMPLIANCE_CATEGORY_LABEL[c];

export function alertFromRow(a: AlertRow): Alert {
  const stage: ReminderStage | null = a.stage === null ? null : a.stage === 'after_expiry' ? 'after_expiry' : Number(a.stage);
  return {
    id: a.id,
    organisationId: a.organisationId,
    key: a.key,
    kind: a.kind as Alert['kind'],
    title: a.title,
    detail: a.detail,
    category: a.category as ComplianceCategory | null,
    vehicleId: a.vehicleId,
    driverId: a.driverId,
    sourceId: a.sourceId,
    stage,
    priority: a.priority as Alert['priority'],
    status: a.status as Alert['status'],
    assigneeId: a.assigneeId,
    dueDate: a.dueDate,
    escalationLevel: a.escalationLevel,
    createdAt: a.createdAt.toISOString(),
    updatedAt: a.updatedAt.toISOString(),
    resolvedAt: a.resolvedAt?.toISOString(),
    history: a.history as unknown as Alert['history'],
    comments: a.comments as unknown as Alert['comments'],
  };
}

export function alertData(a: Alert) {
  return {
    title: a.title,
    detail: a.detail,
    category: a.category,
    vehicleId: a.vehicleId,
    driverId: a.driverId,
    sourceId: a.sourceId,
    stage: a.stage === null ? null : String(a.stage),
    priority: a.priority,
    status: a.status,
    assigneeId: a.assigneeId,
    dueDate: a.dueDate,
    escalationLevel: a.escalationLevel,
    resolvedAt: a.resolvedAt ? new Date(a.resolvedAt) : null,
    history: a.history as unknown as Prisma.InputJsonValue,
    comments: a.comments as unknown as Prisma.InputJsonValue,
    updatedAt: new Date(a.updatedAt),
  };
}

/** Whether a delivery provider is configured for a channel. In-app needs none. */
export type ChannelProviders = Record<NotificationChannel, boolean>;

export async function syncAlerts(db: Db, orgId: string, providers: ChannelProviders, now = new Date()): Promise<void> {
  const settings = await loadSettings(db, orgId);
  const [vehicles, drivers, recordRows, inspections, accounts, unmatched, members] = await Promise.all([
    db.vehicle.findMany({ where: { organisationId: orgId } }),
    db.driver.findMany({ where: { organisationId: orgId, status: { not: 'inactive' } } }),
    db.complianceRecord.findMany({ where: { organisationId: orgId, current: true } }),
    db.inspection.findMany({ where: { organisationId: orgId, status: 'completed' }, orderBy: { completedDate: 'desc' } }),
    db.tollAccount.findMany({ where: { organisationId: orgId } }),
    db.tollTransaction.groupBy({ by: ['accountId'], where: { organisationId: orgId, reconciliation: 'unmatched' }, _count: { _all: true }, _min: { date: true } }),
    db.membership.findMany({ where: { organisationId: orgId, status: 'active' }, include: { user: true }, orderBy: { createdAt: 'asc' } }),
  ]);
  // Fines raise alerts only when the plan includes Traffic Fines.
  const fineRows = (await hasModule(db, orgId, 'traffic_fines'))
    ? await db.fineNotice.findMany({ where: { organisationId: orgId, paymentStatus: { notIn: ['paid', 'cancelled'] }, disputeStatus: { notIn: ['open', 'under_review', 'upheld'] } } })
    : [];
  const records = (await withDocumentCounts(db, orgId, recordRows)).map((r) => ({
    id: r.id,
    category: r.category as ComplianceCategory,
    expiryDate: r.expiryDate,
    verification: r.verification,
    documentCount: r.documentCount,
    reference: r.reference,
    rejectionReason: r.rejectionReason ?? undefined,
    details: r.details as CandidateRecord['details'],
    vehicleId: r.vehicleId,
    driverId: r.driverId,
  }));
  const vlabel = new Map(vehicles.map((v) => [v.id, v.fleetNumber]));
  const subjects = [
    ...vehicles.map((v) => ({
      vehicleId: v.id,
      driverId: null,
      label: v.fleetNumber,
      items: evaluate(
        records.filter((r) => r.vehicleId === v.id),
        vehicleRequirementLevels(settings.policy, v.type as VehicleType, (v.requirementOverrides ?? undefined) as Partial<Record<ComplianceCategory, RequirementLevel>> | undefined),
        settings.policy,
        now,
        labelOf,
      ).items,
    })),
    ...drivers.map((d) => ({
      vehicleId: null,
      driverId: d.id,
      label: `${d.firstName} ${d.lastName}`,
      items: evaluate(records.filter((r) => r.driverId === d.id), driverRequirementLevels(settings.policy, d.licenceClasses), settings.policy, now, labelOf).items,
    })),
  ];
  const latestByVehicle = new Map<string, (typeof inspections)[number]>();
  for (const i of inspections) if (!latestByVehicle.has(i.vehicleId)) latestByVehicle.set(i.vehicleId, i);
  const failedInspections: CandidateInspection[] = [...latestByVehicle.values()]
    .filter((i) => i.result === 'fail')
    .map((i) => {
      const open = (i.defects as unknown as CorrectiveAction[]).filter((d) => d.status === 'open');
      return {
        id: i.id,
        vehicleId: i.vehicleId,
        vehicleLabel: vlabel.get(i.vehicleId) ?? 'vehicle',
        completedDate: i.completedDate!,
        // A failed inspection stays on the queue until a re-inspection passes.
        openActions: Math.max(open.length, 1),
        earliestActionDue: open.map((d) => d.dueDate).sort()[0] ?? null,
      };
    });
  const um = new Map(unmatched.map((u) => [u.accountId, u]));
  const unmatchedCandidates: CandidateUnmatched[] = accounts.map((a) => ({ accountId: a.id, accountLabel: a.label, count: um.get(a.id)?._count._all ?? 0, oldestDate: um.get(a.id)?._min.date ?? now.toISOString().slice(0, 10) }));
  const fines: CandidateFine[] = fineRows.map((f) => ({ id: f.id, noticeReference: f.noticeReference, vehicleId: f.vehicleId, driverId: f.driverId, vehicleLabel: (f.vehicleId && vlabel.get(f.vehicleId)) || f.registration, noticeDate: f.noticeDate, verified: f.verification === 'verified' }));
  const candidates = buildAlertCandidates({ subjects, failedInspections, unmatched: unmatchedCandidates, fines }, settings.policy, now, labelOf);

  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'alerts:' + orgId}))`;
    const existingRows = await tx.alert.findMany({ where: { organisationId: orgId } });
    const existing = existingRows.map(alertFromRow);
    const before = new Map(existing.map((a) => [a.key, JSON.stringify(a)]));
    const assigneeFor = (role: string | null) => (role ? (members.find((m) => m.role === role)?.userId ?? null) : null);
    const { alerts, notifications } = reconcileAlerts(existing, candidates, settings.automationRules, { organisationId: orgId, now, newId: () => crypto.randomUUID(), assigneeFor });
    for (const a of alerts) {
      const old = before.get(a.key);
      if (!old) await tx.alert.create({ data: { id: a.id, organisationId: orgId, key: a.key, kind: a.kind, createdAt: new Date(a.createdAt), ...alertData(a) } });
      else if (old !== JSON.stringify(a)) await tx.alert.update({ where: { id: a.id }, data: alertData(a) });
    }
    const byKey = new Map(alerts.map((a) => [a.key, a]));
    const attempts: Prisma.NotificationAttemptCreateManyInput[] = [];
    for (const n of notifications) {
      const alert = byKey.get(n.alertKey);
      if (!alert) continue;
      const m = members.find((x) => x.userId === alert.assigneeId);
      for (const channel of n.channels) {
        const enabled = settings.notifications.channels[channel];
        const status: NotificationDeliveryStatus = !enabled ? 'disabled' : channel === 'in_app' ? 'delivered' : providers[channel] ? 'queued' : 'not_sent_provider_not_configured';
        const recipient = channel === 'in_app' ? (m ? `${m.user.firstName} ${m.user.lastName}` : 'Organisation alert inbox') : channel === 'email' ? (m?.user.email ?? settings.business.email ?? '—') : m ? `${m.user.firstName} ${m.user.lastName} (mobile not on file)` : 'No recipient on file';
        const name = channel === 'email' ? 'email' : channel === 'sms' ? 'SMS' : 'WhatsApp';
        attempts.push({
          organisationId: orgId,
          alertId: alert.id,
          alertTitle: alert.title,
          channel,
          recipient,
          recipientId: channel === 'in_app' ? (m?.userId ?? null) : null,
          status,
          reason:
            status === 'disabled'
              ? 'Channel is turned off in organisation settings.'
              : status === 'delivered'
                ? `${n.reason}: shown in the CHENGETA alert inbox.`
                : status === 'queued'
                  ? `${n.reason}: queued for the configured ${name} provider.`
                  : `${n.reason}: not sent because no ${name} provider is configured.`,
          at: now,
        });
      }
    }
    if (attempts.length) await tx.notificationAttempt.createMany({ data: attempts });
    await tx.alertSync.upsert({ where: { organisationId: orgId }, create: { organisationId: orgId, reconciledAt: now }, update: { reconciledAt: now } });
  });
}
