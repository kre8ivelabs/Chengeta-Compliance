import type { Db } from './db.ts';
import type { Prisma, Plan as PlanRow, Subscription as SubRow, SubscriptionInvoice as InvoiceRow } from '../generated/client.ts';
import type { Tx } from './payments/engine.ts';
import { nextNumber, postLedger, serial } from './payments/engine.ts';
import { HttpError } from './errors.ts';
import { addPeriod, capacityMessage, effectiveTerms, priceLockFor, subscriptionCharge } from '../../src/domain/entitlements.ts';
import { isFeatureId } from '../../src/domain/access.ts';
import type {
  BillingPeriod,
  CommercialSettings,
  CustomTerms,
  Invoice,
  InvoiceKind,
  InvoiceLine,
  ModuleKey,
  PlanCode,
  PlanConfig,
  PlanHighlight,
  PriceLock,
  Receipt,
  Subscription,
  SubscriptionEvent,
  SubscriptionEventType,
  Usage,
} from '../../src/types/commercial.ts';
import type { Currency } from '../../src/types/compliance.ts';
import { normaliseModules } from '../../src/domain/modules.ts';
import { getOrganisationEntitlements, validateSubscriptionAccess } from './access/entitlements.ts';

/**
 * CHENGETA's own commercial records: plans, subscriptions and invoices
 * (ledger A, "revenue"). Third-party compliance obligations live in the
 * payments tables and are never mixed with these.
 */

const DAY = 86_400_000;
const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

export function planDto(p: PlanRow): PlanConfig {
  return {
    code: p.code as PlanCode,
    name: p.name,
    description: p.description,
    currency: (p.currency ?? 'USD') as Currency,
    monthlyPriceMinor: p.priceMinor,
    annualPriceMinor: p.annualPriceMinor,
    includedVehicles: p.maxVehicles,
    includedUsers: p.maxUsers,
    additionalVehicleMinor: p.additionalVehicleMinor,
    customAgreement: p.customAgreement,
    modules: normaliseModules(p.features),
    restrictions: p.restrictions,
    onboardingFeeMinor: p.onboardingFeeMinor,
    features: p.planFeatures.filter(isFeatureId),
    highlights: Array.isArray(p.highlights) ? (p.highlights as unknown as PlanHighlight[]) : [],
    trialDays: p.trialDays,
    active: p.active,
    version: p.version,
    updatedAt: p.updatedAt.toISOString(),
    updatedBy: p.updatedBy,
  };
}

export async function commercialSettings(db: Db | Tx) {
  return db.commercialSettings.upsert({ where: { id: 'default' }, create: { id: 'default' }, update: {} });
}

export function settingsDto(s: Awaited<ReturnType<typeof commercialSettings>>): CommercialSettings {
  return { annualDiscountPercent: s.annualDiscountPercent, paymentTermsDays: s.paymentTermsDays, serviceFees: [], version: s.version, updatedAt: s.updatedAt.toISOString(), updatedBy: s.updatedBy };
}

export type SubWithPlan = SubRow & { plan: PlanRow };

export function subscriptionDto(s: SubWithPlan): Subscription {
  return {
    organisationId: s.organisationId,
    planCode: s.plan.code as PlanCode,
    status: s.status as Subscription['status'],
    billingPeriod: s.billingPeriod as BillingPeriod,
    trialEndsAt: iso(s.trialEndsAt),
    trialStartedAt: iso(s.trialStartedAt),
    currentPeriodStart: s.currentPeriodStart.toISOString(),
    currentPeriodEnd: iso(s.currentPeriodEnd) ?? iso(s.trialEndsAt) ?? s.currentPeriodStart.toISOString(),
    scheduledChange: (s.scheduledChange as Subscription['scheduledChange']) ?? null,
    cancelAtPeriodEnd: s.cancelAtPeriodEnd,
    customTerms: (s.customTerms as CustomTerms | null) ?? null,
    priceLock: lockOf(s),
  };
}

