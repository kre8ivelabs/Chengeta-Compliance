/**
 * Reporting centre. A report is a table plus summary figures, produced on
 * the server (or the demonstration service) from the same records every page
 * uses. Money columns carry their currency; totals are per currency.
 */
import type { Permission } from '../domain/permissions';

export type ReportId =
  | 'fleet_compliance'
  | 'department_compliance'
  | 'renewals_due'
  | 'outstanding_documents'
  | 'driver_compliance'
  | 'insurance_register'
  | 'claims_register'
  | 'toll_expenditure'
  | 'inspection_history'
  | 'compliance_expenditure'
  | 'audit_trail';

export interface ReportDefinition {
  id: ReportId;
  title: string;
  description: string;
  /** Which parameters the report uses. */
  uses: { scope: boolean; dateRange: boolean; horizon: boolean };
  /** Needed to run the report, beyond reports:export for exporting. */
  permission?: Permission;
}

export interface ReportParams {
  department?: string;
  vehicleType?: string;
  from?: string;
  to?: string;
  /** Days ahead for renewal reports. */
  horizon?: number;
}

export interface ReportColumn {
  key: string;
  label: string;
  align?: 'left' | 'right';
}

export type ReportCell = string | number | null;

export interface ReportResult {
  id: ReportId;
  title: string;
  organisationName: string;
  generatedAt: string;
  generatedBy: string;
  /** Plain-language description of the parameters used. */
  parameters: string;
  summary: { label: string; value: string }[];
  columns: ReportColumn[];
  rows: ReportCell[][];
  notes: string[];
}

export const REPORTS: ReportDefinition[] = [
  { id: 'fleet_compliance', title: 'Fleet compliance summary', description: 'Score, status and risk for every vehicle, with counts of expired, missing, expiring and unverified items.', uses: { scope: true, dateRange: false, horizon: false } },
  { id: 'department_compliance', title: 'Department compliance', description: 'Scores and risk by department for vehicles and drivers.', uses: { scope: true, dateRange: false, horizon: false } },
  { id: 'renewals_due', title: 'Renewals due and overdue', description: 'Records that have expired or expire within the chosen horizon, with the responsible officer.', uses: { scope: true, dateRange: false, horizon: true } },
  { id: 'outstanding_documents', title: 'Missing, rejected and unverified items', description: 'Required records not on file, rejected documents and records awaiting verification.', uses: { scope: true, dateRange: false, horizon: false } },
  { id: 'driver_compliance', title: 'Driver compliance', description: 'Licence, certificate and medical status for active drivers.', uses: { scope: true, dateRange: false, horizon: false } },
  { id: 'insurance_register', title: 'Insurance register', description: 'Current policies with insurer, cover, premium in its currency, expiry and claims.', uses: { scope: true, dateRange: false, horizon: false } },
  { id: 'claims_register', title: 'Claims register', description: 'Insurance claims reported in the period with status and amounts per currency.', uses: { scope: true, dateRange: true, horizon: false } },
  { id: 'toll_expenditure', title: 'Toll expenditure and reconciliation', description: 'Toll spend by vehicle per currency, with unmatched and disputed transactions.', uses: { scope: true, dateRange: true, horizon: false } },
  { id: 'inspection_history', title: 'VID inspection history', description: 'Inspections in the period with results, certificate references and open corrective actions.', uses: { scope: true, dateRange: true, horizon: false } },
  { id: 'compliance_expenditure', title: 'Compliance expenditure', description: 'Recorded payments by category and department, per currency.', uses: { scope: true, dateRange: true, horizon: false } },
  { id: 'audit_trail', title: 'Audit trail', description: 'Every recorded change in the period: who, what and when.', uses: { scope: false, dateRange: true, horizon: false }, permission: 'audit.read' },
];
