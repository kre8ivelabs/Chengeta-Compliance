import { withCustomRoles } from './access.mock';
/**
 * Demonstration implementations of the Phase 4 services. They enforce the same
 * permissions and validation the API will, keep history instead of
 * overwriting, and write audit events. Nothing here contacts ZINARA, ICEcash,
 * VID, insurers or messaging providers.
 */
import type { ComplianceCategory } from '@/types/compliance';
import type { ComplianceRecordView } from '@/types/records';
import type {
  AlertFilters,
  AlertSummary,
  AlertView,
  Broker,
  ClaimInput,
  ClaimStatus,
  ClaimView,
  ImportResult,
  ImportRowResult,
  Inspection,
  InspectionBookingInput,
  InspectionOutcomeInput,
  InspectionView,
  Insurer,
  NotificationLogEntry,
  ReconciliationStatus,
  TollAccount,
  TollTransaction,
  TollTransactionInput,
  TollTransactionView,
} from '@/types/operations';
import type { Alert, AlertPriority, AlertStatus, AutomationRule, NotificationChannel } from '@/domain/alerts';
import { reconcileAlerts, withDefaultRules } from '@/domain/alerts';
import { buildAlertCandidates, type CandidateInspection, type CandidateUnmatched } from '@/domain/alertCandidates';
import { buildMatchIndex, matchVehicle, normaliseRegistration, validateTollRow } from '@/domain/tolls';
import { csvToObjects } from '@/domain/csv';
import { CLAIM_FLOW } from '@/domain/claims';
import { daysUntil, reminderStageLabel } from '@/domain/compliance/status';
import type { OrganisationSettings, PermitCategory } from '@/types/settings';
import type { OrganisationMember } from '@/types/users';
import { ApiError } from '@/services/api/errors';
import { COMPLIANCE_CATEGORY_LABEL } from '@/constants/labels';
import { ROUTES } from '@/constants/routes';
import { toIsoDate } from '@/utils/dates';
import { mockDelay } from './delay';
import {
  currentActor,
  evaluateDriver,
  evaluateVehicle,
  getDataset,
  newId,
  recordAudit,
  requirePermission,
  viewRecord,
} from './db';
import type { MockDataset } from './data/generate';
import { mockComplianceService } from './fleet.mock';
import { channelProviderStatus } from './integrations.mock';
import { fineAlertCandidates } from './fines.mock';
import { assertModule } from './platformStore';

const planAllows = (orgId: string, m: Parameters<typeof assertModule>[1]) => {
  try {
    assertModule(orgId, m);
    return true;
  } catch {
    return false;
  }
};

const notFound = (what: string) => new ApiError(404, { code: 'not_found', message: `${what} was not found.` });
const invalid = (message: string, details?: Record<string, string[]>) => new ApiError(422, { code: 'validation_error', message, details });
const conflict = (message: string) => new ApiError(409, { code: 'conflict', message });
const nowIso = () => new Date().toISOString();
const today = () => new Date();

export function vehicleLabel(ds: MockDataset, id: string | null): string | null {
  const v = id ? ds.vehicles.find((x) => x.id === id) : undefined;
  return v ? `${v.fleetNumber} · ${v.registration}` : null;
}
function driverLabel(ds: MockDataset, id: string | null): string | null {
  const d = id ? ds.drivers.find((x) => x.id === id) : undefined;
  return d ? `${d.firstName} ${d.lastName}` : null;
}
const catLabel = (c: ComplianceCategory) => COMPLIANCE_CATEGORY_LABEL[c];

// =====================================================================
// Records across the organisation (ZINARA, permits, insurance policies)
// =====================================================================

export interface RecordRow extends ComplianceRecordView {
  subjectLabel: string;
  vehicleType: string | null;
  department: string | null;
}

export const mockRecordQueryService = {
  async list(orgId: string, q: { categories: ComplianceCategory[]; includeHistory?: boolean }): Promise<RecordRow[]> {
    const ds = getDataset(orgId);
    const rows = ds.records
      .filter((r) => q.categories.includes(r.category) && (q.includeHistory || r.current))
      .map((r) => {
        const v = r.vehicleId ? ds.vehicles.find((x) => x.id === r.vehicleId) : undefined;
        const d = r.driverId ? ds.drivers.find((x) => x.id === r.driverId) : undefined;
        return {
          ...viewRecord(ds, r),
          subjectLabel: vehicleLabel(ds, r.vehicleId) ?? driverLabel(ds, r.driverId) ?? 'Unknown',
          vehicleType: v?.type ?? null,
          department: v?.department ?? d?.department ?? null,
        };
      });
    return mockDelay(rows, 250);
  },
};

// =====================================================================
// Members and settings
// =====================================================================

export const mockMemberService = {
  async list(orgId: string): Promise<OrganisationMember[]> {
    return mockDelay(withCustomRoles(orgId, getDataset(orgId).members), 150);
  },
};