export function invoiceDto(i: InvoiceRow): Invoice {
  return {
    id: i.id,
    number: i.number,
    organisationId: i.organisationId,
    kind: i.kind as InvoiceKind,
    planCode: i.planCode as PlanCode | null,
    planName: i.planName,
    pricingVersion: i.pricingVersion,
    periodStart: iso(i.periodStart),
    periodEnd: iso(i.periodEnd),
    issuedAt: i.issuedAt.toISOString(),
    dueDate: i.dueDate,
    lines: i.lines as unknown as InvoiceLine[],
    subtotalMinor: i.subtotalMinor,
    totalMinor: i.totalMinor,
    currency: i.currency as Currency,
    paidMinor: i.paidMinor,
    creditedMinor: i.creditedMinor,
    status: i.status as Invoice['status'],
    ...(i.paymentReference ? { paymentReference: i.paymentReference } : {}),
    ...(i.paymentReportedAt ? { paymentReportedAt: i.paymentReportedAt.toISOString() } : {}),
    ...(i.paymentReportedBy ? { paymentReportedBy: i.paymentReportedBy } : {}),
    ...(i.paidAt ? { paidAt: i.paidAt.toISOString() } : {}),
    ...(i.voidReason ? { voidReason: i.voidReason } : {}),
  };
}

export function invoiceReceiptDto(p: { id: string; receiptNumber: string; organisationId: string; invoiceId: string; amountMinor: number; currency: string; method: string; reference: string; confirmation: string; confirmedBy: string; confirmedAt: Date }, invoiceNumber: string): Receipt {
  return {
    id: p.id,
    number: p.receiptNumber,
    organisationId: p.organisationId,
    subject: 'invoice',
    subjectId: p.invoiceId,
    subjectNumber: invoiceNumber,
    beneficiaryName: 'CHENGETA TECHNOLOGIES',
    amountMinor: p.amountMinor,
    currency: p.currency as Currency,
    channel: p.method,
    providerReference: null,
    paymentReference: p.reference,
    issuedAt: p.confirmedAt.toISOString(),
    confirmedBy: p.confirmedBy,
    confirmation: p.confirmation as Receipt['confirmation'],
  };
}

export function eventDto(e: { id: string; organisationId: string; at: Date; actor: string; type: string; summary: string }): SubscriptionEvent {
  return { id: e.id, organisationId: e.organisationId, at: e.at.toISOString(), actor: e.actor, type: e.type as SubscriptionEventType, summary: e.summary };
}

export async function subEvent(tx: Tx | Db, orgId: string, actor: string, type: SubscriptionEventType | 'expired' | 'payment_confirmed', summary: string, at = new Date()) {
  await tx.subscriptionEvent.create({ data: { organisationId: orgId, actor, type, summary, at } });
}

export async function usageOf(db: Db | Tx, orgId: string): Promise<Usage> {
  const [vehicles, users] = await Promise.all([
    db.vehicle.count({ where: { organisationId: orgId } }),
    db.membership.count({ where: { organisationId: orgId, status: { in: ['active', 'invited'] } } }),
  ]);
  return { vehicles, users };
}

/**
 * The plan's modules adjusted by live add-on and override rows. For the full
 * answer (subscription state, always-available modules) use the entitlement
 * service in server/src/access/entitlements.ts.
 */
export function effectiveModules(sub: SubWithPlan, adjustments: readonly { moduleId: string; effect: string; revokedAt?: Date | null; expiresAt?: Date | null }[] = []): ModuleKey[] {
  const now = new Date();
  const set = new Set<string>(planDto(sub.plan).modules);
  const live = adjustments.filter((a) => !a.revokedAt && (!a.expiresAt || a.expiresAt > now));
  for (const a of live) if (a.effect === 'grant') set.add(a.moduleId);
  for (const a of live) if (a.effect === 'revoke') set.delete(a.moduleId);
  return normaliseModules([...set]);
}

