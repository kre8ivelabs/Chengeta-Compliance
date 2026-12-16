import type {
  AccountStatus,
  BillingOverview,
  FleetImportResult,
  ImportKind,
  BillingPeriod,
  Invitation,
  InvoiceLine,
  KnowledgeArticle,
  NewTicketInput,
  OnboardingState,
  PlanCode,
  SubscriptionEventType,
  PlatformAuditEntry,
  PlatformOverview,
  RegistrationInput,
  RegistrationResult,
  PlanCode as PlanCodeT,
  SupportAccessRequest,
  SupportAccessScope,
  SupportGrant,
  SupportTicket,
  TicketAttachment,
  TicketStatus,
} from '@/types/commercial';
import type { OrganisationRole } from '@/types/auth';
import type { Organisation } from '@/types/organisation';
import type { OrganisationMember } from '@/types/users';
import type { AuditEvent, ComplianceRecord } from '@/types/records';
import type { ModuleKey } from '@/types/commercial';
import { TICKET_REOPEN_DAYS, type FleetImportRow, type ImportBatchSummary, type ImportColumnMapping, type TicketPriority } from '@/types/commercial';
import { PLATFORM_ROLE_LABEL, PLATFORM_ROLE_PERMISSIONS, platformRoleHas, type PlatformPermission, type PlatformStaffRole } from '@/domain/platformPermissions';
import { MOCK_STAFF, type MockStaff } from './data/platformStaff';
import { ApiError } from '@/services/api/errors';
import { ROLE_LABEL } from '@/constants/labels';
import { ALL_MODULES, downgradeBlockers, effectiveTerms, planRank, subscriptionCharge } from '@/domain/entitlements';
import { providersFor } from '@/domain/payments/providers';
import { createDefaultSettings } from '@/domain/settings';
import { applyColumnMapping, parseDriverImport, parseVehicleImport } from '@/domain/fleetImport';
import { mockDelay } from './delay';
import { shortCodeFor, trialEndFor } from '@/domain/trial';
import type { ActivationResult } from '@/types/auth';
import { addDataset, auditTarget, currentRole, getDataset, newId, recordAudit, requirePermission, REGISTERED_ORG_PREFIX } from './db';
import { createEmptyDataset } from './data/generate';
import { KNOWLEDGE_BASE } from './data/support';
import { readMockSession } from './auth.mock';
import { fullAdministrators, mockAccessService, withCustomRoles } from './access.mock';
import { integrationsOf } from './integrations.mock';
import {
  actorName,
  assertCapacity,
  CHENGETA_BENEFICIARY_ID,
  ensurePaymentsData,
  hasActiveGrant,
  invoiceBalance,
  issueInvoice,
  subscriptionLines,
  isPlatformSession,
  logPlatform,
  organisationOf,
  planByCode,
  planOf,
  platform,
  requirePlatformAdmin,
  requirePlatformPermission,
  savePlatform,
  subscriptionOf,
  usageOf,
} from './platformStore';

/** Demonstration activation links carry the organisation id; they are not secrets and exist only in this browser. */
export const DEMO_ACTIVATION_PREFIX = 'demo-activation-';

const invalid = (message: string, details?: Record<string, string[]>) => new ApiError(422, { code: 'validation_error', message, details });
const notFound = (what: string) => new ApiError(404, { code: 'not_found', message: `${what} was not found.` });
const conflict = (message: string) => new ApiError(409, { code: 'conflict', message });
const nowIso = () => new Date().toISOString();
const todayIso = () => nowIso().slice(0, 10);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const clone = <T>(v: T): T => structuredClone(v);

function audit(orgId: string, e: Pick<AuditEvent, 'entity' | 'entityId' | 'action' | 'summary'> & Partial<Pick<AuditEvent, 'changes'>>): void {
  recordAudit(orgId, { vehicleId: null, driverId: null, ...e });
}

function requireOrgAdmin(): void {
  if (currentRole() !== 'organisation_admin' || isPlatformSession()) {
    throw new ApiError(403, { code: 'forbidden', message: 'Only an organisation administrator can do this.' });
  }
}

/** The signed-in user may act on this organisation (member, or platform staff with a grant). */
function assertMember(orgId: string): void {
  const s = readMockSession();
  if (!s) throw new ApiError(401, { code: 'unauthorised', message: 'Sign in to continue.' });
  if (!!s.user.platformRole) {
    if (!hasActiveGrant(orgId, s.user.email)) throw new ApiError(403, { code: 'forbidden', message: 'You do not have access to this organisation.' });
    return;
  }
  if (!s.user.organisationIds.includes(orgId)) throw new ApiError(403, { code: 'forbidden', message: 'You do not have access to this organisation.' });
}

// =====================================================================
// Organisations the user can open
// =====================================================================

const supportUseLogged = new Set<string>();

export const mockOrganisationService = {
  async listMine(): Promise<Organisation[]> {
    const s = readMockSession();
    if (!s) return [];
    const p = platform();
    const planName = (id: string) => (p.subscriptions[id] ? planByCode(p.subscriptions[id]!.planCode).name : 'No plan');
    let ids: string[];
    if (!!s.user.platformRole) {
      // Platform staff see a customer organisation only while that customer's grant is active.
      ids = p.organisations.filter((o) => hasActiveGrant(o.id, s.user.email)).map((o) => o.id);
      for (const id of ids) {
        const g = hasActiveGrant(id, s.user.email)!;
        if (!supportUseLogged.has(g.id)) {
          supportUseLogged.add(g.id);
          recordAudit(id, { entity: 'organisation', entityId: id, vehicleId: null, driverId: null, action: 'support_access_used', summary: `opened the organisation under support access (${g.scope === 'metadata' ? 'records only' : 'records and documents'}).` });
          getDataset(id).audit[0]!.actorRole = 'CHENGETA Support (customer-approved access)';
        }
      }
    } else {
      ids = s.user.organisationIds;
    }
    return mockDelay(
      p.organisations.filter((o) => ids.includes(o.id)).map(({ createdAt: _c, ...o }) => ({ ...o, planName: planName(o.id) })),
      150,
    );
  },
};

// =====================================================================
// Subscription and billing (organisation side)
// =====================================================================

function overview(orgId: string): BillingOverview {
  const p = platform();
  ensurePaymentsData(orgId);
  const sub = subscriptionOf(orgId);
  const plan = planOf(orgId);
  const usage = usageOf(orgId);
  const invoices = p.invoices.filter((i) => i.organisationId === orgId).sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));
  const outstanding: BillingOverview['outstanding'] = {};
  for (const i of invoices) if (['issued', 'overdue', 'partially_paid', 'payment_reported'].includes(i.status)) outstanding[i.currency] = (outstanding[i.currency] ?? 0) + invoiceBalance(i);
  const chengeta = p.beneficiaries.find((b) => b.id === CHENGETA_BENEFICIARY_ID)!;
  return clone({
    subscription: sub,
    plan,
    plans: p.plans.filter((x) => x.active),
    settings: p.commercial,
    usage,
    nextCharge: subscriptionCharge(plan, sub.customTerms, sub.billingPeriod, usage, p.commercial),
    invoices,
    creditNotes: p.creditNotes.filter((c) => c.organisationId === orgId),
    receipts: p.receipts.filter((r) => r.organisationId === orgId),
    history: p.subscriptionEvents.filter((e) => e.organisationId === orgId).sort((a, b) => b.at.localeCompare(a.at)),
    outstanding,
    paymentOptions: providersFor(chengeta, p.providers, plan.currency, true).map((x) => ({ providerName: x.name, mode: x.mode, channels: x.channels })),
    manualPaymentInstructions: p.manualPaymentInstructions,
    pendingActivationInvoiceId: pendingActivation(orgId)?.id ?? null,
    accountStatus: p.accountStatus[orgId] ?? 'active',
  });
}

/** The unpaid activation invoice of a trial, if the customer has asked to activate. */
function pendingActivation(orgId: string) {
  const sub = subscriptionOf(orgId);
  if (sub.status !== 'trialing' && sub.status !== 'expired') return undefined;
  return platform().invoices.find((i) => i.organisationId === orgId && i.kind === 'subscription' && i.periodStart === null && !['void', 'paid'].includes(i.status));
}

