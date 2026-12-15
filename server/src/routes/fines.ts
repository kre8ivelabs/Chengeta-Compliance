import { Router, type Request } from 'express';
import { z } from 'zod';
import type { Db } from '../db.ts';
import type { Env } from '../env.ts';
import type { FineNotice as NoticeRow, Prisma } from '../../generated/client.ts';
import { requirePermission, tenantOf } from '../context.ts';
import { writeAudit } from '../audit.ts';
import { conflict, forbidden, HttpError, invalid, notFound } from '../errors.ts';
import { assertModule } from '../commercial.ts';
import { assertWritable } from '../entitlements.ts';
import { loadSettings } from '../evaluation.ts';
import { channelProviders } from '../email.ts';
import { encryptSecret, secretHint } from '../secrets.ts';
import { FINE_ADAPTERS } from '../fines/providers.ts';
import { isoDate, parse, uuid } from '../validation.ts';
import { csvToObjects } from '../../../src/domain/csv.ts';
import { normaliseRegistration } from '../../../src/domain/tolls.ts';
import {
  DISPUTE_FLOW,
  FINE_DISPUTE_LABEL,
  FINE_PAYMENT_LABEL,
  OPEN_ATTEMPT,
  fineNoticesCsv,
  normaliseNoticeReference,
  paymentBlocker,
  summariseFines,
  type FineAttemptStatus,
  type FineDisputeStatus,
  type FineNoticeLike,
  type FinePaymentStatus,
} from '../../../src/domain/fines.ts';
import { CURRENCIES, type Currency } from '../../../src/types/compliance.ts';
import type { FineNoticeDetail, FineNoticeView, FinePaymentHistoryRow, FineProviderView } from '../../../src/types/fines.ts';

type Tx = Prisma.TransactionClient;
const currency = z.enum(CURRENCIES as unknown as [Currency, ...Currency[]]);
const today = () => new Date().toISOString().slice(0, 10);
const toMinor = (n: number) => Math.round(n * 100);

const noticeInput = z
  .object({
    noticeReference: z.string().trim().min(3, 'Enter the notice reference.').max(64),
    registration: z.string().trim().min(2, 'Enter the registration.').max(20),
    offenceDescription: z.string().trim().min(3, 'Describe the offence as it appears on the notice.').max(500),
    offenceCode: z.string().trim().max(40).optional(),
    offenceDate: isoDate,
    noticeDate: isoDate,
    location: z.string().trim().max(200).optional(),
    amount: z.object({ amount: z.number().positive().max(1e7), currency }).nullable().default(null),
    notes: z.string().trim().max(2000).default(''),
  })
  .refine((v) => v.offenceDate <= v.noticeDate, { message: 'The notice date cannot be before the offence date.', path: ['noticeDate'] })
  .refine((v) => v.noticeDate <= today(), { message: 'The notice date cannot be in the future.', path: ['noticeDate'] });

const CONNECTION_STATES = ['not_connected', 'under_review', 'agreement_signed', 'sandbox', 'testing', 'approved', 'live', 'suspended'] as const;

function historyEntry(req: Request, action: string, note?: string) {
  return { at: new Date().toISOString(), actor: tenantOf(req).auth.name, action, ...(note ? { note } : {}) };
}

async function labels(db: Db | Tx, orgId: string) {
  const [vehicles, drivers] = await Promise.all([
    db.vehicle.findMany({ where: { organisationId: orgId }, select: { id: true, fleetNumber: true, registration: true, department: true, branch: true } }),
    db.driver.findMany({ where: { organisationId: orgId }, select: { id: true, firstName: true, lastName: true } }),
  ]);
  return {
    vehicles: new Map(vehicles.map((v) => [v.id, v])),
    byReg: new Map(vehicles.map((v) => [normaliseRegistration(v.registration), v.id])),
    drivers: new Map(drivers.map((d) => [d.id, `${d.firstName} ${d.lastName}`])),
  };
}
type Labels = Awaited<ReturnType<typeof labels>>;

function noticeView(n: NoticeRow, l: Labels): FineNoticeView {
  const v = n.vehicleId ? l.vehicles.get(n.vehicleId) : undefined;
  const base: FineNoticeLike = {
    id: n.id,
    vehicleId: n.vehicleId,
    vehicleLabel: v ? `${v.fleetNumber} · ${v.registration}` : null,
    department: v?.department ?? null,
    branch: v?.branch || null,
    noticeDate: n.noticeDate,
    offenceDate: n.offenceDate,
    amount: n.amountMinor != null && n.currency ? { amount: n.amountMinor / 100, currency: n.currency as Currency } : null,
    amountVerified: n.amountVerified,
    verification: n.verification as FineNoticeLike['verification'],
    paymentStatus: n.paymentStatus as FinePaymentStatus,
    disputeStatus: n.disputeStatus as FineDisputeStatus,
  };
  return {
    ...base,
    organisationId: n.organisationId,
    noticeReference: n.noticeReference,
    registration: n.registration,
    driverId: n.driverId,
    driverName: n.driverId ? (l.drivers.get(n.driverId) ?? null) : null,
    driverVerifiedBy: n.driverVerifiedBy,
    offenceDescription: n.offenceDescription,
    offenceCode: n.offenceCode,
    location: n.location,
    source: n.source as FineNoticeView['source'],
    providerCode: n.providerCode,
    officialReceiptRef: n.officialReceiptRef,
    lastVerifiedAt: n.lastVerifiedAt?.toISOString() ?? null,
    lastVerifiedBy: n.lastVerifiedBy,
    notes: n.notes,
    recordedBy: n.recordedBy,
    createdAt: n.createdAt.toISOString(),
    updatedAt: n.updatedAt.toISOString(),
    paymentBlocker: paymentBlocker(base),
  };
}

