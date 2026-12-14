import type { Db } from './db.ts';
import type { Tx } from './payments/engine.ts';
import type { SupportTicket as TicketRow, TicketEvent as EventRow, TicketMessage as MessageRow } from '../generated/client.ts';
import { TICKET_REOPEN_DAYS, type SupportTicket, type TicketAttachment, type TicketStatus } from '../../src/types/commercial.ts';

export const TICKET_STATUS_LABEL: Record<TicketStatus, string> = {
  open: 'Open',
  assigned: 'Assigned',
  in_progress: 'In progress',
  waiting_for_customer: 'Waiting for customer',
  escalated: 'Escalated',
  resolved: 'Resolved',
  closed: 'Closed',
};

/** Allowed status changes by CHENGETA staff. Customers can only reply, close and reopen. */
export const STAFF_TRANSITIONS: Record<TicketStatus, TicketStatus[]> = {
  open: ['assigned', 'in_progress', 'waiting_for_customer', 'escalated', 'resolved', 'closed'],
  assigned: ['in_progress', 'waiting_for_customer', 'escalated', 'resolved', 'closed'],
  in_progress: ['waiting_for_customer', 'escalated', 'resolved', 'closed'],
  waiting_for_customer: ['in_progress', 'escalated', 'resolved', 'closed'],
  escalated: ['in_progress', 'waiting_for_customer', 'resolved', 'closed'],
  resolved: ['in_progress', 'closed'],
  closed: [],
};

export function canReopen(t: Pick<TicketRow, 'status' | 'resolvedAt'>, now = new Date()): boolean {
  return t.status === 'resolved' && !!t.resolvedAt && now.getTime() - t.resolvedAt.getTime() <= TICKET_REOPEN_DAYS * 86_400_000;
}

/**
 * The ticket as one audience sees it. Customers never receive internal notes
 * or internal history: they are filtered here, on the server.
 */
export function ticketDto(t: TicketRow, orgName: string, messages: MessageRow[], events: EventRow[], audience: 'customer' | 'staff'): SupportTicket {
  const staff = audience === 'staff';
  return {
    id: t.id,
    number: t.number,
    organisationId: t.organisationId,
    organisationName: orgName,
    subject: t.subject,
    category: t.category as SupportTicket['category'],
    priority: t.priority as SupportTicket['priority'],
    status: t.status as TicketStatus,
    createdBy: t.createdBy,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
    assignee: t.assignee,
    ...(staff ? { assigneeId: t.assigneeId } : {}),
    comments: messages
      .filter((m) => staff || m.visibility === 'public')
      .map((m) => ({ id: m.id, author: m.author, side: m.side as 'customer' | 'support', text: m.text, at: m.at.toISOString(), attachments: m.attachments as unknown as TicketAttachment[], ...(m.visibility === 'internal' ? { internal: true } : {}) })),
    history: events.filter((e) => staff || e.visibility === 'public').map((e) => ({ id: e.id, at: e.at.toISOString(), actor: e.actor, summary: e.summary })),
    resolution: t.resolution,
    firstResponseAt: t.firstResponseAt?.toISOString() ?? null,
    resolvedAt: t.resolvedAt?.toISOString() ?? null,
    escalatedAt: staff ? (t.escalatedAt?.toISOString() ?? null) : null,
    canReopen: canReopen(t),
  };
}

export async function loadTickets(db: Db | Tx, where: { organisationId?: string; id?: string | { in: string[] } }, audience: 'customer' | 'staff'): Promise<SupportTicket[]> {
  const tickets = await db.supportTicket.findMany({ where, orderBy: { updatedAt: 'desc' }, take: 500 });
  if (!tickets.length) return [];
  const ids = tickets.map((t) => t.id);
  const [messages, events, orgs] = await Promise.all([
    db.ticketMessage.findMany({ where: { ticketId: { in: ids }, ...(audience === 'customer' ? { visibility: 'public' } : {}) }, orderBy: { at: 'asc' } }),
    db.ticketEvent.findMany({ where: { ticketId: { in: ids }, ...(audience === 'customer' ? { visibility: 'public' } : {}) }, orderBy: { at: 'asc' } }),
    db.organisation.findMany({ where: { id: { in: [...new Set(tickets.map((t) => t.organisationId))] } }, select: { id: true, name: true } }),
  ]);
  const names = new Map(orgs.map((o) => [o.id, o.name]));
  return tickets.map((t) =>
    ticketDto(
      t,
      names.get(t.organisationId) ?? '',
      messages.filter((m) => m.ticketId === t.id),
      events.filter((e) => e.ticketId === t.id),
      audience,
    ),
  );
}

export async function ticketEvent(tx: Tx, ticketId: string, actor: string, summary: string, visibility: 'public' | 'internal' = 'public') {
  await tx.ticketEvent.create({ data: { ticketId, actor, summary, visibility } });
}