function event(orgId: string, type: SubscriptionEventType, summary: string) {
  platform().subscriptionEvents.unshift({ id: newId('sev'), organisationId: orgId, at: nowIso(), actor: actorName(), type, summary });
}

/** Prorated difference for the rest of the current period when upgrading mid-period. */
function upgradeAdjustment(orgId: string, fromCode: PlanCode): { lines: InvoiceLine[]; priced: boolean } {
  const p = platform();
  const sub = subscriptionOf(orgId);
  const usage = usageOf(orgId);
  const before = subscriptionCharge(planByCode(fromCode), sub.customTerms, sub.billingPeriod, usage, p.commercial);
  const after = subscriptionCharge(planByCode(sub.planCode), sub.customTerms, sub.billingPeriod, usage, p.commercial);
  if (!before.priced || !after.priced) return { lines: [], priced: false };
  const start = new Date(sub.currentPeriodStart).getTime();
  const end = new Date(sub.currentPeriodEnd).getTime();
  const share = Math.max(0, Math.min(1, (end - Date.now()) / (end - start)));
  const amount = Math.round((after.totalMinor - before.totalMinor) * share);
  if (amount <= 0) return { lines: [], priced: true };
  return { lines: [{ description: `Upgrade from ${planByCode(fromCode).name} to ${planByCode(sub.planCode).name} for the rest of the period (${Math.round(share * 100)}% remaining)`, quantity: 1, unitMinor: amount, amountMinor: amount }], priced: true };
}

export const mockBillingService = {
  async overview(orgId: string): Promise<BillingOverview> {
    assertMember(orgId);
    return mockDelay(overview(orgId), 200);
  },

  /**
   * Upgrades apply now, with a prorated invoice for the rest of a paid period.
   * Downgrades and billing-period changes wait for the end of the period.
   */
  async changePlan(orgId: string, planCode: PlanCode, period?: BillingPeriod): Promise<BillingOverview> {
    requirePermission('subscription.manage');
    const sub = subscriptionOf(orgId);
    const from = planByCode(sub.planCode);
    const to = planByCode(planCode);
    const nextPeriod = period ?? sub.billingPeriod;
    if (!to?.active) throw invalid('Choose an available plan.');
    if (to.code === from.code && nextPeriod === sub.billingPeriod) throw invalid(`You are already on ${to.name}, billed ${sub.billingPeriod === 'monthly' ? 'monthly' : 'annually'}.`);
    if (sub.status === 'suspended' || sub.status === 'cancelled') throw conflict('Plan changes need an active subscription or trial. Contact CHENGETA support.');
    if (to.customAgreement && !sub.customTerms) throw conflict(`${to.name} is arranged under a custom agreement. Raise a billing ticket under Help & Support and CHENGETA will contact you.`);
    if (planRank(to.code) > planRank(from.code)) {
      sub.planCode = to.code;
      sub.scheduledChange = nextPeriod !== sub.billingPeriod ? { planCode: to.code, billingPeriod: nextPeriod, effectiveAt: sub.currentPeriodEnd, requestedBy: actorName() } : null;
      let note = '';
      if (sub.status === 'active' || sub.status === 'past_due') {
        const adj = upgradeAdjustment(orgId, from.code);
        if (adj.lines.length) {
          const inv = issueInvoice(orgId, 'subscription', adj, { period: [nowIso(), sub.currentPeriodEnd] });
          note = ` Invoice ${inv.number} issued for the rest of the period.`;
        }
      }
      event(orgId, 'upgraded', `Upgraded from ${from.name} to ${to.name}.${note}`);
      audit(orgId, { entity: 'subscription', entityId: orgId, action: 'subscription_changed', summary: `upgraded the subscription from ${from.name} to ${to.name}.${note}` });
    } else {
      const blockers = to.code === from.code ? [] : downgradeBlockers(to, usageOf(orgId));
      if (blockers.length) throw invalid(`You cannot move to ${to.name} yet.`, { planCode: blockers });
      const effectiveAt = sub.status === 'trialing' && sub.trialEndsAt ? sub.trialEndsAt : sub.currentPeriodEnd;
      sub.scheduledChange = { planCode: to.code, billingPeriod: nextPeriod, effectiveAt, requestedBy: actorName() };
      const what = to.code === from.code ? `billing ${nextPeriod === 'annual' ? 'annually' : 'monthly'}` : `${to.name}${nextPeriod !== sub.billingPeriod ? ` (${nextPeriod})` : ''}`;
      event(orgId, to.code === from.code ? 'period_changed' : 'downgrade_scheduled', `Change to ${what} scheduled for the end of the period.`);
      audit(orgId, { entity: 'subscription', entityId: orgId, action: 'subscription_changed', summary: `scheduled a change to ${what} at the end of the period.` });
    }
    savePlatform();
    return mockDelay(overview(orgId), 350);
  },

  async cancelScheduledChange(orgId: string): Promise<BillingOverview> {
    requirePermission('subscription.manage');
    const sub = subscriptionOf(orgId);
    if (!sub.scheduledChange) throw conflict('No plan change is scheduled.');
    const to = planByCode(sub.scheduledChange.planCode);
    sub.scheduledChange = null;
    event(orgId, 'downgrade_cancelled', `Cancelled the scheduled change to ${to.name}.`);
    audit(orgId, { entity: 'subscription', entityId: orgId, action: 'subscription_changed', summary: `cancelled the scheduled change to ${to.name}.` });
    savePlatform();
    return mockDelay(overview(orgId), 250);
  },

  /**
   * Issues the activation invoice at current prices. The subscription stays
   * on trial until CHENGETA finance confirms the payment has been received.
   */
  async activate(orgId: string, period?: BillingPeriod): Promise<BillingOverview> {
    requirePermission('subscription.manage');
    const sub = subscriptionOf(orgId);
    const plan = planByCode(sub.planCode);
    if (sub.status !== 'trialing' && sub.status !== 'expired') throw conflict('Only a trial can be activated.');
    if (pendingActivation(orgId)) throw conflict('An activation invoice is already waiting for payment.');
    if (period) sub.billingPeriod = period;
    const charge = subscriptionLines(orgId);
    if (!charge.priced) {
      throw conflict(plan.customAgreement ? `${plan.name} needs a signed agreement before activation. CHENGETA records the agreed terms, then you can activate.` : `CHENGETA has not set the ${plan.name} price yet, so the subscription cannot be activated.`);
    }
    const inv = issueInvoice(orgId, 'subscription', charge, { period: null });
    event(orgId, 'invoice_issued', `Activation invoice ${inv.number} issued for ${plan.name} (${sub.billingPeriod}). The subscription starts when CHENGETA confirms payment.`);
    audit(orgId, { entity: 'subscription', entityId: orgId, action: 'subscription_changed', summary: `requested activation of the ${plan.name} subscription (${sub.billingPeriod}); invoice ${inv.number} issued.` });
    savePlatform();
    return mockDelay(overview(orgId), 350);
  },

  async setCancelAtPeriodEnd(orgId: string, cancel: boolean): Promise<BillingOverview> {
    requirePermission('subscription.manage');
    requireOrgAdmin();
    const sub = subscriptionOf(orgId);
    if (sub.status !== 'active' && sub.status !== 'past_due') throw conflict('Only an active subscription can be cancelled.');
    if (sub.cancelAtPeriodEnd === cancel) throw conflict(cancel ? 'Cancellation is already scheduled.' : 'No cancellation is scheduled.');
    sub.cancelAtPeriodEnd = cancel;
    event(orgId, cancel ? 'cancellation_scheduled' : 'cancellation_withdrawn', cancel ? 'Cancellation scheduled for the end of the period.' : 'Scheduled cancellation withdrawn.');
    audit(orgId, { entity: 'subscription', entityId: orgId, action: 'subscription_changed', summary: cancel ? 'scheduled the subscription to end at the close of the period.' : 'withdrew the scheduled cancellation.' });
    savePlatform();
    return mockDelay(overview(orgId), 250);
  },

  /**
   * Records the reference of a bank transfer made outside the platform. It
   * does not mark the invoice paid: CHENGETA finance confirms receipt first.
   */
  async reportPayment(orgId: string, invoiceId: string, reference: string): Promise<BillingOverview> {
    requirePermission('subscription.invoices.pay');
    const inv = platform().invoices.find((i) => i.id === invoiceId && i.organisationId === orgId);
    if (!inv) throw notFound('Invoice');
    const ref = reference.trim();
    if (ref.length < 4 || ref.length > 60) throw invalid('Enter the payment reference from your bank (4–60 characters).', { reference: ['Enter the payment reference from your bank.'] });
    if (!['issued', 'overdue', 'partially_paid'].includes(inv.status)) throw conflict('This invoice is not awaiting payment.');
    Object.assign(inv, { status: 'payment_reported', paymentReference: ref, paymentReportedAt: nowIso(), paymentReportedBy: actorName() });
    audit(orgId, { entity: 'invoice', entityId: inv.id, action: 'payment_recorded', summary: `reported a bank transfer for invoice ${inv.number} with reference ${ref}. Awaiting confirmation by CHENGETA.` });
    savePlatform();
    return mockDelay(overview(orgId), 300);
  },
};

