import type { OrganisationRole } from '../types/auth';
import type { ModuleId } from './modules';

/**
 * Organisation permissions. The server enforces them on every request, the
 * browser uses them only to shape the interface. Platform staff permissions
 * are a separate catalogue (platformPermissions.ts) and are never granted
 * through an organisation role.
 *
 * To add a permission: add it to PERMISSIONS below with its module, label and
 * kind. Default roles never gain a new permission automatically.
 */
export const PERMISSION_IDS = [
  'vehicles.read', 'vehicles.create', 'vehicles.update', 'vehicles.delete', 'vehicles.export',
  'drivers.read', 'drivers.create', 'drivers.update', 'drivers.delete', 'drivers.assign',
  'compliance.read', 'compliance.create', 'compliance.update', 'compliance.verify', 'compliance.check', 'compliance.export',
  'documents.read', 'documents.upload', 'documents.update', 'documents.verify', 'documents.delete', 'documents.export',
  'alerts.read', 'alerts.manage',
  'insurance.read', 'insurance.manage',
  'tolls.read', 'tolls.manage',
  'inspections.read', 'inspections.manage',
  'permits.read',
  'fines.read', 'fines.create', 'fines.update', 'fines.verify', 'fines.dispute.manage', 'fines.payment.initiate', 'fines.payment.verify', 'fines.export', 'fines.attribution.manage', 'fines.attribution.request',
  'payments.read', 'payments.initiate', 'payments.verify', 'payments.reconcile', 'payments.export', 'payments.policy.manage',
  'finance.read', 'finance.manage', 'finance.reports.export',
  'reports.read', 'reports.create', 'reports.export',
  'intelligence.read',
  'workflows.read', 'workflows.manage',
  'integrations.read', 'integrations.manage',
  'api.applications.manage', 'api.credentials.manage', 'api.usage.read', 'api.webhooks.manage',
  'users.read', 'users.invite', 'users.update', 'users.deactivate',
  'roles.read', 'roles.create', 'roles.update', 'roles.delete', 'roles.manage',
  'organisation.settings.read', 'organisation.settings.manage',
  'audit.read',
  'support_access.manage',
  'subscription.read', 'subscription.manage', 'subscription.invoices.pay',
  'support.read', 'support.write',
] as const;

export type Permission = (typeof PERMISSION_IDS)[number];

/** read: view only. write: create or change. sensitive: verification, money, access, exports. */
export type PermissionKind = 'read' | 'write' | 'sensitive';

export interface PermissionDefinition {
  id: Permission;
  label: string;
  module: ModuleId;
  kind: PermissionKind;
}

const def = (id: Permission, module: ModuleId, kind: PermissionKind, label: string): PermissionDefinition => ({ id, module, kind, label });