export const mockSettingsService = {
  async get(orgId: string): Promise<OrganisationSettings> {
    const settings = structuredClone(getDataset(orgId).settings);
    return mockDelay({ ...settings, automationRules: withDefaultRules(settings.automationRules) }, 150);
  },
  async update(orgId: string, patch: Partial<Omit<OrganisationSettings, 'updatedAt' | 'updatedBy'>>, summary: string): Promise<OrganisationSettings> {
    requirePermission('organisation.settings.manage');
    const ds = getDataset(orgId);
    ds.settings = { ...ds.settings, ...structuredClone(patch), updatedAt: nowIso(), updatedBy: currentActor().name };
    recordAudit(orgId, { entity: 'settings', entityId: orgId, vehicleId: null, driverId: null, action: 'settings_changed', summary: `${summary}.` });
    return mockDelay(structuredClone(ds.settings), 250);
  },
  async savePermitCategory(orgId: string, category: Omit<PermitCategory, 'id'> & { id?: string }): Promise<PermitCategory[]> {
    requirePermission('organisation.settings.manage');
    const ds = getDataset(orgId);
    const name = category.name.trim();
    if (name.length < 3) throw invalid('Enter a permit category name.', { name: ['Enter at least 3 characters.'] });
    if (ds.settings.permitCategories.some((c) => c.id !== category.id && c.name.toLowerCase() === name.toLowerCase())) throw conflict('A permit category with this name already exists.');
    if (category.id) {
      const existing = ds.settings.permitCategories.find((c) => c.id === category.id);
      if (!existing) throw notFound('Permit category');
      Object.assign(existing, { name, defaultIssuer: category.defaultIssuer.trim(), active: category.active });
    } else {
      ds.settings.permitCategories.push({ id: newId('pcat'), name, defaultIssuer: category.defaultIssuer.trim(), active: category.active });
    }
    ds.settings.updatedAt = nowIso();
    ds.settings.updatedBy = currentActor().name;
    recordAudit(orgId, { entity: 'settings', entityId: orgId, vehicleId: null, driverId: null, action: 'settings_changed', summary: `${category.id ? 'updated' : 'added'} the permit category “${name}”.` });
    return mockDelay(structuredClone(ds.settings.permitCategories), 200);
  },
};

// =====================================================================
// Alerts, renewals and notifications
// =====================================================================

function failedInspectionCandidates(ds: MockDataset): CandidateInspection[] {
  const out: CandidateInspection[] = [];
  for (const v of ds.vehicles) {
    const done = ds.inspections
      .filter((i) => i.vehicleId === v.id && i.status === 'completed' && i.completedDate)
      .sort((a, b) => (b.completedDate ?? '').localeCompare(a.completedDate ?? ''));
    const latest = done[0];
    if (!latest || latest.result !== 'fail') continue;
    const open = latest.defects.filter((d) => d.status === 'open');
    out.push({
      id: latest.id,
      vehicleId: v.id,
      vehicleLabel: vehicleLabel(ds, v.id) ?? v.fleetNumber,
      completedDate: latest.completedDate!,
      // A failed inspection stays on the queue until a re-inspection passes, even when actions are done.
      openActions: Math.max(open.length, 1),
      earliestActionDue: open.map((d) => d.dueDate).sort()[0] ?? null,
    });
  }
  return out;
}

function unmatchedCandidates(ds: MockDataset): CandidateUnmatched[] {
  return ds.tollAccounts.map((a) => {
    const rows = ds.transactions.filter((t) => t.accountId === a.id && t.reconciliation === 'unmatched');
    return { accountId: a.id, accountLabel: a.label, count: rows.length, oldestDate: rows.map((t) => t.date).sort()[0] ?? toIsoDate(today()) };
  });
}

function recipientFor(ds: MockDataset, alert: Alert, channel: NotificationChannel): string {
  const m = ds.members.find((x) => x.id === alert.assigneeId);
  if (channel === 'in_app') return m ? m.name : 'Organisation alert inbox';
  if (channel === 'email') return m?.email ?? ds.settings.business.email;
  return m ? `${m.name} (mobile not on file)` : 'No recipient on file';
}

/**
 * Recomputes candidates and reconciles stored alerts. Idempotent, so it runs
 * on every read; the backend runs the same code on a schedule.
 */
export function syncAlerts(orgId: string): MockDataset {
  const ds = getDataset(orgId);
  const now = today();
  const subjects = [
    ...ds.vehicles.map((v) => ({ vehicleId: v.id, driverId: null, label: v.fleetNumber, items: evaluateVehicle(ds, v, now).items })),
    ...ds.drivers.filter((d) => d.status !== 'inactive').map((d) => ({ vehicleId: null, driverId: d.id, label: `${d.firstName} ${d.lastName}`, items: evaluateDriver(ds, d, now).items })),
  ];
  // Fines raise alerts only when the plan includes Traffic Fines.
  const fines = planAllows(orgId, 'traffic_fines') ? fineAlertCandidates(orgId) : [];
  const candidates = buildAlertCandidates({ subjects, failedInspections: failedInspectionCandidates(ds), unmatched: unmatchedCandidates(ds), fines }, ds.settings.policy, now, catLabel);
  const assigneeFor = (role: AutomationRule['assigneeRole']) => (role ? (ds.members.find((m) => m.role === role && m.status === 'active')?.id ?? null) : null);
  const { alerts, notifications } = reconcileAlerts(ds.alerts, candidates, withDefaultRules(ds.settings.automationRules), { organisationId: orgId, now, newId: () => newId('alr'), assigneeFor });
  ds.alerts = alerts;
  const byKey = new Map(alerts.map((a) => [a.key, a]));
  for (const n of notifications) {
    const alert = byKey.get(n.alertKey);
    if (!alert) continue;
    for (const channel of n.channels) {
      const enabled = ds.settings.notifications.channels[channel];
      const provider = channelProviderStatus(orgId, channel);
      const status: NotificationLogEntry['status'] = !enabled ? 'disabled' : provider === 'connected' ? 'queued' : channel === 'in_app' ? 'delivered' : 'not_sent_provider_not_configured';
      ds.notificationLog.unshift({
        id: newId('ntf'),
        organisationId: orgId,
        alertId: alert.id,
        alertTitle: alert.title,
        channel,
        recipient: recipientFor(ds, alert, channel),
        status,
        reason:
          status === 'disabled'
            ? 'Channel is turned off in organisation settings.'
            : status === 'delivered'
              ? `${n.reason}: shown in the CHENGETA alert inbox.`
              : status === 'queued'
                ? `${n.reason}: queued for the connected provider.`
                : `${n.reason}: not sent because no ${channel === 'email' ? 'email' : channel === 'sms' ? 'SMS' : 'WhatsApp'} provider is connected.`,
        at: alert.updatedAt,
      });
    }
  }
  if (ds.notificationLog.length > 2000) ds.notificationLog.length = 2000;
  ds.alertsReconciledAt = now.toISOString();
  return ds;
}

