import { platformRoleHas, type PlatformPermission } from '@/domain/platformPermissions';
import type {
  AccountStatus,
  CommercialSettings,
  CreditNote,
  Invoice,
  InvoiceKind,
  InvoiceLine,
  ModuleKey,
  PlanCode,
  PlanConfig,
  PlatformAuditEntry,
  PricingChange,
  Receipt,
  Subscription,
  SubscriptionEvent,
  SubscriptionEventType,
  SupportAccessRequest,
  SupportGrant,
  SupportTicket,
  Usage,
} from '@/types/commercial';
import type {
  ApprovalPolicy,
  Beneficiary,
  FeeScheduleEntry,
  LedgerEntry,
  Obligation,
  PaymentProvider,
  PaymentRequest,
  PaymentTransaction,
  Quotation,
  RefundRecord,
  SettlementBatch,
  WebhookEvent,
} from '@/types/payments';
import type { OrganisationRole } from '@/types/auth';
import type { Organisation } from '@/types/organisation';
import { ApiError } from '@/services/api/errors';
import { assertFeatureAccess, assertModuleAccess } from './access.mock';
import type { FeatureId } from '@/domain/access';
import { expandLegacyModules } from '@/domain/modules';
import { DEFAULT_PLANS, addPeriod, capacityMessage, defaultCommercialSettings, effectiveTerms, isWritable, subscriptionCharge } from '@/domain/entitlements';
import { defaultApprovalPolicy } from '@/domain/payments/approval';
import { defaultProviders } from '@/domain/payments/providers';
import { validateEntry, type NewLedgerEntry } from '@/domain/payments/ledger';
import { MOCK_ORGANISATIONS } from './data/organisations';
import { seedTickets } from './data/support';
import { CHENGETA_BENEFICIARY_ID, seedBeneficiaries, seedFeeSchedule, seedObligations } from './data/payments';
import { getDataset, newId } from './db';
import { readMockSession } from './auth.mock';

/**
 * DEMONSTRATION platform state: plans and pricing, subscriptions, CHENGETA
 * invoices, payments, ledgers, support tickets, support-access grants and
 * organisations registered through onboarding. In production this is the
 * platform database behind the API. Kept in this browser's storage so it
 * survives a reload. Nothing here is a real customer, payment or balance.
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
  version: 2;
  plans: PlanConfig[];
  commercial: CommercialSettings;
  pricingChanges: PricingChange[];
  organisations: (Organisation & { createdAt: string })[];
  accountStatus: Record<string, AccountStatus>;
  /** Plan chosen at registration; the trial starts on it when the email is confirmed. */
  requestedPlans: Record<string, string>;
  subscriptions: Record<string, Subscription>;
  subscriptionEvents: SubscriptionEvent[];
  invoices: Invoice[];
  creditNotes: CreditNote[];
  receipts: Receipt[];
  tickets: SupportTicket[];
  grants: SupportGrant[];
  accessRequests: SupportAccessRequest[];
  platformAudit: PlatformAuditEntry[];
  registeredUsers: RegisteredUser[];
  /** Bank details for manual payment of CHENGETA invoices. Set by CHENGETA staff; null until then. */
  manualPaymentInstructions: string | null;
  // ---- payments ----
  providers: PaymentProvider[];
  beneficiaries: Beneficiary[];
  obligations: Obligation[];
  feeSchedule: FeeScheduleEntry[];
  quotations: Quotation[];
  paymentRequests: PaymentRequest[];
  transactions: PaymentTransaction[];
  webhookEvents: WebhookEvent[];
  refunds: RefundRecord[];
  settlements: SettlementBatch[];
  ledger: LedgerEntry[];
  approvalPolicies: Record<string, ApprovalPolicy>;
  /** Idempotency key → transaction id. A repeated key returns the original transaction. */
  idempotency: Record<string, string>;
  /** Organisations whose demonstration payments data has been created. */
  paymentsSeeded: string[];
  counters: { invoice: number; ticket: number; receipt: number; creditNote: number; quotation: number; payment: number; refund: number };
}