/** Event notifications for fines. Email, SMS and WhatsApp are logged as not sent until a provider exists. */
async function notifyFine(tx: Tx, env: Env, orgId: string, notice: NoticeRow, title: string, reason: string) {
  const settings = await loadSettings(tx as unknown as Db, orgId);
  const providers = channelProviders(env);
  const rows: Prisma.NotificationAttemptCreateManyInput[] = (['in_app', 'email', 'sms', 'whatsapp'] as const).map((channel) => {
    const enabled = settings.notifications.channels[channel];
    const status = !enabled ? 'disabled' : channel === 'in_app' ? 'delivered' : providers[channel] ? 'queued' : 'not_sent_provider_not_configured';
    const name = channel === 'email' ? 'email' : channel === 'sms' ? 'SMS' : 'WhatsApp';
    return {
      organisationId: orgId,
      alertId: null,
      subjectType: 'fine',
      subjectId: notice.id,
      alertTitle: title,
      channel,
      recipient: channel === 'in_app' ? 'Organisation alert inbox' : 'Fines contacts',
      recipientId: null,
      status,
      reason: status === 'disabled' ? 'Channel is turned off in organisation settings.' : status === 'delivered' ? `${reason}: shown in the CHENGETA alert inbox.` : status === 'queued' ? `${reason}: queued for the configured ${name} provider.` : `${reason}: not sent because no ${name} provider is configured.`,
    };
  });
  await tx.notificationAttempt.createMany({ data: rows });
}