// =====================================================================
// Registration and onboarding
// =====================================================================

function slugOk(s: string) {
  return /^[A-Z0-9]{2,4}$/.test(s);
}

export const mockRegistrationService = {
  /**
   * Creates an organisation, its administrator and a trial. Demonstration
   * only: accounts are kept in this browser, and passwords are not stored.
   */
  async register(input: RegistrationInput, _idempotencyKey?: string): Promise<RegistrationResult> {
    await mockDelay(null, 700);
    const p = platform();
    const o = input.organisation;
    const a = input.administrator;
    const errors: Record<string, string[]> = {};
    if (o.legalName.trim().length < 3) errors['organisation.legalName'] = ['Enter the registered name.'];
    if (o.shortName && !slugOk(o.shortName.trim().toUpperCase())) errors['organisation.shortName'] = ['Use 2–4 letters or digits.'];
    if (!EMAIL.test(o.email)) errors['organisation.email'] = ['Enter a valid email address.'];
    if (!EMAIL.test(a.email)) errors['administrator.email'] = ['Enter a valid email address.'];
    if (input.acceptedTerms !== true) errors.acceptedTerms = ['Accept the terms of use and privacy notice to register.'];
    if (a.password.length < 12) errors['administrator.password'] = ['Use at least 12 characters.'];
    if (!a.firstName.trim() || !a.lastName.trim()) errors['administrator.firstName'] = ['Enter the administrator’s name.'];
    const email = a.email.trim().toLowerCase();
    if (p.registeredUsers.some((u) => u.email === email)) errors['administrator.email'] = ['An account with this email already exists. Sign in instead.'];
    if (p.organisations.some((x) => x.name.trim().toLowerCase() === o.legalName.trim().toLowerCase())) errors['organisation.legalName'] = ['An organisation with this name is already registered.'];
    if (Object.keys(errors).length) throw invalid('Check the highlighted fields.', errors);
    const plan = planByCode(input.planCode);
    if (!plan?.active) throw invalid('Choose a plan.');
    if (plan.customAgreement) throw invalid(`${plan.name} is arranged with CHENGETA directly. Choose another plan for your trial; CHENGETA can move you to ${plan.name} once an agreement is signed.`);

    const id = `${REGISTERED_ORG_PREFIX}${Date.now().toString(36)}`;
    const at = nowIso();
    const organisation: Organisation = {
      id,
      name: o.legalName.trim(),
      shortName: o.shortName?.trim().toUpperCase() || shortCodeFor(o.legalName),
      industry: o.industry,
      city: o.city.trim(),
      country: o.country.trim() || 'Zimbabwe',
      fleetSize: o.fleetSize,
      planName: plan.name,
    };
    const settings = {
      ...createDefaultSettings({
        legalName: organisation.name,
        tradingName: o.tradingName.trim() || organisation.name,
        registrationNumber: o.registrationNumber.trim(),
        taxNumber: o.taxNumber.trim(),
        industry: o.industry,
        address: o.address.trim(),
        city: organisation.city,
        country: organisation.country,
        phone: o.phone.trim(),
        email: o.email.trim(),
      }),
      departments: [...new Set(o.departments.map((d) => d.trim()).filter(Boolean))],
      branches: [...new Set(o.branches.map((d) => d.trim()).filter(Boolean))],
      updatedBy: `${a.firstName} ${a.lastName}`,
      onboarding: { completedSteps: [1, 2, 3, 4, 5, 6], skippedSteps: [], completedAt: null } satisfies OnboardingState,
    };
    const admin: OrganisationMember = { id: newId('usr'), organisationId: id, name: `${a.firstName.trim()} ${a.lastName.trim()}`, email, role: 'organisation_admin', status: 'active', invitedAt: at, lastActiveAt: at };
    const ds = createEmptyDataset(settings, [admin]);
    ds.audit.unshift({ id: newId('aud'), organisationId: id, entity: 'organisation', entityId: id, vehicleId: null, driverId: null, action: 'created', summary: `registered ${organisation.name}; the ${plan.name} trial starts when the administrator confirms their email address.`, actor: admin.name, actorRole: ROLE_LABEL.organisation_admin, at });
    addDataset(id, ds);

    p.organisations.push({ ...organisation, createdAt: at });
    // As on the server: no subscription and no trial until the email is confirmed.
    p.accountStatus[id] = 'pending_activation';
    p.requestedPlans[id] = plan.code;
    p.registeredUsers.push({ email, organisationId: id, role: 'organisation_admin', firstName: a.firstName.trim(), lastName: a.lastName.trim(), jobTitle: a.jobTitle.trim() || 'Organisation Administrator' });
    p.platformAudit.unshift({ id: newId('pla'), at, actor: admin.name, action: 'organisation_registered', organisationId: id, summary: `Registered ${organisation.name} (${plan.name} trial requested; awaiting email confirmation).` });
    savePlatform();
    // Demonstration: no email is sent; the confirmation link is shown on screen instead.
    return { organisation, replayed: false, verification: { emailSent: false, link: `/register/verify?token=${DEMO_ACTIVATION_PREFIX}${id}` }, activation: { status: 'pending_verification', trialDays: plan.trialDays } };
  },
};

/** Demonstration activation: starts the trial for a registered organisation, as /auth/activate does on the server. */
export function mockActivateRegistration(token: string): ActivationResult {
    const p = platform();
    const id = token.startsWith(DEMO_ACTIVATION_PREFIX) ? token.slice(DEMO_ACTIVATION_PREFIX.length) : '';
    if (!id || p.accountStatus[id] !== 'pending_activation') throw new ApiError(400, { code: 'invalid_token', message: 'This activation link is invalid, has been used or has expired.' });
    const plan = planByCode((p.requestedPlans[id] ?? 'starter') as PlanCodeT)!;
    const now = new Date();
    const start = now.toISOString();
    const ends = trialEndFor(now, plan.trialDays).toISOString();
    const admin = p.registeredUsers.find((u) => u.organisationId === id);
    const actor = admin ? `${admin.firstName} ${admin.lastName}` : 'Administrator';
    p.accountStatus[id] = 'active';
    p.subscriptions[id] = { organisationId: id, planCode: plan.code, status: 'trialing', billingPeriod: 'monthly', trialEndsAt: ends, trialStartedAt: start, currentPeriodStart: start, currentPeriodEnd: ends, scheduledChange: null, cancelAtPeriodEnd: false, customTerms: null };
    p.subscriptionEvents.unshift({ id: newId('sev'), organisationId: id, at: start, actor, type: 'trial_started', summary: `${plan.name} free trial started: ${plan.trialDays} days. No payment details were taken.` });
    p.platformAudit.unshift({ id: newId('pla'), at: start, actor, action: 'trial_started', organisationId: id, summary: `${p.organisations.find((o) => o.id === id)?.name ?? id}: ${plan.name} trial started.` });
    savePlatform();
    return { emailVerified: true, organisation: { id, status: 'trial_started', trial: { planName: plan.name, days: plan.trialDays, startsAt: start, endsAt: ends } } };
}