export const PERMISSIONS: Record<Permission, PermissionDefinition> = Object.fromEntries(
  [
    def('vehicles.read', 'vehicles', 'read', 'View vehicles'),
    def('vehicles.create', 'vehicles', 'write', 'Add vehicles'),
    def('vehicles.update', 'vehicles', 'write', 'Edit vehicles'),
    def('vehicles.delete', 'vehicles', 'sensitive', 'Archive or delete vehicles'),
    def('vehicles.export', 'vehicles', 'sensitive', 'Export and import vehicle data'),
    def('drivers.read', 'drivers', 'read', 'View drivers'),
    def('drivers.create', 'drivers', 'write', 'Add drivers'),
    def('drivers.update', 'drivers', 'write', 'Edit drivers'),
    def('drivers.delete', 'drivers', 'sensitive', 'Archive or delete drivers'),
    def('drivers.assign', 'drivers', 'write', 'Assign drivers to vehicles'),
    def('compliance.read', 'compliance', 'read', 'View compliance records'),
    def('compliance.create', 'compliance', 'write', 'Add compliance records'),
    def('compliance.update', 'compliance', 'write', 'Update, renew and correct compliance records'),
    def('compliance.verify', 'compliance', 'sensitive', 'Verify compliance records and documents'),
    def('compliance.check', 'compliance', 'write', 'Run the fleet compliance check'),
    def('compliance.export', 'compliance', 'sensitive', 'Export compliance check results'),
    def('documents.read', 'documents', 'read', 'View documents'),
    def('documents.upload', 'documents', 'write', 'Upload documents'),
    def('documents.update', 'documents', 'write', 'Edit document details'),
    def('documents.verify', 'documents', 'sensitive', 'Review documents'),
    def('documents.delete', 'documents', 'sensitive', 'Delete documents'),
    def('documents.export', 'documents', 'sensitive', 'Export document lists'),
    def('alerts.read', 'alerts', 'read', 'View alerts and renewals'),
    def('alerts.manage', 'alerts', 'write', 'Acknowledge, assign and resolve alerts'),
    def('insurance.read', 'insurance', 'read', 'View insurance and claims'),
    def('insurance.manage', 'insurance', 'write', 'Manage insurers, brokers and claims'),
    def('tolls.read', 'tolls', 'read', 'View toll accounts and transactions'),
    def('tolls.manage', 'tolls', 'write', 'Record, import and reconcile tolls'),
    def('inspections.read', 'inspections', 'read', 'View inspections'),
    def('inspections.manage', 'inspections', 'write', 'Schedule and record inspections'),
    def('permits.read', 'permits', 'read', 'View permits'),
    def('fines.read', 'traffic_fines', 'read', 'View traffic fines'),
    def('fines.create', 'traffic_fines', 'write', 'Record and import traffic notices'),
    def('fines.update', 'traffic_fines', 'write', 'Edit and cancel traffic notices'),
    def('fines.verify', 'traffic_fines', 'sensitive', 'Verify notices on the official portal'),
    def('fines.dispute.manage', 'traffic_fines', 'write', 'Manage fine disputes'),
    def('fines.payment.initiate', 'traffic_fines', 'sensitive', 'Start official-portal payment and upload receipts'),
    def('fines.payment.verify', 'traffic_fines', 'sensitive', 'Verify fine payment receipts'),
    def('fines.export', 'traffic_fines', 'sensitive', 'Export traffic fines'),
    def('fines.attribution.manage', 'traffic_fines', 'sensitive', 'Confirm and correct the driver of traffic notices'),
    def('fines.attribution.request', 'traffic_fines', 'write', 'Request a driver identification or correction'),
    def('payments.read', 'payments', 'read', 'View payments, receipts and ledgers'),
    def('payments.initiate', 'payments', 'sensitive', 'Record obligations and raise payment requests'),
    def('payments.verify', 'payments', 'sensitive', 'Approve payments and refunds'),
    def('payments.reconcile', 'payments', 'sensitive', 'Reconcile payments'),
    def('payments.export', 'payments', 'sensitive', 'Export payment records'),
    def('payments.policy.manage', 'payments', 'sensitive', 'Change the payment approval policy'),
    def('finance.read', 'finance', 'read', 'View finance analytics'),
    def('finance.manage', 'finance', 'write', 'Manage budgets and exchange rates'),
    def('finance.reports.export', 'finance', 'sensitive', 'Export financial reports'),
    def('reports.read', 'reports', 'read', 'View reports'),
    def('reports.create', 'reports', 'write', 'Create and schedule reports'),
    def('reports.export', 'reports', 'sensitive', 'Export reports'),
    def('intelligence.read', 'intelligence', 'read', 'View compliance intelligence'),
    def('workflows.read', 'workflows', 'read', 'View workflows'),
    def('workflows.manage', 'workflows', 'write', 'Start and advance workflows'),
    def('integrations.read', 'integrations', 'read', 'View integrations'),
    def('integrations.manage', 'integrations', 'sensitive', 'Configure integrations'),
    def('api.applications.manage', 'developer_portal', 'sensitive', 'Manage API applications'),
    def('api.credentials.manage', 'developer_portal', 'sensitive', 'Manage API credentials'),
    def('api.usage.read', 'enterprise_api', 'read', 'View API usage'),
    def('api.webhooks.manage', 'webhooks', 'sensitive', 'Manage webhooks'),
    def('users.read', 'user_management', 'read', 'View users'),
    def('users.invite', 'user_management', 'sensitive', 'Invite users'),
    def('users.update', 'user_management', 'sensitive', "Change users' roles and details"),
    def('users.deactivate', 'user_management', 'sensitive', 'Deactivate and reactivate users'),
    def('roles.read', 'user_management', 'read', 'View roles'),
    def('roles.create', 'user_management', 'sensitive', 'Create custom roles'),
    def('roles.update', 'user_management', 'sensitive', 'Edit custom roles'),
    def('roles.delete', 'user_management', 'sensitive', 'Retire custom roles'),
    def('roles.manage', 'user_management', 'sensitive', 'Assign roles to users'),
    def('organisation.settings.read', 'organisation_settings', 'read', 'View organisation settings'),
    def('organisation.settings.manage', 'organisation_settings', 'sensitive', 'Change organisation settings and alert rules'),
    def('audit.read', 'organisation_settings', 'read', 'View the audit log'),
    def('support_access.manage', 'organisation_settings', 'sensitive', 'Approve and revoke CHENGETA support access'),
    def('subscription.read', 'subscription_billing', 'read', 'View subscription and invoices'),
    def('subscription.manage', 'subscription_billing', 'sensitive', 'Change plan, activate or cancel the subscription'),
    def('subscription.invoices.pay', 'subscription_billing', 'sensitive', 'Record subscription invoice payments'),
    def('support.read', 'support', 'read', 'View support tickets'),
    def('support.write', 'support', 'write', 'Raise and update support tickets'),
  ].map((d) => [d.id, d]),
) as Record<Permission, PermissionDefinition>;

