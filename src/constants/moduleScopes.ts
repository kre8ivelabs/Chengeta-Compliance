/** Planned scope per module, shown until the module ships in its delivery phase. */
export const MODULE_SCOPES: Record<string, { scope: string[]; boundary?: string }> = {
  vehicles: {
    scope: ['Fleet listing with search, filters, sorting, export and bulk selection', 'Add and edit vehicle records with validation', 'Vehicle profile: overview, compliance, documents, insurance, inspections, permits and activity'],
    boundary: 'An internal fleet asset register. Registration numbers are recorded as identifiers only — CHENGETA does not provide vehicle registration or ownership transfer services.',
  },
  'compliance-profiles': {
    scope: ['Per-vehicle compliance score and status', 'Valid, expiring, expired and pending items', 'Compliance timeline, renewal history and audit history', 'Record updates with supporting documents'],
  },
  drivers: { scope: ['Driver directory with licence categories and expiry', 'Driver profiles with documents and activity', 'Driver-to-vehicle assignment'] },
  zinara: {
    scope: ['Vehicle licence and road user charge records', 'Renewal dates, payment references and supporting documents', 'Expiry monitoring and renewal reminders'],
    boundary: 'Manages your own ZINARA-related records. CHENGETA is not ZINARA and does not issue licences; no ZINARA integration is connected.',
  },
  insurance: { scope: ['Insurance dashboard and policy directory', 'Policies, cover notes, premiums and payment status', 'Claims tracking and insurance expenditure'], boundary: 'Policy records are captured by your team. CHENGETA does not issue insurance cover.' },
  tolls: {
    scope: ['Toll account and card records linked to vehicles', 'Transactions, statements, receipts and reconciliation', 'Clear separation of manual, imported and verified-integration transactions'],
    boundary: 'No ICEcash connection is active. Balances are never displayed unless supplied by an authorised integration.',
  },
  inspections: { scope: ['Inspection schedules, bookings and outcomes', 'Certificate references and expiry dates', 'Failed-inspection follow-up, calendar and table views'], boundary: 'Records inspection outcomes only. CHENGETA does not issue VID certificates.' },
  permits: { scope: ['Cross-border, goods, passenger and abnormal-load permits', 'Issuing authority, references, validity and documents', 'Expiry monitoring and renewal workflows'] },
  renewals: { scope: ['Renewal calendar, upcoming, overdue and pending renewals', 'Alert history and priority management', 'Configurable reminder intervals (90/60/30/14/7 days, on and after expiry)', 'Email, SMS and WhatsApp channels once providers are authorised'] },
  documents: { scope: ['Upload with type and size validation and progress', 'Categories, associations, versions and expiry monitoring', 'Preview and download through short-lived, access-checked links'], boundary: 'Documents are held in private storage. No document is ever exposed through a public URL.' },
  finance: { scope: ['Compliance, insurance, toll and renewal expenditure', 'Receipts, payment references, manual and imported transactions', 'Reconciliation reports and exports'], boundary: 'A record-keeping module. CHENGETA does not operate a wallet or hold customer funds.' },
  reports: { scope: ['Eleven standard reports including fleet, department, driver, expenditure and audit', 'Date, vehicle, department and category filters', 'CSV export, print-friendly layouts and PDF export'] },
  integrations: { scope: ['Provider catalogue with honest connection states', 'Configuration, capabilities and sync history', 'Manual workflow fallbacks where no authorised API exists'] },
  organisation: { scope: ['Organisation profile and contact details', 'Departments, branches and fleet configuration', 'Compliance and notification preferences'] },
  users: { scope: ['Invite, edit and deactivate users', 'Six organisation roles including read-only Auditor', 'Permissions overview, user activity and access history'], boundary: 'Interface permission checks are for convenience only; access is enforced by the server.' },
  billing: { scope: ['Current plan, status and vehicle allowance', 'Usage summary, invoices and billing history', 'Upgrade interface with pricing supplied by the backend'] },
  platform: { scope: ['Tenant and subscription oversight', 'Platform users, integration monitoring and system health', 'System configuration and platform audit logs'] },
};
