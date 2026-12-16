/**
 * DEMONSTRATION commercial administration for CHENGETA staff: plans and
 * prices, commercial settings and service fees, customer agreements,
 * CHENGETA invoices, credit notes, payment providers, settlements and
 * platform-level payment reports.
 *
 * Every pricing change is versioned and recorded. Issued invoices keep the
 * lines and prices they were issued with; nothing here rewrites them.
 * Staff see payment records (amounts, references, statuses) needed to run
 * billing and settlements; they do not gain access to customer documents.
 */
import { TIERED_FEATURES } from '@/domain/access';
import type { Currency } from '@/types/compliance';
import type { CommercialSettings, CreditNote, CustomTerms, Invoice, InvoiceLine, PlanCode, PlanConfig, PlanConfigInput, PricingChange, ServiceFee } from '@/types/commercial';
import type { Beneficiary, LedgerEntry, PaymentProvider, PaymentRequest, PaymentTransaction, ProviderMode, RefundRecord, SettlementBatch, WebhookEvent } from '@/types/payments';
import { ApiError } from '@/services/api/errors';
import { addPeriod, ALL_MODULES, formatMinorAmount } from '@/domain/entitlements';
import { ledgerBalances } from '@/domain/payments/ledger';
import { PROVIDER_MODE_LABEL, modeBlocker } from '@/domain/payments/providers';
import { mockDelay } from './delay';
import { newId } from './db';
import {
  actorName,
  confirmInvoicePayment,
  invoiceBalance,
  issueInvoice,
  logPlatform,
  nextNumber,
  organisationOf,
  platform,
  postLedger,
  requirePlatformAdmin,
  requirePlatformPermission,
  savePlatform,
  subscriptionLines,
  subscriptionOf,
} from './platformStore';

const invalid = (message: string, details?: Record<string, string[]>) => new ApiError(422, { code: 'validation_error', message, details });
const notFound = (what: string) => new ApiError(404, { code: 'not_found', message: `${what} was not found.` });
const conflict = (message: string, code = 'conflict') => new ApiError(409, { code, message });
const nowIso = () => new Date().toISOString();
const clone = <T>(v: T): T => structuredClone(v);
const money = (v: number | null, c: Currency = 'USD') => (v == null ? 'not set' : formatMinorAmount(v, c));

export interface CommercialAdminView {
  plans: PlanConfig[];
  settings: CommercialSettings;
  pricingChanges: PricingChange[];
  customTerms: { organisationId: string; organisationName: string; planCode: PlanCode; terms: CustomTerms | null }[];
  invoices: Invoice[];
  creditNotes: CreditNote[];
  manualPaymentInstructions: string | null;
}

export interface PaymentsAdminView {
  providers: PaymentProvider[];
  beneficiaries: Beneficiary[];
  transactions: (PaymentTransaction & { organisationName: string })[];
  paymentRequests: (Pick<PaymentRequest, 'id' | 'reference' | 'organisationId' | 'kind' | 'beneficiaryName' | 'settlement' | 'amountMinor' | 'paidMinor' | 'refundedMinor' | 'currency' | 'status' | 'createdAt'> & { organisationName: string })[];
  webhookEvents: WebhookEvent[];
  refunds: RefundRecord[];
  settlements: SettlementBatch[];
  /** Platform-wide ledger balances by ledger and currency. Currencies are never combined. */
  balances: ReturnType<typeof ledgerBalances>;
  ledger: LedgerEntry[];
  /** Confirmed provider payments not yet in a settlement batch. */
  unsettled: (PaymentTransaction & { organisationName: string })[];
}

function recordChange(subject: string, version: number, changes: PricingChange['changes'], reason: string) {
  if (!changes.length) return;
  const p = platform();
  p.pricingChanges.unshift({ id: newId('prc'), at: nowIso(), actor: actorName(), subject, version, changes, reason });
  logPlatform('pricing_changed', null, `${subject} changed (version ${version}): ${changes.map((c) => `${c.field} ${c.from} → ${c.to}`).join('; ')}. Reason: ${reason}`);
}

