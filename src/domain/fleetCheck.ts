/**
 * One-click fleet compliance check. Pure and shared: the API runs it over the
 * database, the demonstration build over mock data, and both store or show
 * the same result.
 *
 * A check reads only what CHENGETA holds: records captured by the
 * organisation, files they uploaded and imports they ran. It says so for every
 * finding. A result is labelled "Live / verified" only when it came from an
 * integration in state Live; while no integration is Live the external source
 * of each category is "Not connected", and no government or provider system is
 * consulted or implied.
 */
import type { ComplianceCategory, ComplianceStatus, RequirementLevel, VerificationStatus } from '../types/compliance';
import type { CompliancePolicy } from './compliance/policy';
import { evaluate, type RiskLevel } from './compliance/evaluate';
import { daysUntil } from './compliance/status';
import { documentLifecycle, type DocumentLifecycle } from './documentStatus';

/** How a finding's data was obtained, as the user sees it. */
export type FindingSource =
  | 'live_verified'
  | 'imported'
  | 'manually_recorded'
  | 'pending_verification'
  | 'not_connected'
  | 'stale';

export const FINDING_SOURCE_LABEL: Record<FindingSource, string> = {
  live_verified: 'Live / verified',
  imported: 'Imported',
  manually_recorded: 'Manually recorded',
  pending_verification: 'Pending verification',
  not_connected: 'Not connected',
  stale: 'Stale / unavailable',
};

/** What is wrong with a requirement, if anything. */
export type FindingIssue = 'missing' | 'expired' | 'expiring' | 'rejected' | 'unverified' | 'missing_document' | 'stale';

export const FINDING_ISSUE_LABEL: Record<FindingIssue, string> = {
  missing: 'Missing',
  expired: 'Expired',
  expiring: 'Expiring',
  rejected: 'Rejected',
  unverified: 'Not verified',
  missing_document: 'No supporting document',
  stale: 'Not re-checked recently',
};

/** The authority or provider that holds the official data for a category. CHENGETA is not that authority. */
export const CATEGORY_AUTHORITY: Partial<Record<ComplianceCategory, string>> = {
  vehicle_licence: 'ZINARA',
  road_user_charge: 'ZINARA',
  insurance: 'Insurer',
  roadworthiness: 'VID',
  permit: 'Issuing authority',
  toll_card: 'Toll / ICEcash provider',
};

export interface CheckRecord {
  id: string;
  vehicleId: string | null;
  category: ComplianceCategory;
  reference: string;
  expiryDate: string;
  verification: VerificationStatus;
  verifiedAt: string | null;
  verifiedBy: string | null;
  updatedAt: string;
  /** 'import' | 'manual' | 'integration' (details.source); manual when absent. */
  source: string;
  documents: { reviewStatus: VerificationStatus; recordId: string | null; expiryDate: string | null }[];
}

export interface CheckVehicle {
  id: string;
  fleetNumber: string;
  registration: string;
  type: string;
  department: string;
  operationalStatus: string;
  levels: Partial<Record<ComplianceCategory, RequirementLevel>>;
}

export interface CheckOptions {
  /** Include vehicles marked off the road. Default false. */
  includeOffRoad: boolean;
  /** A verified record not re-checked for this many days is reported as stale. */
  staleAfterDays: number;
}

export const DEFAULT_CHECK_OPTIONS: CheckOptions = { includeOffRoad: false, staleAfterDays: 365 };

export interface CategoryFinding {
  category: ComplianceCategory;
  level: RequirementLevel;
  status: ComplianceStatus;
  issues: FindingIssue[];
  source: FindingSource;
  /** Plain-language source, e.g. "CHENGETA register: manually recorded, verified by A. Moyo". */
  sourceDetail: string;
  /** External source for this category and whether it was consulted. */
  externalSource: { authority: string | null; consulted: boolean; note: string };
  /** When the evidence was last checked by a person or a Live integration. Null when nothing is on file. */
  lastCheckedAt: string | null;
  /** When the record was captured or last changed in CHENGETA. Null when nothing is on file. */
  recordedAt: string | null;
  recordId: string | null;
  reference: string | null;
  expiryDate: string | null;
  daysRemaining: number | null;
  documentStatus: DocumentLifecycle | 'none';
  reasons: string[];
  scored: boolean;
}

export interface VehicleFinding {
  vehicleId: string;
  fleetNumber: string;
  registration: string;
  type: string;
  department: string;
  score: number;
  status: ComplianceStatus;
  risk: RiskLevel;
  riskReasons: string[];
  issues: number;
  categories: CategoryFinding[];
}

