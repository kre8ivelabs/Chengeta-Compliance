import { Router, type Request } from 'express';
import { z } from 'zod';
import type { Db } from '../db.ts';
import type { Inspection as InspectionRow, InsuranceClaim as ClaimRow, Prisma, TollTransaction as TxRow } from '../../generated/client.ts';
import { requirePermission, tenantOf } from '../context.ts';
import { writeAudit } from '../audit.ts';
import { conflict, invalid, notFound } from '../errors.ts';
import { assertWritable } from '../entitlements.ts';
import { assertModule } from '../commercial.ts';
import { findVehicle } from '../tenant.ts';
import { isoDate, parse, uuid } from '../validation.ts';
import { CLAIM_FLOW } from '../../../src/domain/claims.ts';
import { buildMatchIndex, matchVehicle, normaliseRegistration, validateTollRow } from '../../../src/domain/tolls.ts';
import { csvToObjects } from '../../../src/domain/csv.ts';
import { daysUntil } from '../../../src/domain/compliance/status.ts';
import { CURRENCIES, type Currency } from '../../../src/types/compliance.ts';
import type {
  Broker,
  ClaimStatus,
  ClaimView,
  CorrectiveAction,
  ImportResult,
  ImportRowResult,
  InspectionView,
  Insurer,
  StatusHistoryEntry,
  TollAccount,
  TollTransactionInput,
  TollTransactionView,
} from '../../../src/types/operations.ts';

/**
 * WS12 compliance operations: insurance directory and claims, toll accounts
 * and transactions, VID inspection bookings. The contracts match the web app's
 * demonstration services (src/services/mock/operations.mock.ts) exactly.
 *
 * Nothing here contacts an insurer, ICEcash, ZINARA or VID. Toll transactions
 * are recorded manually or imported from a file; an automatic vehicle match is
 * a suggestion that a person confirms during reconciliation.
 */

type Tx = Prisma.TransactionClient;
const todayIso = () => new Date().toISOString().slice(0, 10);
const toMinor = (n: number) => Math.round(n * 100);
const money = (minor: number, currency: string) => ({ amount: minor / 100, currency: currency as Currency });
const currency = z.enum(CURRENCIES as unknown as [Currency, ...Currency[]]);
const moneyInput = z.object({ amount: z.number().finite().nonnegative().max(1e10), currency });
const text = (max: number) => z.string().trim().max(max);

async function vehicleLabels(db: Db | Tx, orgId: string): Promise<Map<string, string>> {
  const vs = await db.vehicle.findMany({ where: { organisationId: orgId }, select: { id: true, fleetNumber: true, registration: true } });
  return new Map(vs.map((v) => [v.id, `${v.fleetNumber} · ${v.registration}`]));
}

// ------------------------------- Insurance -------------------------------

const directoryInput = z.object({
  id: uuid.optional(),
  name: z.string().trim().min(2, 'Enter a name.').max(120),
  contactName: text(120).default(''),
  phone: text(40).default(''),
  email: z.union([z.literal(''), z.email('Enter a valid email address.')]).default(''),
  active: z.boolean().default(true),
});
const insurerInput = directoryInput.extend({ claimsPhone: text(40).default(''), notes: text(2000).optional() });

const claimInput = z.object({
  vehicleId: uuid,
  driverId: uuid.nullable().default(null),
  policyRecordId: uuid,
  type: z.enum(['accident', 'theft', 'fire', 'windscreen', 'third_party', 'goods_in_transit', 'other']),
  incidentDate: isoDate,
  location: z.string().trim().min(2, 'Enter where it happened.').max(200),
  description: z.string().trim().min(5, 'Describe what happened.').max(4000),
  amountClaimed: moneyInput,
  excess: moneyInput.optional(),
  insurerReference: text(80).optional(),
});

const claimStatusInput = z.object({
  status: z.enum(['reported', 'submitted', 'under_assessment', 'approved', 'rejected', 'settled', 'closed', 'withdrawn']),
  note: text(2000).optional(),
  insurerReference: text(80).optional(),
  amountSettled: moneyInput.optional(),
});

