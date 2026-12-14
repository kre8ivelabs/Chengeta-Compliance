import type {
  AccountStatus,
  Invoice,
  ModuleKey,
  PlanCode,
  PlanConfig,
  PlatformAuditEntry,
  Subscription,
  SubscriptionEvent,
  SubscriptionEventType,
  SupportAccessRequest,
  SupportGrant,
  SupportTicket,
  Usage,
} from '@/types/commercial';
import type { OrganisationRole } from '@/types/auth';
import type { Organisation } from '@/types/organisation';
import { ApiError } from '@/services/api/errors';
import { DEFAULT_PLANS, MODULE_LABEL, addPeriod, capacityMessage, isWritable, planIncludes } from '@/domain/entitlements';
import { MOCK_ORGANISATIONS } from './data/organisations';
import { seedTickets } from './data/support';
import { getDataset, newId } from './db';
import { readMockSession } from './auth.mock';

/**
 * DEMONSTRATION platform state: plans, subscriptions, invoices, support
 * tickets, support-access grants and organisations registered through
 * onboarding. In production this is the platform database behind the API.
 * Kept in this browser's storage so a registered organisation survives a
 * page reload. Nothing here is a real customer, price or payment.
 */
export interface RegisteredUser {
  email: string;
  organisationId: string;
  role: OrganisationRole;
  firstName: string;
  lastName: string;
  jobTitle: string;
}

export interface PlatformState {
  version: 1;
  plans: PlanConfig[];
  organisations: (Organisation & { createdAt: string })[];
  accountStatus: Record<string, AccountStatus>;
  subscriptions: Record<string, Subscription>;
  subscriptionEvents: SubscriptionEvent[];
  invoices: Invoice[];
  tickets: SupportTicket[];
  grants: SupportGrant[];
  accessRequests: SupportAccessRequest[];
  platformAudit: PlatformAuditEntry[];
  registeredUsers: RegisteredUser[];
  /** Bank details for manual payment of CHENGETA invoices. Set by CHENGETA staff; null until then. */
  manualPaymentInstructions: string | null;
  counters: { invoice: number; ticket: number; receipt: number };
}

const KEY = 'chengeta.demo.platform';
const DAY = 86_400_000;

function seed(now: Date): PlatformState {
  const at = now.toISOString();
  const plans = DEFAULT_PLANS.map((p) => ({ ...p, modules: [...p.modules], updatedAt: at, updatedBy: 'System' }));
  const zfhStart = new Date(now.getTime() - 95 * DAY).toISOString();
  const gdmStart = new Date(now.getTime() - 18 * DAY).toISOString();
  const subscriptions: Record<string, Subscription> = {
    'org-demo-haulage': { organisationId: 'org-demo-haulage', planCode: 'enterprise', status: 'active', billingPeriod: 'annual', trialEndsAt: null, currentPeriodStart: zfhStart, currentPeriodEnd: addPeriod(zfhStart, 'annual'), scheduledChange: null, cancelAtPeriodEnd: false },
    'org-demo-mining': { organisationId: 'org-demo-mining', planCode: 'professional', status: 'trialing', billingPeriod: 'monthly', trialEndsAt: new Date(new Date(gdmStart).getTime() + 30 * DAY).toISOString(), currentPeriodStart: gdmStart, currentPeriodEnd: new Date(new Date(gdmStart).getTime() + 30 * DAY).toISOString(), scheduledChange: null, cancelAtPeriodEnd: false },
  };
  const ev = (organisationId: string, when: string, type: SubscriptionEventType, summary: string): SubscriptionEvent => ({ id: newId('sev'), organisationId, at: when, actor: 'CHENGETA (Demo)', type, summary });
  return {
    version: 1,
    plans,
    organisations: MOCK_ORGANISATIONS.map((o, i) => ({ ...o, createdAt: new Date(now.getTime() - (400 - i * 300) * DAY).toISOString() })),
    accountStatus: { 'org-demo-haulage': 'active', 'org-demo-mining': 'active' },
    subscriptions,
    subscriptionEvents: [
      ev('org-demo-haulage', zfhStart, 'activated', 'Enterprise subscription activated (annual).'),
      ev('org-demo-mining', gdmStart, 'trial_started', 'Professional trial started (30 days).'),
    ],
    invoices: [],
    tickets: seedTickets(now),
    grants: [],
    accessRequests: [],
    platformAudit: [],
    registeredUsers: [],
    manualPaymentInstructions: null,
    counters: { invoice: 0, ticket: 3, receipt: 0 },
  };
}

let state: PlatformState | null = null;

export function platform(): PlatformState {
  if (!state) {
    try {
      const raw = window.localStorage.getItem(KEY);
      const parsed = raw ? (JSON.parse(raw) as PlatformState) : null;
      state = parsed?.version === 1 ? parsed : seed(new Date());
    } catch {
      state = seed(new Date());
    }
    applyLifecycle(new Date());
  }
  return state;
}

export function savePlatform(): void {
  if (state) window.localStorage.setItem(KEY, JSON.stringify(state));
}

if (typeof window !== 'undefined') window.addEventListener('pagehide', savePlatform);