function linkFor(a: Alert): string | null {
  if (a.kind === 'unmatched_transaction') return `${ROUTES.tolls}?tab=reconciliation`;
  if (a.kind === 'outstanding_fine') return `${ROUTES.trafficFines}?notice=${a.sourceId.replace(/^fine:/, '')}`;
  if (a.kind === 'failed_inspection') return `${ROUTES.inspections}?tab=actions`;
  if (a.vehicleId) return `${ROUTES.complianceProfiles}/${a.vehicleId}${a.sourceId.startsWith('rec-') ? `?record=${a.sourceId}` : ''}`;
  if (a.driverId) return `${ROUTES.drivers}/${a.driverId}?tab=licences`;
  return null;
}

function toAlertView(ds: MockDataset, a: Alert): AlertView {
  return {
    ...a,
    history: [...a.history],
    comments: [...a.comments],
    subjectLabel: vehicleLabel(ds, a.vehicleId) ?? driverLabel(ds, a.driverId),
    assigneeName: ds.members.find((m) => m.id === a.assigneeId)?.name ?? null,
    link: linkFor(a),
  };
}

function findAlert(ds: MockDataset, id: string): Alert {
  const a = ds.alerts.find((x) => x.id === id);
  if (!a) throw notFound('Alert');
  return a;
}

function touch(a: Alert, action: Alert['history'][number]['action'], note?: string) {
  const at = nowIso();
  a.updatedAt = at;
  a.history.push({ at, actor: currentActor().name, action, note });
}

const PRIORITY_RANK: Record<AlertPriority, number> = { critical: 0, high: 1, medium: 2, low: 3 };