/** The subscription's agreed price, if it holds one. */
export const lockOf = (sub: { priceLock: unknown }): PriceLock | null => (sub.priceLock && typeof sub.priceLock === 'object' ? (sub.priceLock as PriceLock) : null);

/** A price lock at the plan's current catalogue price, for a subscription that starts paying or changes plan. */
export const planLock = (plan: PlanRow, reason: string) => priceLockFor({ monthlyPriceMinor: plan.priceMinor, annualPriceMinor: plan.annualPriceMinor, additionalVehicleMinor: plan.additionalVehicleMinor, version: plan.version }, reason) as unknown as Prisma.InputJsonValue;

/** Paid subscriptions hold a price lock; trials do not (they agree to a price when they convert). */
export const isPaidStatus = (status: string) => status === 'active' || status === 'past_due' || status === 'suspended';

/** Lines for the next period at the agreed (or current) prices and usage. */
export async function chargeFor(tx: Tx | Db, sub: SubWithPlan) {
  const settings = await commercialSettings(tx);
  return subscriptionCharge(planDto(sub.plan), (sub.customTerms as CustomTerms | null) ?? null, sub.billingPeriod as BillingPeriod, await usageOf(tx, sub.organisationId), settings, lockOf(sub));
}

/**
 * Issues a CHENGETA invoice. The lines are copied onto the invoice, and a
 * database trigger stops them changing later, so price changes never alter
 * an issued invoice.
 */
export async function issueInvoice(tx: Tx, orgId: string, kind: InvoiceKind, charge: { lines: InvoiceLine[]; priced: boolean; currency?: Currency }, opts: { at?: Date; period?: [Date, Date] | null; plan?: PlanRow | null; actor: string }): Promise<InvoiceRow> {
  if (!charge.priced || charge.lines.length === 0) throw new HttpError(409, 'not_priced', 'The price for this charge has not been set, so no invoice can be issued.');
  const at = opts.at ?? new Date();
  const settings = await commercialSettings(tx);
  const total = charge.lines.reduce((s, l) => s + l.amountMinor, 0);
  const n = await nextNumber(tx, `invoice-${at.getUTCFullYear()}`);
  const currency = (charge.currency ?? (opts.plan?.currency as Currency | null) ?? 'USD') as Currency;
  const inv = await tx.subscriptionInvoice.create({
    data: {
      number: `INV-${at.getUTCFullYear()}-${String(n).padStart(5, '0')}`,
      organisationId: orgId,
      kind,
      planCode: opts.plan?.code ?? null,
      planName: opts.plan?.name ?? null,
      pricingVersion: opts.plan?.version ?? settings.version,
      periodStart: opts.period?.[0] ?? null,
      periodEnd: opts.period?.[1] ?? null,
      issuedAt: at,
      dueDate: new Date(at.getTime() + settings.paymentTermsDays * DAY).toISOString().slice(0, 10),
      lines: charge.lines as unknown as Prisma.InputJsonValue,
      subtotalMinor: charge.lines.filter((l) => l.amountMinor > 0).reduce((s, l) => s + l.amountMinor, 0),
      totalMinor: total,
      currency,
    },
  });
  await postLedger(tx, { ledger: 'revenue', organisationId: orgId, type: 'invoice_issued', reference: inv.number, description: `${kind} invoice ${inv.number}`, debitMinor: total, creditMinor: 0, currency, relatedId: inv.id, createdBy: opts.actor });
  return inv;
}

/** Credit on ledger A (payment confirmed or invoice voided). Ledger rows are append-only. */
export async function postLedgerCredit(tx: Tx, orgId: string, reference: string, description: string, amountMinor: number, currency: string, relatedId: string, by: string, type = 'payment_confirmed') {
  await postLedger(tx, { ledger: 'revenue', organisationId: orgId, type, reference, description, debitMinor: 0, creditMinor: amountMinor, currency, relatedId, createdBy: by });
}

