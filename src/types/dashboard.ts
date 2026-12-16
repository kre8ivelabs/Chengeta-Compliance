import type { ComplianceCategory, ComplianceStatus, Currency, OperationalStatus, Priority } from './compliance';

export type DashboardPeriod = '30d' | '90d' | '6m' | '12m';

export interface KpiMetric {
  id: 'fleet' | 'compliant' | 'expiring' | 'overdue' | 'rate';
  label: string;
  value: number;
  unit?: '%';
  /** Change versus the previous equivalent period, in percentage points or %. */
  change?: number;
  changeIsGood?: boolean;
  description: string;
}

export interface ComplianceDistributionItem {
  status: ComplianceStatus;
  count: number;
}

export interface PriorityAction {
  id: string;
  vehicleId: string;
  registration: string;
  fleetNumber: string;
  category: ComplianceCategory;
  issue: string;
  dueDate: string;
  daysRemaining: number;
  priority: Priority;
  status: ComplianceStatus;
  actionLabel: string;
  actionPath: string;
}

export interface RenewalItem {
  id: string;
  recordId: string;
  vehicleId: string;
  vehicleLabel: string;
  registration: string;
  fleetNumber: string;
  department: string;
  category: ComplianceCategory;
  expiryDate: string;
  daysRemaining: number;
  status: ComplianceStatus;
  assignedOfficer: string;
}

export interface FleetIndicator {
  id: string;
  label: string;
  value: string;
  caption: string;
  tone: 'brand' | 'success' | 'warning' | 'danger' | 'neutral';
  /** 0–100, drawn as a ring when present. */
  ratio?: number;
}

export interface TrendPoint {
  month: string;
  /** Last day of the month, or today for the latest point. */
  date: string;
  renewalsCompleted: number;
  renewalsDue: number;
  complianceRate: number;
}

/** Totals for one currency. Currencies are never added together. */
export interface ExpenditureByCurrency {
  currency: Currency;
  total: number;
  outstanding: number;
  byCategory: { key: string; label: string; amount: number }[];
}

export interface DashboardFilters {
  department?: string;
  vehicleType?: string;
}

export interface OperationalCount {
  status: OperationalStatus;
  count: number;
}

export interface DepartmentCompliance {
  department: string;
  vehicles: number;
  compliant: number;
  rate: number;
  outstandingDocuments: number;
}

export type ActivityType =
  | 'vehicle_created'
  | 'document_uploaded'
  | 'record_updated'
  | 'renewal_completed'
  | 'insurance_updated'
  | 'user_invited';

export interface ActivityItem {
  id: string;
  type: ActivityType;
  actor: string;
  actorRole: string;
  description: string;
  target: string;
  occurredAt: string;
}

export interface Insight {
  id: string;
  tone: 'positive' | 'attention' | 'critical' | 'info';
  title: string;
  detail: string;
  linkLabel?: string;
  linkPath?: string;
}

export interface DashboardSummary {
  organisationId: string;
  period: DashboardPeriod;
  generatedAt: string;
  kpis: KpiMetric[];
  distribution: ComplianceDistributionItem[];
  readiness: { rate: number; compliantItems: number; totalItems: number };
  priorityActions: PriorityAction[];
  renewals: RenewalItem[];
  indicators: FleetIndicator[];
  trend: TrendPoint[];
  expenditure: ExpenditureByCurrency[];
  filters: DashboardFilters;
  options: { departments: string[]; vehicleTypes: string[] };
  operational: OperationalCount[];
  departments: DepartmentCompliance[];
  activity: ActivityItem[];
  insights: Insight[];
}
