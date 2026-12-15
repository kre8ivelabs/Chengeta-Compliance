import type { OrganisationRole } from '../types/auth';
import type { ComplianceCategory } from '../types/compliance';
import type { ReminderStage } from './compliance/status';

export type AlertKind =
  | 'renewal_due'
  | 'missing_requirement'
  | 'missing_document'
  | 'pending_verification'
  | 'rejected_document'
  | 'failed_inspection'
  | 'outstanding_payment'
  | 'unmatched_transaction'
  | 'outstanding_fine';

export type AlertStatus = 'open' | 'acknowledged' | 'in_progress' | 'resolved';
export type AlertPriority = 'critical' | 'high' | 'medium' | 'low';
export type NotificationChannel = 'in_app' | 'email' | 'sms' | 'whatsapp';

export interface AlertHistoryEntry {
  at: string;
  actor: string;
  action: 'created' | 'stage_changed' | 'acknowledged' | 'assigned' | 'status_changed' | 'commented' | 'escalated' | 'resolved' | 'auto_resolved' | 'reopened' | 'priority_changed' | 'due_changed';
  note?: string;
}

export interface Alert {
  id: string;
  organisationId: string;
  /** De-duplication key: one alert per kind and source. */
  key: string;
  kind: AlertKind;
  title: string;
  detail: string;
  category: ComplianceCategory | null;
  vehicleId: string | null;
  driverId: string | null;
  /** Record, inspection, transaction or other source the alert is about. */
  sourceId: string;
  stage: ReminderStage | null;
  priority: AlertPriority;
  status: AlertStatus;
  assigneeId: string | null;
  dueDate: string;
  escalationLevel: number;
  createdAt: string;
  updatedAt: string;
  resolvedAt?: string;
  history: AlertHistoryEntry[];
  comments: { id: string; at: string; author: string; text: string }[];
}

/** What the engine thinks should exist right now. */
export interface AlertCandidate {
  kind: AlertKind;
  sourceId: string;
  title: string;
  detail: string;
  category: ComplianceCategory | null;
  vehicleId: string | null;
  driverId: string | null;
  stage: ReminderStage | null;
  /** Date the obligation falls due (expiry, inspection date, transaction date). */
  dueDate: string;
}

export interface AutomationRule {
  kind: AlertKind;
  enabled: boolean;
  /** Overrides the default priority when set. */
  priority: AlertPriority | null;
  /** Role whose first active member is assigned new alerts. Null leaves them unassigned. */
  assigneeRole: OrganisationRole | null;
  /** Escalate an alert still open this many days after creation. Null disables escalation. */
  escalateAfterDays: number | null;
  channels: NotificationChannel[];
}

export const ALERT_KINDS: readonly AlertKind[] = [
  'renewal_due',
  'missing_requirement',
  'missing_document',
  'pending_verification',
  'rejected_document',
  'failed_inspection',
  'outstanding_payment',
  'unmatched_transaction',
  'outstanding_fine',
];

export const DEFAULT_AUTOMATION_RULES: AutomationRule[] = [
  // One alert per record moves through every reminder stage, including after expiry, so expiry never creates a second alert.
  { kind: 'renewal_due', enabled: true, priority: null, assigneeRole: 'compliance_manager', escalateAfterDays: 7, channels: ['in_app', 'email', 'sms'] },
  { kind: 'missing_requirement', enabled: true, priority: null, assigneeRole: 'fleet_manager', escalateAfterDays: 3, channels: ['in_app', 'email'] },
  { kind: 'missing_document', enabled: true, priority: null, assigneeRole: 'fleet_manager', escalateAfterDays: null, channels: ['in_app'] },
  { kind: 'pending_verification', enabled: true, priority: null, assigneeRole: 'compliance_manager', escalateAfterDays: 5, channels: ['in_app'] },
  { kind: 'rejected_document', enabled: true, priority: null, assigneeRole: 'fleet_manager', escalateAfterDays: 3, channels: ['in_app', 'email'] },
  { kind: 'failed_inspection', enabled: true, priority: null, assigneeRole: 'operations_manager', escalateAfterDays: 3, channels: ['in_app', 'email'] },
  { kind: 'outstanding_payment', enabled: true, priority: null, assigneeRole: 'finance_officer', escalateAfterDays: 14, channels: ['in_app'] },
  { kind: 'unmatched_transaction', enabled: true, priority: null, assigneeRole: 'finance_officer', escalateAfterDays: null, channels: ['in_app'] },
  { kind: 'outstanding_fine', enabled: true, priority: null, assigneeRole: 'finance_officer', escalateAfterDays: 14, channels: ['in_app', 'email'] },
];

/**
 * Stored rule lists predate newer alert kinds. Adds the default rule for any
 * kind the organisation has not configured, keeping its own choices.
 */
export function withDefaultRules(rules: readonly AutomationRule[]): AutomationRule[] {
  const have = new Set(rules.map((r) => r.kind));
  return [...rules, ...DEFAULT_AUTOMATION_RULES.filter((d) => !have.has(d.kind)).map((d) => structuredClone(d))];
}

export function alertKey(kind: AlertKind, sourceId: string): string {
  return `${kind}:${sourceId}`;
}