export const ALL_PERMISSIONS: readonly Permission[] = PERMISSION_IDS;
export const READ_PERMISSIONS: readonly Permission[] = PERMISSION_IDS.filter((p) => PERMISSIONS[p].kind === 'read');

export function isPermission(value: unknown): value is Permission {
  return typeof value === 'string' && (PERMISSION_IDS as readonly string[]).includes(value);
}

const reads = (...modules: ModuleId[]): Permission[] => READ_PERMISSIONS.filter((p) => modules.includes(PERMISSIONS[p].module));
// Integrations stay viewable by every role, as before this milestone; configuring them needs integrations.manage.
const OPERATIONAL_READS = reads('vehicles', 'drivers', 'compliance', 'documents', 'alerts', 'insurance', 'tolls', 'inspections', 'permits', 'traffic_fines', 'payments', 'reports', 'workflows', 'integrations', 'support');

/**
 * Default role matrix. Organisation Administrators hold every organisation
 * permission (never a platform one). Every other role holds only what its job
 * needs. Changes here change existing members' access, so they are reviewed
 * and recorded in docs/RBAC-ENTITLEMENTS.md (default role matrix).
 */
export const ROLE_PERMISSIONS: Record<OrganisationRole, readonly Permission[]> = {
  organisation_admin: ALL_PERMISSIONS,
  compliance_manager: [
    ...OPERATIONAL_READS, 'intelligence.read', 'users.read', 'roles.read', 'organisation.settings.read', 'audit.read', 'subscription.read',
    'vehicles.export',
    'compliance.create', 'compliance.update', 'compliance.verify', 'compliance.check', 'compliance.export',
    'documents.upload', 'documents.update', 'documents.verify', 'documents.export',
    'alerts.manage', 'insurance.manage', 'inspections.manage',
    'fines.create', 'fines.update', 'fines.verify', 'fines.dispute.manage', 'fines.payment.verify', 'fines.export',
    'fines.attribution.manage', 'fines.attribution.request',
    'payments.initiate', 'reports.create', 'reports.export', 'workflows.manage', 'support.write',
  ],
  fleet_manager: [
    ...OPERATIONAL_READS, 'intelligence.read', 'users.read', 'organisation.settings.read', 'subscription.read',
    'vehicles.create', 'vehicles.update', 'vehicles.delete', 'vehicles.export',
    'drivers.create', 'drivers.update', 'drivers.delete', 'drivers.assign',
    'compliance.create', 'compliance.update', 'compliance.check', 'compliance.export',
    'documents.upload', 'documents.update',
    'alerts.manage', 'inspections.manage', 'tolls.manage',
    'fines.create', 'fines.update', 'fines.dispute.manage', 'fines.export',
    'fines.attribution.manage', 'fines.attribution.request',
    'reports.export', 'workflows.manage', 'support.write',
  ],
  operations_manager: [
    ...OPERATIONAL_READS, 'intelligence.read', 'users.read', 'organisation.settings.read', 'subscription.read',
    'vehicles.create', 'vehicles.update', 'drivers.assign', 'compliance.check',
    'documents.upload', 'alerts.manage', 'inspections.manage', 'tolls.manage',
    'fines.create', 'fines.update', 'fines.dispute.manage', 'fines.attribution.request',
    'reports.export', 'workflows.manage', 'support.write',
  ],
  finance_officer: [
    ...OPERATIONAL_READS, 'finance.read', 'intelligence.read', 'users.read', 'organisation.settings.read', 'subscription.read',
    'documents.upload', 'insurance.manage', 'tolls.manage',
    'fines.payment.initiate', 'fines.payment.verify', 'fines.export',
    'payments.initiate', 'payments.verify', 'payments.reconcile', 'payments.export',
    'finance.manage', 'finance.reports.export', 'reports.export', 'subscription.invoices.pay', 'support.write',
  ],
  auditor: [
    ...READ_PERMISSIONS.filter((p) => !p.startsWith('api.')),
    'vehicles.export', 'compliance.export', 'fines.export', 'payments.export', 'finance.reports.export', 'reports.export',
  ],
};

