/**
 * The module catalogue: one list of product modules shared by the web app,
 * the demonstration services, the API, the database (Plan.features and
 * OrganisationModuleEntitlement.moduleId) and the audit trail.
 *
 * Which plan includes which module is configuration held in the database and
 * edited by CHENGETA staff. DEFAULT_PLAN_MODULES only seeds new environments.
 */

export type ModuleCategory = 'core' | 'regulatory' | 'management' | 'integration' | 'administration';

export const MODULE_IDS = [
  // Core
  'dashboard',
  'vehicles',
  'drivers',
  'compliance',
  'documents',
  'renewals',
  'alerts',
  'notifications',
  // Regulatory
  'zinara',
  'insurance',
  'tolls',
  'inspections',
  'permits',
  'traffic_fines',
  'payments',
  // Management
  'finance',
  'reports',
  'intelligence',
  'workflows',
  'quotations',
  'reconciliation',
  // Integration
  'integrations',
  'enterprise_api',
  'webhooks',
  'developer_portal',
  // Administration
  'organisation_settings',
  'user_management',
  'subscription_billing',
  'support',
] as const;

export type ModuleId = (typeof MODULE_IDS)[number];

export interface ModuleDefinition {
  id: ModuleId;
  label: string;
  description: string;
  category: ModuleCategory;
  /**
   * Always available to every organisation, whatever the plan or subscription
   * state, so an account can always sign in, see its position, pay, get
   * support and manage its users. These are never sold or removed.
   */
  alwaysAvailable?: boolean;
}

export const MODULE_CATEGORY_LABEL: Record<ModuleCategory, string> = {
  core: 'Core',
  regulatory: 'Regulatory',
  management: 'Management',
  integration: 'Integration',
  administration: 'Administration',
};

export const MODULES: Record<ModuleId, ModuleDefinition> = {
  dashboard: { id: 'dashboard', category: 'core', label: 'Executive dashboard', description: 'Organisation-wide compliance position and priorities.', alwaysAvailable: true },
  vehicles: { id: 'vehicles', category: 'core', label: 'Vehicle register', description: 'Fleet asset register and vehicle profiles.' },
  drivers: { id: 'drivers', category: 'core', label: 'Driver directory', description: 'Drivers, licences and vehicle assignments.' },
  compliance: { id: 'compliance', category: 'core', label: 'Compliance profiles', description: 'Compliance records, verification and the fleet compliance check.' },
  documents: { id: 'documents', category: 'core', label: 'Document Centre', description: 'Supporting documents and their review.' },
  renewals: { id: 'renewals', category: 'core', label: 'Renewals', description: 'Upcoming and overdue renewals.' },
  alerts: { id: 'alerts', category: 'core', label: 'Alerts and reminders', description: 'Alert queue, escalation and reminder rules.' },
  notifications: { id: 'notifications', category: 'core', label: 'Notifications', description: 'In-app notifications for each user.', alwaysAvailable: true },
  zinara: { id: 'zinara', category: 'regulatory', label: 'ZINARA licensing', description: 'Vehicle licence records and renewals.' },
  insurance: { id: 'insurance', category: 'regulatory', label: 'Insurance', description: 'Policies, insurers, brokers and claims.' },
  tolls: { id: 'tolls', category: 'regulatory', label: 'Tolls', description: 'Toll accounts, transactions and reconciliation.' },
  inspections: { id: 'inspections', category: 'regulatory', label: 'Inspections', description: 'Roadworthiness inspections and corrective actions.' },
  permits: { id: 'permits', category: 'regulatory', label: 'Permits', description: 'Operator and route permits.' },
  traffic_fines: { id: 'traffic_fines', category: 'regulatory', label: 'Traffic fines', description: 'Notices, disputes and official-portal payment handoff.' },
  payments: { id: 'payments', category: 'regulatory', label: 'Payments Centre', description: 'Obligations, payment requests, approvals and receipts.' },
  finance: { id: 'finance', category: 'management', label: 'Finance analytics', description: 'Compliance spend and finance reporting.' },
  reports: { id: 'reports', category: 'management', label: 'Reports and exports', description: 'Standard reports and exports.' },
  intelligence: { id: 'intelligence', category: 'management', label: 'Compliance intelligence', description: 'Risk scoring and trends.' },
  workflows: { id: 'workflows', category: 'management', label: 'Renewal workflows', description: 'Multi-step renewal workflows.' },
  quotations: { id: 'quotations', category: 'management', label: 'Quotations', description: 'Renewal quotations built from obligations.' },
  reconciliation: { id: 'reconciliation', category: 'management', label: 'Reconciliation', description: 'Matching payments, receipts and statements.' },
  integrations: { id: 'integrations', category: 'integration', label: 'Integrations', description: 'Connections to authorised providers.' },
  enterprise_api: { id: 'enterprise_api', category: 'integration', label: 'Enterprise API', description: 'Programmatic access for your own systems.' },
  webhooks: { id: 'webhooks', category: 'integration', label: 'Webhooks', description: 'Event notifications to your systems.' },
  developer_portal: { id: 'developer_portal', category: 'integration', label: 'Developer portal', description: 'API applications, credentials and usage.' },
  organisation_settings: { id: 'organisation_settings', category: 'administration', label: 'Organisation settings', description: 'Organisation profile, preferences and audit log.', alwaysAvailable: true },
  user_management: { id: 'user_management', category: 'administration', label: 'Users and roles', description: 'Members, invitations and roles.', alwaysAvailable: true },
  subscription_billing: { id: 'subscription_billing', category: 'administration', label: 'Subscription and billing', description: 'Plan, invoices and payment of the subscription.', alwaysAvailable: true },
  support: { id: 'support', category: 'administration', label: 'Help and support', description: 'Help centre and support tickets.', alwaysAvailable: true },
};