export function defaultPriority(c: Pick<AlertCandidate, 'kind' | 'stage'>): AlertPriority {
  switch (c.kind) {
    case 'missing_requirement':
      return 'critical';
    case 'rejected_document':
    case 'failed_inspection':
      return 'high';
    case 'renewal_due':
      if (c.stage === 'after_expiry') return 'critical';
      if (typeof c.stage === 'number' && c.stage <= 7) return 'high';
      if (typeof c.stage === 'number' && c.stage <= 30) return 'medium';
      return 'low';
    case 'pending_verification':
    case 'outstanding_payment':
    case 'outstanding_fine':
      return 'medium';
    default:
      return 'low';
  }
}

export interface PendingNotification {
  alertKey: string;
  channels: NotificationChannel[];
  reason: string;
}

export interface ReconcileResult {
  alerts: Alert[];
  notifications: PendingNotification[];
}

const stageRank = (s: ReminderStage | null): number => (s === null ? 999 : s === 'after_expiry' ? -1 : s);

/**
 * Brings stored alerts in line with current candidates. Pure and idempotent:
 * running it twice with the same inputs changes nothing.
 * - A candidate with no alert for its key creates one.
 * - An open alert whose candidate reaches a later reminder stage is updated in place, not duplicated.
 * - A resolved alert stays resolved unless its candidate reaches a later stage (then it reopens).
 * - An unresolved alert with no candidate is resolved automatically (the condition cleared).
 * - Open alerts past the rule's escalation threshold escalate once per threshold period.
 */
export function reconcileAlerts(
  existing: Alert[],
  candidates: AlertCandidate[],
  rules: AutomationRule[],
  ctx: { organisationId: string; now: Date; newId: () => string; assigneeFor: (role: AlertRule['assigneeRole']) => string | null },
): ReconcileResult {
  const nowIso = ctx.now.toISOString();
  const ruleOf = new Map(rules.map((r) => [r.kind, r]));
  const byKey = new Map(existing.map((a) => [a.key, { ...a, history: [...a.history] }]));
  const notifications: PendingNotification[] = [];
  const seen = new Set<string>();

  for (const c of candidates) {
    const rule = ruleOf.get(c.kind);
    if (!rule?.enabled) continue;
    const key = alertKey(c.kind, c.sourceId);
    seen.add(key);
    const priority = rule.priority ?? defaultPriority(c);
    const current = byKey.get(key);
    if (!current) {
      byKey.set(key, {
        id: ctx.newId(),
        organisationId: ctx.organisationId,
        key,
        kind: c.kind,
        title: c.title,
        detail: c.detail,
        category: c.category,
        vehicleId: c.vehicleId,
        driverId: c.driverId,
        sourceId: c.sourceId,
        stage: c.stage,
        priority,
        status: 'open',
        assigneeId: ctx.assigneeFor(rule.assigneeRole),
        dueDate: c.dueDate,
        escalationLevel: 0,
        createdAt: nowIso,
        updatedAt: nowIso,
        history: [{ at: nowIso, actor: 'System', action: 'created' }],
        comments: [],
      });
      notifications.push({ alertKey: key, channels: rule.channels, reason: 'New alert' });
      continue;
    }
    const advanced = stageRank(c.stage) < stageRank(current.stage);
    current.title = c.title;
    current.detail = c.detail;
    current.dueDate = c.dueDate;
    if (advanced) {
      current.stage = c.stage;
      if (current.priority !== priority) current.priority = priority;
      current.updatedAt = nowIso;
      if (current.status === 'resolved') {
        current.status = 'open';
        current.resolvedAt = undefined;
        current.history.push({ at: nowIso, actor: 'System', action: 'reopened', note: 'Reached a later reminder stage while the condition is unresolved.' });
      } else {
        current.history.push({ at: nowIso, actor: 'System', action: 'stage_changed', note: 'Reached a later reminder stage.' });
      }
      notifications.push({ alertKey: key, channels: rule.channels, reason: 'Reminder stage reached' });
    }
  }

  for (const a of byKey.values()) {
    if (a.status !== 'resolved' && !seen.has(a.key)) {
      a.status = 'resolved';
      a.resolvedAt = nowIso;
      a.updatedAt = nowIso;
      a.history.push({ at: nowIso, actor: 'System', action: 'auto_resolved', note: 'The underlying condition no longer applies.' });
      continue;
    }
    const rule = ruleOf.get(a.kind);
    if (a.status !== 'resolved' && rule?.escalateAfterDays) {
      const ageDays = Math.floor((ctx.now.getTime() - new Date(a.createdAt).getTime()) / 86_400_000);
      const level = Math.floor(ageDays / rule.escalateAfterDays);
      if (level > a.escalationLevel && level <= 3) {
        a.escalationLevel = level;
        a.updatedAt = nowIso;
        a.history.push({ at: nowIso, actor: 'System', action: 'escalated', note: `Unresolved for ${ageDays} days (level ${level}).` });
        notifications.push({ alertKey: a.key, channels: rule.channels, reason: `Escalation level ${level}` });
      }
    }
  }
  return { alerts: [...byKey.values()], notifications };
}

type AlertRule = AutomationRule;