export const mockAlertService = {
  async list(orgId: string, f: AlertFilters = {}): Promise<AlertView[]> {
    const ds = syncAlerts(orgId);
    const rows = ds.alerts
      .filter((a) => {
        if (f.status === 'active' && a.status === 'resolved') return false;
        if (f.status && f.status !== 'active' && a.status !== f.status) return false;
        if (f.kind && a.kind !== f.kind) return false;
        if (f.priority && a.priority !== f.priority) return false;
        if (f.category && a.category !== f.category) return false;
        if (f.assigneeId === 'unassigned' && a.assigneeId) return false;
        if (f.assigneeId && f.assigneeId !== 'unassigned' && a.assigneeId !== f.assigneeId) return false;
        return true;
      })
      .sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.dueDate.localeCompare(b.dueDate))
      .map((a) => toAlertView(ds, a));
    return mockDelay(rows, 250);
  },
  async summary(orgId: string): Promise<AlertSummary> {
    const ds = syncAlerts(orgId);
    const active = ds.alerts.filter((a) => a.status !== 'resolved');
    const stageOrder: { stage: string; label: string }[] = [
      ...[...ds.settings.policy.reminderDays].sort((a, b) => b - a).map((d) => ({ stage: String(d), label: reminderStageLabel(d) })),
      { stage: 'after_expiry', label: reminderStageLabel('after_expiry') },
    ];
    const renewal = active.filter((a) => a.kind === 'renewal_due');
    const byKind: AlertSummary['byKind'] = {};
    active.forEach((a) => (byKind[a.kind] = (byKind[a.kind] ?? 0) + 1));
    return mockDelay(
      {
        active: active.length,
        unassigned: active.filter((a) => !a.assigneeId).length,
        critical: active.filter((a) => a.priority === 'critical').length,
        escalated: active.filter((a) => a.escalationLevel > 0).length,
        byStage: stageOrder.map((s) => ({ ...s, count: renewal.filter((a) => String(a.stage) === s.stage).length })),
        byKind,
        lastReconciledAt: ds.alertsReconciledAt ?? nowIso(),
      },
      150,
    );
  },
  async get(orgId: string, id: string): Promise<AlertView> {
    const ds = syncAlerts(orgId);
    return mockDelay(toAlertView(ds, findAlert(ds, id)), 120);
  },
  async acknowledge(orgId: string, id: string): Promise<AlertView> {
    requirePermission('alerts.manage');
    const ds = getDataset(orgId);
    const a = findAlert(ds, id);
    if (a.status !== 'open') throw conflict('Only open alerts can be acknowledged.');
    a.status = 'acknowledged';
    touch(a, 'acknowledged');
    recordAudit(orgId, { entity: 'alert', entityId: a.id, vehicleId: a.vehicleId, driverId: a.driverId, action: 'acknowledged', summary: `acknowledged the alert “${a.title}”.` });
    return mockDelay(toAlertView(ds, a), 150);
  },
  async update(
    orgId: string,
    id: string,
    patch: { status?: Exclude<AlertStatus, 'open'> | 'open'; assigneeId?: string | null; priority?: AlertPriority; dueDate?: string; note?: string },
  ): Promise<AlertView> {
    requirePermission('alerts.manage');
    const ds = getDataset(orgId);
    const a = findAlert(ds, id);
    if (patch.assigneeId !== undefined && patch.assigneeId !== a.assigneeId) {
      const m = patch.assigneeId ? ds.members.find((x) => x.id === patch.assigneeId && x.status === 'active') : null;
      if (patch.assigneeId && !m) throw invalid('Choose an active member of this organisation.');
      a.assigneeId = patch.assigneeId;
      touch(a, 'assigned', m ? `Assigned to ${m.name}.` : 'Unassigned.');
      recordAudit(orgId, { entity: 'alert', entityId: a.id, vehicleId: a.vehicleId, driverId: a.driverId, action: 'assigned', summary: `${m ? `assigned “${a.title}” to ${m.name}` : `unassigned “${a.title}”`}.` });
    }
    if (patch.priority && patch.priority !== a.priority) {
      touch(a, 'priority_changed', `${a.priority} → ${patch.priority}`);
      a.priority = patch.priority;
    }
    if (patch.dueDate && patch.dueDate !== a.dueDate) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(patch.dueDate)) throw invalid('Enter a valid due date.');
      touch(a, 'due_changed', `${a.dueDate} → ${patch.dueDate}`);
      a.dueDate = patch.dueDate;
    }
    if (patch.status && patch.status !== a.status) {
      if (patch.status === 'resolved') {
        if (!patch.note || patch.note.trim().length < 3) throw invalid('Add a resolution note.', { note: ['Say what was done to resolve this alert.'] });
        a.status = 'resolved';
        a.resolvedAt = nowIso();
        touch(a, 'resolved', patch.note.trim());
        recordAudit(orgId, { entity: 'alert', entityId: a.id, vehicleId: a.vehicleId, driverId: a.driverId, action: 'resolved', summary: `resolved the alert “${a.title}”.` });
      } else {
        const from = a.status;
        a.status = patch.status;
        if (patch.status === 'open') a.resolvedAt = undefined;
        touch(a, from === 'resolved' ? 'reopened' : 'status_changed', patch.note);
        recordAudit(orgId, { entity: 'alert', entityId: a.id, vehicleId: a.vehicleId, driverId: a.driverId, action: 'status_changed', summary: `moved “${a.title}” to ${patch.status.replace('_', ' ')}.` });
      }
    }
    return mockDelay(toAlertView(ds, a), 150);
  },
  async comment(orgId: string, id: string, text: string): Promise<AlertView> {
    requirePermission('alerts.manage');
    const body = text.trim();
    if (body.length < 2 || body.length > 1000) throw invalid('Comments must be between 2 and 1,000 characters.');
    const ds = getDataset(orgId);
    const a = findAlert(ds, id);
    const at = nowIso();
    a.comments.push({ id: newId('cmt'), at, author: currentActor().name, text: body });
    touch(a, 'commented');
    recordAudit(orgId, { entity: 'alert', entityId: a.id, vehicleId: a.vehicleId, driverId: a.driverId, action: 'commented', summary: `commented on “${a.title}”.` });
    return mockDelay(toAlertView(ds, a), 150);
  },
  async notificationLog(orgId: string): Promise<NotificationLogEntry[]> {
    const ds = syncAlerts(orgId);
    return mockDelay(ds.notificationLog.slice(0, 500), 200);
  },
  async updateRules(orgId: string, rules: AutomationRule[]): Promise<AutomationRule[]> {
    requirePermission('organisation.settings.manage');
    const ds = getDataset(orgId);
    for (const r of rules) {
      if (r.escalateAfterDays != null && (!Number.isInteger(r.escalateAfterDays) || r.escalateAfterDays < 1 || r.escalateAfterDays > 90)) throw invalid('Escalation must be between 1 and 90 days.');
    }
    const before = ds.settings.automationRules;
    const changes = rules.flatMap((r) => {
      const old = before.find((b) => b.kind === r.kind);
      return old && JSON.stringify(old) !== JSON.stringify(r) ? [{ field: r.kind, from: JSON.stringify(old), to: JSON.stringify(r) }] : [];
    });
    ds.settings.automationRules = structuredClone(rules);
    ds.settings.updatedAt = nowIso();
    ds.settings.updatedBy = currentActor().name;
    if (changes.length) recordAudit(orgId, { entity: 'settings', entityId: orgId, vehicleId: null, driverId: null, action: 'settings_changed', summary: `changed ${changes.length} alert automation rule${changes.length === 1 ? '' : 's'}.`, changes });
    return mockDelay(structuredClone(ds.settings.automationRules), 200);
  },
};

// =====================================================================
// Insurance
// =====================================================================



function toClaimView(ds: MockDataset, c: ClaimView | (Omit<ClaimView, 'vehicleLabel' | 'insurer' | 'policyNumber'>)): ClaimView {
  const policy = ds.records.find((r) => r.id === c.policyRecordId);
  return {
    ...c,
    history: [...c.history],
    vehicleLabel: vehicleLabel(ds, c.vehicleId) ?? 'Unknown vehicle',
    insurer: policy?.details.insurer ?? policy?.issuer ?? '—',
    policyNumber: policy?.reference ?? '—',
  };
}

