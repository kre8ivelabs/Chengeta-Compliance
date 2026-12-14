import { Router } from 'express';
import { z } from 'zod';
import type { Db } from '../db.ts';
import type { Prisma } from '../../generated/client.ts';
import { requirePermission, tenantOf } from '../context.ts';
import { writeAudit } from '../audit.ts';
import { conflict, forbidden, invalid, notFound } from '../errors.ts';
import { loadSettings } from '../evaluation.ts';
import { parse, uuid } from '../validation.ts';
import { nextNumber, serial } from '../payments/engine.ts';
import { canReopen, loadTickets, ticketEvent } from '../support.ts';
import { KNOWLEDGE_BASE } from '../../../src/domain/knowledgeBase.ts';
import type { SupportAccessRequest, SupportGrant, TicketAttachment } from '../../../src/types/commercial.ts';

const ATTACHMENT_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'text/csv', 'text/plain', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel'];

/**
 * Attachments: either a link to a document already in the organisation's
 * Document Centre (documentId, checked to belong to this organisation), or a
 * description of a file (name, size, type). File bytes are not uploaded to
 * support tickets on this server.
 */
const attachments = z
  .array(
    z.object({
      id: z.string().max(80).optional(),
      documentId: uuid.optional(),
      name: z.string().trim().min(1).max(200),
      sizeBytes: z.number().int().min(0).max(10 * 1024 * 1024, 'Attachments can be up to 10 MB.'),
      mimeType: z.string().refine((m) => ATTACHMENT_TYPES.includes(m), 'Attach PDF, image, CSV, text or spreadsheet files.'),
    }),
  )
  .max(5, 'Attach at most 5 files.')
  .default([]);

async function checkAttachments(db: Db, orgId: string, list: z.infer<typeof attachments>): Promise<TicketAttachment[]> {
  const ids = list.map((a) => a.documentId).filter((x): x is string => !!x);
  if (ids.length) {
    const found = await db.document.count({ where: { organisationId: orgId, id: { in: ids }, deletedAt: null } });
    if (found !== new Set(ids).size) throw invalid('An attached document was not found in your Document Centre.');
  }
  return list.map((a, i) => ({ id: a.documentId ?? a.id ?? `att-${i + 1}`, name: a.name, sizeBytes: a.sizeBytes, mimeType: a.mimeType, ...(a.documentId ? { documentId: a.documentId } : {}) }));
}

const newTicket = z.object({
  subject: z.string().trim().min(5, 'Write a short subject (at least 5 characters).').max(160),
  category: z.enum(['technical', 'account_access', 'billing', 'data_import', 'compliance_records', 'integrations', 'feature_request', 'other']),
  priority: z.enum(['low', 'normal', 'high', 'urgent']),
  description: z.string().trim().min(20, 'Describe the issue (at least 20 characters).').max(5000),
  attachments,
});

