import { Router, type Request } from 'express';
import { z } from 'zod';
import type { Db } from '../db.ts';
import { authOf } from '../context.ts';
import { requirePlatform } from '../platform.ts';
import { forbidden, invalid, notFound } from '../errors.ts';
import { parse } from '../validation.ts';
import type { ProviderAdapter } from '../payments/providers.ts';
import { ensureProviders, providerDto } from './payments.ts';
import { modeBlocker, DEMO_PROVIDER_ID } from '../../../src/domain/payments/providers.ts';
import type { ProviderMode } from '../../../src/types/payments.ts';

async function platformAudit(db: Db, req: Request, action: string, summary: string, organisationId: string | null = null) {
  const a = authOf(req);
  await db.platformAuditEvent.create({ data: { actorId: a.userId, actor: a.name, action, organisationId, summary } });
}

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable();

/**
 * CHENGETA staff: provider evidence and modes, beneficiaries, webhook log.
 * No route here returns customer records or documents, and no credential is
 * ever accepted or returned: credentials are set only in the server environment.
 */
export function platformPaymentRoutes(db: Db, adapters: Map<string, ProviderAdapter>): Router {
  const r = Router();
  // Reading needs billing oversight or integration management; changing needs integration management.
  r.use(['/payments', '/payment-providers', '/beneficiaries'], (req, _res, next) => {
    try {
      if (req.method === 'GET') {
        try {
          requirePlatform(req, 'platform:integrations:manage');
        } catch {
          requirePlatform(req, 'platform:billing:read');
        }
      } else requirePlatform(req, 'platform:integrations:manage');
      next();
    } catch (e) {
      next(e);
    }
  });

  r.get('/payments', async (_req, res) => {
    await ensureProviders(db);
    const [providers, beneficiaries, webhooks, audit] = await Promise.all([
      db.paymentProviderConfig.findMany({ orderBy: { name: 'asc' } }),
      db.beneficiary.findMany({ orderBy: { name: 'asc' } }),
      db.webhookEvent.findMany({ orderBy: { receivedAt: 'desc' }, take: 200 }),
      db.platformAuditEvent.findMany({ orderBy: { at: 'desc' }, take: 200 }),
    ]);
    res.json({ data: { providers: providers.map((p) => providerDto(p, adapters)), beneficiaries, webhooks, audit } });
  });

  r.put('/payment-providers/:id', async (req, res) => {
    const a = authOf(req);
    const body = parse(
      z.object({
        mode: z.enum(['demonstration', 'not_configured', 'sandbox', 'live']),
        agreementSignedAt: date,
        certificationCompletedAt: date,
        liveTestPassedAt: date,
        feePercent: z.number().min(0).max(20).nullable(),
        feeFixedMinor: z.number().int().min(0).nullable(),
      }),
      req.body,
    );
    await ensureProviders(db);
    const row = await db.paymentProviderConfig.findUnique({ where: { id: String(req.params.id) } });
    if (!row) throw notFound('Provider');
    const toDate = (s: string | null) => (s ? new Date(`${s}T00:00:00Z`) : null);
    const candidate = { ...providerDto(row, adapters), agreementSignedAt: body.agreementSignedAt, certificationCompletedAt: body.certificationCompletedAt, liveTestPassedAt: body.liveTestPassedAt };
    const blocker = modeBlocker(candidate, body.mode as ProviderMode);
    if (blocker) throw invalid(blocker, { mode: [blocker] });
    // An adapter that has not been built cannot be switched on, whatever evidence is recorded.
    if ((body.mode === 'sandbox' || body.mode === 'live') && !adapters.get(row.id)?.implemented) throw invalid(`The ${row.name} integration is not built yet, so it cannot be switched to ${body.mode}.`, { mode: ['Integration not built.'] });
    const updated = await db.paymentProviderConfig.update({
      where: { id: row.id },
      data: { mode: body.mode, agreementSignedAt: toDate(body.agreementSignedAt), certificationCompletedAt: toDate(body.certificationCompletedAt), liveTestPassedAt: toDate(body.liveTestPassedAt), feePercent: body.feePercent, feeFixedMinor: body.feeFixedMinor, updatedBy: a.name },
    });
    await platformAudit(db, req, 'provider_updated', `Updated ${row.name}: mode ${row.mode} → ${body.mode}; agreement ${body.agreementSignedAt ?? 'none'}, certification ${body.certificationCompletedAt ?? 'none'}, live test ${body.liveTestPassedAt ?? 'none'}.`);
    res.json({ data: providerDto(updated, adapters) });
  });

  const beneficiaryBody = z.object({
    id: z.string().regex(/^[a-z0-9-]{3,60}$/, 'Use lower-case letters, digits and hyphens.'),
    name: z.string().trim().min(2).max(160),
    type: z.enum(['chengeta', 'authority', 'insurer', 'toll_operator', 'service_provider']),
    settlement: z.enum(['chengeta_collection', 'provider_split', 'beneficiary_channel', 'manual_transfer']),
    providerId: z.string().nullable().default(null),
    arrangementReference: z.string().trim().max(120).nullable().default(null),
    instructions: z.string().trim().max(2000).default(''),
    currencies: z.array(z.enum(['USD', 'ZWG'])).min(1),
    active: z.boolean().default(true),
  });

  r.put('/beneficiaries/:id', async (req, res) => {
    const body = parse(beneficiaryBody, { ...req.body, id: String(req.params.id) });
    // CHENGETA collects only its own money. Third parties are paid through a recorded settlement arrangement or directly by the customer.
    if (body.settlement === 'chengeta_collection' && body.type !== 'chengeta') throw invalid('Only CHENGETA’s own invoices are collected into CHENGETA’s merchant account. Choose another settlement method for third parties.', { settlement: ['Not allowed for third parties.'] });
    if (body.settlement === 'provider_split' && (!body.providerId || !body.arrangementReference)) throw invalid('Provider settlement needs the provider and the reference of the signed settlement arrangement.', { arrangementReference: ['Required for provider settlement.'] });
    if (body.providerId && body.providerId !== DEMO_PROVIDER_ID && !(await db.paymentProviderConfig.findUnique({ where: { id: body.providerId } }))) throw notFound('Provider');
    const existing = await db.beneficiary.findUnique({ where: { id: body.id } });
    const saved = await db.beneficiary.upsert({ where: { id: body.id }, create: body, update: body });
    await platformAudit(db, req, existing ? 'beneficiary_updated' : 'beneficiary_created', `${existing ? 'Updated' : 'Added'} beneficiary ${body.name} (${body.settlement}${body.arrangementReference ? `, arrangement ${body.arrangementReference}` : ''}).`);
    res.json({ data: saved });
  });

  return r;
}