export const ORGANISATION_ROLES = Object.keys(ROLE_PERMISSIONS) as OrganisationRole[];

export function roleHas(role: OrganisationRole | null | undefined, permission: Permission): boolean {
  return !!role && ROLE_PERMISSIONS[role].includes(permission);
}

/**
 * Effective permissions of a member: their custom role's permissions when
 * they have an active one, otherwise their default role's. A retired custom
 * role grants nothing; a role cannot be retired while members hold it.
 */
export function effectivePermissions(role: OrganisationRole, customRole?: { permissions: readonly string[]; status: string } | null): Permission[] {
  if (customRole) return customRole.status === 'active' ? customRole.permissions.filter(isPermission) : [];
  return [...ROLE_PERMISSIONS[role]];
}

/** Permissions in `requested` that the delegating member does not hold. Empty means the delegation is allowed. */
export function escalationsIn(requested: readonly string[], held: readonly Permission[]): string[] {
  return requested.filter((p) => !isPermission(p) || !held.includes(p));
}

/**
 * The permission needed to read each module's pages and API routes. Modules
 * without an entry (dashboard, notifications) are open to every member;
 * what they show is filtered by the permissions behind each part.
 */
export const MODULE_READ_PERMISSION: Partial<Record<ModuleId, Permission>> = {
  vehicles: 'vehicles.read',
  drivers: 'drivers.read',
  compliance: 'compliance.read',
  documents: 'documents.read',
  renewals: 'alerts.read',
  alerts: 'alerts.read',
  zinara: 'compliance.read',
  insurance: 'insurance.read',
  tolls: 'tolls.read',
  inspections: 'inspections.read',
  permits: 'permits.read',
  traffic_fines: 'fines.read',
  payments: 'payments.read',
  quotations: 'payments.read',
  reconciliation: 'payments.read',
  finance: 'finance.read',
  reports: 'reports.read',
  intelligence: 'intelligence.read',
  workflows: 'workflows.read',
  integrations: 'integrations.read',
  enterprise_api: 'api.usage.read',
  webhooks: 'api.webhooks.manage',
  developer_portal: 'api.applications.manage',
  organisation_settings: 'organisation.settings.read',
  user_management: 'users.read',
  subscription_billing: 'subscription.read',
  support: 'support.read',
};