export interface OnboardingView {
  state: OnboardingState;
  facts: { invitedUsers: number; vehicles: number; drivers: number; recordsCaptured: number; planChosen: boolean; complianceConfigured: boolean };
}

function onboardingView(orgId: string): OnboardingView {
  const ds = getDataset(orgId);
  const state = ds.settings.onboarding ?? { completedSteps: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], skippedSteps: [], completedAt: ds.settings.updatedAt };
  return clone({
    state,
    facts: {
      invitedUsers: ds.members.filter((m) => m.role !== 'organisation_admin' || m.status === 'invited').length,
      vehicles: ds.vehicles.length,
      drivers: ds.drivers.length,
      recordsCaptured: ds.records.length,
      planChosen: !!platform().subscriptions[orgId],
      complianceConfigured: state.completedSteps.includes(10),
    },
  });
}

type StoredImport = ImportBatchSummary & { failedRows: FleetImportRow[] };
const importsKey = (orgId: string) => `chengeta.demo.imports.${orgId}`;
function readImports(orgId: string): StoredImport[] {
  try {
    return JSON.parse(window.localStorage.getItem(importsKey(orgId)) ?? '[]') as StoredImport[];
  } catch {
    return [];
  }
}
function writeImports(orgId: string, list: StoredImport[]) {
  window.localStorage.setItem(importsKey(orgId), JSON.stringify(list));
}

export const mockOnboardingService = {
  async get(orgId: string): Promise<OnboardingView> {
    assertMember(orgId);
    return mockDelay(onboardingView(orgId), 150);
  },
  async mark(orgId: string, step: number, outcome: 'done' | 'skipped'): Promise<OnboardingView> {
    requirePermission('organisation.settings.manage');
    if (!Number.isInteger(step) || step < 7 || step > 11) throw invalid('Unknown step.');
    const ds = getDataset(orgId);
    const st = ds.settings.onboarding ?? { completedSteps: [], skippedSteps: [], completedAt: null };
    st.completedSteps = [...new Set([...st.completedSteps.filter((s) => s !== step), ...(outcome === 'done' ? [step] : [])])].sort((a, b) => a - b);
    st.skippedSteps = [...new Set([...st.skippedSteps.filter((s) => s !== step), ...(outcome === 'skipped' ? [step] : [])])].sort((a, b) => a - b);
    if (step === 11 && outcome === 'done') {
      st.completedAt = nowIso();
      audit(orgId, { entity: 'organisation', entityId: orgId, action: 'settings_changed', summary: 'completed onboarding.' });
    }
    ds.settings.onboarding = st;
    return mockDelay(onboardingView(orgId), 200);
  },

  /** Validates (dryRun) or imports vehicles or drivers from CSV. Only valid rows are created. */
  async importFleet(orgId: string, kind: ImportKind, rawCsv: string, dryRun: boolean, opts: { fileName?: string; mapping?: ImportColumnMapping | null } = {}): Promise<FleetImportResult> {
    requirePermission(kind === 'vehicles' ? 'vehicles.create' : 'drivers.create');
    const ds = getDataset(orgId);
    let csv: string;
    try {
      csv = applyColumnMapping(rawCsv, kind, opts.mapping);
    } catch (e) {
      throw invalid((e as Error).message, { mapping: [(e as Error).message] });
    }
    let parsed;
    try {
      parsed =
        kind === 'vehicles'
          ? parseVehicleImport(csv, ds.vehicles, { enabledTypes: ds.settings.enabledVehicleTypes, currentYear: new Date().getFullYear() })
          : parseDriverImport(csv, ds.drivers, todayIso());
    } catch (e) {
      throw invalid((e as Error).message);
    }
    if (kind === 'vehicles' && parsed.accepted.length) assertCapacity(orgId, { vehicles: parsed.accepted.length });
    let created = 0;
    if (!dryRun && parsed.accepted.length) {
      const at = nowIso();
      const officer = actorName();
      if (kind === 'vehicles') {
        for (const input of parsed.accepted as import('@/types/fleet').VehicleInput[]) {
          ds.vehicles.push({ ...input, id: newId('veh'), organisationId: orgId, createdAt: at, updatedAt: at });
          if (input.department && !ds.settings.departments.includes(input.department)) ds.settings.departments.push(input.department);
          created++;
        }
      } else {
        for (const input of parsed.accepted as import('@/types/fleet').NewDriverInput[]) {
          const { licenceExpiry, defensiveDrivingExpiry, medicalCertificateExpiry, ...fields } = input;
          const d = { ...fields, id: newId('drv'), organisationId: orgId, createdAt: at, updatedAt: at };
          ds.drivers.push(d);
          const add = (category: ComplianceRecord['category'], expiryDate: string, issuer: string, reference: string) =>
            ds.records.push({ id: newId('rec'), organisationId: orgId, vehicleId: null, driverId: d.id, category, reference, issuer, issueDate: todayIso(), expiryDate, verification: 'pending', officer, details: {}, current: true, createdAt: at, updatedAt: at });
          add('driver_licence', licenceExpiry, 'Central Vehicle Registry (CVR)', d.licenceNumber);
          if (defensiveDrivingExpiry) add('defensive_driving', defensiveDrivingExpiry, 'Traffic Safety Council of Zimbabwe', 'To be captured');
          if (medicalCertificateExpiry) add('medical_certificate', medicalCertificateExpiry, 'Registered medical practitioner', 'To be captured');
          created++;
        }
      }
      const skipped = parsed.rows.length - created;
      const batchId = newId('imp');
      recordAudit(orgId, { entity: kind === 'vehicles' ? 'vehicle' : 'driver', entityId: batchId, vehicleId: null, driverId: null, action: 'imported', summary: `imported ${created} ${kind === 'vehicles' ? 'vehicle' : 'driver'}${created === 1 ? '' : 's'} from CSV (${skipped} skipped).` });
      const batches = readImports(orgId);
      batches.unshift({ id: batchId, kind, fileName: opts.fileName?.slice(0, 180) || 'upload.csv', totalRows: parsed.rows.length, created, duplicates: parsed.counts.duplicate, invalid: parsed.counts.invalid, createdBy: actorName(), createdAt: nowIso(), failedRows: parsed.rows.filter((r) => r.status !== 'valid') });
      writeImports(orgId, batches.slice(0, 100));
      return mockDelay({ kind, dryRun, rows: parsed.rows, created, counts: parsed.counts, batchId }, 400);
    }
    return mockDelay({ kind, dryRun, rows: parsed.rows, created, counts: parsed.counts, batchId: null }, 400);
  },

  /** Import history (committed imports only). */
  async imports(orgId: string, kind?: ImportKind): Promise<ImportBatchSummary[]> {
    assertMember(orgId);
    return mockDelay(readImports(orgId).filter((b) => !kind || b.kind === kind).map(({ failedRows: _f, ...b }) => b), 150);
  },

  async importBatch(orgId: string, id: string): Promise<ImportBatchSummary & { failedRows: FleetImportRow[] }> {
    assertMember(orgId);
    const b = readImports(orgId).find((x) => x.id === id);
    if (!b) throw notFound('Import');
    return mockDelay(b, 120);
  },
};

// =====================================================================
// Users and roles, audit log
// =====================================================================


function currentEmail(): string | null {
  return readMockSession()?.user.email ?? null;
}