function directoryEntry<T extends Insurer | Broker>(list: T[], input: Omit<T, 'id' | 'organisationId'> & { id?: string }, orgId: string, prefix: string): T {
  const name = input.name.trim();
  if (name.length < 2) throw invalid('Enter a name.', { name: ['Enter a name.'] });
  if (input.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(input.email)) throw invalid('Enter a valid email address.', { email: ['Enter a valid email address.'] });
  if (list.some((x) => x.id !== input.id && x.name.toLowerCase() === name.toLowerCase())) throw conflict(`“${name}” is already in the directory.`);
  if (input.id) {
    const existing = list.find((x) => x.id === input.id);
    if (!existing) throw notFound('Directory entry');
    Object.assign(existing, input, { name });
    return existing;
  }
  const created = { ...input, name, id: newId(prefix), organisationId: orgId } as T;
  list.push(created);
  return created;
}

export const mockInsuranceService = {
  async insurers(orgId: string): Promise<Insurer[]> {
    return mockDelay(getDataset(orgId).insurers.map((x) => ({ ...x })), 150);
  },
  async brokers(orgId: string): Promise<Broker[]> {
    return mockDelay(getDataset(orgId).brokers.map((x) => ({ ...x })), 150);
  },
  async saveInsurer(orgId: string, input: Omit<Insurer, 'id' | 'organisationId'> & { id?: string }): Promise<Insurer> {
    requirePermission('insurance.manage');
    const ds = getDataset(orgId);
    const saved = directoryEntry(ds.insurers, input, orgId, 'ins');
    recordAudit(orgId, { entity: 'organisation', entityId: saved.id, vehicleId: null, driverId: null, action: input.id ? 'updated' : 'created', summary: `${input.id ? 'updated' : 'added'} the insurer “${saved.name}”.` });
    return mockDelay({ ...saved }, 200);
  },
  async saveBroker(orgId: string, input: Omit<Broker, 'id' | 'organisationId'> & { id?: string }): Promise<Broker> {
    requirePermission('insurance.manage');
    const ds = getDataset(orgId);
    const saved = directoryEntry(ds.brokers, input, orgId, 'brk');
    recordAudit(orgId, { entity: 'organisation', entityId: saved.id, vehicleId: null, driverId: null, action: input.id ? 'updated' : 'created', summary: `${input.id ? 'updated' : 'added'} the broker “${saved.name}”.` });
    return mockDelay({ ...saved }, 200);
  },
  async claims(orgId: string): Promise<ClaimView[]> {
    const ds = getDataset(orgId);
    return mockDelay(
      ds.claims.map((c) => toClaimView(ds, c)).sort((a, b) => b.incidentDate.localeCompare(a.incidentDate)),
      250,
    );
  },
  async createClaim(orgId: string, input: ClaimInput): Promise<ClaimView> {
    requirePermission('insurance.manage');
    const ds = getDataset(orgId);
    const policy = ds.records.find((r) => r.id === input.policyRecordId && r.category === 'insurance');
    if (!policy || policy.vehicleId !== input.vehicleId) throw invalid('Choose an insurance policy held for this vehicle.', { policyRecordId: ['Choose a policy for this vehicle.'] });
    if (input.incidentDate > toIsoDate(today())) throw invalid('The incident date cannot be in the future.', { incidentDate: ['Cannot be in the future.'] });
    if (input.incidentDate < policy.issueDate || input.incidentDate > policy.expiryDate) throw invalid('The incident date is outside the policy period.', { incidentDate: [`Policy runs ${policy.issueDate} to ${policy.expiryDate}.`] });
    if (!(input.amountClaimed.amount > 0)) throw invalid('Enter the amount claimed.', { amount: ['Must be greater than zero.'] });
    const at = nowIso();
    const actor = currentActor().name;
    const seq = ds.claims.length + 1001;
    const claim = {
      id: newId('clm'),
      organisationId: orgId,
      ...input,
      claimNumber: `CLM-${today().getFullYear()}-${seq}`,
      reportedDate: toIsoDate(today()),
      status: 'reported' as ClaimStatus,
      history: [{ at, actor, from: null, to: 'reported' as ClaimStatus }],
      documentIds: [],
      createdAt: at,
      updatedAt: at,
    };
    ds.claims.unshift(claim);
    recordAudit(orgId, { entity: 'claim', entityId: claim.id, vehicleId: claim.vehicleId, driverId: null, action: 'created', summary: `recorded insurance claim ${claim.claimNumber} for` });
    return mockDelay(toClaimView(ds, claim), 250);
  },
  async updateClaimStatus(
    orgId: string,
    id: string,
    input: { status: ClaimStatus; note?: string; insurerReference?: string; amountSettled?: { amount: number; currency: 'USD' | 'ZWG' } },
  ): Promise<ClaimView> {
    requirePermission('insurance.manage');
    const ds = getDataset(orgId);
    const c = ds.claims.find((x) => x.id === id);
    if (!c) throw notFound('Claim');
    if (!CLAIM_FLOW[c.status].includes(input.status)) throw conflict(`A claim that is ${c.status.replace('_', ' ')} cannot move to ${input.status.replace('_', ' ')}.`);
    if (input.status === 'settled' && !(input.amountSettled && input.amountSettled.amount >= 0)) throw invalid('Enter the settled amount.', { amountSettled: ['Required when settling.'] });
    if ((input.status === 'rejected' || input.status === 'withdrawn') && !input.note?.trim()) throw invalid('Add a note explaining the decision.', { note: ['Required.'] });
    const from = c.status;
    c.status = input.status;
    if (input.insurerReference) c.insurerReference = input.insurerReference.trim();
    if (input.amountSettled) c.amountSettled = input.amountSettled;
    c.updatedAt = nowIso();
    c.history.push({ at: c.updatedAt, actor: currentActor().name, from, to: input.status, note: input.note?.trim() || undefined });
    recordAudit(orgId, {
      entity: 'claim',
      entityId: c.id,
      vehicleId: c.vehicleId,
      driverId: null,
      action: 'status_changed',
      summary: `moved claim ${c.claimNumber} from ${from.replace('_', ' ')} to ${input.status.replace('_', ' ')} for`,
      changes: [{ field: 'Status', from, to: input.status }],
    });
    return mockDelay(toClaimView(ds, c), 200);
  },
};