const KEY = 'chengeta.demo.platform';
const DAY = 86_400_000;

function freshPlans(at: string): PlanConfig[] {
  return DEFAULT_PLANS.map((p) => ({ ...structuredClone(p), updatedAt: at, updatedBy: 'System' }));
}

function paymentsSlice(at: string) {
  return {
    providers: defaultProviders(at),
    beneficiaries: seedBeneficiaries(),
    obligations: [],
    feeSchedule: [],
    quotations: [],
    paymentRequests: [],
    transactions: [],
    webhookEvents: [],
    refunds: [],
    settlements: [],
    ledger: [],
    approvalPolicies: {},
    idempotency: {},
    paymentsSeeded: [],
  };
}

function seed(now: Date): PlatformState {
  const at = now.toISOString();
  const zfhStart = new Date(now.getTime() - 95 * DAY).toISOString();
  const gdmStart = new Date(now.getTime() - 18 * DAY).toISOString();
  const subscriptions: Record<string, Subscription> = {
    'org-demo-haulage': {
      organisationId: 'org-demo-haulage',
      planCode: 'enterprise',
      status: 'active',
      billingPeriod: 'annual',
      trialEndsAt: null,
      currentPeriodStart: zfhStart,
      currentPeriodEnd: addPeriod(zfhStart, 'annual'),
      scheduledChange: null,
      cancelAtPeriodEnd: false,
      customTerms: {
        agreementReference: 'DEMO-ENT-001 (demonstration)',
        monthlyPriceMinor: 59_900,
        annualPriceMinor: null,
        includedVehicles: 80,
        includedUsers: 40,
        additionalVehicleMinor: 175,
        discountPercent: 0,
        agreedBy: 'CHENGETA (Demo)',
        agreedAt: zfhStart,
      },
    },
    'org-demo-mining': {
      organisationId: 'org-demo-mining',
      planCode: 'professional',
      status: 'trialing',
      billingPeriod: 'monthly',
      trialEndsAt: new Date(new Date(gdmStart).getTime() + 30 * DAY).toISOString(),
      currentPeriodStart: gdmStart,
      currentPeriodEnd: new Date(new Date(gdmStart).getTime() + 30 * DAY).toISOString(),
      scheduledChange: null,
      cancelAtPeriodEnd: false,
      customTerms: null,
    },
  };
  const ev = (organisationId: string, when: string, type: SubscriptionEventType, summary: string): SubscriptionEvent => ({ id: newId('sev'), organisationId, at: when, actor: 'CHENGETA (Demo)', type, summary });
  const state: PlatformState = {
    version: 2,
    plans: freshPlans(at),
    commercial: defaultCommercialSettings(at),
    pricingChanges: [],
    organisations: MOCK_ORGANISATIONS.map((o, i) => ({ ...o, createdAt: new Date(now.getTime() - (400 - i * 300) * DAY).toISOString() })),
    accountStatus: { 'org-demo-haulage': 'active', 'org-demo-mining': 'active' },
    requestedPlans: {},
    subscriptions,
    subscriptionEvents: [
      ev('org-demo-haulage', zfhStart, 'activated', 'Enterprise subscription activated (annual) under agreement DEMO-ENT-001.'),
      ev('org-demo-mining', gdmStart, 'trial_started', 'Professional trial started (30 days).'),
    ],
    invoices: [],
    creditNotes: [],
    receipts: [],
    tickets: seedTickets(now),
    grants: [],
    accessRequests: [],
    platformAudit: [],
    registeredUsers: [],
    manualPaymentInstructions: null,
    ...paymentsSlice(at),
    counters: { invoice: 0, ticket: 3, receipt: 0, creditNote: 0, quotation: 0, payment: 0, refund: 0 },
  };
  state_ = state;
  // ZFH's current annual invoice, issued and paid at the start of its period (demonstration).
  const inv = issueInvoice('org-demo-haulage', 'subscription', subscriptionLines('org-demo-haulage'), { at: zfhStart, period: [zfhStart, addPeriod(zfhStart, 'annual')] });
  confirmInvoicePayment(inv, { at: new Date(new Date(zfhStart).getTime() + 6 * DAY).toISOString(), by: 'CHENGETA finance (Demo)', reference: 'DEMO-FT-0001', channel: 'Bank transfer', providerReference: null, confirmation: 'manual_confirmation' });
  return state;
}

