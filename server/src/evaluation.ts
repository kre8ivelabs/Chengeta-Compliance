import { withDefaultRules } from '../../src/domain/alerts.ts';
import type { Db } from './db.ts';
import type { ComplianceRecord as RecordRow, Driver as DriverRow, Vehicle as VehicleRow } from '../generated/client.ts';
import { evaluate, type Evaluation } from '../../src/domain/compliance/evaluate.ts';
import { driverRequirementLevels, vehicleRequirementLevels, type CompliancePolicy } from '../../src/domain/compliance/policy.ts';
import { daysUntil, recordStatus } from '../../src/domain/compliance/status.ts';
import { createDefaultSettings } from '../../src/domain/settings.ts';
import { COMPLIANCE_CATEGORY_LABEL } from '../../src/domain/labels.ts';
import type { ComplianceCategory, RequirementLevel, VehicleType } from '../../src/types/compliance.ts';
import type { OrganisationSettings } from '../../src/types/settings.ts';
import type { ComplianceRecordView, RecordDetails } from '../../src/types/records.ts';
import type { SubjectEvaluation } from '../../src/types/fleet.ts';

/**
 * The server uses the same compliance engine as the web app (src/domain), so
 * a score shown on screen is the score the API computes. There is one engine.
 */

export async function loadSettings(db: Db, orgId: string): Promise<OrganisationSettings> {
  const row = await db.organisationSettings.findUnique({ where: { organisationId: orgId } });
  if (row) {
    const stored = row.data as unknown as OrganisationSettings;
    return { ...stored, automationRules: withDefaultRules(stored.automationRules ?? []) };
  }
  const org = await db.organisation.findUniqueOrThrow({ where: { id: orgId } });
  const settings = createDefaultSettings({
    legalName: org.name,
    tradingName: org.shortName,
    registrationNumber: '',
    taxNumber: '',
    industry: (org.industry || 'Other') as OrganisationSettings['business']['industry'],
    address: '',
    city: org.city,
    country: org.country,
    phone: '',
    email: '',
  });
  return { ...settings, updatedBy: 'System' };
}

export async function loadPolicy(db: Db, orgId: string): Promise<CompliancePolicy> {
  return (await loadSettings(db, orgId)).policy;
}

export type RecordWithCount = RecordRow & { documentCount: number };

/** Adds the number of live documents supporting each record. */
export async function withDocumentCounts(db: Db, orgId: string, records: RecordRow[]): Promise<RecordWithCount[]> {
  if (!records.length) return [];
  const counts = await db.document.groupBy({
    by: ['recordId'],
    where: { organisationId: orgId, deletedAt: null, recordId: { in: records.map((r) => r.id) } },
    _count: { _all: true },
  });
  const byId = new Map(counts.map((c) => [c.recordId, c._count._all]));
  return records.map((r) => ({ ...r, documentCount: byId.get(r.id) ?? 0 }));
}

type Evaluable = { id: string; category: ComplianceCategory; expiryDate: string; verification: RecordRow['verification']; documentCount: number };
const asEvaluable = (r: RecordWithCount): Evaluable => ({ id: r.id, category: r.category as ComplianceCategory, expiryDate: r.expiryDate, verification: r.verification, documentCount: r.documentCount });
const label = (c: ComplianceCategory) => COMPLIANCE_CATEGORY_LABEL[c];

export function evaluateVehicle(v: VehicleRow, current: RecordWithCount[], policy: CompliancePolicy, today = new Date()): Evaluation<Evaluable> {
  const levels = vehicleRequirementLevels(policy, v.type as VehicleType, (v.requirementOverrides ?? undefined) as Partial<Record<ComplianceCategory, RequirementLevel>> | undefined);
  return evaluate(current.map(asEvaluable), levels, policy, today, label);
}

export function evaluateDriver(d: DriverRow, current: RecordWithCount[], policy: CompliancePolicy, today = new Date()): Evaluation<Evaluable> {
  return evaluate(current.map(asEvaluable), driverRequirementLevels(policy, d.licenceClasses), policy, today, label);
}

export function evaluationView(e: Evaluation<Evaluable>): SubjectEvaluation {
  return {
    score: e.score,
    status: e.status,
    risk: e.risk,
    riskReasons: e.riskReasons,
    counts: e.counts,
    items: e.items.map((i) => ({
      category: i.category,
      level: i.level,
      status: i.status,
      daysRemaining: i.daysRemaining,
      score: i.score,
      weight: i.weight,
      scored: i.scored,
      reasons: i.reasons,
      recordIds: i.records.map((r) => r.id),
    })),
  };
}

export function recordView(r: RecordWithCount, policy: CompliancePolicy, today = new Date()): ComplianceRecordView {
  const days = daysUntil(r.expiryDate, today);
  return {
    id: r.id,
    organisationId: r.organisationId,
    vehicleId: r.vehicleId,
    driverId: r.driverId,
    category: r.category as ComplianceCategory,
    reference: r.reference,
    issuer: r.issuer,
    issueDate: r.issueDate,
    expiryDate: r.expiryDate,
    verification: r.verification,
    rejectionReason: r.rejectionReason ?? undefined,
    verifiedBy: r.verifiedBy ?? undefined,
    verifiedAt: r.verifiedAt?.toISOString(),
    officer: r.officer,
    details: r.details as RecordDetails,
    current: r.current,
    supersededById: r.supersededById ?? undefined,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    // Superseded records keep their dates but no longer drive status.
    status: r.current ? recordStatus(days, r.verification, policy.expiringWindowDays) : 'compliant',
    daysRemaining: days,
    documentCount: r.documentCount,
  };
}