export interface CheckSummary {
  vehiclesAssessed: number;
  vehiclesExcluded: number;
  excludedReason: string;
  fleetScore: number;
  byStatus: Record<ComplianceStatus, number>;
  byRisk: Record<RiskLevel, number>;
  byIssue: Record<FindingIssue, number>;
  bySource: Record<FindingSource, number>;
  /** Categories assessed and where their data came from. */
  sources: { category: ComplianceCategory; authority: string | null; live: boolean; note: string }[];
  vehiclesFullyCompliant: number;
}

export interface CheckResult {
  summary: CheckSummary;
  vehicles: VehicleFinding[];
}

const zero = <K extends string>(keys: readonly K[]) => Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>;
const ISSUES: readonly FindingIssue[] = ['missing', 'expired', 'expiring', 'rejected', 'unverified', 'missing_document', 'stale'];
const SOURCES: readonly FindingSource[] = ['live_verified', 'imported', 'manually_recorded', 'pending_verification', 'not_connected', 'stale'];
const STATUSES: readonly ComplianceStatus[] = ['compliant', 'expiring', 'overdue', 'missing', 'pending', 'rejected'];
const RISKS: readonly RiskLevel[] = ['low', 'medium', 'high', 'critical'];

function externalFor(category: ComplianceCategory, live: Set<ComplianceCategory>) {
  const authority = CATEGORY_AUTHORITY[category] ?? null;
  if (live.has(category)) return { authority, consulted: true, note: `${authority}: read through a Live, authorised integration.` };
  return {
    authority,
    consulted: false,
    note: authority ? `${authority}: not connected. No ${authority} system was consulted; this result uses records held in CHENGETA.` : 'Organisation record: no external source applies.',
  };
}

