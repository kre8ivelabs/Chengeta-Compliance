/**
 * Read models for intelligence, finance and workflows. All figures are
 * calculated from records held in CHENGETA by the shared domain functions.
 */
import type { ComplianceCategory, ComplianceStatus, Currency } from './compliance';
import type { CategoryImpact, GroupScore } from '../domain/intelligence';
import type { RiskLevel } from '../domain/compliance';
import type { CurrencySummary, ExchangeRate, SpendEntry } from '../domain/finance';
import type { WorkflowInstance, WorkflowStepTemplate, WorkflowTemplate } from '../domain/workflows';

export interface AnalyticsFilters {
  department?: string;
  vehicleType?: string;
}

export interface IntelligenceFilters extends AnalyticsFilters {
  months: number;
}

export interface ScorePoint {
  /** Last day of the month, or today for the latest point. */
  date: string;
  fleetScore: number;
  driverScore: number | null;
  /** Share of scored items that are compliant. */
  itemRate: number;
  vehicles: number;
  compliantVehicles: number;
}

export interface RiskSubject {
  id: string;
  kind: 'vehicle' | 'driver';
  label: string;
  secondary: string;
  department: string;
  score: number;
  risk: RiskLevel;
  reasons: string[];
  /** The weakest requirements, e.g. "Insurance: Expired 12 days ago." */
  issues: string[];
  link: string;
}

export interface IntelligenceOverview {
  generatedAt: string;
  filters: IntelligenceFilters;
  options: { departments: string[]; vehicleTypes: string[] };
  organisationScore: number;
  fleetScore: number;
  driverScore: number | null;
  vehicles: number;
  drivers: number;
  itemRate: { rate: number; compliant: number; total: number };
  risk: Record<RiskLevel, number>;
  trend: ScorePoint[];
  departments: GroupScore[];
  vehicleTypes: GroupScore[];
  fleetImpact: CategoryImpact[];
  driverImpact: CategoryImpact[];
  riskVehicles: RiskSubject[];
  riskDrivers: RiskSubject[];
  methodology: {
    statusScores: Record<ComplianceStatus, number>;
    categoryWeights: Partial<Record<ComplianceCategory, number>>;
    missingDocumentPenalty: number;
    expiringWindowDays: number;
  };
}

export interface FinanceFilters extends AnalyticsFilters {
  from: string;
  to: string;
}

export interface RecordedExchangeRate extends ExchangeRate {
  id: string;
  recordedBy: string;
  recordedAt: string;
}

export interface FinanceOverview {
  filters: FinanceFilters;
  options: { departments: string[]; vehicleTypes: string[] };
  summaries: CurrencySummary[];
  entries: SpendEntry[];
  /** Toll top-ups move money onto a toll card; they are shown but not counted as spend. */
  topUps: { currency: Currency; amount: number; entries: number }[];
  exchangeRates: RecordedExchangeRate[];
}

export type ExchangeRateInput = Omit<ExchangeRate, never>;

export interface WorkflowStepView extends WorkflowStepTemplate {
  status: 'pending' | 'done';
  completedBy?: string;
  completedAt?: string;
  note?: string;
  isNext: boolean;
}

export interface WorkflowView extends Omit<WorkflowInstance, 'steps'> {
  steps: WorkflowStepView[];
  progress: { done: number; total: number };
  overdue: boolean;
  nextRole: WorkflowStepTemplate['role'] | null;
  link: string | null;
}

export type { WorkflowTemplate };
