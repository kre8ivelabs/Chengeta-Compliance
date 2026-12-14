import type { LucideIcon } from 'lucide-react';
import {
  BarChart3,
  BellRing,
  Building2,
  CarFront,
  ClipboardCheck,
  CreditCard,
  FileStack,
  GitBranch,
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
  Wrench,
} from 'lucide-react';
import { ROUTES } from './routes';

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
        label: 'Vehicle Register',
        path: ROUTES.vehicles,
        icon: CarFront,
        description: 'Internal fleet asset register: vehicle records, assignments and compliance status.',
        phase: 3,
      },
      {
        id: 'compliance-profiles',
        label: 'Compliance Profiles',
        path: ROUTES.complianceProfiles,
        icon: ClipboardCheck,
        description: 'Per-vehicle compliance scores, outstanding requirements and audit timelines.',
        phase: 3,
      },
      {
        id: 'drivers',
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
        label: 'ZINARA Management',
        shortLabel: 'ZINARA',
        path: ROUTES.zinara,
        icon: Landmark,
        description: 'Your organisation’s vehicle licence and road user charge records, renewals and payment references.',
        phase: 4,
      },
      {
        id: 'insurance',
        label: 'Insurance Management',
        shortLabel: 'Insurance',
        path: ROUTES.insurance,
        icon: ShieldCheck,
        description: 'Policies, cover notes, premiums, renewals and claims tracking.',
        phase: 4,
      },
      {
        id: 'tolls',
        label: 'ICEcash & Toll Management',
        shortLabel: 'Tolls',
        path: ROUTES.tolls,
        icon: Route,
        description: 'Toll account and card records, transactions, statements and reconciliation.',
        phase: 4,
      },
      {
        id: 'inspections',
        label: 'VID & Roadworthiness',
        shortLabel: 'Roadworthiness',
        path: ROUTES.inspections,
        icon: Wrench,
        description: 'Inspection schedules, bookings, outcomes, certificate references and follow-ups.',
        phase: 4,
      },
      {
        id: 'permits',
        label: 'Permits & Regulatory',
        shortLabel: 'Permits',
        path: ROUTES.permits,
        icon: ScrollText,
        description: 'Cross-border, goods, passenger and abnormal-load permit records and renewals.',
        phase: 4,
      },
      {
        id: 'renewals',
        label: 'Renewals & Alerts',
        shortLabel: 'Renewals',
        path: ROUTES.renewals,
        icon: BellRing,
        description: 'Renewal calendar, overdue items, alert history and notification intervals.',
        phase: 4,
      },
      {
        id: 'workflows',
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
        label: 'Document Centre',
        shortLabel: 'Documents',
        path: ROUTES.documents,
        icon: FileStack,
        description: 'Private document storage with categories, versions, associations and expiry monitoring.',
        phase: 5,
      },
      {
        id: 'finance',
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
        label: 'Compliance Intelligence',
        shortLabel: 'Intelligence',
        path: ROUTES.intelligence,
        icon: Gauge,
        description: 'Explainable scores by vehicle, department and organisation, with trends and risk.',
        phase: 5,
      },
      {
        id: 'reports',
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
        label: 'Integrations',
        path: ROUTES.integrations,
        icon: Plug,
        description: 'Authorised third-party connections and manual workflow fallbacks.',
        phase: 7,
      },
      {
        id: 'organisation',
        label: 'Organisation',
        path: ROUTES.organisation,
        icon: Building2,
        description: 'Organisation profile, departments, branches and compliance preferences.',
        phase: 7,
      },
      {
        id: 'users',
        label: 'Users & Roles',
        path: ROUTES.users,
        icon: UserCog,
        description: 'Invite users, assign roles and review access history.',
        phase: 7,
      },
      {
        id: 'billing',
        label: 'Subscription & Billing',
        shortLabel: 'Billing',
        path: ROUTES.billing,
        icon: CreditCard,
        description: 'Plan, vehicle allowance, usage and invoice history.',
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