function claimView(c: ClaimRow, labels: Map<string, string>, policy: { reference: string; issuer: string; details: unknown } | undefined): ClaimView {
  const details = (policy?.details ?? {}) as { insurer?: string };
  return {
    id: c.id,
    organisationId: c.organisationId,
    vehicleId: c.vehicleId,
    driverId: c.driverId,
    policyRecordId: c.policyRecordId,
    claimNumber: c.claimNumber,
    insurerReference: c.insurerReference ?? undefined,
    type: c.type as ClaimView['type'],
    incidentDate: c.incidentDate,
    reportedDate: c.reportedDate,
    location: c.location,
    description: c.description,
    amountClaimed: money(c.claimedMinor, c.claimedCurrency),
    amountSettled: c.settledMinor != null ? money(c.settledMinor, c.settledCurrency!) : undefined,
    excess: c.excessMinor != null ? money(c.excessMinor, c.excessCurrency!) : undefined,
    status: c.status as ClaimStatus,
    history: c.history as unknown as StatusHistoryEntry<ClaimStatus>[],
    documentIds: c.documentIds,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
    vehicleLabel: labels.get(c.vehicleId) ?? 'Unknown vehicle',
    insurer: details.insurer ?? policy?.issuer ?? '—',
    policyNumber: policy?.reference ?? '—',
  };
}

// ------------------------------- Tolls -------------------------------

const accountInput = z.object({
  provider: z.enum(['ICEcash', 'ZINARA', 'Other']),
  accountReference: z.string().trim().min(1, 'Enter the account reference.').max(64),
  label: z.string().trim().min(1, 'Enter a label.').max(120),
});

const txInput = z.object({
  accountId: uuid,
  reference: z.string(),
  date: z.string(),
  location: z.string(),
  registration: z.string().nullable().default(null),
  cardNumber: z.string().nullable().default(null),
  category: z.string(),
  amount: z.object({ amount: z.number(), currency: z.string() }),
});

const reconcileInput = z.object({
  ids: z.array(uuid).min(1, 'Choose at least one transaction.').max(1000),
  status: z.enum(['matched', 'unmatched', 'disputed', 'excluded']),
  vehicleId: uuid.nullable().optional(),
  note: text(1000).optional(),
});

function txView(t: TxRow, labels: Map<string, string>, accounts: Map<string, string>): TollTransactionView {
  return {
    id: t.id,
    organisationId: t.organisationId,
    accountId: t.accountId,
    reference: t.reference,
    date: t.date,
    location: t.location,
    registration: t.registration,
    cardNumber: t.cardNumber,
    vehicleId: t.vehicleId,
    category: t.category as TollTransactionView['category'],
    amount: money(t.amountMinor, t.currency),
    source: t.source as TollTransactionView['source'],
    importBatchId: t.importBatchId ?? undefined,
    receiptDocumentId: t.receiptDocumentId ?? undefined,
    reconciliation: t.reconciliation as TollTransactionView['reconciliation'],
    reconciliationNote: t.reconciliationNote ?? undefined,
    reconciledBy: t.reconciledBy ?? undefined,
    reconciledAt: t.reconciledAt?.toISOString(),
    createdAt: t.createdAt.toISOString(),
    vehicleLabel: t.vehicleId ? (labels.get(t.vehicleId) ?? null) : null,
    accountLabel: accounts.get(t.accountId) ?? '—',
  };
}

async function tollMatchIndex(db: Db | Tx, orgId: string) {
  const [vehicles, cards] = await Promise.all([
    db.vehicle.findMany({ where: { organisationId: orgId }, select: { id: true, registration: true } }),
    db.complianceRecord.findMany({ where: { organisationId: orgId, category: 'toll_card', current: true }, select: { vehicleId: true, reference: true } }),
  ]);
  return buildMatchIndex(vehicles, cards);
}

// ------------------------------- Inspections -------------------------------

const bookingInput = z.object({
  vehicleId: uuid,
  scheduledDate: isoDate,
  station: z.string().trim().min(1, 'Enter the testing station.').max(120),
  bookingReference: z.string().trim().min(1, 'Enter the booking reference issued by VID.').max(80),
  reinspectionOfId: uuid.optional(),
  notes: text(2000).optional(),
});

const outcomeInput = z.object({
  result: z.enum(['pass', 'fail', 'conditional']),
  completedDate: isoDate,
  examiner: text(120).optional(),
  certificateReference: text(80).optional(),
  certificateExpiryDate: isoDate.optional(),
  defects: z
    .array(z.object({ description: z.string().trim().min(2).max(500), dueDate: isoDate, assignee: z.string().trim().max(120).nullable().default(null) }))
    .max(100)
    .default([]),
  notes: text(2000).optional(),
});

type InspectionHistory = StatusHistoryEntry<InspectionView['status'] | NonNullable<InspectionView['result']>>;