/** Customer side of support: tickets, the knowledge base and decisions on access requests. Mounted behind requireTenant. */
export function supportRoutes(db: Db): Router {
  const r = Router();
  const customer = (req: Parameters<typeof tenantOf>[0]) => {
    const t = tenantOf(req);
    if (t.support) throw forbidden('Support tickets are raised by the organisation’s own users.');
    return t;
  };
  const findOwn = async (orgId: string, id: string) => {
    const tk = await db.supportTicket.findFirst({ where: { id: parse(uuid, id), organisationId: orgId } });
    if (!tk) throw notFound('Ticket');
    return tk;
  };

  r.get('/help/articles', (_req, res) => {
    res.json({ data: KNOWLEDGE_BASE });
  });

  r.get('/support/tickets', async (req, res) => {
    const t = customer(req);
    res.json({ data: await loadTickets(db, { organisationId: t.orgId }, 'customer') });
  });

  r.get('/support/tickets/:id', async (req, res) => {
    const t = customer(req);
    const tk = await findOwn(t.orgId, req.params.id);
    res.json({ data: (await loadTickets(db, { id: tk.id, organisationId: t.orgId }, 'customer'))[0] });
  });

  r.post('/support/tickets', async (req, res) => {
    const t = requirePermission(req, 'support:write');
    if (t.support) throw forbidden('Support access is read-only.');
    const body = parse(newTicket, req.body);
    const files = await checkAttachments(db, t.orgId, body.attachments);
    const id = await serial(db, async (tx) => {
      const n = await nextNumber(tx, 'support-ticket');
      const tk = await tx.supportTicket.create({ data: { number: `SUP-${String(n).padStart(5, '0')}`, organisationId: t.orgId, subject: body.subject, category: body.category, priority: body.priority, createdById: t.auth.userId, createdBy: t.auth.name } });
      await tx.ticketMessage.create({ data: { ticketId: tk.id, organisationId: t.orgId, authorId: t.auth.userId, author: t.auth.name, side: 'customer', text: body.description, attachments: files as unknown as Prisma.InputJsonValue } });
      await ticketEvent(tx, tk.id, t.auth.name, 'Opened the ticket.');
      await writeAudit(tx, req, { entity: 'support_ticket', entityId: tk.id, action: 'created', summary: `opened support ticket ${tk.number}: ${body.subject}` });
      return tk.id;
    });
    res.status(201).json({ data: (await loadTickets(db, { id, organisationId: t.orgId }, 'customer'))[0] });
  });

  r.post('/support/tickets/:id/comments', async (req, res) => {
    const t = requirePermission(req, 'support:write');
    if (t.support) throw forbidden('Support access is read-only.');
    const body = parse(z.object({ text: z.string().trim().min(1, 'Write a reply.').max(5000), attachments }), req.body);
    const tk = await findOwn(t.orgId, req.params.id);
    if (tk.status === 'closed') throw conflict('This ticket is closed. Open a new ticket and mention its number.');
    if (tk.status === 'resolved') throw conflict('This ticket is resolved. Reopen it to continue the conversation.');
    const files = await checkAttachments(db, t.orgId, body.attachments);
    await serial(db, async (tx) => {
      await tx.ticketMessage.create({ data: { ticketId: tk.id, organisationId: t.orgId, authorId: t.auth.userId, author: t.auth.name, side: 'customer', text: body.text, attachments: files as unknown as Prisma.InputJsonValue } });
      if (tk.status === 'waiting_for_customer') {
        await tx.supportTicket.update({ where: { id: tk.id }, data: { status: tk.assigneeId ? 'in_progress' : 'open' } });
        await ticketEvent(tx, tk.id, t.auth.name, 'Replied; the ticket is back with CHENGETA support.');
      } else await tx.supportTicket.update({ where: { id: tk.id }, data: { updatedAt: new Date() } });
    });
    res.json({ data: (await loadTickets(db, { id: tk.id, organisationId: t.orgId }, 'customer'))[0] });
  });

  r.post('/support/tickets/:id/close', async (req, res) => {
    const t = requirePermission(req, 'support:write');
    if (t.support) throw forbidden('Support access is read-only.');
    const tk = await findOwn(t.orgId, req.params.id);
    if (tk.status === 'closed') throw conflict('This ticket is already closed.');
    await serial(db, async (tx) => {
      await tx.supportTicket.update({ where: { id: tk.id }, data: { status: 'closed', closedAt: new Date() } });
      await ticketEvent(tx, tk.id, t.auth.name, 'Closed the ticket.');
      await writeAudit(tx, req, { entity: 'support_ticket', entityId: tk.id, action: 'closed', summary: `closed support ticket ${tk.number}.` });
    });
    res.json({ data: (await loadTickets(db, { id: tk.id, organisationId: t.orgId }, 'customer'))[0] });
  });

  /** A resolved ticket can be reopened within the reopen window; a closed ticket cannot. */
  r.post('/support/tickets/:id/reopen', async (req, res) => {
    const t = requirePermission(req, 'support:write');
    if (t.support) throw forbidden('Support access is read-only.');
    const { reason } = parse(z.object({ reason: z.string().trim().min(5, 'Say why the issue is not resolved.').max(2000) }), req.body);
    const tk = await findOwn(t.orgId, req.params.id);
    if (!canReopen(tk)) throw conflict(tk.status === 'closed' ? 'Closed tickets cannot be reopened. Open a new ticket and mention its number.' : 'Only a recently resolved ticket can be reopened.');
    await serial(db, async (tx) => {
      await tx.supportTicket.update({ where: { id: tk.id }, data: { status: tk.assigneeId ? 'in_progress' : 'open', resolvedAt: null } });
      await tx.ticketMessage.create({ data: { ticketId: tk.id, organisationId: t.orgId, authorId: t.auth.userId, author: t.auth.name, side: 'customer', text: reason } });
      await ticketEvent(tx, tk.id, t.auth.name, 'Reopened the ticket.');
      await writeAudit(tx, req, { entity: 'support_ticket', entityId: tk.id, action: 'reopened', summary: `reopened support ticket ${tk.number}.` });
    });
    res.json({ data: (await loadTickets(db, { id: tk.id, organisationId: t.orgId }, 'customer'))[0] });
  });

  // ---------- Access requests from CHENGETA, decided by the organisation administrator ----------
  const onlyAdmin = (req: Parameters<typeof tenantOf>[0]) => {
    const t = requirePermission(req, 'users:manage');
    if (t.role !== 'organisation_admin' || t.support) throw forbidden('Only an organisation administrator can manage support access.');
    return t;
  };

  r.get('/support-access', async (req, res) => {
    const t = onlyAdmin(req);
    const [requests, grants, settings, org] = await Promise.all([
      db.supportAccessRequest.findMany({ where: { organisationId: t.orgId }, orderBy: { createdAt: 'desc' }, take: 100 }),
      db.supportAccessGrant.findMany({ where: { organisationId: t.orgId }, orderBy: { createdAt: 'desc' }, take: 100 }),
      loadSettings(db, t.orgId),
      db.organisation.findUniqueOrThrow({ where: { id: t.orgId } }),
    ]);
    const staff = await db.user.findMany({ where: { id: { in: [...new Set([...grants.map((g) => g.platformUserId), ...grants.map((g) => g.grantedById)])] } }, select: { id: true, firstName: true, lastName: true, email: true } });
    const who = new Map(staff.map((u) => [u.id, u]));
    res.json({
      data: {
        requests: requests.map(
          (q): SupportAccessRequest => ({ id: q.id, organisationId: q.organisationId, organisationName: org.name, requestedBy: q.requestedBy, requestedByEmail: q.requestedEmail, reason: q.reason, at: q.createdAt.toISOString(), status: q.status as SupportAccessRequest['status'], ...(q.decidedBy ? { decidedBy: q.decidedBy } : {}), ...(q.decidedAt ? { decidedAt: q.decidedAt.toISOString() } : {}) }),
        ),
        grants: grants.map(
          (g): SupportGrant => ({
            id: g.id,
            organisationId: g.organisationId,
            organisationName: org.name,
            platformUser: who.get(g.platformUserId) ? `${who.get(g.platformUserId)!.firstName} ${who.get(g.platformUserId)!.lastName}` : 'CHENGETA support',
            platformUserEmail: who.get(g.platformUserId)?.email ?? '',
            reason: g.reason,
            scope: g.scope as SupportGrant['scope'],
            grantedBy: who.get(g.grantedById) ? `${who.get(g.grantedById)!.firstName} ${who.get(g.grantedById)!.lastName}` : '',
            createdAt: g.createdAt.toISOString(),
            expiresAt: g.expiresAt.toISOString(),
            revokedAt: g.revokedAt?.toISOString() ?? null,
          }),
        ),
        allowRequests: settings.allowSupportAccessRequests,
      },
    });
  });

  r.post('/support-access/requests/:id/:decision', async (req, res) => {
    const t = onlyAdmin(req);
    const decision = parse(z.enum(['grant', 'decline']), req.params.decision);
    const id = parse(uuid, req.params.id);
    const opts = decision === 'grant' ? parse(z.object({ hours: z.number().int().min(1, 'Choose between 1 and 72 hours.').max(72, 'Choose between 1 and 72 hours.'), scope: z.enum(['metadata', 'metadata_and_documents']) }), req.body) : null;
    await serial(db, async (tx) => {
      const q = await tx.supportAccessRequest.findFirst({ where: { id, organisationId: t.orgId } });
      if (!q) throw notFound('Request');
      if (q.status !== 'pending') throw conflict('This request has already been decided.');
      let grantId: string | null = null;
      if (opts) {
        const staff = await tx.user.findUnique({ where: { id: q.platformUserId } });
        if (!staff?.platformAdmin || staff.status !== 'active') throw conflict('The person who asked is no longer CHENGETA staff.');
        const g = await tx.supportAccessGrant.create({ data: { organisationId: t.orgId, platformUserId: q.platformUserId, grantedById: t.auth.userId, reason: q.reason, scope: opts.scope, expiresAt: new Date(Date.now() + opts.hours * 3_600_000) } });
        grantId = g.id;
      }
      await tx.supportAccessRequest.update({ where: { id }, data: { status: opts ? 'granted' : 'declined', decidedBy: t.auth.name, decidedAt: new Date(), grantId } });
      await writeAudit(tx, req, {
        entity: 'organisation',
        entityId: t.orgId,
        action: opts ? 'support_access_granted' : 'support_access_revoked',
        summary: opts ? `granted ${q.requestedBy} of CHENGETA support read-only access to ${opts.scope === 'metadata' ? 'records but not document files' : 'records and document files'} for ${opts.hours} hour${opts.hours === 1 ? '' : 's'}.` : `declined a CHENGETA support access request from ${q.requestedBy}.`,
      });
      await tx.platformAuditEvent.create({ data: { actorId: t.auth.userId, actor: t.auth.name, action: opts ? 'support_access_granted' : 'support_access_declined', organisationId: t.orgId, summary: opts ? `Customer granted ${q.requestedBy} ${opts.hours} h of ${opts.scope === 'metadata' ? 'records-only' : 'records and documents'} access.` : `Customer declined the access request from ${q.requestedBy}.` } });
    });
    res.status(204).end();
  });

  return r;
}