export const mockUserAdminService = {
  /**
   * Records invitations. No email provider is connected in demonstration
   * mode, so nothing is sent; the result says so and gives the invitation link.
   */
  /** Issues a fresh invitation link for someone who has not accepted yet; the old link stops working. */
  async renewInvitation(orgId: string, memberId: string): Promise<{ email: string; url: string; emailSent: false }> {
    requirePermission('users.invite');
    const m = getDataset(orgId).members.find((x) => x.id === memberId);
    if (!m) throw notFound('Member');
    if (m.status !== 'invited') throw conflict('This person has already accepted or the invitation was withdrawn.');
    audit(orgId, { entity: 'user', entityId: m.id, action: 'user_invited', summary: `issued a new invitation link for ${m.email}.` });
    return mockDelay({ email: m.email, url: `${window.location.origin}/invitation?token=demo-${m.id}-${Date.now()}`, emailSent: false as const }, 250);
  },

  async invite(orgId: string, invitations: Invitation[]): Promise<{ invited: OrganisationMember[]; links: { email: string; url: string }[]; emailSent: false }> {
    requirePermission('users.invite');
    const ds = getDataset(orgId);
    if (!invitations.length) throw invalid('Add at least one person to invite.');
    const errors: Record<string, string[]> = {};
    const seen = new Set<string>();
    invitations.forEach((inv, i) => {
      const email = inv.email.trim().toLowerCase();
      if (!EMAIL.test(email)) errors[`${i}.email`] = ['Enter a valid email address.'];
      else if (seen.has(email)) errors[`${i}.email`] = ['Listed twice.'];
      else if (ds.members.some((m) => m.email.toLowerCase() === email && m.status !== 'deactivated')) errors[`${i}.email`] = ['Already a member or invited.'];
      if (!inv.name.trim()) errors[`${i}.name`] = ['Enter a name.'];
      if (!(inv.role in ROLE_LABEL)) errors[`${i}.role`] = ['Choose a role.'];
      seen.add(email);
    });
    if (Object.keys(errors).length) throw invalid('Check the highlighted invitations.', errors);
    assertCapacity(orgId, { users: invitations.length });
    const at = nowIso();
    const invited = invitations.map<OrganisationMember>((inv) => ({ id: newId('usr'), organisationId: orgId, name: inv.name.trim(), email: inv.email.trim().toLowerCase(), role: inv.role, status: 'invited', department: inv.department || undefined, invitedAt: at, lastActiveAt: null }));
    ds.members.push(...invited);
    for (const m of invited) audit(orgId, { entity: 'user', entityId: m.id, action: 'user_invited', summary: `invited ${m.name} (${m.email}) as ${ROLE_LABEL[m.role]}.` });
    const links = invited.map((m) => ({ email: m.email, url: `${window.location.origin}/invitation?token=demo-${m.id}` }));
    return mockDelay({ invited: clone(invited), links, emailSent: false }, 400);
  },

  /** Changes a member's default role and/or custom role. `customRoleId` undefined keeps the current custom role; null removes it. */
  async changeRole(orgId: string, memberId: string, role?: OrganisationRole, customRoleId?: string | null): Promise<OrganisationMember> {
    if (role !== undefined && !(role in ROLE_LABEL)) throw invalid('Choose a role.');
    const ds = getDataset(orgId);
    const m = ds.members.find((x) => x.id === memberId);
    if (!m) throw notFound('User');
    const before = withCustomRoles(orgId, [m])[0]!;
    const fromLabel = before.customRole?.name ?? ROLE_LABEL[before.role];
    const updated = await mockAccessService.assignRole(orgId, memberId, { role, customRoleId });
    const toLabel = updated.customRole?.name ?? ROLE_LABEL[updated.role];
    if (fromLabel !== toLabel) audit(orgId, { entity: 'user', entityId: m.id, action: 'role_changed', summary: `changed ${m.name}’s role from ${fromLabel} to ${toLabel}.`, changes: [{ field: 'Role', from: fromLabel, to: toLabel }] });
    return updated;
  },

  async setStatus(orgId: string, memberId: string, status: 'active' | 'deactivated'): Promise<OrganisationMember> {
    requirePermission('users.deactivate');
    const ds = getDataset(orgId);
    const m = ds.members.find((x) => x.id === memberId);
    if (!m) throw notFound('User');
    if (m.email === currentEmail()) throw conflict('You cannot deactivate your own account.');
    if (status === 'deactivated') {
      if (m.role === 'organisation_admin' && m.status === 'active' && fullAdministrators(orgId).some((a) => a.id === m.id) && fullAdministrators(orgId).length <= 1) throw conflict('An organisation needs at least one active administrator.');
      if (m.status === 'deactivated') return clone(m);
      const was = m.status;
      m.status = 'deactivated';
      audit(orgId, { entity: 'user', entityId: m.id, action: 'user_deactivated', summary: was === 'invited' ? `withdrew the invitation for ${m.name}.` : `deactivated ${m.name}. Their sessions end at the next request.` });
    } else {
      if (m.status !== 'deactivated') return clone(m);
      assertCapacity(orgId, { users: 1 });
      m.status = m.lastActiveAt ? 'active' : 'invited';
      audit(orgId, { entity: 'user', entityId: m.id, action: 'updated', summary: `reactivated ${m.name}.` });
    }
    return mockDelay(clone(m), 250);
  },
};

export interface AuditQuery {
  entity?: string;
  action?: string;
  actor?: string;
  q?: string;
  from?: string;
  to?: string;
}

export const mockAuditService = {
  /** The organisation's audit trail. Read-only: there is no way to change or delete entries. */
  async list(orgId: string, q: AuditQuery = {}): Promise<(AuditEvent & { target: string })[]> {
    requirePermission('audit.read');
    const ds = getDataset(orgId);
    const text = q.q?.trim().toLowerCase();
    const rows = ds.audit
      .filter((e) => (!q.entity || e.entity === q.entity) && (!q.action || e.action === q.action) && (!q.actor || e.actor === q.actor))
      .filter((e) => (!q.from || e.at.slice(0, 10) >= q.from) && (!q.to || e.at.slice(0, 10) <= q.to))
      .map((e) => ({ ...clone(e), target: auditTarget(ds, e) }))
      .filter((e) => !text || `${e.actor} ${e.summary} ${e.target}`.toLowerCase().includes(text));
    return mockDelay(rows, 200);
  },
};

// =====================================================================
// Support tickets and help centre (organisation side)
// =====================================================================

const TICKET_STATUS_LABEL: Record<TicketStatus, string> = { open: 'Open', assigned: 'Assigned', in_progress: 'In progress', waiting_for_customer: 'Waiting for customer', escalated: 'Escalated', resolved: 'Resolved', closed: 'Closed' };
export type TicketPatch = { status?: TicketStatus; assigneeId?: string | null; priority?: TicketPriority; resolution?: string; note?: string };
export interface StaffMember {
  id: string;
  name: string;
  email: string;
  role: PlatformStaffRole | null;
}
export interface StaffAccount extends StaffMember {
  roleLabel: string;
  status: 'invited' | 'active' | 'deactivated';
  lastSignInAt: string | null;
}

const STAFF_KEY = 'chengeta.demo.platformStaff';
function staffList(): MockStaff[] {
  try {
    const raw = window.localStorage.getItem(STAFF_KEY);
    if (raw) return JSON.parse(raw) as MockStaff[];
  } catch {
    // fall through to the defaults
  }
  return structuredClone(MOCK_STAFF);
}
function saveStaff(list: MockStaff[]) {
  window.localStorage.setItem(STAFF_KEY, JSON.stringify(list));
}
function staffAccount(x: MockStaff): StaffAccount {
  return { id: x.id, name: `${x.firstName} ${x.lastName}`, email: x.email, role: x.role, roleLabel: PLATFORM_ROLE_LABEL[x.role], status: x.status, lastSignInAt: null };
}
function staffReason(reason: string): string {
  const r = reason.trim();
  if (r.length < 10 || r.length > 500) throw invalid('Give a reason (10–500 characters). It is kept in the platform audit log.', { reason: ['Give a reason (at least 10 characters).'] });
  return r;
}
const TICKET_REOPEN_MS = TICKET_REOPEN_DAYS * 86_400_000;

/** What a customer sees: internal notes removed, reopen eligibility computed. */
function customerView(t: SupportTicket): SupportTicket {
  const c = clone(t);
  c.comments = c.comments.filter((x) => !x.internal);
  c.canReopen = c.status === 'resolved' && !!c.resolvedAt && Date.now() - new Date(c.resolvedAt).getTime() <= TICKET_REOPEN_MS;
  return c;
}

function validateAttachments(list: TicketAttachment[]): TicketAttachment[] {
  if (list.length > 5) throw invalid('Attach at most 5 files.');
  for (const a of list) if (a.sizeBytes > 10 * 1024 * 1024) throw invalid(`${a.name} is larger than 10 MB.`);
  return list.map((a) => ({ id: newId('att'), name: a.name.slice(0, 180), sizeBytes: a.sizeBytes, mimeType: a.mimeType }));
}

