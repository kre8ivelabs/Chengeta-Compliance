import { Router } from 'express';
import { z } from 'zod';
import type { Db } from '../db.ts';
import type { Env } from '../env.ts';
import type { Enquiry as Row, Prisma } from '../../generated/client.ts';
import { conflict, invalid, notFound } from '../errors.ts';
import { rateLimit } from '../middleware/security.ts';
import { parse } from '../validation.ts';
import { nextNumber, serial } from '../payments/engine.ts';
import { platformAudit, requirePlatform } from '../platform.ts';
import { ENQUIRY_TYPES, type EnquiryReceipt, type EnquiryStatus, type EnquiryView } from '../../../src/types/commercial.ts';

const text = (max: number) => z.string().trim().max(max);
const enquiry = z.object({
  type: z.enum(ENQUIRY_TYPES),
  fullName: text(120).min(2, 'Enter your full name.'),
  organisation: text(160).min(2, 'Enter your organisation.'),
  email: z.email('Enter a valid business email address.').transform((e) => e.trim().toLowerCase()),
  phone: text(40).default(''),
  message: text(4000).min(10, 'Tell us a little more (at least 10 characters).'),
  planCode: z.enum(['starter', 'professional', 'business', 'enterprise']).nullish(),
  fleetSize: z.enum(['small', 'medium', 'large', 'enterprise']).nullish(),
  website: z.string().max(200).optional(),
});

export function enquiryView(e: Row): EnquiryView {
  return {
    id: e.id,
    reference: e.reference,
    type: e.type as EnquiryView['type'],
    fullName: e.fullName,
    organisation: e.organisation,
    email: e.email,
    phone: e.phone,
    message: e.message,
    planCode: e.planCode,
    fleetSize: e.fleetSize,
    status: e.status as EnquiryStatus,
    notification: e.notification,
    handledBy: e.handledBy,
    handledAt: e.handledAt?.toISOString() ?? null,
    notes: Array.isArray(e.notes) ? (e.notes as EnquiryView['notes']) : [],
    createdAt: e.createdAt.toISOString(),
  };
}

/**
 * Public website enquiries. The enquiry is stored on the server and listed in
 * the Control Centre. No email is delivered: without a provider, a notification
 * to CHENGETA is only recorded (and only if ENQUIRY_NOTIFY_EMAIL is set), and the
 * response says so rather than claiming delivery.
 */
export function publicEnquiryRoutes(db: Db, env: Env) {
  const r = Router();
  r.post(
    '/public/enquiries',
    rateLimit({ windowMs: 3_600_000, max: env.ENQUIRY_RATE_LIMIT_PER_HOUR, key: (q) => `enquiry:${q.ip}`, code: 'enquiry_rate_limited' }),
    async (req, res) => {
      const body = parse(enquiry, req.body);
      if (body.website) throw invalid('The enquiry could not be accepted.');
      const key = req.get('Idempotency-Key')?.trim() || null;
      if (key && (key.length < 8 || key.length > 200)) throw invalid('Idempotency-Key must be 8–200 characters.');
      const out = await serial(db, async (tx) => {
        if (key) {
          const prior = await tx.enquiry.findUnique({ where: { idempotencyKey: key } });
          if (prior) {
            if (prior.email !== body.email) throw conflict('This Idempotency-Key was used for a different enquiry.');
            return prior;
          }
        }
        const year = new Date().getUTCFullYear();
        const n = await nextNumber(tx, `enquiry-${year}`);
        const notify = env.ENQUIRY_NOTIFY_EMAIL;
        const row = await tx.enquiry.create({
          data: {
            reference: `ENQ-${year}-${String(n).padStart(5, '0')}`,
            type: body.type,
            fullName: body.fullName,
            organisation: body.organisation,
            email: body.email,
            phone: body.phone,
            message: body.message,
            planCode: body.planCode ?? null,
            fleetSize: body.fleetSize ?? null,
            notification: notify ? 'recorded' : 'not_configured',
            networkAddress: req.ip ?? '',
            idempotencyKey: key,
          },
        });
        // Holds no message body or contact details: staff read the enquiry in the Control Centre.
        if (notify) await tx.outboundEmail.create({ data: { to: notify, template: 'enquiry_notification', subject: `New website enquiry ${row.reference} (${body.type.replace('_', ' ')})`, organisationId: null } });
        return row;
      });
      const receipt: EnquiryReceipt = { reference: out.reference, notification: out.notification === 'recorded' ? 'recorded' : 'not_configured' };
      res.status(201).json({ data: receipt });
    },
  );
  return r;
}

const update = z.object({
  status: z.enum(['new', 'in_progress', 'closed']),
  note: text(2000).min(3, 'Add a short note (at least 3 characters).'),
});

/** CHENGETA staff: website enquiries. Reading needs platform:support:read; changes need platform:support:manage and are audited. */
export function platformEnquiryRoutes(db: Db) {
  const r = Router();
  r.get('/enquiries', async (req, res) => {
    requirePlatform(req, 'platform:support:read');
    const status = typeof req.query.status === 'string' && ['new', 'in_progress', 'closed'].includes(req.query.status) ? req.query.status : undefined;
    const rows = await db.enquiry.findMany({ where: status ? { status } : {}, orderBy: { createdAt: 'desc' }, take: 500 });
    res.json({ data: rows.map(enquiryView) });
  });
  r.post('/enquiries/:id', async (req, res) => {
    const a = requirePlatform(req, 'platform:support:manage');
    const body = parse(update, req.body);
    const row = await serial(db, async (tx) => {
      const e = await tx.enquiry.findUnique({ where: { id: String(req.params.id) } });
      if (!e) throw notFound('Enquiry');
      const notes = [...(Array.isArray(e.notes) ? (e.notes as unknown[]) : []), { at: new Date().toISOString(), by: a.name, text: body.note, status: body.status }];
      const saved = await tx.enquiry.update({ where: { id: e.id }, data: { status: body.status, notes: notes as Prisma.InputJsonValue, handledBy: a.name, handledAt: new Date() } });
      await platformAudit(tx, a, 'enquiry_updated', null, `Enquiry ${e.reference}: ${e.status} to ${body.status}. ${body.note}`);
      return saved;
    });
    res.json({ data: enquiryView(row) });
  });
  return r;
}