function diff<T extends object>(before: T, after: T, fields: { key: keyof T; label: string; fmt?: (v: unknown) => string }[]) {
  const out: PricingChange['changes'] = [];
  for (const f of fields) {
    const a = before[f.key];
    const b = after[f.key];
    if (JSON.stringify(a) === JSON.stringify(b)) continue;
    const fmt = f.fmt ?? ((v: unknown) => (v == null ? 'not set' : Array.isArray(v) ? v.join(', ') || 'none' : String(v)));
    out.push({ field: f.label, from: fmt(a), to: fmt(b) });
  }
  return out;
}

function nonNegInt(v: number | null, field: string, errors: Record<string, string[]>, allowNull = true) {
  if (v == null) {
    if (!allowNull) errors[field] = ['Required.'];
    return;
  }
  if (!Number.isInteger(v) || v < 0) errors[field] = ['Enter a whole, non-negative amount.'];
}

function adminView(): CommercialAdminView {
  const p = platform();
  return clone({
    plans: p.plans,
    settings: p.commercial,
    pricingChanges: p.pricingChanges,
    customTerms: p.organisations.map((o) => {
      const sub = subscriptionOf(o.id);
      return { organisationId: o.id, organisationName: o.name, planCode: sub.planCode, terms: sub.customTerms };
    }),
    invoices: [...p.invoices].sort((a, b) => b.issuedAt.localeCompare(a.issuedAt)),
    creditNotes: p.creditNotes,
    manualPaymentInstructions: p.manualPaymentInstructions,
  });
}

function findInvoice(id: string): Invoice {
  const inv = platform().invoices.find((i) => i.id === id);
  if (!inv) throw notFound('Invoice');
  return inv;
}

/** Sensitive administrative actions carry a recorded reason (10–500 characters), as on the server. */
function requireReason(reason: string): string {
  const r = reason.trim();
  if (r.length < 10 || r.length > 500) throw invalid('Give a reason for this change (10–500 characters). It is kept in the audit log.', { reason: ['Give a reason (at least 10 characters).'] });
  return r;
}

const orgName = (id: string) => platform().organisations.find((o) => o.id === id)?.name ?? id;

