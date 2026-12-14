import type { SupportTicket } from '@/types/commercial';

/** DEMONSTRATION DATA — fictitious support tickets for the built-in demonstration organisations. */
export function seedTickets(now: Date): SupportTicket[] {
  const ago = (days: number, hour = 10) => {
    const d = new Date(now.getTime() - days * 86_400_000);
    d.setHours(hour, 15, 0, 0);
    return d.toISOString();
  };
  return [
    {
      id: 'tkt-demo-0001',
      number: 'SUP-0001',
      organisationId: 'org-demo-haulage',
      organisationName: 'Zambezi Freight & Haulage (Demo)',
      subject: 'How do we record a cross-border permit with two issuing authorities?',
      category: 'compliance_records',
      priority: 'normal',
      status: 'resolved',
      createdBy: 'Tatenda Sibanda',
      createdAt: ago(21),
      updatedAt: ago(19),
      assignee: 'Support agent (Demo)',
      comments: [
        { id: 'tc-1', author: 'Tatenda Sibanda', side: 'customer', text: 'Our cross-border trucks hold a C-BRTA permit and a local operating permit. Can both be tracked on one vehicle?', at: ago(21), attachments: [] },
        { id: 'tc-2', author: 'Support agent (Demo)', side: 'support', text: 'Yes. Record each as a separate permit on the vehicle, choosing the permit category for each. Both are tracked and scored independently.', at: ago(20), attachments: [] },
      ],
      history: [
        { id: 'th-1', at: ago(21), actor: 'Tatenda Sibanda', summary: 'Opened the ticket.' },
        { id: 'th-2', at: ago(20, 9), actor: 'Support agent (Demo)', summary: 'Assigned to Support agent (Demo).' },
        { id: 'th-3', at: ago(19), actor: 'Support agent (Demo)', summary: 'Marked as resolved.' },
      ],
      resolution: 'Explained how to record several permits on one vehicle.',
    },
    {
      id: 'tkt-demo-0002',
      number: 'SUP-0002',
      organisationId: 'org-demo-haulage',
      organisationName: 'Zambezi Freight & Haulage (Demo)',
      subject: 'Toll statement import rejects some rows',
      category: 'data_import',
      priority: 'high',
      status: 'in_progress',
      createdBy: 'Chipo Marufu',
      createdAt: ago(3),
      updatedAt: ago(2),
      assignee: 'Support agent (Demo)',
      comments: [
        { id: 'tc-3', author: 'Chipo Marufu', side: 'customer', text: 'Twelve rows of last month’s statement were marked invalid. The dates look correct to us.', at: ago(3), attachments: [{ id: 'ta-1', name: 'statement-extract.csv', sizeBytes: 4210, mimeType: 'text/csv' }] },
        { id: 'tc-4', author: 'Support agent (Demo)', side: 'support', text: 'Thanks. The rows use DD/MM/YYYY dates; the import expects YYYY-MM-DD. We are checking whether the template should accept both.', at: ago(2), attachments: [] },
      ],
      history: [
        { id: 'th-4', at: ago(3), actor: 'Chipo Marufu', summary: 'Opened the ticket.' },
        { id: 'th-5', at: ago(2, 9), actor: 'Support agent (Demo)', summary: 'Status changed to In progress.' },
      ],
      resolution: null,
    },
    {
      id: 'tkt-demo-0003',
      number: 'SUP-0003',
      organisationId: 'org-demo-mining',
      organisationName: 'Great Dyke Mining Services (Demo)',
      subject: 'Add a second administrator',
      category: 'account_access',
      priority: 'low',
      status: 'open',
      createdBy: 'Tatenda Sibanda',
      createdAt: ago(1),
      updatedAt: ago(1),
      assignee: null,
      comments: [{ id: 'tc-5', author: 'Tatenda Sibanda', side: 'customer', text: 'Our operations director needs administrator access while I am on leave.', at: ago(1), attachments: [] }],
      history: [{ id: 'th-6', at: ago(1), actor: 'Tatenda Sibanda', summary: 'Opened the ticket.' }],
      resolution: null,
    },
  ];
}

export { KNOWLEDGE_BASE } from '@/domain/knowledgeBase';