export const balanceOf = (i: Pick<InvoiceRow, 'totalMinor' | 'paidMinor' | 'creditedMinor'>) => Math.max(0, i.totalMinor - i.paidMinor - i.creditedMinor);

/**
 * Moves one subscription along with time: ended trials expire, scheduled
 * changes apply, periods renew (with a renewal invoice), unpaid invoices go
 * overdue, the subscription goes past due and, after the grace period,
 * is suspended for non-payment. Paying everything due restores it.
 * Idempotent: running it twice at the same moment changes nothing more.
 */
export async function syncSubscription(tx: Tx, orgId: string, now = new Date()): Promise<void> {
  let sub = await tx.subscription.findUnique({ where: { organisationId: orgId }, include: { plan: true } });
  if (!sub) return;
  const settings = await commercialSettings(tx);
  const today = now.toISOString().slice(0, 10);
  const save = async (data: Prisma.SubscriptionUpdateInput) => {
    sub = await tx.subscription.update({ where: { id: sub!.id }, data: { ...data, version: { increment: 1 } }, include: { plan: true } });
  };

  if (sub.status === 'trialing' && sub.trialEndsAt && sub.trialEndsAt <= now) {
    await save({ status: 'expired' });
    await subEvent(tx, orgId, 'System', 'expired', 'Trial ended without a paid subscription. Records are read-only until an administrator activates a plan.', sub.trialEndsAt);
  }

  const change = sub.scheduledChange as { planCode: PlanCode; billingPeriod: BillingPeriod; effectiveAt: string } | null;
  if (change && new Date(change.effectiveAt) <= now && sub.status !== 'cancelled') {
    const to = await tx.plan.findUnique({ where: { code: change.planCode } });
    if (to) {
      await save({ plan: { connect: { id: to.id } }, billingPeriod: change.billingPeriod, scheduledChange: null as unknown as Prisma.InputJsonValue, ...(isPaidStatus(sub.status) && !to.customAgreement ? { priceLock: planLock(to, `Scheduled change to ${to.name}.`) } : {}) });
      await subEvent(tx, orgId, 'System', 'downgraded', `Moved to ${to.name} (${change.billingPeriod}) as scheduled.`, new Date(change.effectiveAt));
    }
  }

  // Renew every period that has ended (a server that was off for a while catches up).
  for (let guard = 0; guard < 24 && (sub.status === 'active' || sub.status === 'past_due') && sub.currentPeriodEnd && sub.currentPeriodEnd <= now; guard++) {
    if (sub.cancelAtPeriodEnd) {
      await save({ status: 'cancelled' });
      await subEvent(tx, orgId, 'System', 'cancellation_scheduled', 'Subscription ended at the close of the period, as requested.', sub.currentPeriodEnd!);
      break;
    }
    const start = sub.currentPeriodEnd!;
    const end = new Date(addPeriod(start.toISOString(), sub.billingPeriod as BillingPeriod));
    await save({ currentPeriodStart: start, currentPeriodEnd: end });
    let note: string;
    const charge = await chargeFor(tx, sub);
    if (charge.priced && charge.lines.length) {
      const inv = await issueInvoice(tx, orgId, 'renewal', charge, { at: start, period: [start, end], plan: sub.plan, actor: 'System' });
      note = ` Renewal invoice ${inv.number} issued.`;
    } else note = ' No renewal invoice: the price is not set.';
    await subEvent(tx, orgId, 'System', 'renewed', `Subscription period renewed.${note}`, start);
  }

  await tx.subscriptionInvoice.updateMany({ where: { organisationId: orgId, status: { in: ['issued', 'partially_paid'] }, dueDate: { lt: today } }, data: { status: 'overdue' } });
  // Unpaid and past due, whatever the customer has reported: only a confirmed payment counts.
  const pastDue = (await tx.subscriptionInvoice.findMany({ where: { organisationId: orgId, status: { in: ['overdue', 'payment_reported', 'partially_paid', 'issued'] }, dueDate: { lt: today } }, orderBy: { dueDate: 'asc' } })).filter((i) => balanceOf(i) > 0);
  const graceLimit = new Date(now.getTime() - settings.pastDueGraceDays * DAY).toISOString().slice(0, 10);
  if (pastDue.length) {
    if (sub.status === 'active') {
      await save({ status: 'past_due' });
      await subEvent(tx, orgId, 'System', 'suspended', `Payment overdue on ${pastDue[0]!.number}. The subscription is past due; records stay editable for ${settings.pastDueGraceDays} days after the due date.`);
    }
    if (sub.status === 'past_due' && pastDue[0]!.dueDate < graceLimit) {
      await save({ status: 'suspended' });
      await subEvent(tx, orgId, 'System', 'suspended', `Suspended for non-payment of ${pastDue[0]!.number}. Records are read-only until payment is confirmed.`);
    }
  } else if (sub.status === 'past_due' || sub.status === 'suspended') {
    await save({ status: 'active' });
    await subEvent(tx, orgId, 'System', 'reactivated', 'All overdue invoices are paid. The subscription is active again.');
  }
}