/** Upgrades a version 1 demonstration store, keeping organisations, users, tickets and grants. */
function migrate(old: Record<string, unknown>, now: Date): PlatformState {
  const fresh = seed(now);
  const v1 = old as unknown as Partial<PlatformState> & { subscriptions?: Record<string, Subscription & { planCode: string }> };
  const subs: Record<string, Subscription> = { ...fresh.subscriptions };
  for (const [id, sub] of Object.entries(v1.subscriptions ?? {})) {
    if (fresh.subscriptions[id]) continue;
    subs[id] = { ...sub, planCode: ((sub.planCode as string) === 'corporate' ? 'enterprise' : sub.planCode) as PlanCode, scheduledChange: null, customTerms: null };
  }
  return {
    ...fresh,
    organisations: [...fresh.organisations, ...(v1.organisations ?? []).filter((o) => !fresh.organisations.some((f) => f.id === o.id))],
    accountStatus: { ...fresh.accountStatus, ...(v1.accountStatus ?? {}) },
    requestedPlans: v1.requestedPlans ?? {},
    subscriptions: subs,
    registeredUsers: v1.registeredUsers ?? [],
    tickets: v1.tickets ?? fresh.tickets,
    grants: v1.grants ?? [],
    accessRequests: v1.accessRequests ?? [],
    platformAudit: v1.platformAudit ?? [],
  };
}

let state_: PlatformState | null = null;

export function platform(): PlatformState {
  if (!state_) {
    const now = new Date();
    try {
      const raw = window.localStorage.getItem(KEY);
      const parsed = raw ? (JSON.parse(raw) as { version?: number }) : null;
      if (parsed?.version === 2) state_ = upgradeModules(parsed as PlatformState);
      else if (parsed?.version === 1) state_ = migrate(parsed as Record<string, unknown>, now);
      else state_ = seed(now);
    } catch {
      state_ = seed(now);
    }
    applyLifecycle(now);
  }
  return state_;
}

/** Plans saved before the module catalogue used package keys: expand them once, as the database migration does. */
function upgradeModules(s: PlatformState): PlatformState {
  for (const plan of s.plans) {
    if (plan.modules.some((m) => (m as string) === 'compliance_register' || (m as string) === 'compliance_operations')) plan.modules = expandLegacyModules([...plan.modules, 'payments', 'quotations']);
  }
  return s;
}

export function savePlatform(): void {
  if (state_) window.localStorage.setItem(KEY, JSON.stringify(state_));
}

if (typeof window !== 'undefined') window.addEventListener('pagehide', savePlatform);

/** Creates demonstration payments data for a demonstration organisation the first time it is used. */
export function ensurePaymentsData(orgId: string): void {
  const p = platform();
  if (p.paymentsSeeded.includes(orgId)) return;
  p.paymentsSeeded.push(orgId);
  if (!orgId.startsWith('org-demo-')) return;
  const at = new Date().toISOString();
  p.obligations.push(...seedObligations(orgId, getDataset(orgId).vehicles, at));
  p.feeSchedule.push(...seedFeeSchedule(orgId, at));
}

export function approvalPolicyOf(orgId: string): ApprovalPolicy {
  const p = platform();
  return (p.approvalPolicies[orgId] ??= defaultApprovalPolicy(new Date().toISOString()));
}

// ---------- ledgers and CHENGETA invoices ----------

/** Appends a ledger entry. There is no update or delete. */
export function postLedger(e: NewLedgerEntry): LedgerEntry {
  const err = validateEntry(e);
  if (err) throw new Error(err);
  const entry: LedgerEntry = { ...e, id: newId('led'), correctsEntryId: e.correctsEntryId ?? null };
  platform().ledger.push(entry);
  return entry;
}