function inspectionView(i: InspectionRow, labels: Map<string, string>): InspectionView {
  const defects = i.defects as unknown as CorrectiveAction[];
  return {
    id: i.id,
    organisationId: i.organisationId,
    vehicleId: i.vehicleId,
    scheduledDate: i.scheduledDate,
    station: i.station,
    bookingReference: i.bookingReference,
    status: i.status as InspectionView['status'],
    result: (i.result ?? undefined) as InspectionView['result'],
    completedDate: i.completedDate ?? undefined,
    certificateReference: i.certificateReference ?? undefined,
    certificateRecordId: i.certificateRecordId ?? undefined,
    examiner: i.examiner ?? undefined,
    defects,
    reinspectionOfId: i.reinspectionOfId ?? undefined,
    notes: i.notes ?? undefined,
    history: i.history as unknown as InspectionHistory[],
    createdAt: i.createdAt.toISOString(),
    updatedAt: i.updatedAt.toISOString(),
    vehicleLabel: labels.get(i.vehicleId) ?? 'Unknown vehicle',
    daysUntil: daysUntil(i.scheduledDate, new Date()),
    openActions: defects.filter((d) => d.status === 'open').length,
  };
}

async function findInspection(db: Db | Tx, orgId: string, id: string) {
  const i = await db.inspection.findFirst({ where: { id, organisationId: orgId } });
  if (!i) throw notFound('Inspection');
  return i;
}

const historyEntry = (req: Request, from: string | null, to: string, note?: string) => ({ at: new Date().toISOString(), actor: tenantOf(req).auth.name, from, to, ...(note ? { note } : {}) });