export function fineRoutes(db: Db, env: Env): Router {
  const r = Router();
  r.use('/fines', async (req, _res, next) => {
    try {
      await assertModule(db, req.tenant!.orgId, 'traffic_fines');
      if (req.method !== 'GET') await assertWritable(db, req.tenant!.orgId);
      next();
    } catch (e) {
      next(e);
    }
  });

  const findNotice = async (orgId: string, id: string, tx: Db | Tx = db) => {
    const n = await tx.fineNotice.findFirst({ where: { id, organisationId: orgId } });
    if (!n) throw notFound('Traffic notice');
    return n;
  };
  const one = async (orgId: string, n: NoticeRow) => noticeView(n, await labels(db, orgId));

  const detail = async (orgId: string, n: NoticeRow): Promise<FineNoticeDetail> => {
    const [view, attempts, payments, disputes] = await Promise.all([
      one(orgId, n),
      db.finePaymentAttempt.findMany({ where: { noticeId: n.id, organisationId: orgId }, orderBy: { createdAt: 'desc' } }),
      db.finePaymentRecord.findMany({ where: { noticeId: n.id, organisationId: orgId }, orderBy: { createdAt: 'desc' } }),
      db.fineDispute.findMany({ where: { noticeId: n.id, organisationId: orgId }, orderBy: { createdAt: 'desc' } }),
    ]);
    return {
      ...view,
      history: (n.history ?? []) as unknown as FineNoticeDetail['history'],
      attempts: attempts.map((a) => ({ id: a.id, status: a.status as FineAttemptStatus, officialUrl: a.officialUrl, initiatedBy: a.initiatedBy, resolution: a.resolution, createdAt: a.createdAt.toISOString(), resolvedAt: a.resolvedAt?.toISOString() ?? null })),
      payments: payments.map((p) => ({ id: p.id, evidence: p.evidence as 'verified_official_receipt' | 'provider_confirmation', receiptNumber: p.receiptNumber, amount: { amount: p.amountMinor / 100, currency: p.currency as Currency }, paidAt: p.paidAt, documentId: p.documentId, status: p.status as 'pending_verification' | 'verified' | 'rejected', recordedBy: p.recordedBy, verifiedBy: p.verifiedBy, verifiedAt: p.verifiedAt?.toISOString() ?? null, rejectionReason: p.rejectionReason })),
      disputes: disputes.map((d) => ({ id: d.id, status: d.status as FineDisputeStatus, reason: d.reason, officialReference: d.officialReference, outcome: d.outcome, openedBy: d.openedBy, createdAt: d.createdAt.toISOString(), history: (d.history ?? []) as unknown as FineNoticeDetail['history'] })),
    };
  };

  const pushHistory = (n: NoticeRow, entry: object) => [...(n.history as object[]), entry] as Prisma.InputJsonValue;

  // ---------------- Read ----------------
  r.get('/fines/summary', async (req, res) => {
    const { orgId } = tenantOf(req);
    const [rows, l] = await Promise.all([db.fineNotice.findMany({ where: { organisationId: orgId } }), labels(db, orgId)]);
    res.json({ data: summariseFines(rows.map((n) => noticeView(n, l)), new Date()) });
  });

  r.get('/fines/notices', async (req, res) => {
    const { orgId } = tenantOf(req);
    const q = req.query as Record<string, string | undefined>;
    const where: Prisma.FineNoticeWhereInput = { organisationId: orgId };
    if (q.paymentStatus) where.paymentStatus = q.paymentStatus;
    if (q.verification) where.verification = q.verification;
    if (q.disputeStatus) where.disputeStatus = q.disputeStatus;
    if (q.vehicleId) where.vehicleId = q.vehicleId;
    if (q.q) where.OR = [{ noticeReference: { contains: q.q, mode: 'insensitive' } }, { registration: { contains: q.q, mode: 'insensitive' } }, { offenceDescription: { contains: q.q, mode: 'insensitive' } }];
    const rows = await db.fineNotice.findMany({ where, orderBy: { noticeDate: 'desc' }, take: 5000 });
    const l = await labels(db, orgId);
    res.json({ data: rows.map((n) => noticeView(n, l)) });
  });

  r.get('/fines/notices/:id', async (req, res) => {
    const { orgId } = tenantOf(req);
    res.json({ data: await detail(orgId, await findNotice(orgId, req.params.id)) });
  });

  r.get('/fines/payments', async (req, res) => {
    const { orgId } = tenantOf(req);
    const [attempts, payments, notices] = await Promise.all([
      db.finePaymentAttempt.findMany({ where: { organisationId: orgId }, orderBy: { createdAt: 'desc' }, take: 1000 }),
      db.finePaymentRecord.findMany({ where: { organisationId: orgId }, orderBy: { createdAt: 'desc' }, take: 1000 }),
      db.fineNotice.findMany({ where: { organisationId: orgId }, select: { id: true, noticeReference: true, registration: true } }),
    ]);
    const nm = new Map(notices.map((n) => [n.id, n]));
    const data: FinePaymentHistoryRow[] = [
      ...attempts.map((a) => ({ id: a.id, kind: 'attempt' as const, noticeId: a.noticeId, noticeReference: nm.get(a.noticeId)?.noticeReference ?? '—', registration: nm.get(a.noticeId)?.registration ?? '—', status: a.status, amount: null, reference: null, actor: a.initiatedBy, at: a.createdAt.toISOString(), note: a.resolution })),
      ...payments.map((p) => ({ id: p.id, kind: 'receipt' as const, noticeId: p.noticeId, noticeReference: nm.get(p.noticeId)?.noticeReference ?? '—', registration: nm.get(p.noticeId)?.registration ?? '—', status: p.status, amount: { amount: p.amountMinor / 100, currency: p.currency as Currency }, reference: p.receiptNumber, actor: p.verifiedBy ?? p.recordedBy, at: (p.verifiedAt ?? p.createdAt).toISOString(), note: p.rejectionReason })),
    ].sort((a, b) => b.at.localeCompare(a.at));
    res.json({ data });
  });

  r.get('/fines/export.csv', async (req, res) => {
    const t = requirePermission(req, 'reports:export');
    const [rows, l] = await Promise.all([db.fineNotice.findMany({ where: { organisationId: t.orgId }, orderBy: { noticeDate: 'desc' } }), labels(db, t.orgId)]);
    await writeAudit(db, req, { entity: 'fine', entityId: t.orgId, action: 'exported', summary: `exported ${rows.length} traffic notice${rows.length === 1 ? '' : 's'}.` });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="traffic-notices-${today()}.csv"`);
    res.send(fineNoticesCsv(rows.map((n) => noticeView(n, l))) + '\r\n');
  });

  // ---------------- Record ----------------
  const createNotice = async (tx: Tx, req: Request, orgId: string, l: Labels, input: z.infer<typeof noticeInput>, source: 'manual' | 'import') =>
    tx.fineNotice.create({
      data: {
        organisationId: orgId,
        noticeReference: input.noticeReference,
        referenceKey: normaliseNoticeReference(input.noticeReference),
        registration: input.registration.toUpperCase(),
        vehicleId: l.byReg.get(normaliseRegistration(input.registration)) ?? null,
        offenceDescription: input.offenceDescription,
        offenceCode: input.offenceCode || null,
        offenceDate: input.offenceDate,
        noticeDate: input.noticeDate,
        location: input.location || null,
        amountMinor: input.amount ? toMinor(input.amount.amount) : null,
        currency: input.amount?.currency ?? null,
        notes: input.notes,
        source,
        recordedBy: tenantOf(req).auth.name,
        history: [historyEntry(req, source === 'import' ? 'imported' : 'recorded', 'Recorded as unverified until checked on the official portal.')],
      },
    });

  r.post('/fines/notices', async (req, res) => {
    const t = requirePermission(req, 'fines:write');
    const input = parse(noticeInput, req.body);
    if (await db.fineNotice.findFirst({ where: { organisationId: t.orgId, referenceKey: normaliseNoticeReference(input.noticeReference) } })) throw conflict('This notice reference is already recorded.');
    const l = await labels(db, t.orgId);
    const n = await db.$transaction(async (tx) => {
      const n = await createNotice(tx, req, t.orgId, l, input, 'manual');
      await writeAudit(tx, req, { entity: 'fine', entityId: n.id, vehicleId: n.vehicleId, action: 'created', summary: `recorded traffic notice ${n.noticeReference}${n.vehicleId ? ' for' : ' (no matching vehicle)'}` });
      await notifyFine(tx, env, t.orgId, n, `New traffic notice ${n.noticeReference}`, 'New notice');
      return n;
    });
    res.status(201).json({ data: noticeView(n, l) });
  });

  r.post('/fines/notices/import', async (req, res) => {
    const t = requirePermission(req, 'fines:write');
    const body = parse(z.object({ csv: z.string().max(2_000_000), dryRun: z.boolean().default(true) }), req.body);
    const { headers, rows } = csvToObjects(body.csv);
    const missing = ['notice_reference', 'registration', 'offence', 'offence_date', 'notice_date'].filter((h) => !headers.includes(h));
    if (missing.length) throw invalid(`The file is missing required columns: ${missing.join(', ')}.`);
    if (rows.length > 5000) throw invalid('Import at most 5,000 rows at a time.');
    const existing = new Set((await db.fineNotice.findMany({ where: { organisationId: t.orgId }, select: { referenceKey: true } })).map((x) => x.referenceKey));
    const seen = new Set<string>();
    const results: { row: number; status: 'imported' | 'duplicate' | 'invalid'; messages: string[]; reference?: string }[] = [];
    const accepted: z.infer<typeof noticeInput>[] = [];
    rows.forEach((row, i) => {
      const amount = row.amount ? Number(row.amount.replace(/,/g, '')) : null;
      const p = noticeInput.safeParse({
        noticeReference: row.notice_reference,
        registration: row.registration,
        offenceDescription: row.offence,
        offenceCode: row.offence_code || undefined,
        offenceDate: row.offence_date,
        noticeDate: row.notice_date,
        location: row.location || undefined,
        amount: amount != null ? { amount, currency: (row.currency ?? '').toUpperCase() } : null,
      });
      if (!p.success) return void results.push({ row: i + 2, status: 'invalid', messages: p.error.issues.map((x) => x.message), reference: row.notice_reference });
      const key = normaliseNoticeReference(p.data.noticeReference);
      if (seen.has(key) || existing.has(key)) return void results.push({ row: i + 2, status: 'duplicate', messages: [seen.has(key) ? 'Repeated earlier in this file.' : 'Already recorded.'], reference: p.data.noticeReference });
      seen.add(key);
      accepted.push(p.data);
      results.push({ row: i + 2, status: 'imported', messages: body.dryRun ? ['Ready to import.'] : [], reference: p.data.noticeReference });
    });
    if (!body.dryRun && accepted.length) {
      const l = await labels(db, t.orgId);
      await db.$transaction(async (tx) => {
        for (const input of accepted) await createNotice(tx, req, t.orgId, l, input, 'import');
        await writeAudit(tx, req, { entity: 'fine', entityId: t.orgId, action: 'imported', summary: `imported ${accepted.length} traffic notice${accepted.length === 1 ? '' : 's'} as unverified.` });
      });
    }
    res.json({ data: { dryRun: body.dryRun, rows: results, ready: accepted.length, imported: body.dryRun ? 0 : accepted.length, duplicates: results.filter((x) => x.status === 'duplicate').length, invalid: results.filter((x) => x.status === 'invalid').length } });
  });

  r.patch('/fines/notices/:id', async (req, res) => {
    const t = requirePermission(req, 'fines:write');
    const input = parse(noticeInput, req.body);
    const n = await findNotice(t.orgId, req.params.id);
    if (n.paymentStatus === 'paid') throw conflict('A paid notice cannot be changed.');
    const key = normaliseNoticeReference(input.noticeReference);
    if (key !== n.referenceKey && (await db.fineNotice.findFirst({ where: { organisationId: t.orgId, referenceKey: key } }))) throw conflict('This notice reference is already recorded.');
    const l = await labels(db, t.orgId);
    const updated = await db.$transaction(async (tx) => {
      const u = await tx.fineNotice.update({
        where: { id: n.id },
        data: {
          noticeReference: input.noticeReference,
          referenceKey: key,
          registration: input.registration.toUpperCase(),
          vehicleId: l.byReg.get(normaliseRegistration(input.registration)) ?? null,
          offenceDescription: input.offenceDescription,
          offenceCode: input.offenceCode || null,
          offenceDate: input.offenceDate,
          noticeDate: input.noticeDate,
          location: input.location || null,
          amountMinor: input.amount ? toMinor(input.amount.amount) : null,
          currency: input.amount?.currency ?? null,
          notes: input.notes,
          // A corrected notice must be checked again.
          verification: 'unverified',
          amountVerified: false,
          history: pushHistory(n, historyEntry(req, 'corrected', 'Details changed; verification reset.')),
        },
      });
      await writeAudit(tx, req, { entity: 'fine', entityId: n.id, vehicleId: u.vehicleId, action: 'updated', summary: `corrected traffic notice ${u.noticeReference}; it must be verified again.` });
      return u;
    });
    res.json({ data: noticeView(updated, l) });
  });

  // ---------------- Verify on the official portal ----------------
  r.post('/fines/notices/:id/verify', async (req, res) => {
    const t = requirePermission(req, 'fines:verify');
    const body = parse(z.object({ amountVerified: z.boolean(), driverId: uuid.nullable().optional(), note: z.string().trim().max(1000).optional() }), req.body);
    const n = await findNotice(t.orgId, req.params.id);
    if (body.amountVerified && n.amountMinor == null) throw invalid('Record the amount shown on the official portal before confirming it.');
    if (body.driverId && !(await db.driver.findFirst({ where: { id: body.driverId, organisationId: t.orgId } }))) throw notFound('Driver');
    const updated = await db.$transaction(async (tx) => {
      const u = await tx.fineNotice.update({
        where: { id: n.id },
        data: {
          verification: 'verified',
          amountVerified: body.amountVerified,
          lastVerifiedAt: new Date(),
          lastVerifiedBy: t.auth.name,
          ...(body.driverId !== undefined ? { driverId: body.driverId, driverVerifiedBy: body.driverId ? t.auth.name : null } : {}),
          history: pushHistory(n, historyEntry(req, 'verified', body.note ?? 'Checked against the official portal.')),
        },
      });
      await writeAudit(tx, req, { entity: 'fine', entityId: n.id, vehicleId: n.vehicleId, driverId: body.driverId ?? null, action: 'verified', summary: `verified traffic notice ${n.noticeReference} against the official portal${body.amountVerified ? ', including the amount' : ''}.` });
      return u;
    });
    res.json({ data: await one(t.orgId, updated) });
  });

  r.post('/fines/notices/:id/cancel', async (req, res) => {
    const t = requirePermission(req, 'fines:verify');
    const { reason } = parse(z.object({ reason: z.string().trim().min(10, 'Explain why the notice no longer applies (at least 10 characters).').max(1000) }), req.body);
    const n = await findNotice(t.orgId, req.params.id);
    if (n.paymentStatus === 'paid') throw conflict('A paid notice cannot be cancelled.');
    const updated = await db.$transaction(async (tx) => {
      await tx.finePaymentAttempt.updateMany({ where: { noticeId: n.id, status: { in: [...OPEN_ATTEMPT] } }, data: { status: 'cancelled', resolution: 'Notice cancelled.', resolvedAt: new Date() } });
      const u = await tx.fineNotice.update({ where: { id: n.id }, data: { paymentStatus: 'cancelled', history: pushHistory(n, historyEntry(req, 'cancelled', reason)) } });
      await writeAudit(tx, req, { entity: 'fine', entityId: n.id, vehicleId: n.vehicleId, action: 'cancelled', summary: `marked traffic notice ${n.noticeReference} as cancelled: ${reason}` });
      return u;
    });
    res.json({ data: await one(t.orgId, updated) });
  });

  // ---------------- Official-portal payment handoff ----------------
  r.post('/fines/notices/:id/payments', async (req, res) => {
    const t = requirePermission(req, 'fines:pay');
    const key = req.get('Idempotency-Key');
    if (!key || !/^[A-Za-z0-9_-]{16,128}$/.test(key)) throw invalid('Send an Idempotency-Key header (16 to 128 letters, digits, - or _).');
    const replay = await db.finePaymentAttempt.findUnique({ where: { organisationId_idempotencyKey: { organisationId: t.orgId, idempotencyKey: key } } });
    if (replay) {
      if (replay.noticeId !== req.params.id) throw conflict('This Idempotency-Key was used for another notice.');
      const n = await findNotice(t.orgId, req.params.id);
      return void res.status(200).json({ data: { attemptId: replay.id, officialUrl: replay.officialUrl, noticeReference: n.noticeReference, replayed: true, notice: await one(t.orgId, n) } });
    }
    const adapter = FINE_ADAPTERS.paymyfines!;
    const result = await db.$transaction(async (tx) => {
      // Lock the notice row so two different keys cannot both start a payment.
      await tx.$queryRaw`SELECT id FROM "FineNotice" WHERE id = ${req.params.id} AND "organisationId" = ${t.orgId} FOR UPDATE`;
      const n = await findNotice(t.orgId, req.params.id, tx);
      const blocker = paymentBlocker({ verification: n.verification as 'verified', paymentStatus: n.paymentStatus as FinePaymentStatus, disputeStatus: n.disputeStatus as FineDisputeStatus, amountVerified: n.amountVerified });
      if (blocker) throw new HttpError(409, 'payment_not_allowed', blocker);
      const officialUrl = adapter.officialPaymentUrl(n.noticeReference);
      const a = await tx.finePaymentAttempt.create({ data: { organisationId: t.orgId, noticeId: n.id, idempotencyKey: key, officialUrl, initiatedBy: t.auth.name, initiatedById: t.auth.userId } });
      const u = await tx.fineNotice.update({ where: { id: n.id }, data: { paymentStatus: 'pending_payment', history: pushHistory(n, historyEntry(req, 'payment_handoff', 'Official portal opened. Not paid until an official receipt is verified.')) } });
      await writeAudit(tx, req, { entity: 'fine', entityId: n.id, vehicleId: n.vehicleId, action: 'payment_initiated', summary: `opened the official portal to pay traffic notice ${n.noticeReference}.` });
      return { a, u };
    });
    res.status(201).json({ data: { attemptId: result.a.id, officialUrl: result.a.officialUrl, noticeReference: result.u.noticeReference, replayed: false, notice: await one(t.orgId, result.u) } });
  });

  r.post('/fines/attempts/:id/status', async (req, res) => {
    const t = requirePermission(req, 'fines:pay');
    const body = parse(z.object({ status: z.enum(['awaiting_receipt', 'failed', 'cancelled']), note: z.string().trim().max(1000).optional() }), req.body);
    const a = await db.finePaymentAttempt.findFirst({ where: { id: req.params.id, organisationId: t.orgId } });
    if (!a) throw notFound('Payment attempt');
    if (!OPEN_ATTEMPT.includes(a.status as FineAttemptStatus)) throw conflict('This payment attempt is already closed.');
    if (body.status !== 'awaiting_receipt' && !body.note) throw invalid('Add a note saying what happened.', { note: ['Required.'] });
    const n = await findNotice(t.orgId, a.noticeId);
    const updated = await db.$transaction(async (tx) => {
      await tx.finePaymentAttempt.update({ where: { id: a.id }, data: { status: body.status, resolution: body.note ?? null, ...(body.status !== 'awaiting_receipt' ? { resolvedAt: new Date() } : {}) } });
      // "I paid" is not proof: the notice waits for a verified receipt.
      const paymentStatus: FinePaymentStatus = body.status === 'awaiting_receipt' ? 'payment_processing' : body.status === 'failed' ? 'failed' : 'outstanding';
      const u = await tx.fineNotice.update({ where: { id: n.id }, data: { paymentStatus, history: pushHistory(n, historyEntry(req, `attempt_${body.status}`, body.note)) } });
      await writeAudit(tx, req, { entity: 'fine', entityId: n.id, vehicleId: n.vehicleId, action: 'status_changed', summary: `recorded that the payment of traffic notice ${n.noticeReference} is ${body.status === 'awaiting_receipt' ? 'awaiting its official receipt' : body.status}.` });
      if (body.status === 'failed') await notifyFine(tx, env, t.orgId, u, `Payment failed for traffic notice ${n.noticeReference}`, 'Payment failed');
      return u;
    });
    res.json({ data: await one(t.orgId, updated) });
  });

  // ---------------- Official receipts (maker-checker) ----------------
  r.post('/fines/notices/:id/receipts', async (req, res) => {
    const t = requirePermission(req, 'fines:pay');
    const body = parse(z.object({ receiptNumber: z.string().trim().min(3).max(64), amount: z.object({ amount: z.number().positive().max(1e7), currency }), paidAt: isoDate, documentId: uuid.optional(), attemptId: uuid.optional() }), req.body);
    const n = await findNotice(t.orgId, req.params.id);
    if (n.paymentStatus === 'paid' || n.paymentStatus === 'cancelled') throw conflict(`This notice is ${n.paymentStatus}.`);
    if (body.paidAt > today()) throw invalid('The payment date cannot be in the future.');
    if (body.documentId && !(await db.document.findFirst({ where: { id: body.documentId, organisationId: t.orgId, deletedAt: null } }))) throw notFound('Document');
    if (body.attemptId && !(await db.finePaymentAttempt.findFirst({ where: { id: body.attemptId, organisationId: t.orgId, noticeId: n.id } }))) throw notFound('Payment attempt');
    if (await db.finePaymentRecord.findFirst({ where: { organisationId: t.orgId, receiptNumber: body.receiptNumber } })) throw conflict('This receipt number is already recorded. A receipt can settle only one notice.');
    const created = await db.$transaction(async (tx) => {
      const p = await tx.finePaymentRecord.create({ data: { organisationId: t.orgId, noticeId: n.id, attemptId: body.attemptId ?? null, evidence: 'verified_official_receipt', receiptNumber: body.receiptNumber, amountMinor: toMinor(body.amount.amount), currency: body.amount.currency, paidAt: body.paidAt, documentId: body.documentId ?? null, recordedBy: t.auth.name, recordedById: t.auth.userId } });
      await tx.fineNotice.update({ where: { id: n.id }, data: { paymentStatus: 'payment_processing', history: pushHistory(n, historyEntry(req, 'receipt_recorded', `Official receipt ${body.receiptNumber} recorded; awaiting verification by a second person.`)) } });
      await writeAudit(tx, req, { entity: 'fine', entityId: n.id, vehicleId: n.vehicleId, action: 'receipt_recorded', summary: `recorded official receipt ${body.receiptNumber} for traffic notice ${n.noticeReference}; it needs verification.` });
      return p;
    });
    res.status(201).json({ data: { id: created.id, status: created.status } });
  });

  r.post('/fines/receipts/:id/verification', async (req, res) => {
    const t = requirePermission(req, 'fines:verify');
    const body = parse(z.object({ decision: z.enum(['verified', 'rejected']), reason: z.string().trim().max(1000).optional() }), req.body);
    const p = await db.finePaymentRecord.findFirst({ where: { id: req.params.id, organisationId: t.orgId } });
    if (!p) throw notFound('Receipt');
    if (p.status !== 'pending_verification') throw conflict('This receipt has already been reviewed.');
    if (p.recordedById === t.auth.userId) throw forbidden('A receipt must be verified by someone other than the person who recorded it.');
    if (body.decision === 'rejected' && !body.reason) throw invalid('Give the reason for rejecting the receipt.', { reason: ['Required.'] });
    const n = await findNotice(t.orgId, p.noticeId);
    if (body.decision === 'verified' && n.amountMinor != null && n.currency && (n.currency !== p.currency || n.amountMinor !== p.amountMinor) && !body.reason) {
      throw invalid('The receipt amount differs from the notice amount. Add a note explaining the difference to verify it.', { reason: ['Required when amounts differ.'] });
    }
    const updated = await db.$transaction(async (tx) => {
      await tx.finePaymentRecord.update({ where: { id: p.id }, data: { status: body.decision, verifiedBy: t.auth.name, verifiedById: t.auth.userId, verifiedAt: new Date(), rejectionReason: body.decision === 'rejected' ? body.reason : null } });
      if (p.attemptId) await tx.finePaymentAttempt.update({ where: { id: p.attemptId }, data: { status: body.decision === 'verified' ? 'confirmed' : 'failed', resolution: body.decision === 'verified' ? `Official receipt ${p.receiptNumber} verified.` : `Receipt rejected: ${body.reason}`, resolvedAt: new Date() } });
      else if (body.decision === 'verified') await tx.finePaymentAttempt.updateMany({ where: { noticeId: n.id, status: { in: [...OPEN_ATTEMPT] } }, data: { status: 'confirmed', resolution: `Official receipt ${p.receiptNumber} verified.`, resolvedAt: new Date() } });
      const u = await tx.fineNotice.update({
        where: { id: n.id },
        data:
          body.decision === 'verified'
            ? { paymentStatus: 'paid', officialReceiptRef: p.receiptNumber, history: pushHistory(n, historyEntry(req, 'paid', `Official receipt ${p.receiptNumber} verified.${body.reason ? ` ${body.reason}` : ''}`)) }
            : { paymentStatus: 'outstanding', history: pushHistory(n, historyEntry(req, 'receipt_rejected', body.reason)) },
      });
      await writeAudit(tx, req, { entity: 'fine', entityId: n.id, vehicleId: n.vehicleId, action: body.decision === 'verified' ? 'payment_confirmed' : 'rejected', summary: body.decision === 'verified' ? `verified official receipt ${p.receiptNumber}; traffic notice ${n.noticeReference} is paid.` : `rejected receipt ${p.receiptNumber} for traffic notice ${n.noticeReference}: ${body.reason}` });
      await notifyFine(tx, env, t.orgId, u, body.decision === 'verified' ? `Traffic notice ${n.noticeReference} paid` : `Receipt rejected for traffic notice ${n.noticeReference}`, body.decision === 'verified' ? 'Payment confirmed by verified receipt' : 'Payment not confirmed');
      return u;
    });
    res.json({ data: await one(t.orgId, updated) });
  });

  // ---------------- Disputes ----------------
  r.post('/fines/notices/:id/disputes', async (req, res) => {
    const t = requirePermission(req, 'fines:write');
    const body = parse(z.object({ reason: z.string().trim().min(10, 'Explain the grounds for the dispute (at least 10 characters).').max(2000), officialReference: z.string().trim().max(80).optional() }), req.body);
    const n = await findNotice(t.orgId, req.params.id);
    if (!DISPUTE_FLOW[n.disputeStatus as FineDisputeStatus].includes('open')) throw conflict('This notice already has an active or closed dispute.');
    if (n.paymentStatus === 'paid') throw conflict('A paid notice cannot be disputed here.');
    const updated = await db.$transaction(async (tx) => {
      await tx.fineDispute.create({ data: { organisationId: t.orgId, noticeId: n.id, reason: body.reason, officialReference: body.officialReference || null, openedBy: t.auth.name, history: [historyEntry(req, 'open', body.reason)] } });
      const u = await tx.fineNotice.update({ where: { id: n.id }, data: { disputeStatus: 'open', history: pushHistory(n, historyEntry(req, 'disputed', body.reason)) } });
      await writeAudit(tx, req, { entity: 'fine', entityId: n.id, vehicleId: n.vehicleId, action: 'disputed', summary: `opened a dispute on traffic notice ${n.noticeReference}.` });
      await notifyFine(tx, env, t.orgId, u, `Dispute opened on traffic notice ${n.noticeReference}`, 'Dispute status update');
      return u;
    });
    res.status(201).json({ data: await detail(t.orgId, updated) });
  });

  r.post('/fines/disputes/:id/status', async (req, res) => {
    const t = requirePermission(req, 'fines:write');
    const body = parse(z.object({ status: z.enum(['under_review', 'upheld', 'rejected', 'withdrawn']), note: z.string().trim().min(3, 'Add a note.').max(2000), officialReference: z.string().trim().max(80).optional() }), req.body);
    const d = await db.fineDispute.findFirst({ where: { id: req.params.id, organisationId: t.orgId } });
    if (!d) throw notFound('Dispute');
    if (!DISPUTE_FLOW[d.status as FineDisputeStatus].includes(body.status)) throw conflict(`A dispute that is ${d.status.replace('_', ' ')} cannot move to ${body.status.replace('_', ' ')}.`);
    if ((body.status === 'upheld' || body.status === 'rejected') && !(body.officialReference || d.officialReference)) throw invalid('Record the official reference for the decision.', { officialReference: ['Required for a decision.'] });
    const n = await findNotice(t.orgId, d.noticeId);
    const updated = await db.$transaction(async (tx) => {
      await tx.fineDispute.update({ where: { id: d.id }, data: { status: body.status, officialReference: body.officialReference || d.officialReference, outcome: ['upheld', 'rejected'].includes(body.status) ? body.note : d.outcome, history: [...(d.history as object[]), historyEntry(req, body.status, body.note)] } });
      const u = await tx.fineNotice.update({
        where: { id: n.id },
        data: {
          disputeStatus: body.status,
          // An upheld dispute cancels the notice; nothing is owed.
          ...(body.status === 'upheld' ? { paymentStatus: 'cancelled' } : {}),
          history: pushHistory(n, historyEntry(req, `dispute_${body.status}`, body.note)),
        },
      });
      await writeAudit(tx, req, { entity: 'fine', entityId: n.id, vehicleId: n.vehicleId, action: 'status_changed', summary: `moved the dispute on traffic notice ${n.noticeReference} to ${body.status.replace('_', ' ')}.` });
      await notifyFine(tx, env, t.orgId, u, `Dispute ${FINE_DISPUTE_LABEL[body.status].toLowerCase()} for ${n.noticeReference}`, 'Dispute status update');
      return u;
    });
    res.json({ data: await one(t.orgId, updated) });
  });

  // ---------------- Provider connection ----------------
  const providerView = async (orgId: string): Promise<FineProviderView[]> => {
    const [providers, conns] = await Promise.all([db.fineProvider.findMany(), db.fineProviderConnection.findMany({ where: { organisationId: orgId } })]);
    return providers.map((p) => {
      const c = conns.find((x) => x.providerCode === p.code);
      return {
        code: p.code,
        name: p.name,
        officialUrl: p.officialUrl,
        apiAvailable: p.apiAvailable,
        assessment: p.assessment,
        assessedAt: p.assessedAt.toISOString(),
        status: (c?.status ?? 'not_connected') as FineProviderView['status'],
        credentialConfigured: !!c?.credentialCiphertext,
        credentialHint: c?.credentialHint ?? null,
        evidence: c?.evidence ?? null,
        lastHealthAt: c?.lastHealthAt?.toISOString() ?? null,
        lastHealthStatus: c?.lastHealthStatus ?? null,
        lastError: c?.lastError ?? null,
        history: (c?.history ?? []) as unknown as FineProviderView['history'],
      };
    });
  };

  r.get('/fines/providers', async (req, res) => {
    res.json({ data: await providerView(tenantOf(req).orgId) });
  });

  // The organisation can record its request and evidence, and store issued credentials. Only CHENGETA staff move a
  // connection beyond Under review, and Live is refused while the provider has no documented API.
  r.put('/fines/providers/:code/connection', async (req, res) => {
    const t = requirePermission(req, 'integrations:manage');
    const body = parse(z.object({ requestReview: z.boolean().default(false), evidence: z.string().trim().max(4000).optional(), credential: z.string().min(8).max(4000).optional() }), req.body);
    const provider = await db.fineProvider.findUnique({ where: { code: req.params.code } });
    if (!provider) throw notFound('Provider');
    const existing = await db.fineProviderConnection.findUnique({ where: { organisationId_providerCode: { organisationId: t.orgId, providerCode: provider.code } } });
    const status = body.requestReview && (!existing || existing.status === 'not_connected') ? 'under_review' : (existing?.status ?? 'not_connected');
    const entry = historyEntry(req, body.credential ? 'credential_stored' : body.requestReview ? 'review_requested' : 'evidence_updated');
    const data = {
      status,
      ...(body.evidence !== undefined ? { evidence: body.evidence } : {}),
      ...(body.credential ? { credentialCiphertext: encryptSecret(env, body.credential), credentialHint: secretHint(body.credential) } : {}),
      history: [...((existing?.history as object[]) ?? []), entry] as Prisma.InputJsonValue,
    };
    await db.$transaction(async (tx) => {
      await tx.fineProviderConnection.upsert({ where: { organisationId_providerCode: { organisationId: t.orgId, providerCode: provider.code } }, create: { organisationId: t.orgId, providerCode: provider.code, ...data }, update: data });
      await writeAudit(tx, req, { entity: 'integration', entityId: provider.code, action: 'updated', summary: `${body.credential ? 'stored new credentials for' : body.requestReview ? 'requested review of the connection to' : 'updated the connection evidence for'} ${provider.name}.` });
    });
    res.json({ data: (await providerView(t.orgId)).find((p) => p.code === provider.code) });
  });

  r.post('/fines/providers/:code/health', async (req, res) => {
    const t = requirePermission(req, 'integrations:manage');
    const adapter = FINE_ADAPTERS[req.params.code];
    if (!adapter) throw notFound('Provider');
    const h = await adapter.health();
    await db.fineProviderConnection.upsert({
      where: { organisationId_providerCode: { organisationId: t.orgId, providerCode: adapter.code } },
      create: { organisationId: t.orgId, providerCode: adapter.code, lastHealthAt: new Date(), lastHealthStatus: h.ok ? 'ok' : 'unavailable', lastError: h.ok ? null : h.detail },
      update: { lastHealthAt: new Date(), lastHealthStatus: h.ok ? 'ok' : 'unavailable', lastError: h.ok ? null : h.detail },
    });
    res.json({ data: (await providerView(t.orgId)).find((p) => p.code === adapter.code) });
  });

  return r;
}

export { CONNECTION_STATES };
