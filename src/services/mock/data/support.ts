import type { KnowledgeArticle, SupportTicket } from '@/types/commercial';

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

/** Help-centre articles. Written for this product; they describe what it does and does not do. */
export const KNOWLEDGE_BASE: KnowledgeArticle[] = [
  {
    id: 'kb-getting-started',
    title: 'Getting started: the first week',
    category: 'Getting started',
    summary: 'Set up your organisation, import your fleet and start tracking expiries.',
    updatedAt: '2026-11-02',
    body: [
      'CHENGETA Compliance keeps your organisation’s compliance records in one place. It does not register vehicles, transfer ownership or issue official documents; those stay with the relevant authorities, insurers and providers.',
      'A good first week:',
      '- Complete the onboarding checklist under Organisation.',
      '- Import vehicles and drivers from the CSV templates, or add them one by one.',
      '- Capture current licences, insurance, roadworthiness and permits with their expiry dates.',
      '- Upload supporting documents. A compliance manager then verifies each record against the original.',
      '- Invite colleagues and give each the narrowest role that fits their work.',
    ],
  },
  {
    id: 'kb-verification',
    title: 'Why an uploaded document is not yet “compliant”',
    category: 'Compliance records',
    summary: 'Upload, pending verification, verified, rejected and expired explained.',
    updatedAt: '2026-10-18',
    body: [
      'Uploading a document attaches evidence. It does not make a requirement compliant on its own.',
      '- Pending verification: captured or uploaded, waiting for a check against the original.',
      '- Verified: a compliance manager or administrator confirmed the details match the original.',
      '- Rejected: the check failed. The reason is recorded and the record needs correction.',
      '- Expired: the expiry date has passed, whatever its verification state.',
      'Only verified, unexpired records count as compliant in scores and reports.',
    ],
  },
  {
    id: 'kb-import',
    title: 'Importing vehicles and drivers from CSV',
    category: 'Data import',
    summary: 'Templates, required columns, duplicate checks and what happens to invalid rows.',
    updatedAt: '2026-11-20',
    body: [
      'Download the template from the import screen, fill one row per vehicle or driver and save it as CSV (UTF-8).',
      '- Dates use the format YYYY-MM-DD.',
      '- Licence classes are separated by semicolons, for example 2;4.',
      '- Vehicle types must match the list in the template notes.',
      'Every file is checked before anything is created. Rows that repeat a fleet number, registration, employee number or licence number, either within the file or against existing records, are marked as duplicates and skipped. Invalid rows are listed with the reason. Only valid rows are imported, and the import is recorded in the audit trail.',
      'Imported records have no compliance documents yet. Capture each requirement and upload the evidence afterwards.',
    ],
  },
  {
    id: 'kb-roles',
    title: 'Roles and what each can do',
    category: 'Users and roles',
    summary: 'Choose the right role for each colleague.',
    updatedAt: '2026-09-30',
    body: [
      '- Organisation administrator: everything, including users, settings, billing and support access.',
      '- Compliance manager: captures and verifies compliance records, manages alerts and reads the audit trail.',
      '- Fleet manager: maintains vehicles and drivers and captures records; cannot verify.',
      '- Finance officer: insurance, tolls, finance and billing.',
      '- Operations manager: vehicles, assignments, inspections and tolls.',
      '- Auditor: read-only access, including the audit trail and reports.',
      'The server checks every action against the role. Hidden buttons are a convenience, not the control.',
    ],
  },
  {
    id: 'kb-billing',
    title: 'Plans, invoices and paying CHENGETA',
    category: 'Billing',
    summary: 'How trials, plan changes and invoice payments work.',
    updatedAt: '2026-11-25',
    body: [
      'New organisations start with a trial. Prices are confirmed by CHENGETA before the first invoice; the app shows “Price to be confirmed” until then.',
      '- Upgrades take effect immediately.',
      '- Downgrades take effect at the end of the current period, and only when your usage fits the smaller plan.',
      'Invoices are paid outside the platform, by bank transfer to the account CHENGETA gives you, or through an authorised payment provider once one is connected. After paying, record your payment reference on the invoice. CHENGETA confirms receipt and issues a receipt. CHENGETA never holds funds for you and there is no wallet or stored balance.',
    ],
  },
  {
    id: 'kb-support-access',
    title: 'Letting CHENGETA support see your data',
    category: 'Security',
    summary: 'Support staff see nothing until your administrator grants time-limited access.',
    updatedAt: '2026-10-05',
    body: [
      'CHENGETA support staff cannot see your vehicles, records or documents by default.',
      'When support needs to look, they send a request with a reason. Your organisation administrator decides whether to grant it, for how long (at most 72 hours) and whether document files are included. Access is read-only. Every page support opens is written to your audit trail, and you can revoke access at any time.',
    ],
  },
  {
    id: 'kb-integrations',
    title: 'Integrations and manual workflows',
    category: 'Integrations',
    summary: 'What “Not configured”, “Pending authorisation” and “Connected” mean.',
    updatedAt: '2026-11-11',
    body: [
      'Integrations connect to authorised providers such as toll operators, insurers and messaging services. A connection is shown as Connected only after the provider confirms it.',
      'Until then, every task has a manual route: capture records by hand, import statements from CSV and use in-app notifications. Messages to email, SMS or WhatsApp are logged as not sent when no provider is connected.',
    ],
  },
];