export function operationsRoutes(db: Db): Router {
  const r = Router();
  // Insurance, tolls and VID are one plan module.
  r.use(['/insurance', '/tolls', '/inspections'], async (req, _res, next) => {
    try {
      await assertModule(db, req.tenant!.orgId, 'compliance_operations');
      if (req.method !== 'GET') await assertWritable(db, req.tenant!.orgId);
      next();
    } catch (e) {
      next(e);
    }
  });

  // ---------------- Insurance directory ----------------
  const insurerDto = (x: { id: string; organisationId: string; name: string; contactName: string; phone: string; email: string; claimsPhone: string; notes: string | null; active: boolean }): Insurer => ({
    id: x.id,
    organisationId: x.organisationId,
    name: x.name,
    contactName: x.contactName,
    phone: x.phone,
    email: x.email,
    claimsPhone: x.claimsPhone,
    notes: x.notes ?? undefined,
    active: x.active,
  });
  const brokerDto = (x: { id: string; organisationId: string; name: string; contactName: string; phone: string; email: string; active: boolean }): Broker => ({
    id: x.id,
    organisationId: x.organisationId,
    name: x.name,
    contactName: x.contactName,
    phone: x.phone,
    email: x.email,
    active: x.active,
  });

  r.get('/insurance/insurers', async (req, res) => {
    const { orgId } = tenantOf(req);
    res.json({ data: (await db.insurer.findMany({ where: { organisationId: orgId }, orderBy: { name: 'asc' } })).map(insurerDto) });
  });
  r.get('/insurance/brokers', async (req, res) => {
    const { orgId } = tenantOf(req);
    res.json({ data: (await db.broker.findMany({ where: { organisationId: orgId }, orderBy: { name: 'asc' } })).map(brokerDto) });
  });

  const saveDirectory = (kind: 'insurer' | 'broker') => async (req: Request<{ id?: string }>, res: import('express').Response) => {
    const t = requirePermission(req, 'insurance:write');
    const input = parse(kind === 'insurer' ? insurerInput : directoryInput, { ...req.body, id: req.params.id });
    const table = (kind === 'insurer' ? db.insurer : db.broker) as unknown as typeof db.broker;
    const clash = await table.findFirst({ where: { organisationId: t.orgId, name: { equals: input.name, mode: 'insensitive' }, ...(input.id ? { NOT: { id: input.id } } : {}) } });
    if (clash) throw conflict(`“${input.name}” is already in the directory.`);
    const { id, ...fields } = input;
    const saved = await db.$transaction(async (tx) => {
      const tbl = (kind === 'insurer' ? tx.insurer : tx.broker) as unknown as typeof tx.broker;
      let row;
      if (id) {
        if (!(await tbl.findFirst({ where: { id, organisationId: t.orgId } }))) throw notFound('Directory entry');
        row = await tbl.update({ where: { id }, data: fields });
      } else {
        row = await tbl.create({ data: { ...fields, organisationId: t.orgId } });
      }
      await writeAudit(tx, req, { entity: 'organisation', entityId: row.id, action: id ? 'updated' : 'created', summary: `${id ? 'updated' : 'added'} the ${kind} “${row.name}”.` });
      return row;
    });
    res.status(id ? 200 : 201).json({ data: kind === 'insurer' ? insurerDto(saved as never) : brokerDto(saved) });
  };
  r.post('/insurance/insurers', saveDirectory('insurer'));
  r.put('/insurance/insurers/:id', saveDirectory('insurer'));
  r.post('/insurance/brokers', saveDirectory('broker'));
  r.put('/insurance/brokers/:id', saveDirectory('broker'));

  // ---------------- Claims ----------------
  const claimViews = async (orgId: string, rows: ClaimRow[]) => {
    const labels = await vehicleLabels(db, orgId);
    const policies = await db.complianceRecord.findMany({ where: { organisationId: orgId, id: { in: rows.map((c) => c.policyRecordId) } }, select: { id: true, reference: true, issuer: true, details: true } });
    const pm = new Map(policies.map((p) => [p.id, p]));
    return rows.map((c) => claimView(c, labels, pm.get(c.policyRecordId)));
  };

  r.get('/insurance/claims', async (req, res) => {
    const { orgId } = tenantOf(req);
    const rows = await db.insuranceClaim.findMany({ where: { organisationId: orgId }, orderBy: { incidentDate: 'desc' } });
    res.json({ data: await claimViews(orgId, rows) });
  });

  r.post('/insurance/claims', async (req, res) => {
    const t = requirePermission(req, 'insurance:write');
    const input = parse(claimInput, req.body);
    await findVehicle(db, t.orgId, input.vehicleId);
    if (input.driverId && !(await db.driver.findFirst({ where: { id: input.driverId, organisationId: t.orgId } }))) throw notFound('Driver');
    const policy = await db.complianceRecord.findFirst({ where: { id: input.policyRecordId, organisationId: t.orgId, category: 'insurance' } });
    if (!policy || policy.vehicleId !== input.vehicleId) throw invalid('Choose an insurance policy held for this vehicle.', { policyRecordId: ['Choose a policy for this vehicle.'] });
    if (input.incidentDate > todayIso()) throw invalid('The incident date cannot be in the future.', { incidentDate: ['Cannot be in the future.'] });
    if (input.incidentDate < policy.issueDate || input.incidentDate > policy.expiryDate) throw invalid('The incident date is outside the policy period.', { incidentDate: [`Policy runs ${policy.issueDate} to ${policy.expiryDate}.`] });
    if (!(input.amountClaimed.amount > 0)) throw invalid('Enter the amount claimed.', { amount: ['Must be greater than zero.'] });
    const claim = await db.$transaction(async (tx) => {
      const year = new Date().getFullYear();
      const seq = (await tx.insuranceClaim.count({ where: { organisationId: t.orgId } })) + 1001;
      const c = await tx.insuranceClaim.create({
        data: {
          organisationId: t.orgId,
          vehicleId: input.vehicleId,
          driverId: input.driverId,
          policyRecordId: policy.id,
          claimNumber: `CLM-${year}-${seq}`,
          insurerReference: input.insurerReference || null,
          type: input.type,
          incidentDate: input.incidentDate,
          reportedDate: todayIso(),
          location: input.location,
          description: input.description,
          claimedMinor: toMinor(input.amountClaimed.amount),
          claimedCurrency: input.amountClaimed.currency,
          excessMinor: input.excess ? toMinor(input.excess.amount) : null,
          excessCurrency: input.excess?.currency ?? null,
          history: [historyEntry(req, null, 'reported')],
        },
      });
      await writeAudit(tx, req, { entity: 'claim', entityId: c.id, vehicleId: c.vehicleId, action: 'created', summary: `recorded insurance claim ${c.claimNumber} for` });
      return c;
    });
    res.status(201).json({ data: (await claimViews(t.orgId, [claim]))[0] });
  });

  r.post('/insurance/claims/:id/status', async (req, res) => {
    const t = requirePermission(req, 'insurance:write');
    const input = parse(claimStatusInput, req.body);
    const c = await db.insuranceClaim.findFirst({ where: { id: req.params.id, organisationId: t.orgId } });
    if (!c) throw notFound('Claim');
    const from = c.status as ClaimStatus;
    if (!CLAIM_FLOW[from].includes(input.status)) throw conflict(`A claim that is ${from.replace('_', ' ')} cannot move to ${input.status.replace('_', ' ')}.`);
    if (input.status === 'settled' && !input.amountSettled) throw invalid('Enter the settled amount.', { amountSettled: ['Required when settling.'] });
    if ((input.status === 'rejected' || input.status === 'withdrawn') && !input.note) throw invalid('Add a note explaining the decision.', { note: ['Required.'] });
    const updated = await db.$transaction(async (tx) => {
      const u = await tx.insuranceClaim.update({
        where: { id: c.id },
        data: {
          status: input.status,
          ...(input.insurerReference ? { insurerReference: input.insurerReference } : {}),
          ...(input.amountSettled ? { settledMinor: toMinor(input.amountSettled.amount), settledCurrency: input.amountSettled.currency } : {}),
          history: [...(c.history as object[]), historyEntry(req, from, input.status, input.note || undefined)],
        },
      });
      await writeAudit(tx, req, {
        entity: 'claim',
        entityId: c.id,
        vehicleId: c.vehicleId,
        action: 'status_changed',
        summary: `moved claim ${c.claimNumber} from ${from.replace('_', ' ')} to ${input.status.replace('_', ' ')} for`,
        changes: [{ field: 'Status', from, to: input.status }],
      });
      return u;
    });
    res.json({ data: (await claimViews(t.orgId, [updated]))[0] });
  });

  // ---------------- Toll accounts and transactions ----------------
  const accountDto = (a: { id: string; organisationId: string; provider: string; accountReference: string; label: string; createdAt: Date }): TollAccount => ({
    id: a.id,
    organisationId: a.organisationId,
    provider: a.provider as TollAccount['provider'],
    accountReference: a.accountReference,
    label: a.label,
    // No toll provider integration is Live, so every account holds manual or imported data only.
    connection: 'not_connected',
    createdAt: a.createdAt.toISOString(),
  });

  r.get('/tolls/accounts', async (req, res) => {
    const { orgId } = tenantOf(req);
    res.json({ data: (await db.tollAccount.findMany({ where: { organisationId: orgId }, orderBy: { label: 'asc' } })).map(accountDto) });
  });

  r.post('/tolls/accounts', async (req, res) => {
    const t = requirePermission(req, 'tolls:write');
    const input = parse(accountInput, req.body);
    const clash = await db.tollAccount.findFirst({ where: { organisationId: t.orgId, provider: input.provider, accountReference: { equals: input.accountReference, mode: 'insensitive' } } });
    if (clash) throw conflict('This account is already recorded.');
    const acc = await db.$transaction(async (tx) => {
      const a = await tx.tollAccount.create({ data: { organisationId: t.orgId, ...input } });
      await writeAudit(tx, req, { entity: 'toll_account', entityId: a.id, action: 'created', summary: `added the toll account “${a.label}”.` });
      return a;
    });
    res.status(201).json({ data: accountDto(acc) });
  });

  const txViews = async (orgId: string, rows: TxRow[]) => {
    const [labels, accounts] = await Promise.all([vehicleLabels(db, orgId), db.tollAccount.findMany({ where: { organisationId: orgId }, select: { id: true, label: true } })]);
    const am = new Map(accounts.map((a) => [a.id, a.label]));
    return rows.map((t) => txView(t, labels, am));
  };

  r.get('/tolls/transactions', async (req, res) => {
    const { orgId } = tenantOf(req);
    const rows = await db.tollTransaction.findMany({ where: { organisationId: orgId }, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }], take: 5000 });
    res.json({ data: await txViews(orgId, rows) });
  });

  const findAccount = async (orgId: string, id: string) => {
    const a = await db.tollAccount.findFirst({ where: { id, organisationId: orgId } });
    if (!a) throw invalid('Choose an account.', { accountId: ['Choose an account.'] });
    return a;
  };

  const insert = (tx: Tx, orgId: string, input: TollTransactionInput, vehicleId: string | null, source: 'manual' | 'import', batchId?: string) =>
    tx.tollTransaction.create({
      data: {
        organisationId: orgId,
        accountId: input.accountId,
        reference: input.reference,
        referenceKey: normaliseRegistration(input.reference),
        date: input.date,
        location: input.location,
        registration: input.registration,
        cardNumber: input.cardNumber,
        vehicleId,
        category: input.category,
        amountMinor: toMinor(input.amount.amount),
        currency: input.amount.currency,
        source,
        importBatchId: batchId ?? null,
      },
    });

  r.post('/tolls/transactions', async (req, res) => {
    const t = requirePermission(req, 'tolls:write');
    const body = parse(txInput, req.body);
    await findAccount(t.orgId, body.accountId);
    const v = validateTollRow(
      { reference: body.reference.trim(), date: body.date, location: body.location.trim(), registration: body.registration ?? '', card_number: body.cardNumber ?? '', category: body.category, amount: String(body.amount.amount), currency: body.amount.currency },
      body.accountId,
      new Date(),
    );
    if (!v.input) throw invalid(v.messages[0] ?? 'Check the transaction details.');
    const input = v.input;
    if (await db.tollTransaction.findFirst({ where: { accountId: input.accountId, referenceKey: normaliseRegistration(input.reference) } })) throw conflict('A transaction with this reference is already recorded on this account.');
    const vehicleId = matchVehicle(input, await tollMatchIndex(db, t.orgId));
    const row = await db.$transaction(async (tx) => {
      const x = await insert(tx, t.orgId, input, vehicleId, 'manual');
      await writeAudit(tx, req, { entity: 'transaction', entityId: x.id, vehicleId: x.vehicleId, action: 'created', summary: `recorded toll transaction ${x.reference}.` });
      return x;
    });
    res.status(201).json({ data: (await txViews(t.orgId, [row]))[0] });
  });

  r.post('/tolls/transactions/import', async (req, res) => {
    const t = requirePermission(req, 'tolls:write');
    const body = parse(z.object({ accountId: uuid, csv: z.string().max(2_000_000, 'The file is larger than 2 MB. Split it into smaller files.'), dryRun: z.boolean().default(true) }), req.body);
    await findAccount(t.orgId, body.accountId);
    const { headers, rows } = csvToObjects(body.csv);
    const missing = ['reference', 'date', 'location', 'amount', 'currency'].filter((h) => !headers.includes(h));
    if (missing.length) throw invalid(`The file is missing required columns: ${missing.join(', ')}.`);
    if (rows.length > 5000) throw invalid('Import at most 5,000 rows at a time.');
    const existing = new Set((await db.tollTransaction.findMany({ where: { accountId: body.accountId }, select: { referenceKey: true } })).map((x) => x.referenceKey));
    const seen = new Set<string>();
    const results: ImportRowResult[] = [];
    const accepted: TollTransactionInput[] = [];
    rows.forEach((row, i) => {
      const n = i + 2;
      const v = validateTollRow(row, body.accountId, new Date());
      if (!v.input) return void results.push({ row: n, status: 'invalid', messages: v.messages, reference: row.reference });
      const key = normaliseRegistration(v.input.reference);
      if (seen.has(key)) return void results.push({ row: n, status: 'duplicate', messages: ['Repeated earlier in this file.'], reference: v.input.reference });
      seen.add(key);
      if (existing.has(key)) return void results.push({ row: n, status: 'duplicate', messages: ['Already recorded on this account.'], reference: v.input.reference });
      accepted.push(v.input);
      results.push({ row: n, status: 'imported', messages: body.dryRun ? ['Ready to import.'] : [], reference: v.input.reference });
    });
    let batchId: string | null = null;
    if (!body.dryRun && accepted.length) {
      const index = await tollMatchIndex(db, t.orgId);
      batchId = crypto.randomUUID();
      await db.$transaction(async (tx) => {
        for (const input of accepted) await insert(tx, t.orgId, input, matchVehicle(input, index), 'import', batchId!);
        await writeAudit(tx, req, { entity: 'transaction', entityId: batchId!, action: 'imported', summary: `imported ${accepted.length} toll transaction${accepted.length === 1 ? '' : 's'} (${results.length - accepted.length} skipped).` });
      });
    }
    const result: ImportResult = {
      batchId,
      dryRun: body.dryRun,
      rows: results,
      imported: accepted.length,
      duplicates: results.filter((x) => x.status === 'duplicate').length,
      invalid: results.filter((x) => x.status === 'invalid').length,
    };
    res.json({ data: result });
  });

  r.post('/tolls/transactions/reconcile', async (req, res) => {
    const t = requirePermission(req, 'tolls:write');
    const input = parse(reconcileInput, req.body);
    if (input.vehicleId) await findVehicle(db, t.orgId, input.vehicleId).catch(() => {
      throw invalid('Choose a vehicle from the register.');
    });
    if ((input.status === 'disputed' || input.status === 'excluded') && !input.note) throw invalid('Add a note explaining why.', { note: ['Required.'] });
    const rows = await db.tollTransaction.findMany({ where: { organisationId: t.orgId, id: { in: input.ids } } });
    if (rows.length !== new Set(input.ids).size) throw notFound('Transaction');
    const n = await db.$transaction(async (tx) => {
      let n = 0;
      for (const row of rows) {
        const vehicleId = input.vehicleId !== undefined ? input.vehicleId : row.vehicleId;
        if (input.status === 'matched' && !vehicleId) throw invalid(`Transaction ${row.reference} has no vehicle to match. Choose one first.`);
        await tx.tollTransaction.update({ where: { id: row.id }, data: { vehicleId, reconciliation: input.status, reconciliationNote: input.note || null, reconciledBy: t.auth.name, reconciledAt: new Date() } });
        await writeAudit(tx, req, {
          entity: 'transaction',
          entityId: row.id,
          vehicleId,
          action: 'status_changed',
          summary: `marked toll transaction ${row.reference} as ${input.status}.`,
          changes: [{ field: 'Reconciliation', from: row.reconciliation, to: input.status }],
        });
        n++;
      }
      return n;
    });
    res.json({ data: n });
  });

  // ---------------- VID inspections ----------------
  r.get('/inspections', async (req, res) => {
    const { orgId } = tenantOf(req);
    const [rows, labels] = await Promise.all([db.inspection.findMany({ where: { organisationId: orgId }, orderBy: { scheduledDate: 'desc' } }), vehicleLabels(db, orgId)]);
    res.json({ data: rows.map((i) => inspectionView(i, labels)) });
  });

  const viewOne = async (orgId: string, i: InspectionRow) => inspectionView(i, await vehicleLabels(db, orgId));

  r.post('/inspections', async (req, res) => {
    const t = requirePermission(req, 'inspections:write');
    const input = parse(bookingInput, req.body);
    await findVehicle(db, t.orgId, input.vehicleId).catch(() => {
      throw invalid('Choose a vehicle from the register.', { vehicleId: ['Choose a vehicle.'] });
    });
    if (await db.inspection.findFirst({ where: { organisationId: t.orgId, vehicleId: input.vehicleId, status: 'scheduled' } })) throw conflict('This vehicle already has a scheduled inspection. Complete or cancel it first.');
    if (input.reinspectionOfId) {
      const failed = await findInspection(db, t.orgId, input.reinspectionOfId);
      if (failed.result !== 'fail' || failed.vehicleId !== input.vehicleId) throw invalid('A re-inspection must follow a failed inspection of the same vehicle.');
    }
    const i = await db.$transaction(async (tx) => {
      const row = await tx.inspection.create({
        data: {
          organisationId: t.orgId,
          vehicleId: input.vehicleId,
          scheduledDate: input.scheduledDate,
          station: input.station,
          bookingReference: input.bookingReference,
          reinspectionOfId: input.reinspectionOfId ?? null,
          notes: input.notes || null,
          history: [historyEntry(req, null, 'scheduled', input.reinspectionOfId ? 'Re-inspection booked.' : undefined)],
        },
      });
      await writeAudit(tx, req, { entity: 'inspection', entityId: row.id, vehicleId: row.vehicleId, action: 'created', summary: `booked a ${input.reinspectionOfId ? 're-inspection' : 'VID inspection'} on ${input.scheduledDate} for` });
      return row;
    });
    res.status(201).json({ data: await viewOne(t.orgId, i) });
  });

  r.post('/inspections/:id/outcome', async (req, res) => {
    const t = requirePermission(req, 'inspections:write');
    const input = parse(outcomeInput, req.body);
    const i = await findInspection(db, t.orgId, req.params.id);
    if (i.status !== 'scheduled') throw conflict('Only a scheduled inspection can have an outcome recorded.');
    if (input.completedDate > todayIso()) throw invalid('The inspection date cannot be in the future.', { completedDate: ['Cannot be in the future.'] });
    if (input.result !== 'fail') {
      if (!input.certificateReference) throw invalid('Enter the certificate number shown on the VID certificate.', { certificateReference: ['Required for a pass.'] });
      if (!input.certificateExpiryDate || input.certificateExpiryDate <= input.completedDate) throw invalid('Enter the certificate expiry date.', { certificateExpiryDate: ['Must be after the inspection date.'] });
    } else if (input.defects.length === 0) {
      throw invalid('Record at least one defect for a failed inspection.', { defects: ['Add the defects listed by the examiner.'] });
    }
    const updated = await db.$transaction(async (tx) => {
      const defects: CorrectiveAction[] = input.defects.map((d) => ({ id: crypto.randomUUID(), description: d.description, assignee: d.assignee, dueDate: d.dueDate, status: 'open' }));
      let certificateRecordId: string | null = null;
      if (input.result !== 'fail') {
        // The certificate becomes a roadworthiness record awaiting verification against the original. It is never verified here.
        const current = await tx.complianceRecord.findFirst({ where: { organisationId: t.orgId, vehicleId: i.vehicleId, category: 'roadworthiness', current: true } });
        const rec = await tx.complianceRecord.create({
          data: {
            organisationId: t.orgId,
            vehicleId: i.vehicleId,
            category: 'roadworthiness',
            reference: input.certificateReference!,
            issuer: 'Vehicle Inspection Department (VID)',
            issueDate: input.completedDate,
            expiryDate: input.certificateExpiryDate!,
            details: { inspectionOutcome: input.result === 'pass' ? 'pass' : 'conditional', testingStation: i.station, source: 'manual' },
            officer: t.auth.name,
          },
        });
        if (current) await tx.complianceRecord.update({ where: { id: current.id }, data: { current: false, supersededById: rec.id } });
        await writeAudit(tx, req, { entity: 'record', entityId: rec.id, vehicleId: i.vehicleId, action: current ? 'renewed' : 'created', summary: `captured the roadworthiness certificate from a VID inspection for` });
        certificateRecordId = rec.id;
      }
      const row = await tx.inspection.update({
        where: { id: i.id },
        data: {
          status: 'completed',
          result: input.result,
          completedDate: input.completedDate,
          examiner: input.examiner || null,
          notes: input.notes || i.notes,
          defects: defects as unknown as Prisma.InputJsonValue,
          certificateReference: input.certificateReference || null,
          certificateRecordId,
          history: [...(i.history as object[]), historyEntry(req, 'scheduled', input.result, input.result === 'fail' ? `${defects.length} defect(s) recorded.` : `Certificate ${input.certificateReference} recorded.`)],
        },
      });
      await writeAudit(tx, req, {
        entity: 'inspection',
        entityId: i.id,
        vehicleId: i.vehicleId,
        action: 'status_changed',
        summary: `recorded a VID inspection ${input.result === 'fail' ? 'failure' : input.result === 'conditional' ? 'conditional pass' : 'pass'} for`,
      });
      return row;
    });
    res.json({ data: await viewOne(t.orgId, updated) });
  });

  r.post('/inspections/:id/cancel', async (req, res) => {
    const t = requirePermission(req, 'inspections:write');
    const input = parse(z.object({ status: z.enum(['cancelled', 'missed']), reason: z.string().trim().min(3, 'Give a reason.').max(1000) }), req.body);
    const i = await findInspection(db, t.orgId, req.params.id);
    if (i.status !== 'scheduled') throw conflict('Only a scheduled inspection can be cancelled or marked missed.');
    const updated = await db.$transaction(async (tx) => {
      const row = await tx.inspection.update({ where: { id: i.id }, data: { status: input.status, history: [...(i.history as object[]), historyEntry(req, 'scheduled', input.status, input.reason)] } });
      await writeAudit(tx, req, { entity: 'inspection', entityId: i.id, vehicleId: i.vehicleId, action: 'status_changed', summary: `marked the VID inspection on ${i.scheduledDate} as ${input.status} for` });
      return row;
    });
    res.json({ data: await viewOne(t.orgId, updated) });
  });

  r.post('/inspections/:id/actions/:actionId/complete', async (req, res) => {
    const t = requirePermission(req, 'inspections:write');
    const note = parse(z.object({ note: text(1000).default('') }), req.body).note;
    const i = await findInspection(db, t.orgId, req.params.id);
    const defects = i.defects as unknown as CorrectiveAction[];
    const a = defects.find((d) => d.id === req.params.actionId);
    if (!a) throw notFound('Corrective action');
    if (a.status === 'completed') throw conflict('This corrective action is already complete.');
    Object.assign(a, { status: 'completed', completedAt: new Date().toISOString(), completedBy: t.auth.name, ...(note ? { note } : {}) });
    const updated = await db.$transaction(async (tx) => {
      const row = await tx.inspection.update({ where: { id: i.id }, data: { defects: defects as unknown as Prisma.InputJsonValue } });
      await writeAudit(tx, req, { entity: 'inspection', entityId: i.id, vehicleId: i.vehicleId, action: 'updated', summary: `completed the corrective action “${a.description}” for` });
      return row;
    });
    res.json({ data: await viewOne(t.orgId, updated) });
  });

  return r;
}