/** Moves subscriptions and invoices along with time: scheduled downgrades, renewals and overdue invoices. */
export function applyLifecycle(now: Date): void {
  const s = state!;
  for (const sub of Object.values(s.subscriptions)) {
    if (sub.scheduledChange && new Date(sub.scheduledChange.effectiveAt) <= now) {
      const to = s.plans.find((p) => p.code === sub.scheduledChange!.planCode)!;
      sub.planCode = to.code;
      s.subscriptionEvents.unshift({ id: newId('sev'), organisationId: sub.organisationId, at: sub.scheduledChange.effectiveAt, actor: 'System', type: 'downgraded', summary: `Moved to ${to.name} as scheduled.` });
      sub.scheduledChange = null;
    }
    if (sub.status === 'active' && new Date(sub.currentPeriodEnd) <= now) {
      if (sub.cancelAtPeriodEnd) {
        sub.status = 'cancelled';
        s.subscriptionEvents.unshift({ id: newId('sev'), organisationId: sub.organisationId, at: sub.currentPeriodEnd, actor: 'System', type: 'cancellation_scheduled', summary: 'Subscription ended at the close of the period.' });
      } else {
        sub.currentPeriodStart = sub.currentPeriodEnd;
        sub.currentPeriodEnd = addPeriod(sub.currentPeriodStart, sub.billingPeriod);
        s.subscriptionEvents.unshift({ id: newId('sev'), organisationId: sub.organisationId, at: sub.currentPeriodStart, actor: 'System', type: 'renewed', summary: 'Subscription period renewed.' });
      }
    }
  }
  const today = now.toISOString().slice(0, 10);
  for (const inv of s.invoices) if (inv.status === 'issued' && inv.dueDate < today) inv.status = 'overdue';
  for (const sub of Object.values(s.subscriptions)) {
    if (sub.status === 'active' && s.invoices.some((i) => i.organisationId === sub.organisationId && i.status === 'overdue')) sub.status = 'past_due';
  }
}

// ---------- lookups ----------

export function organisationOf(orgId: string) {
  const o = platform().organisations.find((x) => x.id === orgId);
  if (!o) throw new ApiError(404, { code: 'not_found', message: 'Organisation was not found.' });
  return o;
}

export function subscriptionOf(orgId: string): Subscription {
  const sub = platform().subscriptions[orgId];
  if (!sub) throw new ApiError(404, { code: 'not_found', message: 'Subscription was not found.' });
  return sub;
}

export function planByCode(code: PlanCode): PlanConfig {
  return platform().plans.find((p) => p.code === code)!;
}

export function planOf(orgId: string): PlanConfig {
  return planByCode(subscriptionOf(orgId).planCode);
}

export function usageOf(orgId: string): Usage {
  const ds = getDataset(orgId);
  return { vehicles: ds.vehicles.length, users: ds.members.filter((m) => m.status !== 'deactivated').length };
}

export function actorName(): string {
  const s = readMockSession();
  return s ? `${s.user.firstName} ${s.user.lastName}` : 'Unknown user';
}

export function isPlatformSession(): boolean {
  return readMockSession()?.user.platformRole === 'platform_admin';
}

export function requirePlatformAdmin(): void {
  if (!isPlatformSession()) throw new ApiError(403, { code: 'forbidden', message: 'CHENGETA platform administrators only.' });
}

export function logPlatform(action: string, organisationId: string | null, summary: string): void {
  platform().platformAudit.unshift({ id: newId('pla'), at: new Date().toISOString(), actor: actorName(), action, organisationId, summary });
}

// ---------- enforcement (the API's job; the demonstration services do it too) ----------

/** 402 when the subscription does not allow changes (ended trial, suspended or cancelled). */
export function assertWritable(orgId: string): void {
  const p = platform();
  if (p.accountStatus[orgId] === 'suspended') throw new ApiError(402, { code: 'account_suspended', message: 'This account is suspended. Records are read-only. Contact CHENGETA support.' });
  const sub = p.subscriptions[orgId];
  if (!sub) return;
  const w = isWritable(sub, new Date());
  if (!w.writable) throw new ApiError(402, { code: 'subscription_inactive', message: w.reason! });
}

export function assertCapacity(orgId: string, adding: Partial<Usage>): void {
  if (!platform().subscriptions[orgId]) return;
  const msg = capacityMessage(planOf(orgId), usageOf(orgId), adding);
  if (msg) throw new ApiError(402, { code: 'plan_limit', message: msg });
}

export function assertModule(orgId: string, module: ModuleKey): void {
  if (!platform().subscriptions[orgId]) return;
  const plan = planOf(orgId);
  if (!planIncludes(plan, module)) throw new ApiError(403, { code: 'not_in_plan', message: `${MODULE_LABEL[module]} is not included in the ${plan.name} plan. An administrator can upgrade under Subscription & Billing.` });
}

export function hasActiveGrant(orgId: string, email: string, now = new Date()): SupportGrant | undefined {
  return platform().grants.find((g) => g.organisationId === orgId && g.platformUserEmail === email && !g.revokedAt && new Date(g.expiresAt) > now);
}