export const mockCommercialAdminService = {
  async view(): Promise<CommercialAdminView> {
    requirePlatformAdmin();
    return mockDelay(adminView(), 200);
  },

  /** Changes a plan. Bumps its version; invoices already issued keep their own copy of the prices. */
  async updatePlan(code: PlanCode, input: PlanConfigInput, reason: string): Promise<CommercialAdminView> {
    requirePlatformPermission('platform:pricing:manage');
    const why = requireReason(reason);
    const p = platform();
    const plan = p.plans.find((x) => x.code === code);
    if (!plan) throw notFound('Plan');
    const errors: Record<string, string[]> = {};
    if (input.name.trim().length < 2) errors.name = ['Name the plan.'];
    nonNegInt(input.monthlyPriceMinor, 'monthlyPriceMinor', errors, plan.customAgreement);
    nonNegInt(input.annualPriceMinor, 'annualPriceMinor', errors);
    nonNegInt(input.includedVehicles, 'includedVehicles', errors, plan.customAgreement);
    nonNegInt(input.includedUsers, 'includedUsers', errors, plan.customAgreement);
    nonNegInt(input.additionalVehicleMinor, 'additionalVehicleMinor', errors);
    if (input.onboardingFeeMinor !== undefined) nonNegInt(input.onboardingFeeMinor, 'onboardingFeeMinor', errors);
    if (input.features?.some((f) => !TIERED_FEATURES.includes(f))) errors.features = ['Unknown feature.'];
    if (!Number.isInteger(input.trialDays) || input.trialDays < 0 || input.trialDays > 90) errors.trialDays = ['Trial must be 0–90 days.'];
    if (!input.modules.length) errors.modules = ['Choose at least one module.'];
    if (input.modules.some((m) => !ALL_MODULES.includes(m))) errors.modules = ['Unknown module.'];
    if (Object.keys(errors).length) throw invalid('Check the highlighted fields.', errors);
    if (!input.active && Object.values(p.subscriptions).some((s) => s.planCode === code && s.status !== 'cancelled')) {
      // Allowed: retiring a plan stops new sign-ups; existing customers keep it.
    }
    const before = clone(plan);
    Object.assign(plan, {
      name: input.name.trim(),
      description: input.description.trim(),
      monthlyPriceMinor: input.monthlyPriceMinor,
      annualPriceMinor: input.annualPriceMinor,
      includedVehicles: input.includedVehicles,
      includedUsers: input.includedUsers,
      additionalVehicleMinor: input.additionalVehicleMinor,
      modules: [...input.modules],
      restrictions: input.restrictions.map((r) => r.trim()).filter(Boolean),
      trialDays: input.trialDays,
      active: input.active,
      onboardingFeeMinor: input.onboardingFeeMinor === undefined ? (plan.onboardingFeeMinor ?? null) : input.onboardingFeeMinor,
      features: input.features === undefined ? (plan.features ?? []) : [...new Set(input.features)],
    });
    const m = (v: unknown) => money(v as number | null, plan.currency);
    const changes = diff(before, plan, [
      { key: 'name', label: 'name' },
      { key: 'description', label: 'description' },
      { key: 'monthlyPriceMinor', label: 'monthly price', fmt: m },
      { key: 'annualPriceMinor', label: 'annual price', fmt: (v) => (v == null ? 'monthly × 12 less annual discount' : m(v)) },
      { key: 'includedVehicles', label: 'included vehicles' },
      { key: 'includedUsers', label: 'included users' },
      { key: 'additionalVehicleMinor', label: 'additional vehicle rate', fmt: (v) => (v == null ? 'hard limit' : m(v)) },
      { key: 'onboardingFeeMinor', label: 'onboarding fee', fmt: (v) => (v == null ? 'none' : m(v)) },
      { key: 'features', label: 'plan features' },
      { key: 'modules', label: 'modules' },
      { key: 'restrictions', label: 'restrictions' },
      { key: 'trialDays', label: 'trial days' },
      { key: 'active', label: 'available for new sign-ups', fmt: (v) => (v ? 'yes' : 'no') },
    ]);
    if (!changes.length) throw conflict('Nothing changed.');
    plan.version += 1;
    plan.updatedAt = nowIso();
    plan.updatedBy = actorName();
    recordChange(`${plan.name} plan`, plan.version, changes, why);
    savePlatform();
    return mockDelay(adminView(), 250);
  },

  async updateSettings(input: Pick<CommercialSettings, 'annualDiscountPercent' | 'paymentTermsDays'>, reason: string): Promise<CommercialAdminView> {
    requirePlatformPermission('platform:pricing:manage');
    const why = requireReason(reason);
    const errors: Record<string, string[]> = {};
    if (!Number.isFinite(input.annualDiscountPercent) || input.annualDiscountPercent < 0 || input.annualDiscountPercent > 50) errors.annualDiscountPercent = ['Use 0–50%.'];
    if (!Number.isInteger(input.paymentTermsDays) || input.paymentTermsDays < 0 || input.paymentTermsDays > 90) errors.paymentTermsDays = ['Use 0–90 days.'];
    if (Object.keys(errors).length) throw invalid('Check the highlighted fields.', errors);
    const s = platform().commercial;
    const before = clone(s);
    s.annualDiscountPercent = input.annualDiscountPercent;
    s.paymentTermsDays = input.paymentTermsDays;
    const changes = diff(before, s, [
      { key: 'annualDiscountPercent', label: 'annual discount', fmt: (v) => `${v}%` },
      { key: 'paymentTermsDays', label: 'payment terms', fmt: (v) => `${v} days` },
    ]);
    if (!changes.length) throw conflict('Nothing changed.');
    s.version += 1;
    s.updatedAt = nowIso();
    s.updatedBy = actorName();
    recordChange('Commercial settings', s.version, changes, why);
    savePlatform();
    return mockDelay(adminView(), 200);
  },

  async updateServiceFee(code: string, input: Pick<ServiceFee, 'name' | 'amountMinor' | 'unit' | 'active'>, reason: string): Promise<CommercialAdminView> {
    requirePlatformPermission('platform:pricing:manage');
    const why = requireReason(reason);
    const s = platform().commercial;
    const fee = s.serviceFees.find((f) => f.code === code);
    if (!fee) throw notFound('Service fee');
    const errors: Record<string, string[]> = {};
    if (input.name.trim().length < 3) errors.name = ['Name the service.'];
    nonNegInt(input.amountMinor, 'amountMinor', errors);
    if (input.active && input.amountMinor == null) errors.amountMinor = ['Set a price before making the service available.'];
    if (Object.keys(errors).length) throw invalid('Check the highlighted fields.', errors);
    const before = clone(fee);
    Object.assign(fee, { name: input.name.trim(), amountMinor: input.amountMinor, unit: input.unit, active: input.active });
    const changes = diff(before, fee, [
      { key: 'name', label: 'name' },
      { key: 'amountMinor', label: 'price', fmt: (v) => money(v as number | null, fee.currency) },
      { key: 'unit', label: 'unit' },
      { key: 'active', label: 'available', fmt: (v) => (v ? 'yes' : 'no') },
    ]);
    if (!changes.length) throw conflict('Nothing changed.');
    s.version += 1;
    s.updatedAt = nowIso();
    s.updatedBy = actorName();
    recordChange(`Service fee “${fee.name}”`, s.version, changes, why);
    savePlatform();
    return mockDelay(adminView(), 200);
  },

  /** Records the terms of a signed customer agreement. They apply from the next invoice. */
  async setCustomTerms(orgId: string, terms: Omit<CustomTerms, 'agreedBy' | 'agreedAt'> | null, reason: string): Promise<CommercialAdminView> {
    requirePlatformPermission('platform:subscriptions:manage');
    const why = requireReason(reason);
    const org = organisationOf(orgId);
    const sub = subscriptionOf(orgId);
    if (terms) {
      const errors: Record<string, string[]> = {};
      if (terms.agreementReference.trim().length < 3) errors.agreementReference = ['Enter the signed agreement’s reference.'];
      nonNegInt(terms.monthlyPriceMinor, 'monthlyPriceMinor', errors);
      nonNegInt(terms.annualPriceMinor, 'annualPriceMinor', errors);
      nonNegInt(terms.includedVehicles, 'includedVehicles', errors);
      nonNegInt(terms.includedUsers, 'includedUsers', errors);
      nonNegInt(terms.additionalVehicleMinor, 'additionalVehicleMinor', errors);
      if (!Number.isFinite(terms.discountPercent) || terms.discountPercent < 0 || terms.discountPercent > 100) errors.discountPercent = ['Use 0–100%.'];
      if (Object.keys(errors).length) throw invalid('Check the highlighted fields.', errors);
    } else if (platform().plans.find((x) => x.code === sub.planCode)?.customAgreement) {
      throw conflict(`${org.name} is on a custom-agreement plan. Move it to a priced plan before removing its terms.`);
    }
    const before = sub.customTerms;
    sub.customTerms = terms ? { ...terms, agreementReference: terms.agreementReference.trim(), agreedBy: actorName(), agreedAt: nowIso() } : null;
    const summary = terms
      ? `recorded agreement ${terms.agreementReference.trim()} (${money(terms.monthlyPriceMinor)}/month, ${terms.includedVehicles ?? 'plan'} vehicles, ${terms.includedUsers ?? 'plan'} users, ${terms.discountPercent}% discount)`
      : `removed agreement ${before?.agreementReference ?? ''}`;
    platform().subscriptionEvents.unshift({ id: newId('sev'), organisationId: orgId, at: nowIso(), actor: actorName(), type: 'terms_changed', summary: `CHENGETA ${summary}. Applies from the next invoice.` });
    logPlatform('custom_terms_changed', orgId, `${org.name}: ${summary}. Reason: ${why}`);
    savePlatform();
    return mockDelay(adminView(), 200);
  },

  async setPaymentInstructions(text: string, reason: string): Promise<CommercialAdminView> {
    requirePlatformPermission('platform:config:manage');
    const why = requireReason(reason);
    const p = platform();
    const v = text.trim();
    if (v && v.length < 20) throw invalid('Give the full bank details (bank, branch, account name and number, reference format).', { text: ['Give the full bank details.'] });
    p.manualPaymentInstructions = v || null;
    logPlatform('payment_instructions_changed', null, `${v ? 'Updated the bank-transfer instructions shown on CHENGETA invoices.' : 'Removed the bank-transfer instructions.'} Reason: ${why}`);
    savePlatform();
    return mockDelay(adminView(), 200);
  },

  /** Issues an invoice for the customer's current subscription period at today's prices. */
  async issueSubscriptionInvoice(orgId: string): Promise<Invoice> {
    requirePlatformPermission('platform:billing:manage');
    const org = organisationOf(orgId);
    const sub = subscriptionOf(orgId);
    const p = platform();
    if (p.invoices.some((i) => i.organisationId === orgId && (i.kind === 'subscription' || i.kind === 'renewal') && i.periodStart === sub.currentPeriodStart && i.status !== 'void')) {
      throw conflict(`${org.name} already has an invoice for the current period.`, 'duplicate');
    }
    const inv = issueInvoice(orgId, 'subscription', subscriptionLines(orgId), { period: [sub.currentPeriodStart, sub.currentPeriodEnd] });
    logPlatform('invoice_issued', orgId, `Issued ${inv.number} to ${org.name} for ${formatMinorAmount(inv.totalMinor, inv.currency)}.`);
    savePlatform();
    return mockDelay(clone(inv), 250);
  },

  /** Invoices a configured CHENGETA service (onboarding, training, integration work). */
  async issueServiceInvoice(orgId: string, feeCode: string, quantity: number, note: string): Promise<Invoice> {
    requirePlatformPermission('platform:billing:manage');
    const org = organisationOf(orgId);
    const fee = platform().commercial.serviceFees.find((f) => f.code === feeCode);
    if (!fee) throw notFound('Service');
    if (!fee.active || fee.amountMinor == null) throw conflict(`“${fee.name}” has no price yet. Set its price in commercial settings first.`, 'not_priced');
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000) throw invalid('Quantity must be 1–1000.', { quantity: ['Quantity must be 1–1000.'] });
    const line: InvoiceLine = { description: `${fee.name}${note.trim() ? ` — ${note.trim()}` : ''}`, quantity, unitMinor: fee.amountMinor, amountMinor: fee.amountMinor * quantity };
    const kind = fee.kind === 'service' ? 'service' : fee.kind;
    const inv = issueInvoice(orgId, kind, { lines: [line], priced: true });
    logPlatform('invoice_issued', orgId, `Issued ${inv.number} (${fee.name}) to ${org.name} for ${formatMinorAmount(inv.totalMinor, inv.currency)}.`);
    savePlatform();
    return mockDelay(clone(inv), 250);
  },

  /** Confirms a bank transfer after it is seen on CHENGETA's bank statement. */
  async confirmBankTransfer(invoiceId: string, statementReference: string, amountMinor: number | null, reason: string): Promise<Invoice> {
    requirePlatformPermission('platform:billing:manage');
    const why = requireReason(reason);
    const inv = findInvoice(invoiceId);
    if (!['issued', 'overdue', 'payment_reported', 'partially_paid'].includes(inv.status)) throw conflict('This invoice is not awaiting payment.');
    if (statementReference.trim().length < 3) throw invalid('Enter the bank statement reference you matched.', { statementReference: ['Enter the bank statement reference.'] });
    if (amountMinor != null && (!Number.isInteger(amountMinor) || amountMinor <= 0 || amountMinor > invoiceBalance(inv))) throw invalid(`Enter an amount up to ${formatMinorAmount(invoiceBalance(inv), inv.currency)}.`, { amount: ['Amount is out of range.'] });
    if (platform().receipts.some((r) => r.providerReference === statementReference.trim() && r.subjectId === inv.id)) throw conflict('This bank reference has already been recorded against this invoice.', 'duplicate');
    const receipt = confirmInvoicePayment(inv, { at: nowIso(), by: actorName(), reference: inv.paymentReference ?? inv.number, channel: 'Bank transfer', providerReference: statementReference.trim(), confirmation: 'manual_confirmation', amountMinor: amountMinor ?? undefined });
    const sub = subscriptionOf(inv.organisationId);
    if (inv.status === 'paid' && inv.kind === 'subscription' && inv.periodStart === null && (sub.status === 'trialing' || sub.status === 'expired')) {
      // The activation invoice is paid: the paid subscription starts now.
      const start = nowIso();
      Object.assign(sub, { status: 'active', trialEndsAt: null, currentPeriodStart: start, currentPeriodEnd: addPeriod(start, sub.billingPeriod) });
      platform().subscriptionEvents.unshift({ id: newId('sev'), organisationId: inv.organisationId, at: start, actor: actorName(), type: 'activated', summary: `Payment of ${inv.number} confirmed. Subscription active until ${sub.currentPeriodEnd.slice(0, 10)}.` });
    } else if (inv.status === 'paid' && sub.status === 'past_due') sub.status = 'active';
    logPlatform('payment_confirmed', inv.organisationId, `Confirmed ${formatMinorAmount(receipt.amountMinor, inv.currency)} against ${inv.number} (bank ref ${statementReference.trim()}); receipt ${receipt.number}. Reason: ${why}`);
    savePlatform();
    return mockDelay(clone(inv), 250);
  },

  async voidInvoice(invoiceId: string, reason: string): Promise<Invoice> {
    requirePlatformPermission('platform:billing:manage');
    const inv = findInvoice(invoiceId);
    if (inv.paidMinor > 0) throw conflict('Payments have been received against this invoice. Issue a credit note instead.');
    if (inv.status === 'void') throw conflict('Already void.');
    requireReason(reason);
    inv.status = 'void';
    inv.voidReason = reason.trim();
    const original = platform().ledger.find((e) => e.relatedId === inv.id && e.type === 'invoice_issued');
    if (original) postLedger({ ledger: 'revenue', organisationId: inv.organisationId, at: nowIso(), type: 'correction', reference: inv.number, description: `Void ${inv.number}: ${reason.trim()}`, debitMinor: 0, creditMinor: original.debitMinor, currency: inv.currency, relatedId: inv.id, correctsEntryId: original.id, createdBy: actorName() });
    logPlatform('invoice_voided', inv.organisationId, `Voided ${inv.number}: ${reason.trim()}.`);
    savePlatform();
    return mockDelay(clone(inv), 200);
  },

  /** Reduces what the customer owes on an invoice. The invoice itself is never edited. */
  async issueCreditNote(invoiceId: string, amountMinor: number, reason: string): Promise<CreditNote> {
    requirePlatformPermission('platform:billing:manage');
    const inv = findInvoice(invoiceId);
    if (inv.status === 'void') throw conflict('This invoice is void.');
    const max = inv.totalMinor - inv.creditedMinor;
    if (!Number.isInteger(amountMinor) || amountMinor <= 0 || amountMinor > max) throw invalid(`A credit can be at most ${formatMinorAmount(max, inv.currency)}.`, { amount: ['Amount is out of range.'] });
    if (reason.trim().length < 5) throw invalid('Give a reason.', { reason: ['Give a reason.'] });
    const p = platform();
    const note: CreditNote = { id: newId('crn'), number: nextNumber('creditNote', 'CRN'), organisationId: inv.organisationId, invoiceId: inv.id, invoiceNumber: inv.number, amountMinor, currency: inv.currency, reason: reason.trim(), issuedAt: nowIso(), issuedBy: actorName() };
    p.creditNotes.unshift(note);
    // Credit beyond the unpaid balance becomes money owed back to the customer.
    const overpaid = Math.max(0, inv.paidMinor + inv.creditedMinor + amountMinor - inv.totalMinor);
    inv.creditedMinor += amountMinor;
    if (invoiceBalance(inv) === 0 && inv.status !== 'paid') inv.status = 'paid';
    postLedger({ ledger: 'refunds_adjustments', organisationId: inv.organisationId, at: note.issuedAt, type: 'credit_note', reference: note.number, description: `Credit note ${note.number} on ${inv.number}: ${note.reason}`, debitMinor: amountMinor, creditMinor: 0, currency: inv.currency, relatedId: note.id, createdBy: actorName() });
    postLedger({ ledger: 'revenue', organisationId: inv.organisationId, at: note.issuedAt, type: 'credit_note', reference: note.number, description: `Credit note ${note.number} reduces ${inv.number}`, debitMinor: 0, creditMinor: amountMinor, currency: inv.currency, relatedId: note.id, createdBy: actorName() });
    if (overpaid > 0) {
      p.refunds.unshift({ id: newId('ref'), organisationId: inv.organisationId, paymentRequestId: inv.paymentRequestId ?? null, invoiceId: inv.id, transactionId: null, amountMinor: overpaid, currency: inv.currency, reason: `Credit note ${note.number}: ${note.reason}`, status: 'approved', requestedBy: actorName(), requestedAt: note.issuedAt, approvedBy: actorName(), approvedAt: note.issuedAt, route: 'manual', completedAt: null, note: 'Already paid; the credited amount is owed back to the customer by bank transfer.' });
    }
    logPlatform('credit_note_issued', inv.organisationId, `Issued ${note.number} for ${formatMinorAmount(amountMinor, inv.currency)} on ${inv.number}: ${note.reason}.${overpaid ? ` ${formatMinorAmount(overpaid, inv.currency)} is owed back to the customer.` : ''}`);
    savePlatform();
    return mockDelay(clone(note), 250);
  },

  /** Records that a CHENGETA refund was paid out (bank transfer). */
  async completeChengetaRefund(refundId: string, bankReference: string): Promise<RefundRecord> {
    requirePlatformAdmin();
    const r = platform().refunds.find((x) => x.id === refundId && x.invoiceId);
    if (!r) throw notFound('Refund');
    if (r.status !== 'approved') throw conflict('This refund is not awaiting payment.');
    if (bankReference.trim().length < 3) throw invalid('Enter the bank reference.', { bankReference: ['Enter the bank reference.'] });
    r.status = 'completed';
    r.completedAt = nowIso();
    r.note = `${r.note} Paid: ${bankReference.trim()}.`;
    postLedger({ ledger: 'refunds_adjustments', organisationId: r.organisationId, at: r.completedAt, type: 'refund', reference: bankReference.trim(), description: `Refund paid to ${orgName(r.organisationId)}`, debitMinor: 0, creditMinor: r.amountMinor, currency: r.currency, relatedId: r.id, createdBy: actorName() });
    logPlatform('refund_paid', r.organisationId, `Paid refund of ${formatMinorAmount(r.amountMinor, r.currency)} (${bankReference.trim()}).`);
    savePlatform();
    return mockDelay(clone(r), 200);
  },

  // ---------------- Payment providers and settlements ----------------

  async payments(): Promise<PaymentsAdminView> {
    requirePlatformAdmin();
    const p = platform();
    const tx = p.transactions.map((t) => ({ ...t, organisationName: orgName(t.organisationId) }));
    return mockDelay(
      clone({
        providers: p.providers,
        beneficiaries: p.beneficiaries,
        transactions: [...tx].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
        paymentRequests: p.paymentRequests.map((r) => ({
          id: r.id, reference: r.reference, organisationId: r.organisationId, organisationName: orgName(r.organisationId), kind: r.kind, beneficiaryName: r.beneficiaryName,
          settlement: r.settlement, amountMinor: r.amountMinor, paidMinor: r.paidMinor, refundedMinor: r.refundedMinor, currency: r.currency, status: r.status, createdAt: r.createdAt,
        })),
        webhookEvents: p.webhookEvents.slice(0, 200),
        refunds: p.refunds,
        settlements: p.settlements,
        balances: ledgerBalances(p.ledger),
        ledger: [...p.ledger].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 500),
        unsettled: tx.filter((t) => t.status === 'succeeded' && t.providerId !== 'direct' && !t.settlementBatchId),
      }),
      250,
    );
  },

  /**
   * Records evidence for a provider and changes its mode. Live mode is refused
   * until an agreement, server-side credentials, certification and a live test
   * are all recorded. Credentials themselves are never entered here: the API
   * server reads them from its own secret store.
   */
  async updateProvider(id: string, input: { mode: ProviderMode; agreementSignedAt: string | null; certificationCompletedAt: string | null; liveTestPassedAt: string | null; feePercent: number | null; feeFixedMinor: number | null }): Promise<PaymentsAdminView> {
    requirePlatformAdmin();
    const p = platform();
    const prov = p.providers.find((x) => x.id === id);
    if (!prov) throw notFound('Provider');
    if (input.feePercent != null && (!Number.isFinite(input.feePercent) || input.feePercent < 0 || input.feePercent > 20)) throw invalid('Fee percentage must be 0–20.', { feePercent: ['Use 0–20.'] });
    if (input.feeFixedMinor != null && (!Number.isInteger(input.feeFixedMinor) || input.feeFixedMinor < 0)) throw invalid('Fixed fee must be zero or more.', { feeFixedMinor: ['Zero or more.'] });
    const next = { ...prov, ...input };
    const blocker = modeBlocker(next, input.mode);
    if (blocker) throw conflict(blocker, 'mode_blocked');
    const before = clone(prov);
    Object.assign(prov, input, { updatedAt: nowIso(), updatedBy: actorName() });
    const changes = diff(before, prov, [
      { key: 'mode', label: 'mode', fmt: (v) => PROVIDER_MODE_LABEL[v as ProviderMode] },
      { key: 'agreementSignedAt', label: 'agreement signed' },
      { key: 'certificationCompletedAt', label: 'certification completed' },
      { key: 'liveTestPassedAt', label: 'live test passed' },
      { key: 'feePercent', label: 'fee %' },
      { key: 'feeFixedMinor', label: 'fixed fee', fmt: (v) => money(v as number | null) },
    ]);
    if (changes.length) logPlatform('provider_changed', null, `${prov.name}: ${changes.map((c) => `${c.field} ${c.from} → ${c.to}`).join('; ')}.`);
    savePlatform();
    return mockDelay(await this.payments(), 0);
  },

  /** Records a settlement statement from a provider and matches it to confirmed payments. */
  async recordSettlement(input: { providerId: string; beneficiaryId: string; currency: Currency; transactionIds: string[]; statementReference: string; netMinor: number; note: string }): Promise<SettlementBatch> {
    requirePlatformAdmin();
    const p = platform();
    const prov = p.providers.find((x) => x.id === input.providerId);
    const ben = p.beneficiaries.find((x) => x.id === input.beneficiaryId);
    if (!prov || !ben) throw notFound('Provider or beneficiary');
    if (input.statementReference.trim().length < 3) throw invalid('Enter the provider’s settlement reference.', { statementReference: ['Enter the settlement reference.'] });
    if (p.settlements.some((s) => s.providerId === prov.id && s.statementReference === input.statementReference.trim())) throw conflict('This settlement statement has already been recorded.', 'duplicate');
    const txs = input.transactionIds.map((id) => p.transactions.find((t) => t.id === id));
    if (!txs.length || txs.some((t) => !t || t.status !== 'succeeded' || t.settlementBatchId || t.providerId !== prov.id || t.currency !== input.currency)) {
      throw invalid('Choose confirmed, unsettled payments from this provider in one currency.');
    }
    const reqOf = (t: PaymentTransaction) => p.paymentRequests.find((r) => r.id === t.paymentRequestId);
    if (txs.some((t) => reqOf(t!)?.beneficiaryId !== ben.id)) throw invalid(`Every payment must be owed to ${ben.name}.`);
    const gross = txs.reduce((s, t) => s + t!.amountMinor, 0);
    const fees = txs.reduce((s, t) => s + (t!.providerFeeMinor ?? 0), 0);
    if (!Number.isInteger(input.netMinor) || input.netMinor < 0) throw invalid('Enter the net amount on the statement.', { netMinor: ['Enter the net amount.'] });
    const at = nowIso();
    const dates = txs.map((t) => t!.confirmedAt ?? t!.createdAt).sort();
    const batch: SettlementBatch = {
      id: newId('stl'),
      providerId: prov.id,
      providerName: prov.name,
      beneficiaryId: ben.id,
      beneficiaryName: ben.name,
      currency: input.currency,
      periodStart: dates[0]!.slice(0, 10),
      periodEnd: dates[dates.length - 1]!.slice(0, 10),
      grossMinor: gross,
      feesMinor: fees,
      netMinor: input.netMinor,
      transactionIds: txs.map((t) => t!.id),
      statementReference: input.statementReference.trim(),
      status: input.netMinor === gross - fees ? 'confirmed' : 'discrepancy',
      recordedAt: at,
      recordedBy: actorName(),
      note: input.note.trim(),
    };
    p.settlements.unshift(batch);
    for (const t of txs) t!.settlementBatchId = batch.id;
    postLedger({ ledger: 'settlements', organisationId: null, at, type: 'settlement', reference: batch.statementReference, description: `${prov.name} settled to ${ben.name}${batch.status === 'discrepancy' ? ` — DISCREPANCY: expected ${formatMinorAmount(gross - fees, batch.currency)}` : ''}`, debitMinor: 0, creditMinor: input.netMinor, currency: batch.currency, relatedId: batch.id, createdBy: actorName() });
    logPlatform('settlement_recorded', null, `Recorded settlement ${batch.statementReference} from ${prov.name} to ${ben.name}: ${formatMinorAmount(input.netMinor, batch.currency)} (${batch.status}).`);
    savePlatform();
    return mockDelay(clone(batch), 250);
  },
};