// =====================================================================
// Tolls and ICEcash
// =====================================================================

function toTxView(ds: MockDataset, t: TollTransaction): TollTransactionView {
  return { ...t, vehicleLabel: vehicleLabel(ds, t.vehicleId), accountLabel: ds.tollAccounts.find((a) => a.id === t.accountId)?.label ?? '—' };
}

function matchIndex(ds: MockDataset) {
  return buildMatchIndex(
    ds.vehicles,
    ds.records.filter((r) => r.category === 'toll_card' && r.current),
  );
}

function insertTransaction(ds: MockDataset, orgId: string, input: TollTransactionInput, source: TollTransaction['source'], batchId?: string): TollTransaction {
  const vehicleId = matchVehicle(input, matchIndex(ds));
  const tx: TollTransaction = {
    id: newId('ttx'),
    organisationId: orgId,
    ...input,
    vehicleId,
    source,
    importBatchId: batchId,
    // Automatic matches are suggestions; a person confirms them during reconciliation.
    reconciliation: 'unmatched',
    createdAt: nowIso(),
  };
  ds.transactions.unshift(tx);
  return tx;
}

const isDuplicate = (ds: MockDataset, accountId: string, reference: string) =>
  ds.transactions.some((t) => t.accountId === accountId && normaliseRegistration(t.reference) === normaliseRegistration(reference));

export const mockTollService = {
  async accounts(orgId: string): Promise<TollAccount[]> {
    return mockDelay(getDataset(orgId).tollAccounts.map((a) => ({ ...a })), 150);
  },
  async createAccount(orgId: string, input: Pick<TollAccount, 'provider' | 'accountReference' | 'label'>): Promise<TollAccount> {
    requirePermission('tolls.manage');
    const ds = getDataset(orgId);
    if (!input.accountReference.trim() || !input.label.trim()) throw invalid('Enter the account reference and a label.');
    if (ds.tollAccounts.some((a) => a.provider === input.provider && a.accountReference.toUpperCase() === input.accountReference.trim().toUpperCase())) throw conflict('This account is already recorded.');
    const acc: TollAccount = { id: newId('tac'), organisationId: orgId, provider: input.provider, accountReference: input.accountReference.trim(), label: input.label.trim(), connection: 'not_connected', createdAt: nowIso() };
    ds.tollAccounts.push(acc);
    recordAudit(orgId, { entity: 'toll_account', entityId: acc.id, vehicleId: null, driverId: null, action: 'created', summary: `added the toll account “${acc.label}”.` });
    return mockDelay({ ...acc }, 200);
  },
  async transactions(orgId: string): Promise<TollTransactionView[]> {
    const ds = getDataset(orgId);
    return mockDelay(ds.transactions.map((t) => toTxView(ds, t)), 250);
  },
  async createTransaction(orgId: string, input: TollTransactionInput): Promise<TollTransactionView> {
    requirePermission('tolls.manage');
    const ds = getDataset(orgId);
    if (!ds.tollAccounts.some((a) => a.id === input.accountId)) throw invalid('Choose an account.');
    const v = validateTollRow(
      { reference: input.reference, date: input.date, location: input.location, registration: input.registration ?? '', card_number: input.cardNumber ?? '', category: input.category, amount: String(input.amount.amount), currency: input.amount.currency },
      input.accountId,
      today(),
    );
    if (!v.input) throw invalid(v.messages[0] ?? 'Check the transaction details.');
    if (isDuplicate(ds, input.accountId, input.reference)) throw conflict('A transaction with this reference is already recorded on this account.');
    const tx = insertTransaction(ds, orgId, v.input, 'manual');
    recordAudit(orgId, { entity: 'transaction', entityId: tx.id, vehicleId: tx.vehicleId, driverId: null, action: 'created', summary: `recorded toll transaction ${tx.reference}.` });
    return mockDelay(toTxView(ds, tx), 200);
  },
  /** Validates every row; imports only when dryRun is false. Duplicates (by reference) are never imported twice. */
  async importCsv(orgId: string, accountId: string, csv: string, dryRun: boolean): Promise<ImportResult> {
    requirePermission('tolls.manage');
    const ds = getDataset(orgId);
    if (!ds.tollAccounts.some((a) => a.id === accountId)) throw invalid('Choose an account.');
    if (csv.length > 2_000_000) throw invalid('The file is larger than 2 MB. Split it into smaller files.');
    const { headers, rows } = csvToObjects(csv);
    const missing = ['reference', 'date', 'location', 'amount', 'currency'].filter((h) => !headers.includes(h));
    if (missing.length) throw invalid(`The file is missing required columns: ${missing.join(', ')}.`);
    if (rows.length > 5000) throw invalid('Import at most 5,000 rows at a time.');
    const seenInFile = new Set<string>();
    const results: ImportRowResult[] = [];
    const accepted: TollTransactionInput[] = [];
    rows.forEach((row, i) => {
      const n = i + 2; // header is row 1
      const v = validateTollRow(row, accountId, today());
      if (!v.input) return results.push({ row: n, status: 'invalid', messages: v.messages, reference: row.reference });
      const key = normaliseRegistration(v.input.reference);
      if (seenInFile.has(key)) return results.push({ row: n, status: 'duplicate', messages: ['Repeated earlier in this file.'], reference: v.input.reference });
      seenInFile.add(key);
      if (isDuplicate(ds, accountId, v.input.reference)) return results.push({ row: n, status: 'duplicate', messages: ['Already recorded on this account.'], reference: v.input.reference });
      accepted.push(v.input);
      results.push({ row: n, status: 'imported', messages: dryRun ? ['Ready to import.'] : [], reference: v.input.reference });
    });
    let batchId: string | null = null;
    if (!dryRun && accepted.length) {
      batchId = newId('imp');
      accepted.forEach((input) => insertTransaction(ds, orgId, input, 'import', batchId!));
      recordAudit(orgId, { entity: 'transaction', entityId: batchId, vehicleId: null, driverId: null, action: 'imported', summary: `imported ${accepted.length} toll transaction${accepted.length === 1 ? '' : 's'} (${results.length - accepted.length} skipped).` });
    }
    return mockDelay(
      {
        batchId,
        dryRun,
        rows: results,
        imported: accepted.length,
        duplicates: results.filter((r) => r.status === 'duplicate').length,
        invalid: results.filter((r) => r.status === 'invalid').length,
      },
      400,
    );
  },
  async reconcile(orgId: string, ids: string[], input: { status: ReconciliationStatus; vehicleId?: string | null; note?: string }): Promise<number> {
    requirePermission('tolls.manage');
    const ds = getDataset(orgId);
    if (input.vehicleId && !ds.vehicles.some((v) => v.id === input.vehicleId)) throw invalid('Choose a vehicle from the register.');
    if ((input.status === 'disputed' || input.status === 'excluded') && !input.note?.trim()) throw invalid('Add a note explaining why.', { note: ['Required.'] });
    let n = 0;
    for (const id of ids) {
      const t = ds.transactions.find((x) => x.id === id);
      if (!t) throw notFound('Transaction');
      const vehicleId = input.vehicleId !== undefined ? input.vehicleId : t.vehicleId;
      if (input.status === 'matched' && !vehicleId) throw invalid(`Transaction ${t.reference} has no vehicle to match. Choose one first.`);
      const from = t.reconciliation;
      t.vehicleId = vehicleId;
      t.reconciliation = input.status;
      t.reconciliationNote = input.note?.trim() || undefined;
      t.reconciledBy = currentActor().name;
      t.reconciledAt = nowIso();
      recordAudit(orgId, {
        entity: 'transaction',
        entityId: t.id,
        vehicleId: t.vehicleId,
        driverId: null,
        action: 'status_changed',
        summary: `marked toll transaction ${t.reference} as ${input.status}.`,
        changes: [{ field: 'Reconciliation', from, to: input.status }],
      });
      n++;
    }
    return mockDelay(n, 200);
  },
};