export function nextNumber(kind: keyof PlatformState['counters'], prefix: string, at = new Date()): string {
  const p = platform();
  p.counters[kind] += 1;
  return `${prefix}-${at.getUTCFullYear()}-${String(p.counters[kind]).padStart(5, '0')}`;
}

/** Subscription lines for the organisation's next period at current prices and usage. */
export function subscriptionLines(orgId: string): { lines: InvoiceLine[]; priced: boolean } {
  const p = platform();
  const sub = subscriptionOf(orgId);
  const charge = subscriptionCharge(planByCode(sub.planCode), sub.customTerms, sub.billingPeriod, usageOf(orgId), p.commercial);
  return { lines: charge.lines, priced: charge.priced };
}

/**
 * Issues a CHENGETA invoice with the prices in force now. Later price changes
 * never alter it: the lines are copied onto the invoice.
 */
export function issueInvoice(orgId: string, kind: InvoiceKind, charge: { lines: InvoiceLine[]; priced: boolean }, opts: { at?: string; period?: [string, string] | null } = {}): Invoice {
  const p = platform();
  if (!charge.priced || charge.lines.length === 0) throw new ApiError(409, { code: 'not_priced', message: 'The price for this charge has not been set, so no invoice can be issued.' });
  const at = opts.at ?? new Date().toISOString();
  const sub = p.subscriptions[orgId];
  const plan = sub ? planByCode(sub.planCode) : null;
  const total = charge.lines.reduce((s, l) => s + l.amountMinor, 0);
  const inv: Invoice = {
    id: newId('inv'),
    number: nextNumber('invoice', 'INV', new Date(at)),
    organisationId: orgId,
    kind,
    planCode: kind === 'subscription' || kind === 'renewal' ? (plan?.code ?? null) : null,
    planName: kind === 'subscription' || kind === 'renewal' ? (plan?.name ?? null) : null,
    pricingVersion: kind === 'subscription' || kind === 'renewal' ? (plan?.version ?? null) : p.commercial.version,
    periodStart: opts.period?.[0] ?? null,
    periodEnd: opts.period?.[1] ?? null,
    issuedAt: at,
    dueDate: new Date(new Date(at).getTime() + p.commercial.paymentTermsDays * DAY).toISOString().slice(0, 10),
    lines: structuredClone(charge.lines),
    subtotalMinor: charge.lines.filter((l) => l.amountMinor > 0).reduce((s, l) => s + l.amountMinor, 0),
    totalMinor: total,
    currency: plan?.currency ?? 'USD',
    paidMinor: 0,
    creditedMinor: 0,
    status: 'issued',
  };
  p.invoices.unshift(inv);
  postLedger({ ledger: 'revenue', organisationId: orgId, at, type: 'invoice_issued', reference: inv.number, description: `${inv.kind} invoice ${inv.number}`, debitMinor: total, creditMinor: 0, currency: inv.currency, relatedId: inv.id, createdBy: 'System' });
  return inv;
}

export function invoiceBalance(inv: Invoice): number {
  return Math.max(0, inv.totalMinor - inv.paidMinor - inv.creditedMinor);
}

/** Records a confirmed payment against a CHENGETA invoice and issues a receipt. */
export function confirmInvoicePayment(
  inv: Invoice,
  c: { at: string; by: string; reference: string; channel: string; providerReference: string | null; confirmation: Receipt['confirmation']; amountMinor?: number },
): Receipt {
  const p = platform();
  const amount = Math.min(c.amountMinor ?? invoiceBalance(inv), invoiceBalance(inv));
  if (amount <= 0) throw new ApiError(409, { code: 'already_paid', message: 'This invoice has no balance to pay.' });
  inv.paidMinor += amount;
  inv.status = invoiceBalance(inv) === 0 ? 'paid' : 'partially_paid';
  if (inv.status === 'paid') inv.paidAt = c.at;
  const receipt: Receipt = {
    id: newId('rcp'),
    number: nextNumber('receipt', 'RCT', new Date(c.at)),
    organisationId: inv.organisationId,
    subject: 'invoice',
    subjectId: inv.id,
    subjectNumber: inv.number,
    beneficiaryName: 'CHENGETA TECHNOLOGIES',
    amountMinor: amount,
    currency: inv.currency,
    channel: c.channel,
    providerReference: c.providerReference,
    paymentReference: c.reference,
    issuedAt: c.at,
    confirmedBy: c.by,
    confirmation: c.confirmation,
  };
  p.receipts.unshift(receipt);
  postLedger({ ledger: 'revenue', organisationId: inv.organisationId, at: c.at, type: 'payment_confirmed', reference: inv.number, description: `Payment ${c.reference} against ${inv.number}`, debitMinor: 0, creditMinor: amount, currency: inv.currency, relatedId: receipt.id, createdBy: c.by });
  return receipt;
}