function findTicket(id: string, orgId?: string): SupportTicket {
  const t = platform().tickets.find((x) => x.id === id && (!orgId || x.organisationId === orgId));
  if (!t) throw notFound('Ticket');
  return t;
}

function ticketEvent(t: SupportTicket, summary: string) {
  t.history.unshift({ id: newId('the'), at: nowIso(), actor: actorName(), summary });
  t.updatedAt = nowIso();
}

export const mockSupportService = {
  async articles(): Promise<KnowledgeArticle[]> {
    return mockDelay(clone(KNOWLEDGE_BASE), 120);
  },
  async list(orgId: string): Promise<SupportTicket[]> {
    assertMember(orgId);
    return mockDelay(platform().tickets.filter((t) => t.organisationId === orgId).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(customerView), 200);
  },
  async create(orgId: string, input: NewTicketInput): Promise<SupportTicket> {
    requirePermission('support.write');
    const errors: Record<string, string[]> = {};
    if (input.subject.trim().length < 5) errors.subject = ['Describe the issue in a few words (at least 5 characters).'];
    if (input.description.trim().length < 20) errors.description = ['Give some detail (at least 20 characters).'];
    if (Object.keys(errors).length) throw invalid('Check the highlighted fields.', errors);
    const p = platform();
    p.counters.ticket += 1;
    const at = nowIso();
    const t: SupportTicket = {
      id: newId('tkt'),
      number: `SUP-${String(p.counters.ticket).padStart(4, '0')}`,
      organisationId: orgId,
      organisationName: organisationOf(orgId).name,
      subject: input.subject.trim(),
      category: input.category,
      priority: input.priority,
      status: 'open',
      createdBy: actorName(),
      createdAt: at,
      updatedAt: at,
      assignee: null,
      comments: [{ id: newId('tc'), author: actorName(), side: 'customer', text: input.description.trim(), at, attachments: validateAttachments(input.attachments) }],
      history: [{ id: newId('the'), at, actor: actorName(), summary: 'Opened the ticket.' }],
      resolution: null,
    };
    p.tickets.unshift(t);
    audit(orgId, { entity: 'ticket', entityId: t.id, action: 'created', summary: `opened support ticket ${t.number}: ${t.subject}.` });
    savePlatform();
    return mockDelay(clone(t), 350);
  },
  async comment(orgId: string, ticketId: string, text: string, attachments: TicketAttachment[]): Promise<SupportTicket> {
    requirePermission('support.write');
    const t = findTicket(ticketId, orgId);
    if (t.status === 'closed' || t.status === 'resolved') throw conflict('This ticket is resolved or closed. Reopen it, or open a new ticket and mention this one.');
    if (text.trim().length < 2) throw invalid('Write a reply.', { text: ['Write a reply.'] });
    t.comments.push({ id: newId('tc'), author: actorName(), side: 'customer', text: text.trim(), at: nowIso(), attachments: validateAttachments(attachments) });
    if (t.status === 'waiting_for_customer') {
      t.status = t.assigneeId || t.assignee ? 'in_progress' : 'open';
      ticketEvent(t, 'Customer replied.');
    } else ticketEvent(t, 'Customer replied.');
    savePlatform();
    return mockDelay(customerView(t), 250);
  },
  async reopen(orgId: string, ticketId: string, reason: string): Promise<SupportTicket> {
    requirePermission('support.write');
    const t = findTicket(ticketId, orgId);
    if (!customerView(t).canReopen) throw conflict(`Only tickets resolved in the last ${TICKET_REOPEN_DAYS} days can be reopened. Open a new ticket instead.`);
    if (reason.trim().length < 5) throw invalid('Say why the issue is not resolved.', { reason: ['Say why the issue is not resolved.'] });
    t.comments.push({ id: newId('tc'), author: actorName(), side: 'customer', text: reason.trim(), at: nowIso(), attachments: [] });
    t.status = t.assigneeId || t.assignee ? 'assigned' : 'open';
    t.resolvedAt = null;
    ticketEvent(t, 'Reopened by the customer.');
    savePlatform();
    return mockDelay(customerView(t), 250);
  },
  async close(orgId: string, ticketId: string): Promise<SupportTicket> {
    requirePermission('support.write');
    const t = findTicket(ticketId, orgId);
    if (t.status === 'closed') throw conflict('This ticket is already closed.');
    t.status = 'closed';
    ticketEvent(t, `Closed by the customer.`);
    savePlatform();
    return mockDelay(customerView(t), 200);
  },
};

// =====================================================================
// Support access (organisation side)
// =====================================================================