// =====================================================================
// VID inspections
// =====================================================================

function toInspectionView(ds: MockDataset, i: Inspection): InspectionView {
  return {
    ...i,
    defects: i.defects.map((d) => ({ ...d })),
    history: [...i.history],
    vehicleLabel: vehicleLabel(ds, i.vehicleId) ?? 'Unknown vehicle',
    daysUntil: daysUntil(i.scheduledDate, today()),
    openActions: i.defects.filter((d) => d.status === 'open').length,
  };
}

function findInspection(ds: MockDataset, id: string): Inspection {
  const i = ds.inspections.find((x) => x.id === id);
  if (!i) throw notFound('Inspection');
  return i;
}

export const mockInspectionService = {
  async list(orgId: string): Promise<InspectionView[]> {
    const ds = getDataset(orgId);
    return mockDelay(
      ds.inspections.map((i) => toInspectionView(ds, i)).sort((a, b) => b.scheduledDate.localeCompare(a.scheduledDate)),
      250,
    );
  },
  async book(orgId: string, input: InspectionBookingInput): Promise<InspectionView> {
    requirePermission('inspections.manage');
    const ds = getDataset(orgId);
    if (!ds.vehicles.some((v) => v.id === input.vehicleId)) throw invalid('Choose a vehicle from the register.', { vehicleId: ['Choose a vehicle.'] });
    if (!input.station.trim()) throw invalid('Enter the testing station.', { station: ['Required.'] });
    if (!input.bookingReference.trim()) throw invalid('Enter the booking reference issued by VID.', { bookingReference: ['Required.'] });
    if (ds.inspections.some((i) => i.vehicleId === input.vehicleId && i.status === 'scheduled')) throw conflict('This vehicle already has a scheduled inspection. Complete or cancel it first.');
    if (input.reinspectionOfId) {
      const failed = findInspection(ds, input.reinspectionOfId);
      if (failed.result !== 'fail' || failed.vehicleId !== input.vehicleId) throw invalid('A re-inspection must follow a failed inspection of the same vehicle.');
    }
    const at = nowIso();
    const i: Inspection = {
      id: newId('isp'),
      organisationId: orgId,
      vehicleId: input.vehicleId,
      scheduledDate: input.scheduledDate,
      station: input.station.trim(),
      bookingReference: input.bookingReference.trim(),
      status: 'scheduled',
      reinspectionOfId: input.reinspectionOfId,
      notes: input.notes?.trim() || undefined,
      defects: [],
      history: [{ at, actor: currentActor().name, from: null, to: 'scheduled', note: input.reinspectionOfId ? 'Re-inspection booked.' : undefined }],
      createdAt: at,
      updatedAt: at,
    };
    ds.inspections.push(i);
    recordAudit(orgId, { entity: 'inspection', entityId: i.id, vehicleId: i.vehicleId, driverId: null, action: 'created', summary: `booked a ${input.reinspectionOfId ? 're-inspection' : 'VID inspection'} on ${input.scheduledDate} for` });
    return mockDelay(toInspectionView(ds, i), 250);
  },
  async recordOutcome(orgId: string, id: string, input: InspectionOutcomeInput): Promise<InspectionView> {
    requirePermission('inspections.manage');
    const ds = getDataset(orgId);
    const i = findInspection(ds, id);
    if (i.status !== 'scheduled') throw conflict('Only a scheduled inspection can have an outcome recorded.');
    if (input.completedDate > toIsoDate(today())) throw invalid('The inspection date cannot be in the future.', { completedDate: ['Cannot be in the future.'] });
    if (input.result !== 'fail') {
      if (!input.certificateReference?.trim()) throw invalid('Enter the certificate number shown on the VID certificate.', { certificateReference: ['Required for a pass.'] });
      if (!input.certificateExpiryDate || input.certificateExpiryDate <= input.completedDate) throw invalid('Enter the certificate expiry date.', { certificateExpiryDate: ['Must be after the inspection date.'] });
    } else if (input.defects.length === 0) {
      throw invalid('Record at least one defect for a failed inspection.', { defects: ['Add the defects listed by the examiner.'] });
    }
    const actor = currentActor().name;
    i.status = 'completed';
    i.result = input.result;
    i.completedDate = input.completedDate;
    i.examiner = input.examiner?.trim() || undefined;
    i.notes = input.notes?.trim() || i.notes;
    i.defects = input.defects.map((d) => ({ id: newId('cra'), description: d.description.trim(), assignee: d.assignee, dueDate: d.dueDate, status: 'open' }));
    i.updatedAt = nowIso();
    i.history.push({ at: i.updatedAt, actor, from: 'scheduled', to: input.result, note: input.result === 'fail' ? `${i.defects.length} defect(s) recorded.` : `Certificate ${input.certificateReference} recorded.` });
    if (input.result !== 'fail') {
      // The certificate becomes a roadworthiness record awaiting verification against the original.
      i.certificateReference = input.certificateReference!.trim();
      const current = ds.records.find((r) => r.vehicleId === i.vehicleId && r.category === 'roadworthiness' && r.current);
      const recordInput = {
        reference: i.certificateReference,
        issuer: 'Vehicle Inspection Department (VID)',
        issueDate: input.completedDate,
        expiryDate: input.certificateExpiryDate!,
        verified: false,
        details: { inspectionOutcome: input.result === 'pass' ? ('pass' as const) : ('conditional' as const), testingStation: i.station },
        documentIds: [],
      };
      const rec = current
        ? await mockComplianceService.updateRecord(orgId, current.id, { mode: 'renewal', ...recordInput })
        : await mockComplianceService.createRecord(orgId, { ...recordInput, category: 'roadworthiness', vehicleId: i.vehicleId, driverId: null });
      i.certificateRecordId = rec.id;
    }
    recordAudit(orgId, {
      entity: 'inspection',
      entityId: i.id,
      vehicleId: i.vehicleId,
      driverId: null,
      action: 'status_changed',
      summary: `recorded a VID inspection ${input.result === 'fail' ? 'failure' : input.result === 'conditional' ? 'conditional pass' : 'pass'} for`,
    });
    return mockDelay(toInspectionView(ds, i), 250);
  },
  async cancel(orgId: string, id: string, status: 'cancelled' | 'missed', reason: string): Promise<InspectionView> {
    requirePermission('inspections.manage');
    const ds = getDataset(orgId);
    const i = findInspection(ds, id);
    if (i.status !== 'scheduled') throw conflict('Only a scheduled inspection can be cancelled or marked missed.');
    if (reason.trim().length < 3) throw invalid('Give a reason.', { reason: ['Required.'] });
    i.status = status;
    i.updatedAt = nowIso();
    i.history.push({ at: i.updatedAt, actor: currentActor().name, from: 'scheduled', to: status, note: reason.trim() });
    recordAudit(orgId, { entity: 'inspection', entityId: i.id, vehicleId: i.vehicleId, driverId: null, action: 'status_changed', summary: `marked the VID inspection on ${i.scheduledDate} as ${status} for` });
    return mockDelay(toInspectionView(ds, i), 200);
  },
  async completeAction(orgId: string, inspectionId: string, actionId: string, note: string): Promise<InspectionView> {
    requirePermission('inspections.manage');
    const ds = getDataset(orgId);
    const i = findInspection(ds, inspectionId);
    const a = i.defects.find((d) => d.id === actionId);
    if (!a) throw notFound('Corrective action');
    if (a.status === 'completed') throw conflict('This corrective action is already complete.');
    a.status = 'completed';
    a.completedAt = nowIso();
    a.completedBy = currentActor().name;
    a.note = note.trim() || undefined;
    i.updatedAt = a.completedAt;
    recordAudit(orgId, { entity: 'inspection', entityId: i.id, vehicleId: i.vehicleId, driverId: null, action: 'updated', summary: `completed the corrective action “${a.description}” for` });
    return mockDelay(toInspectionView(ds, i), 200);
  },
};