export { CHENGETA_BENEFICIARY_ID };

/** Moves subscriptions and invoices along with time: scheduled changes, renewals and overdue invoices. */
export function applyLifecycle(now: Date): void {
  const s = state_!;
  for (const sub of Object.values(s.subscriptions)) {
    if (sub.scheduledChange && new Date(sub.scheduledChange.effectiveAt) <= now) {
      const to = s.plans.find((p) => p.code === sub.scheduledChange!.planCode)!;
      sub.planCode = to.code;
      sub.billingPeriod = sub.scheduledChange.billingPeriod;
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
        let note = '';
        try {
          const inv = issueInvoice(sub.organisationId, 'renewal', subscriptionLines(sub.organisationId), { at: sub.currentPeriodStart, period: [sub.currentPeriodStart, sub.currentPeriodEnd] });
          note = ` Renewal invoice ${inv.number} issued.`;
        } catch {
          note = ' No renewal invoice: the price is not set.';
        }
        s.subscriptionEvents.unshift({ id: newId('sev'), organisationId: sub.organisationId, at: sub.currentPeriodStart, actor: 'System', type: 'renewed', summary: `Subscription period renewed.${note}` });
      }
    }
  }
  const today = now.toISOString().slice(0, 10);
  for (const inv of s.invoices) if ((inv.status === 'issued' || inv.status === 'partially_paid') && inv.dueDate < today) inv.status = 'overdue';
  for (const q of s.quotations) if ((q.status === 'issued' || q.status === 'draft') && new Date(q.expiresAt) < now) q.status = 'expired';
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
  return !!readMockSession()?.user.platformRole;
}

export function requirePlatformAdmin(): void {
  if (!isPlatformSession()) throw new ApiError(403, { code: 'forbidden', message: 'CHENGETA platform administrators only.' });
}

/** As the API does: the staff member's platform role must carry the permission. */
export function requirePlatformPermission(permission: PlatformPermission): void {
  requirePlatformAdmin();
  if (!platformRoleHas(readMockSession()?.user.platformRole, permission)) throw new ApiError(403, { code: 'forbidden', message: 'Your CHENGETA role does not allow this action.' });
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
  const sub = platform().subscriptions[orgId];
  if (!sub) return;
  const plan = planOf(orgId);
  const msg = capacityMessage(plan.name, effectiveTerms(plan, sub.customTerms), usageOf(orgId), adding);
  if (msg) throw new ApiError(402, { code: 'plan_limit', message: msg });
}

/** Module entitlement and subscription state, by the same rules as the API (src/domain/access.ts). */
export function assertModule(orgId: string, module: ModuleKey, operation: 'read' | 'write' | 'export' = 'read'): void {
  if (!platform().subscriptions[orgId]) return;
  assertModuleAccess(orgId, module, operation);
}

/** Tiered plan features (PayMyFines workflows), by the same rules as the API. */
export function assertFeature(orgId: string, feature: FeatureId, operation: 'read' | 'write' | 'export' = 'read'): void {
  if (!platform().subscriptions[orgId]) return;
  assertFeatureAccess(orgId, feature, operation);
}

export function hasActiveGrant(orgId: string, email: string, now = new Date()): SupportGrant | undefined {
  return platform().grants.find((g) => g.organisationId === orgId && g.platformUserEmail === email && !g.revokedAt && new Date(g.expiresAt) > now);
}