export async function loadSubscription(db: Db | Tx, orgId: string): Promise<SubWithPlan | null> {
  return db.subscription.findUnique({ where: { organisationId: orgId }, include: { plan: true } });
}

/** Runs the lifecycle in a serializable transaction, then returns the current subscription. */
export async function currentSubscription(db: Db, orgId: string, now = new Date()): Promise<SubWithPlan | null> {
  await serial(db, (tx) => syncSubscription(tx, orgId, now));
  return loadSubscription(db, orgId);
}

const READ_ONLY: Record<string, string> = {
  suspended: 'The subscription is suspended for non-payment. Records are read-only until CHENGETA confirms payment.',
  cancelled: 'The subscription has ended. Records are read-only.',
  expired: 'The trial has ended. Records are read-only until an administrator activates a subscription under Subscription & Billing.',
};

/** 402 unless the organisation may change records now. Reading is always allowed. */
export async function assertWritable(db: Db, orgId: string): Promise<SubWithPlan | null> {
  const org = await db.organisation.findUnique({ where: { id: orgId }, select: { accountStatus: true } });
  if (org?.accountStatus === 'suspended') throw new HttpError(402, 'account_suspended', 'This account is suspended by CHENGETA. Records are read-only. Contact CHENGETA support.');
  const sub = await currentSubscription(db, orgId);
  if (sub && READ_ONLY[sub.status]) throw new HttpError(402, 'subscription_inactive', READ_ONLY[sub.status]!);
  return sub;
}

export async function assertCapacity(db: Db, orgId: string, adding: Partial<Usage>): Promise<void> {
  const sub = await assertWritable(db, orgId);
  if (!sub) return;
  const plan = planDto(sub.plan);
  const msg = capacityMessage(plan.name, effectiveTerms(plan, (sub.customTerms as CustomTerms | null) ?? null, lockOf(sub)), await usageOf(db, orgId), adding);
  if (msg) throw new HttpError(402, 'plan_limit', msg);
}

/** Whether the organisation may use a module now. Background jobs use it to skip work the plan does not cover. */
export async function hasModule(db: Db, orgId: string, module: ModuleKey): Promise<boolean> {
  return (await getOrganisationEntitlements(db, orgId)).available.includes(module);
}

/** Throws 403 not_in_plan, or 402 when the subscription state restricts the module. */
export async function assertModule(db: Db, orgId: string, module: ModuleKey, operation: 'read' | 'write' | 'export' = 'read'): Promise<void> {
  validateSubscriptionAccess(await getOrganisationEntitlements(db, orgId), module, operation);
}