export const ALWAYS_AVAILABLE_MODULES: readonly ModuleId[] = MODULE_IDS.filter((m) => MODULES[m].alwaysAvailable);
/** Modules a plan can include or leave out. */
export const PLAN_MODULES: readonly ModuleId[] = MODULE_IDS.filter((m) => !MODULES[m].alwaysAvailable);

export function isModuleId(value: unknown): value is ModuleId {
  return typeof value === 'string' && (MODULE_IDS as readonly string[]).includes(value);
}

/**
 * The package keys used before the module catalogue existed, and the modules
 * each covered. The data migration (20261217090000_module_entitlements_rbac)
 * expands every stored value once. Keys that are no longer module ids are also
 * expanded when read, so a value written by an older client never loses access.
 * `renewals` and `finance` are still module ids, so they are only expanded by
 * the migration: after it, staff may sell `alerts` or `reconciliation` separately.
 */
export const LEGACY_MODULE_MAP: Record<string, readonly ModuleId[]> = {
  compliance_register: ['vehicles', 'drivers', 'compliance'],
  renewals: ['renewals', 'alerts'],
  compliance_operations: ['zinara', 'insurance', 'tolls', 'inspections', 'permits'],
  finance: ['finance', 'reconciliation'],
  api_access: ['enterprise_api', 'webhooks', 'developer_portal'],
};

/** Expands every legacy key, including those that are still module ids. Migration use only. */
export function expandLegacyModules(values: readonly string[]): ModuleId[] {
  const out = new Set<ModuleId>();
  for (const v of values) (LEGACY_MODULE_MAP[v] ?? (isModuleId(v) ? [v] : [])).forEach((m) => out.add(m));
  return MODULE_IDS.filter((m) => out.has(m));
}

/** Normalises stored module values: current ids pass through, retired keys expand, unknown values are dropped. */
export function normaliseModules(values: readonly string[] | null | undefined): ModuleId[] {
  const out = new Set<ModuleId>();
  for (const v of values ?? []) {
    if (isModuleId(v)) out.add(v);
    else LEGACY_MODULE_MAP[v]?.forEach((m) => out.add(m));
  }
  return MODULE_IDS.filter((m) => out.has(m));
}

// Approved plan structure (December 2026). Seed values for new environments; live plans are edited in the Control Centre.
const STARTER: ModuleId[] = ['vehicles', 'drivers', 'compliance', 'documents', 'renewals', 'alerts', 'zinara', 'insurance', 'tolls', 'inspections', 'permits', 'traffic_fines', 'payments', 'quotations', 'reports'];
const PROFESSIONAL: ModuleId[] = [...STARTER, 'workflows', 'finance'];
const BUSINESS: ModuleId[] = [...PROFESSIONAL, 'reconciliation', 'intelligence', 'integrations', 'enterprise_api', 'webhooks', 'developer_portal'];
const ENTERPRISE: ModuleId[] = [...BUSINESS];

export const DEFAULT_PLAN_MODULES = { starter: STARTER, professional: PROFESSIONAL, business: BUSINESS, enterprise: ENTERPRISE } as const;

/** The module a page or API path belongs to. Longest prefix wins. */
export const PATH_MODULES: readonly [string, ModuleId][] = [
  ['/compliance/traffic-fines', 'traffic_fines'],
  ['/compliance/checks', 'compliance'],
  ['/compliance/profiles', 'compliance'],
  ['/compliance', 'compliance'],
  ['/vehicles', 'vehicles'],
  ['/drivers', 'drivers'],
  ['/documents', 'documents'],
  ['/imports', 'vehicles'],
  ['/renewals', 'renewals'],
  ['/alerts', 'alerts'],
  ['/notifications', 'notifications'],
  ['/zinara', 'zinara'],
  ['/insurance', 'insurance'],
  ['/tolls', 'tolls'],
  ['/inspections', 'inspections'],
  ['/permits', 'permits'],
  ['/fines', 'traffic_fines'],
  ['/payments/quotations', 'quotations'],
  ['/payments/reconciliation', 'reconciliation'],
  ['/payments', 'payments'],
  ['/finance', 'finance'],
  ['/reports', 'reports'],
  ['/intelligence', 'intelligence'],
  ['/workflows', 'workflows'],
  ['/integrations', 'integrations'],
  ['/developer', 'developer_portal'],
  ['/webhooks', 'webhooks'],
  ['/dashboard', 'dashboard'],
  ['/settings', 'organisation_settings'],
  ['/organisation', 'organisation_settings'],
  ['/audit', 'organisation_settings'],
  ['/support-access', 'organisation_settings'],
  ['/onboarding', 'organisation_settings'],
  ['/members', 'user_management'],
  ['/users', 'user_management'],
  ['/roles', 'user_management'],
  ['/billing', 'subscription_billing'],
  ['/subscription', 'subscription_billing'],
  ['/support', 'support'],
  ['/help', 'support'],
];

export function moduleForPath(path: string): ModuleId | null {
  let best: [string, ModuleId] | null = null;
  for (const entry of PATH_MODULES) {
    const [prefix] = entry;
    if ((path === prefix || path.startsWith(`${prefix}/`)) && (!best || prefix.length > best[0].length)) best = entry;
  }
  return best?.[1] ?? null;
}
