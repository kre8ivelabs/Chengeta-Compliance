import type { LucideIcon } from 'lucide-react';
import {
  Banknote,
  BarChart3,
  BellRing,
  Building2,
  CarFront,
  ListChecks,
  ClipboardCheck,
  CreditCard,
  FileStack,
  GitBranch,
  History,
  LifeBuoy,
  Gauge,
  IdCard,
  Landmark,
  LayoutDashboard,
  Plug,
  Route,
  ScrollText,
  ServerCog,
  ShieldCheck,
  UserCog,
  Wallet,
  Wrench, Ticket } from 'lucide-react';
import { ROUTES } from './routes';
import type { ModuleKey } from '@/types/commercial';
import type { Permission } from '@/domain/permissions';

export interface NavItem {
  id: string;
  label: string;
  /** Shorter label used in breadcrumbs and the collapsed tooltip. */
  shortLabel?: string;
  path: string;
  icon: LucideIcon;
  description: string;
  /** Delivery phase per the implementation plan. 1–2 are built. */
  phase: number;
  /** Only visible to CHENGETA platform administrators. */
  platformOnly?: boolean;
  /** Module the page belongs to (src/domain/modules.ts). Its read permission is needed to open the page. */
  module?: ModuleKey;
  /** A permission needed beyond the module's read permission. */
  permission?: Permission;
}

export interface NavGroup {
  id: string;
  label: string;
  items: NavItem[];
}

