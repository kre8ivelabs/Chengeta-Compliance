/**
 * Demonstration fleet compliance check. Runs the shared engine over the
 * demonstration dataset in the browser; nothing is consulted outside it.
 */
import { runFleetCheck, fleetCheckCsv, type CheckOptions, type CheckRecord } from '@/domain/fleetCheck';
import { vehicleRequirementLevels } from '@/domain/compliance/policy';
import { COMPLIANCE_CATEGORY_LABEL } from '@/constants/labels';
import { ApiError } from '@/services/api/errors';
import type { FleetCheck, FleetCheckRun } from '@/types/fleetCheck';
import { FLEET_CHECK_DISCLAIMER } from '@/types/fleetCheck';
import { mockDelay } from './delay';
import { currentActor, getDataset, newId, recordAudit, requirePermission } from './db';

const checks = new Map<string, FleetCheckRun[]>();
const labelOf = (c: keyof typeof COMPLIANCE_CATEGORY_LABEL) => COMPLIANCE_CATEGORY_LABEL[c];
const strip = ({ vehicles: _v, ...rest }: FleetCheckRun): FleetCheck => rest;

export const mockFleetCheckService = {
  async list(orgId: string): Promise<FleetCheck[]> {
    return mockDelay((checks.get(orgId) ?? []).map(strip), 150);
  },
  async get(orgId: string, id: string): Promise<FleetCheckRun> {
    const c = (checks.get(orgId) ?? []).find((x) => x.id === id);
    if (!c) throw new ApiError(404, { code: 'not_found', message: 'Compliance check was not found.' });
    return mockDelay(structuredClone(c), 120);
  },
  async run(orgId: string, options: Partial<CheckOptions> = {}): Promise<FleetCheckRun> {
    requirePermission('compliance.check');
    const ds = getDataset(orgId);
    const policy = ds.settings.policy;
    const records: CheckRecord[] = ds.records
      .filter((r) => r.current && r.vehicleId)
      .map((r) => ({
        id: r.id,
        vehicleId: r.vehicleId,
        category: r.category,
        reference: r.reference,
        expiryDate: r.expiryDate,
        verification: r.verification,
        verifiedAt: r.verifiedAt ?? null,
        verifiedBy: r.verifiedBy ?? null,
        updatedAt: r.updatedAt,
        source: (r.details as { source?: string }).source ?? 'manual',
        documents: ds.documents.filter((d) => d.recordId === r.id && !d.deletedAt).map((d) => ({ reviewStatus: d.reviewStatus, recordId: d.recordId, expiryDate: d.expiryDate })),
      }));
    const opts = { includeOffRoad: false, staleAfterDays: 365, ...options };
    const result = runFleetCheck({
      vehicles: ds.vehicles.map((v) => ({ id: v.id, fleetNumber: v.fleetNumber, registration: v.registration, type: v.type, department: v.department, operationalStatus: v.operationalStatus, levels: vehicleRequirementLevels(policy, v.type, v.requirementOverrides) })),
      records,
      policy,
      liveCategories: new Set(),
      labelOf,
      today: new Date(),
      options: opts,
    });
    const now = new Date().toISOString();
    const run: FleetCheckRun = { id: newId('chk'), status: 'completed', trigger: 'web', ranBy: currentActor().name, startedAt: now, completedAt: now, options: opts, summary: result.summary, disclaimer: FLEET_CHECK_DISCLAIMER, vehicles: result.vehicles };
    checks.set(orgId, [run, ...(checks.get(orgId) ?? [])].slice(0, 100));
    recordAudit(orgId, { entity: 'organisation', entityId: run.id, vehicleId: null, driverId: null, action: 'compliance_check_run', summary: `ran a fleet compliance check on ${result.summary.vehiclesAssessed} vehicles (fleet score ${result.summary.fleetScore}).` });
    return mockDelay(structuredClone(run), 600);
  },
  async exportCsv(orgId: string, id: string): Promise<string> {
    requirePermission('compliance.export');
    const c = await this.get(orgId, id);
    recordAudit(orgId, { entity: 'organisation', entityId: id, vehicleId: null, driverId: null, action: 'exported', summary: 'exported the findings of a fleet compliance check.' });
    return fleetCheckCsv(c, { checkId: c.id, ranAt: c.startedAt, ranBy: c.ranBy }, labelOf);
  },
};
