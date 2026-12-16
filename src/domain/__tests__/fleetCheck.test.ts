import { describe, expect, it } from 'vitest';
import { runFleetCheck, type CheckRecord } from '../fleetCheck';
import { createDefaultSettings } from '../settings';

const policy = createDefaultSettings({ legalName: 'X', tradingName: '', registrationNumber: '', taxNumber: '', industry: 'Other', address: '', city: '', country: '', phone: '', email: '' }).policy;
const vehicle = { id: 'v1', fleetNumber: 'F1', registration: 'R1', type: 'Truck', department: 'Ops', operationalStatus: 'in_operation', levels: { vehicle_licence: 'required' as const } };
const rec = (over: Partial<CheckRecord>): CheckRecord => ({ id: 'r1', vehicleId: 'v1', category: 'vehicle_licence', reference: 'L1', expiryDate: '2027-12-31', verification: 'verified', verifiedAt: '2026-12-01T00:00:00Z', verifiedBy: 'A', updatedAt: '2026-12-01T00:00:00Z', source: 'manual', documents: [{ reviewStatus: 'verified', recordId: 'r1', expiryDate: null }], ...over });
const run = (records: CheckRecord[], live = new Set<'vehicle_licence'>()) => runFleetCheck({ vehicles: [vehicle], records, policy, liveCategories: live, labelOf: (c) => c, today: new Date('2026-12-15T00:00:00Z') });

describe('runFleetCheck', () => {
  it('labels Live only for integration data in a Live category', () => {
    expect(run([rec({ source: 'integration' })]).vehicles[0]!.categories[0]!.source).toBe('manually_recorded');
    expect(run([rec({ source: 'integration' })], new Set(['vehicle_licence'])).vehicles[0]!.categories[0]!.source).toBe('live_verified');
    expect(run([rec({ source: 'manual' })], new Set(['vehicle_licence'])).vehicles[0]!.categories[0]!.source).toBe('manually_recorded');
  });
  it('reports missing, unverified, imported and stale evidence', () => {
    expect(run([]).vehicles[0]!.categories[0]).toMatchObject({ source: 'not_connected', issues: ['missing'], lastCheckedAt: null });
    expect(run([rec({ verification: 'pending', verifiedAt: null })]).vehicles[0]!.categories[0]).toMatchObject({ source: 'pending_verification', issues: ['unverified'] });
    expect(run([rec({ source: 'import' })]).vehicles[0]!.categories[0]!.source).toBe('imported');
    expect(run([rec({ verifiedAt: '2024-01-01T00:00:00Z' })]).vehicles[0]!.categories[0]).toMatchObject({ source: 'stale', issues: ['stale'] });
  });
  it('excludes off-road vehicles unless asked', () => {
    const r = runFleetCheck({ vehicles: [{ ...vehicle, operationalStatus: 'off_road' }], records: [], policy, liveCategories: new Set(), labelOf: (c) => c, today: new Date() });
    expect(r.summary).toMatchObject({ vehiclesAssessed: 0, vehiclesExcluded: 1 });
  });
});