export const NAVIGATION: NavGroup[] = [
  {
    id: 'overview',
    label: 'Overview',
    items: [
      {
        id: 'dashboard',
        module: 'dashboard',
        label: 'Executive Dashboard',
        shortLabel: 'Dashboard',
        path: ROUTES.dashboard,
        icon: LayoutDashboard,
        description: 'Organisation-wide compliance position, priorities and renewals.',
        phase: 2,
      },
    ],
  },
  {
    id: 'fleet',
    label: 'Fleet Management',
    items: [
      {
        id: 'vehicles',
        module: 'vehicles',
        label: 'Vehicle Register',
        path: ROUTES.vehicles,
        icon: CarFront,
        description: 'Internal fleet asset register: vehicle records, assignments and compliance status.',
        phase: 3,
      },
      {
        id: 'compliance-profiles',
        module: 'compliance',
        label: 'Compliance Profiles',
        path: ROUTES.complianceProfiles,
        icon: ClipboardCheck,
        description: 'Per-vehicle compliance scores, outstanding requirements and audit timelines.',
        phase: 3,
      },
      {
        id: 'fleet-check',
        module: 'compliance',
        label: 'Fleet Compliance Check',
        shortLabel: 'Fleet check',
        path: ROUTES.fleetCheck,
        icon: ListChecks,
        description: 'One-click assessment of every eligible vehicle, with the source and date of each result.',
        phase: 7,
      },
      {
        id: 'drivers',
        module: 'drivers',
        label: 'Driver Management',
        path: ROUTES.drivers,
        icon: IdCard,
        description: 'Driver directory, licence records and driver-to-vehicle assignments.',
        phase: 3,
      },
    ],
  },
  {
    id: 'operations',
    label: 'Compliance Operations',
    items: [
      {
        id: 'zinara',
        module: 'zinara',
        label: 'ZINARA Management',
        shortLabel: 'ZINARA',
        path: ROUTES.zinara,
        icon: Landmark,
        description: 'Your organisation’s vehicle licence and road user charge records, renewals and payment references.',
        phase: 4,
      },
      {
        id: 'insurance',
        module: 'insurance',
        label: 'Insurance Management',
        shortLabel: 'Insurance',
        path: ROUTES.insurance,
        icon: ShieldCheck,
        description: 'Policies, cover notes, premiums, renewals and claims tracking.',
        phase: 4,
      },
      {
        id: 'tolls',
        module: 'tolls',
        label: 'ICEcash & Toll Management',
        shortLabel: 'Tolls',
        path: ROUTES.tolls,
        icon: Route,
        description: 'Toll account and card records, transactions, statements and reconciliation.',
        phase: 4,
      },
      {
        id: 'traffic-fines',
        module: 'traffic_fines',
        label: 'Traffic Fines',
        shortLabel: 'Fines',
        path: ROUTES.trafficFines,
        icon: Ticket,
        description: 'Traffic notices by vehicle and driver, disputes, and payment on the official ZRP portal.',
        phase: 7,
      },
      {
        id: 'inspections',
        module: 'inspections',
        label: 'VID & Roadworthiness',
        shortLabel: 'Roadworthiness',
        path: ROUTES.inspections,
        icon: Wrench,
        description: 'Inspection schedules, bookings, outcomes, certificate references and follow-ups.',
        phase: 4,
      },
      {
        id: 'permits',
        module: 'permits',
        label: 'Permits & Regulatory',
        shortLabel: 'Permits',
        path: ROUTES.permits,
        icon: ScrollText,
        description: 'Cross-border, goods, passenger and abnormal-load permit records and renewals.',
        phase: 4,
      },
      {
        id: 'renewals',
        module: 'renewals',
        label: 'Renewals & Alerts',
        shortLabel: 'Renewals',
        path: ROUTES.renewals,
        icon: BellRing,
        description: 'Renewal calendar, overdue items, alert history and notification intervals.',
        phase: 4,
      },
      {
        id: 'workflows',
        module: 'workflows',
        label: 'Workflows',
        path: ROUTES.workflows,
        icon: GitBranch,
        description: 'Step-by-step renewal and follow-up workflows, assigned by role.',
        phase: 5,
      },
    ],
  },
  {
    id: 'documents-finance',
    label: 'Documents & Finance',
    items: [
      {
        id: 'documents',
        module: 'documents',
        label: 'Document Centre',
        shortLabel: 'Documents',
        path: ROUTES.documents,
        icon: FileStack,
        description: 'Private document storage with categories, versions, associations and expiry monitoring.',
        phase: 5,
      },
      {
        id: 'payments',
        module: 'payments',
        label: 'Finance & Payments',
        shortLabel: 'Payments',
        path: ROUTES.payments,
        icon: Banknote,
        description: 'Invoices, arrears, quotations, payment approvals, receipts and reconciliation. No funds are held.',
        phase: 7,
      },
      {
        id: 'finance',
        module: 'finance',
        label: 'Finance & Reconciliation',
        shortLabel: 'Finance',
        path: ROUTES.finance,
        icon: Wallet,
        description: 'Compliance expenditure records, receipts and reconciliation. No funds are held.',
        phase: 5,
      },
    ],
  },
  {
    id: 'intelligence',
    label: 'Intelligence',
    items: [
      {
        id: 'compliance-intelligence',
        module: 'intelligence',
        label: 'Compliance Intelligence',
        shortLabel: 'Intelligence',
        path: ROUTES.intelligence,
        icon: Gauge,
        description: 'Explainable scores by vehicle, department and organisation, with trends and risk.',
        phase: 5,
      },
      {
        id: 'reports',
        module: 'reports',
        label: 'Reports & Analytics',
        shortLabel: 'Reports',
        path: ROUTES.reports,
        icon: BarChart3,
        description: 'Fleet, department, driver, expenditure and audit reports with CSV and PDF export.',
        phase: 6,
      },
    ],
  },
  {
    id: 'administration',
    label: 'Administration',
    items: [
      {
        id: 'integrations',
        module: 'integrations',
        label: 'Integrations',
        path: ROUTES.integrations,
        icon: Plug,
        description: 'Authorised third-party connections and manual workflow fallbacks.',
        phase: 7,
      },
      {
        id: 'organisation',
        module: 'organisation_settings',
        label: 'Organisation',
        path: ROUTES.organisation,
        icon: Building2,
        description: 'Organisation profile, departments, branches and compliance preferences.',
        phase: 7,
      },
      {
        id: 'users',
        module: 'user_management',
        label: 'Users & Roles',
        path: ROUTES.users,
        icon: UserCog,
        description: 'Invite users, assign roles and review access history.',
        phase: 7,
      },
      {
        id: 'billing',
        module: 'subscription_billing',
        label: 'Subscription & Billing',
        shortLabel: 'Billing',
        path: ROUTES.billing,
        icon: CreditCard,
        description: 'Plan, vehicle allowance, usage and invoice history.',
        phase: 7,
      },
      {
        id: 'audit',
        module: 'organisation_settings',
        permission: 'audit.read',
        label: 'Audit Log',
        path: ROUTES.audit,
        icon: History,
        description: 'Read-only record of every change, who made it and when.',
        phase: 7,
      },
      {
        id: 'help',
        module: 'support',
        label: 'Help & Support',
        shortLabel: 'Help',
        path: ROUTES.help,
        icon: LifeBuoy,
        description: 'Help-centre articles and support tickets with CHENGETA.',
        phase: 7,
      },
    ],
  },
  {
    id: 'platform',
    label: 'CHENGETA Platform',
    items: [
      {
        id: 'platform',
        label: 'Platform Administration',
        shortLabel: 'Platform',
        path: ROUTES.platform,
        icon: ServerCog,
        description: 'Tenant oversight, platform users, integration monitoring and system health.',
        phase: 7,
        platformOnly: true,
      },
    ],
  },
];

export const ALL_NAV_ITEMS: NavItem[] = NAVIGATION.flatMap((g) => g.items);

export function findNavItem(pathname: string): { item: NavItem; group: NavGroup } | undefined {
  for (const group of NAVIGATION) {
    const item = group.items.find((i) => pathname === i.path || pathname.startsWith(`${i.path}/`));
    if (item) return { item, group };
  }
  return undefined;
}