export function runFleetCheck(input: {
  vehicles: CheckVehicle[];
  records: CheckRecord[];
  policy: CompliancePolicy;
  /** Categories whose data comes from an integration in state Live. Empty until one is Live. */
  liveCategories: Set<ComplianceCategory>;
  labelOf: (c: ComplianceCategory) => string;
  today: Date;
  options?: Partial<CheckOptions>;
}): CheckResult {
  const opts = { ...DEFAULT_CHECK_OPTIONS, ...input.options };
  const todayIso = input.today.toISOString().slice(0, 10);
  const eligible = input.vehicles.filter((v) => opts.includeOffRoad || v.operationalStatus !== 'off_road');
  const byVehicle = new Map<string, CheckRecord[]>();
  for (const r of input.records) if (r.vehicleId) (byVehicle.get(r.vehicleId) ?? byVehicle.set(r.vehicleId, []).get(r.vehicleId)!).push(r);
  const sourcesSeen = new Set<ComplianceCategory>();

  const vehicles: VehicleFinding[] = eligible.map((v) => {
    const own = (byVehicle.get(v.id) ?? []).map((r) => ({ ...r, documentCount: r.documents.length }));
    const e = evaluate(own, v.levels, input.policy, input.today, input.labelOf);
    const categories: CategoryFinding[] = e.items
      .filter((i) => i.level !== 'not_applicable' || i.records.length > 0)
      .flatMap((i): CategoryFinding[] => {
        sourcesSeen.add(i.category);
        const ext = externalFor(i.category, input.liveCategories);
        if (i.records.length === 0) {
          return [{
            category: i.category,
            level: i.level,
            status: i.status,
            issues: i.scored ? (['missing'] as FindingIssue[]) : [],
            source: 'not_connected' as FindingSource,
            sourceDetail: 'Nothing on file in CHENGETA for this requirement.',
            externalSource: ext,
            lastCheckedAt: null,
            recordedAt: null,
            recordId: null,
            reference: null,
            expiryDate: null,
            daysRemaining: null,
            documentStatus: 'none' as const,
            reasons: i.reasons,
            scored: i.scored,
          }];
        }
        return i.records.map((r) => {
          const days = daysUntil(r.expiryDate, input.today);
          const docStatuses = r.documents.map((d) => documentLifecycle(d, todayIso));
          const documentStatus: CategoryFinding['documentStatus'] = docStatuses.includes('verified') ? 'verified' : (docStatuses[0] ?? 'none');
          const lastCheckedAt = r.verifiedAt ?? null;
          const stale = r.verification === 'verified' && !!lastCheckedAt && daysUntil(lastCheckedAt.slice(0, 10), input.today) < -opts.staleAfterDays;
          const issues: FindingIssue[] = [];
          if (days < 0) issues.push('expired');
          else if (days <= input.policy.expiringWindowDays) issues.push('expiring');
          if (r.verification === 'rejected') issues.push('rejected');
          if (r.verification === 'pending') issues.push('unverified');
          if (r.documents.length === 0) issues.push('missing_document');
          if (stale) issues.push('stale');
          const live = input.liveCategories.has(i.category) && r.source === 'integration';
          const source: FindingSource = live && r.verification === 'verified' ? 'live_verified' : stale ? 'stale' : r.verification !== 'verified' ? 'pending_verification' : r.source === 'import' ? 'imported' : 'manually_recorded';
          const how = r.source === 'import' ? 'imported from a file' : r.source === 'integration' ? 'received from an integration' : 'manually recorded';
          const sourceDetail =
            r.verification === 'verified'
              ? `CHENGETA register: ${how}, verified${r.verifiedBy ? ` by ${r.verifiedBy}` : ''} against the original document.`
              : r.verification === 'rejected'
                ? `CHENGETA register: ${how}, rejected at verification.`
                : `CHENGETA register: ${how}, not yet verified against the original document.`;
          return {
            category: i.category,
            level: i.level,
            status: i.status,
            issues: i.scored ? issues : issues.filter((x) => x !== 'missing_document'),
            source,
            sourceDetail,
            externalSource: ext,
            lastCheckedAt,
            recordedAt: r.updatedAt,
            recordId: r.id,
            reference: r.reference,
            expiryDate: r.expiryDate,
            daysRemaining: days,
            documentStatus,
            reasons: i.reasons,
            scored: i.scored,
          };
        });
      });
    return {
      vehicleId: v.id,
      fleetNumber: v.fleetNumber,
      registration: v.registration,
      type: v.type,
      department: v.department,
      score: e.score,
      status: e.status,
      risk: e.risk,
      riskReasons: e.riskReasons,
      issues: categories.reduce((n, c) => n + (c.scored ? c.issues.length : 0), 0),
      categories,
    };
  });

  const byStatus = zero(STATUSES);
  const byRisk = zero(RISKS);
  const byIssue = zero(ISSUES);
  const bySource = zero(SOURCES);
  for (const v of vehicles) {
    byStatus[v.status]++;
    byRisk[v.risk]++;
    for (const c of v.categories) {
      if (!c.scored) continue;
      bySource[c.source]++;
      for (const x of c.issues) byIssue[x]++;
    }
  }
  const fleetScore = vehicles.length ? Math.round(vehicles.reduce((n, v) => n + v.score, 0) / vehicles.length) : 0;
  return {
    summary: {
      vehiclesAssessed: vehicles.length,
      vehiclesExcluded: input.vehicles.length - eligible.length,
      excludedReason: opts.includeOffRoad ? '' : 'Vehicles marked off the road are not assessed.',
      fleetScore,
      byStatus,
      byRisk,
      byIssue,
      bySource,
      sources: [...sourcesSeen].sort().map((c) => {
        const ext = externalFor(c, input.liveCategories);
        return { category: c, authority: ext.authority, live: ext.consulted, note: ext.note };
      }),
      vehiclesFullyCompliant: vehicles.filter((v) => v.issues === 0).length,
    },
    vehicles: vehicles.sort((a, b) => a.score - b.score || a.fleetNumber.localeCompare(b.fleetNumber)),
  };
}

/** CSV of vehicle-level findings for export. One row per vehicle and requirement. */
export function fleetCheckCsv(result: CheckResult, meta: { checkId: string; ranAt: string; ranBy: string }, labelOf: (c: ComplianceCategory) => string): string {
  const esc = (s: string | number | null) => {
    const t = s === null ? '' : String(s);
    // Leading =, +, - or @ would run as a formula in a spreadsheet.
    const safe = /^[=+\-@]/.test(t) ? `'${t}` : t;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const head = ['check_id', 'checked_at', 'checked_by', 'fleet_number', 'registration', 'department', 'vehicle_score', 'vehicle_status', 'risk', 'requirement', 'level', 'status', 'issues', 'reference', 'expiry_date', 'days_remaining', 'document_status', 'source', 'last_checked_at', 'recorded_at', 'external_source'];
  const rows = result.vehicles.flatMap((v) =>
    v.categories.map((c) => [
      meta.checkId,
      meta.ranAt,
      meta.ranBy,
      v.fleetNumber,
      v.registration,
      v.department,
      v.score,
      v.status,
      v.risk,
      labelOf(c.category),
      c.level,
      c.status,
      c.issues.map((x) => FINDING_ISSUE_LABEL[x]).join('; '),
      c.reference,
      c.expiryDate,
      c.daysRemaining,
      c.documentStatus,
      FINDING_SOURCE_LABEL[c.source],
      c.lastCheckedAt,
      c.recordedAt,
      c.externalSource.note,
    ]),
  );
  return [head, ...rows].map((r) => r.map(esc).join(',')).join('\n') + '\n';
}