export const mockSupportAccessService = {
  async list(orgId: string): Promise<{ requests: SupportAccessRequest[]; grants: SupportGrant[]; allowRequests: boolean }> {
    requireOrgAdmin();
    const p = platform();
    return mockDelay(
      clone({
        requests: p.accessRequests.filter((r) => r.organisationId === orgId).sort((a, b) => b.at.localeCompare(a.at)),
        grants: p.grants.filter((g) => g.organisationId === orgId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
        allowRequests: getDataset(orgId).settings.allowSupportAccessRequests,
      }),
      200,
    );
  },
  /** Grants read-only access to the requester, for at most 72 hours. */
  async decide(orgId: string, requestId: string, decision: 'grant' | 'decline', opts: { hours: number; scope: SupportAccessScope }): Promise<void> {
    requireOrgAdmin();
    const p = platform();
    const r = p.accessRequests.find((x) => x.id === requestId && x.organisationId === orgId);
    if (!r) throw notFound('Request');
    if (r.status !== 'pending') throw conflict('This request has already been decided.');
    const at = nowIso();
    Object.assign(r, { status: decision === 'grant' ? 'granted' : 'declined', decidedBy: actorName(), decidedAt: at });
    if (decision === 'decline') {
      audit(orgId, { entity: 'organisation', entityId: orgId, action: 'support_access_revoked', summary: `declined a CHENGETA support access request from ${r.requestedBy}.` });
      logPlatform('support_access_declined', orgId, `${organisationOf(orgId).name} declined the access request from ${r.requestedBy}.`);
    } else {
      if (!Number.isInteger(opts.hours) || opts.hours < 1 || opts.hours > 72) throw invalid('Choose between 1 and 72 hours.');
      const staff = r.requestedBy;
      const g: SupportGrant = {
        id: newId('grt'),
        organisationId: orgId,
        organisationName: organisationOf(orgId).name,
        platformUser: staff,
        platformUserEmail: r.requestedByEmail,
        reason: r.reason,
        scope: opts.scope,
        grantedBy: actorName(),
        createdAt: at,
        expiresAt: new Date(Date.now() + opts.hours * 3_600_000).toISOString(),
        revokedAt: null,
      };
      p.grants.unshift(g);
      audit(orgId, { entity: 'organisation', entityId: orgId, action: 'support_access_granted', summary: `granted ${staff} of CHENGETA support read-only access to ${opts.scope === 'metadata' ? 'records but not document files' : 'records and document files'} for ${opts.hours} hour${opts.hours === 1 ? '' : 's'}.` });
      logPlatform('support_access_granted', orgId, `${organisationOf(orgId).name} granted ${staff} ${opts.hours} h of ${opts.scope === 'metadata' ? 'records-only' : 'records and documents'} access.`);
    }
    savePlatform();
    await mockDelay(null, 250);
  },
  async revoke(orgId: string, grantId: string): Promise<void> {
    requireOrgAdmin();
    const g = platform().grants.find((x) => x.id === grantId && x.organisationId === orgId);
    if (!g) throw notFound('Grant');
    if (g.revokedAt) throw conflict('This access has already been revoked.');
    g.revokedAt = nowIso();
    audit(orgId, { entity: 'organisation', entityId: orgId, action: 'support_access_revoked', summary: `revoked CHENGETA support access for ${g.platformUser}.` });
    logPlatform('support_access_revoked', orgId, `${organisationOf(orgId).name} revoked access for ${g.platformUser}.`);
    savePlatform();
    await mockDelay(null, 200);
  },
};

// =====================================================================
// Platform administration (CHENGETA staff)
// =====================================================================

function modulesUsed(orgId: string): ModuleKey[] {
  const ds = getDataset(orgId);
  const used: ModuleKey[] = [];
  if (ds.vehicles.length) used.push('vehicles');
  if (ds.drivers.length) used.push('drivers');
  if (ds.documents.length) used.push('documents');
  if (ds.alerts.length) used.push('renewals');
  if (ds.claims.length) used.push('insurance');
  if (ds.transactions.length) used.push('tolls');
  if (ds.inspections.length) used.push('inspections');
  if (ds.workflows.length) used.push('workflows');
  if (ds.exchangeRates.length) used.push('finance');
  if (ds.audit.some((a) => a.entity === 'report')) used.push('reports');
  if ((ds.integrations ?? []).some((i) => i.status !== 'not_configured')) used.push('integrations');
  return used;
}

function platformOverview(): PlatformOverview {
  const p = platform();
  const now = new Date();
  const organisations = p.organisations.map((o) => {
    const ds = getDataset(o.id);
    const sub = p.subscriptions[o.id]!;
    const plan = planByCode(sub.planCode);
    const ints = integrationsOf(o.id);
    return {
      id: o.id,
      name: o.name,
      shortName: o.shortName,
      industry: o.industry,
      city: o.city,
      createdAt: o.createdAt,
      accountStatus: p.accountStatus[o.id] ?? 'active',
      planName: plan.name,
      subscriptionStatus: sub.status,
      trialEndsAt: sub.trialEndsAt,
      vehicles: ds.vehicles.length,
      maxVehicles: effectiveTerms(plan, sub.customTerms).includedVehicles,
      users: ds.members.filter((m) => m.status !== 'deactivated').length,
      maxUsers: effectiveTerms(plan, sub.customTerms).includedUsers,
      lastActivityAt: ds.audit[0]?.at ?? null,
      modulesUsed: modulesUsed(o.id),
      openTickets: p.tickets.filter((t) => t.organisationId === o.id && !['resolved', 'closed'].includes(t.status)).length,
      integrationsConnected: ints.filter((i) => i.status === 'connected').length,
      integrationsTotal: ints.length,
      outstandingInvoices: p.invoices.filter((i) => i.organisationId === o.id && ['issued', 'overdue', 'payment_reported', 'partially_paid'].includes(i.status)).length,
      onboardingComplete: !ds.settings.onboarding || !!ds.settings.onboarding.completedAt,
    };
  });
  const allInts = p.organisations.flatMap((o) => integrationsOf(o.id));
  const keys = [...new Set(allInts.map((i) => i.key))];
  const thirty = now.getTime() - 30 * 86_400_000;
  return clone({
    organisations,
    plans: p.plans,
    health: [
      { id: 'web', name: 'Web application', status: 'ok', detail: 'This page loaded and is responding.' },
      { id: 'api', name: 'API and database', status: 'demonstration', detail: 'Demonstration mode runs without the API. With the API deployed, /health/ready reports the database check here.' },
      { id: 'storage', name: 'Document storage', status: 'demonstration', detail: 'Files are not stored in demonstration mode.' },
      { id: 'email', name: 'Email delivery', status: 'not_configured', detail: 'No email provider is connected. Invitations and password resets are not sent.' },
      { id: 'scanner', name: 'Malware scanning', status: 'not_configured', detail: 'No scanner is connected. Uploads show “scan not configured”.' },
      { id: 'payments', name: 'Payment providers', status: p.providers.some((x) => x.mode === 'live') ? 'ok' : 'demonstration', detail: p.providers.some((x) => x.mode === 'live') ? 'At least one provider is live.' : 'No provider is live. Only the demonstration simulator runs; no real money moves.' },
    ],
    moduleAdoption: ALL_MODULES.map((m) => ({ module: m, organisations: organisations.filter((o) => o.modulesUsed.includes(m)).length })),
    integrationStatus: keys.map((key) => {
      const list = allInts.filter((i) => i.key === key);
      const counts: Record<string, number> = {};
      list.forEach((i) => (counts[i.status] = (counts[i.status] ?? 0) + 1));
      return { key, name: list[0]!.name, counts };
    }),
    supportActivity: {
      open: p.tickets.filter((t) => ['open', 'assigned', 'in_progress', 'escalated'].includes(t.status)).length,
      awaitingCustomer: p.tickets.filter((t) => t.status === 'waiting_for_customer').length,
      resolvedLast30Days: p.tickets.filter((t) => t.status === 'resolved' && new Date(t.updatedAt).getTime() >= thirty).length,
      urgent: p.tickets.filter((t) => t.priority === 'urgent' && !['resolved', 'closed'].includes(t.status)).length,
    },
    invoices: [...p.invoices].sort((a, b) => b.issuedAt.localeCompare(a.issuedAt)),
    manualPaymentInstructions: p.manualPaymentInstructions,
  });
}

export const mockPlatformService = {
  async overview(): Promise<PlatformOverview> {
    requirePlatformAdmin();
    return mockDelay(platformOverview(), 250);
  },

  async setAccountStatus(orgId: string, status: AccountStatus, reason: string): Promise<PlatformOverview> {
    requirePlatformPermission('platform:organisations:status');
    organisationOf(orgId);
    if (reason.trim().length < 5) throw invalid('Give a reason.', { reason: ['Give a reason.'] });
    const p = platform();
    if ((p.accountStatus[orgId] ?? 'active') === status) throw conflict(`The account is already ${status}.`);
    p.accountStatus[orgId] = status;
    const sub = subscriptionOf(orgId);
    if (status === 'suspended') sub.status = 'suspended';
    else if (sub.status === 'suspended') sub.status = sub.trialEndsAt ? 'trialing' : 'active';
    p.subscriptionEvents.unshift({ id: newId('sev'), organisationId: orgId, at: nowIso(), actor: actorName(), type: status === 'suspended' ? 'suspended' : 'reactivated', summary: `${status === 'suspended' ? 'Account suspended' : 'Account reactivated'} by CHENGETA: ${reason.trim()}.` });
    logPlatform(status === 'suspended' ? 'account_suspended' : 'account_reactivated', orgId, `${status === 'suspended' ? 'Suspended' : 'Reactivated'} ${organisationOf(orgId).name}: ${reason.trim()}.`);
    savePlatform();
    return mockDelay(platformOverview(), 250);
  },

  async tickets(): Promise<SupportTicket[]> {
    requirePlatformAdmin();
    return mockDelay(clone([...platform().tickets].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))), 200);
  },

  async updateTicket(ticketId: string, patch: TicketPatch): Promise<SupportTicket> {
    requirePlatformPermission('platform:support:manage');
    const t = findTicket(ticketId);
    if (patch.assigneeId !== undefined && patch.assigneeId !== (t.assigneeId ?? null)) {
      if (patch.assigneeId) {
        const staff = staffList().find((x) => x.id === patch.assigneeId && x.status === 'active' && platformRoleHas(x.role, 'platform:support:manage'));
        if (!staff) throw invalid('Choose an active CHENGETA support staff member.');
        ticketEvent(t, `${t.assigneeId ? 'Reassigned' : 'Assigned'} to ${staff.firstName} ${staff.lastName}.`);
        t.assigneeId = staff.id;
        t.assignee = `${staff.firstName} ${staff.lastName}`;
        if (t.status === 'open') t.status = 'assigned';
      } else {
        t.assigneeId = null;
        t.assignee = null;
        ticketEvent(t, 'Unassigned.');
      }
    }
    if (patch.priority && patch.priority !== t.priority) {
      ticketEvent(t, `Priority changed to ${patch.priority}.`);
      t.priority = patch.priority;
    }
    if (patch.status && patch.status !== t.status) {
      if (patch.status === 'resolved' && !(patch.resolution ?? t.resolution)?.trim()) throw invalid('Describe the resolution.', { resolution: ['Describe the resolution.'] });
      if (patch.status === 'escalated' && !patch.note?.trim()) throw invalid('Say why the ticket is escalated.', { note: ['Say why the ticket is escalated.'] });
      if (patch.status === 'assigned' && !t.assigneeId) throw invalid('Choose who the ticket is assigned to.');
      if (patch.resolution) t.resolution = patch.resolution.trim();
      if (patch.status === 'resolved') t.resolvedAt = nowIso();
      if (patch.status === 'escalated') {
        t.escalatedAt = nowIso();
        t.comments.push({ id: newId('tc'), author: actorName(), side: 'support', text: `Escalated: ${patch.note!.trim()}`, at: nowIso(), attachments: [], internal: true });
      }
      t.status = patch.status;
      ticketEvent(t, `Status changed to ${TICKET_STATUS_LABEL[patch.status]}.`);
    }
    savePlatform();
    return mockDelay(clone(t), 200);
  },

  async replyToTicket(ticketId: string, text: string, awaitCustomer: boolean, internal = false): Promise<SupportTicket> {
    requirePlatformPermission('platform:support:manage');
    const t = findTicket(ticketId);
    if (text.trim().length < 2) throw invalid('Write a reply.', { text: ['Write a reply.'] });
    if (t.status === 'closed') throw conflict('This ticket is closed.');
    t.comments.push({ id: newId('tc'), author: actorName(), side: 'support', text: text.trim(), at: nowIso(), attachments: [], internal });
    if (!internal) {
      t.firstResponseAt ??= nowIso();
      if (awaitCustomer) t.status = 'waiting_for_customer';
      else if (t.status === 'open' || t.status === 'assigned') t.status = 'in_progress';
    }
    ticketEvent(t, internal ? 'Support added an internal note.' : awaitCustomer ? 'Support replied and is waiting for the customer.' : 'Support replied.');
    savePlatform();
    return mockDelay(clone(t), 250);
  },

  /** Asks a customer for access. Nothing is granted until their administrator decides. */
  async requestAccess(orgId: string, reason: string): Promise<SupportAccessRequest> {
    requirePlatformPermission('platform:support_access:request');
    const org = organisationOf(orgId);
    if (reason.trim().length < 10) throw invalid('Explain why access is needed (at least 10 characters).', { reason: ['Explain why access is needed.'] });
    if (!getDataset(orgId).settings.allowSupportAccessRequests) throw conflict(`${org.name} does not accept support access requests.`);
    const s = readMockSession()!;
    const p = platform();
    if (p.accessRequests.some((r) => r.organisationId === orgId && r.status === 'pending' && r.requestedBy === actorName())) throw conflict('You already have a pending request for this organisation.');
    const r: SupportAccessRequest = { id: newId('sar'), organisationId: orgId, organisationName: org.name, requestedBy: actorName(), requestedByEmail: s.user.email, reason: reason.trim(), at: nowIso(), status: 'pending' };
    p.accessRequests.unshift(r);
    getDataset(orgId).audit.unshift({ id: newId('aud'), organisationId: orgId, entity: 'organisation', entityId: orgId, vehicleId: null, driverId: null, action: 'support_access_requested', summary: `requested support access: ${r.reason}`, actor: r.requestedBy, actorRole: 'CHENGETA Support', at: r.at });
    logPlatform('support_access_requested', orgId, `Requested access to ${org.name}: ${r.reason}`);
    savePlatform();
    return mockDelay(clone(r), 250);
  },

  async accessRequests(): Promise<{ requests: SupportAccessRequest[]; grants: SupportGrant[] }> {
    requirePlatformAdmin();
    const p = platform();
    return mockDelay(clone({ requests: p.accessRequests, grants: p.grants }), 150);
  },

  /** The signed-in staff member's role and what it allows (the API enforces the same matrix). */
  async me(): Promise<{ role: PlatformStaffRole; label: string; permissions: readonly PlatformPermission[] }> {
    requirePlatformAdmin();
    const role = readMockSession()!.user.platformRole as PlatformStaffRole;
    return mockDelay({ role, label: PLATFORM_ROLE_LABEL[role], permissions: PLATFORM_ROLE_PERMISSIONS[role] }, 50);
  },

  async staff(): Promise<StaffMember[]> {
    requirePlatformPermission('platform:support:read');
    return mockDelay(staffList().filter((x) => x.status === 'active').map((x) => ({ id: x.id, name: `${x.firstName} ${x.lastName}`, email: x.email, role: x.role })), 100);
  },

  async users(): Promise<StaffAccount[]> {
    requirePlatformPermission('platform:users:manage');
    return mockDelay(staffList().map(staffAccount), 120);
  },

  async createUser(input: { email: string; firstName: string; lastName: string; role: PlatformStaffRole; reason: string }): Promise<{ id: string; email: string; role: PlatformStaffRole; setPasswordUrl: string | null; emailSent: false }> {
    requirePlatformPermission('platform:users:manage');
    const why = staffReason(input.reason);
    const email = input.email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw invalid('Enter a valid email address.', { email: ['Enter a valid email address.'] });
    if (!input.firstName.trim() || !input.lastName.trim()) throw invalid('Enter the person’s name.');
    const list = staffList();
    if (list.some((x) => x.email === email)) throw conflict('An account with this email already exists.');
    const u: MockStaff = { id: newId('stf'), firstName: input.firstName.trim(), lastName: input.lastName.trim(), email, role: input.role, status: 'invited' };
    saveStaff([...list, u]);
    logPlatform('platform_user_created', null, `Created staff account ${email} as ${PLATFORM_ROLE_LABEL[input.role]}: ${why}`);
    savePlatform();
    // Demonstration: no email is sent and no password link exists.
    return mockDelay({ id: u.id, email, role: u.role, setPasswordUrl: null, emailSent: false as const }, 200);
  },

  async updateUser(id: string, patch: { role?: PlatformStaffRole; status?: 'active' | 'deactivated' }, reason: string): Promise<void> {
    requirePlatformPermission('platform:users:manage');
    const why = staffReason(reason);
    const list = staffList();
    const u = list.find((x) => x.id === id);
    if (!u) throw notFound('Staff account');
    if (u.email === readMockSession()?.user.email) throw new ApiError(403, { code: 'forbidden', message: 'You cannot change your own staff account. Ask another super administrator.' });
    if (patch.status === 'active' && u.status === 'invited') throw conflict('This person has not set their password yet.');
    const losesSuper = u.role === 'super_admin' && u.status === 'active' && ((patch.role && patch.role !== 'super_admin') || patch.status === 'deactivated');
    if (losesSuper && list.filter((x) => x.role === 'super_admin' && x.status === 'active').length <= 1) throw conflict('At least one active super administrator must remain.');
    Object.assign(u, patch.role ? { role: patch.role } : {}, patch.status ? { status: patch.status } : {});
    saveStaff(list);
    logPlatform('platform_user_changed', null, `Changed staff account ${u.email}: ${[patch.role && `role ${PLATFORM_ROLE_LABEL[patch.role]}`, patch.status && `status ${patch.status}`].filter(Boolean).join(', ')}. Reason: ${why}`);
    savePlatform();
    await mockDelay(null, 150);
  },

  /** Finance could not find the reported transfer: the invoice goes back to awaiting payment. */
  async rejectPaymentReport(invoiceId: string, reason: string): Promise<void> {
    requirePlatformPermission('platform:billing:manage');
    const why = staffReason(reason);
    const inv = platform().invoices.find((i) => i.id === invoiceId);
    if (!inv) throw notFound('Invoice');
    if (inv.status !== 'payment_reported') throw conflict('No reported payment is waiting on this invoice.');
    inv.status = inv.paidMinor > 0 ? 'partially_paid' : inv.dueDate < nowIso().slice(0, 10) ? 'overdue' : 'issued';
    audit(inv.organisationId, { entity: 'invoice', entityId: inv.id, action: 'payment_not_matched', summary: `CHENGETA could not match the reported payment ${inv.paymentReference ?? ''} for invoice ${inv.number}: ${why}` });
    logPlatform('invoice_report_rejected', inv.organisationId, `Could not match reported payment on ${inv.number}: ${why}`);
    savePlatform();
    await mockDelay(null, 150);
  },

  async auditLog(): Promise<PlatformAuditEntry[]> {
    requirePlatformAdmin();
    return mockDelay(clone(platform().platformAudit), 150);
  },
};
