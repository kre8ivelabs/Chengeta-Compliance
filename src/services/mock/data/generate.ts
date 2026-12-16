import type { ComplianceCategory, OperationalStatus, VehicleType } from '@/types/compliance';
import { DEFAULT_WORKFLOW_TEMPLATES, type WorkflowInstance, type WorkflowTemplate } from '@/domain/workflows';
import type { RecordedExchangeRate } from '@/types/intelligence';
import type { Integration } from '@/types/integrations';
import { DEFAULT_POLICY, driverRequirementLevels, vehicleRequirementLevels } from '@/domain/compliance/policy';
import type { Driver, FuelType, LicenceClass, Vehicle } from '@/types/fleet';
import type { AuditEvent, ComplianceRecord, DocumentCategory, DocumentMeta, RecordDetails } from '@/types/records';
import { addDays, toIsoDate } from '@/utils/dates';
import { createRandom } from '../random';
import { createDefaultSettings } from '@/domain/settings';
import type { OrganisationSettings } from '@/types/settings';
import { MOCK_ORGANISATIONS } from './organisations';
import { BRANCHES, BROKERS, COMPLIANCE_OFFICERS, DRIVER_NAMES, INSURERS } from './people';
import { generateOperations, type OperationsDataset } from './operations';
import type { Alert } from '@/domain/alerts';
import type { NotificationLogEntry } from '@/types/operations';

/**
 * DEMONSTRATION DATA GENERATOR — fictitious fleets, drivers and records.
 * Registration, chassis, licence and policy numbers are random and do not
 * correspond to real vehicles, people or policies. Insurer and broker names
 * are invented.
 */

export interface MockDataset extends OperationsDataset {
  vehicles: Vehicle[];
  drivers: Driver[];
  records: ComplianceRecord[];
  documents: DocumentMeta[];
  audit: AuditEvent[];
  settings: OrganisationSettings;
  alerts: Alert[];
  notificationLog: NotificationLogEntry[];
  alertsReconciledAt: string | null;
  /** Created on first use from the integration templates (integrations.mock.ts). */
  integrations: Integration[] | null;
  workflowTemplates: WorkflowTemplate[];
  workflows: WorkflowInstance[];
  exchangeRates: RecordedExchangeRate[];
}

type Rng = ReturnType<typeof createRandom>;

interface ModelSpec {
  make: string;
  model: string;
  type: VehicleType;
  prefix: string;
  department: string;
  fuel: FuelType;
}

const MODELS: ModelSpec[] = [
  { make: 'Scania', model: 'R460 6x4', type: 'Heavy commercial vehicle', prefix: 'HT', department: 'Haulage Operations', fuel: 'Diesel' },
  { make: 'Volvo', model: 'FH 440', type: 'Heavy commercial vehicle', prefix: 'HT', department: 'Haulage Operations', fuel: 'Diesel' },
  { make: 'Mercedes-Benz', model: 'Actros 2645', type: 'Heavy commercial vehicle', prefix: 'HT', department: 'Haulage Operations', fuel: 'Diesel' },
  { make: 'UD Trucks', model: 'Quon GW 26.460', type: 'Truck', prefix: 'TR', department: 'Mining Logistics', fuel: 'Diesel' },
  { make: 'Isuzu', model: 'FVZ 1400', type: 'Truck', prefix: 'TR', department: 'Mining Logistics', fuel: 'Diesel' },
  { make: 'Henred Fruehauf', model: 'Tri-axle side tipper', type: 'Trailer', prefix: 'TL', department: 'Haulage Operations', fuel: 'Not applicable' },
  { make: 'Afrit', model: 'Interlink flat-deck', type: 'Trailer', prefix: 'TL', department: 'Haulage Operations', fuel: 'Not applicable' },
  { make: 'Yutong', model: 'ZK6122H9', type: 'Bus', prefix: 'BS', department: 'Passenger Services', fuel: 'Diesel' },
  { make: 'Toyota', model: 'Coaster', type: 'Bus', prefix: 'BS', department: 'Passenger Services', fuel: 'Diesel' },
  { make: 'Toyota', model: 'Hilux 2.4 GD-6', type: 'Light commercial vehicle', prefix: 'LC', department: 'Corporate Fleet', fuel: 'Diesel' },
  { make: 'Isuzu', model: 'D-Max 250', type: 'Light commercial vehicle', prefix: 'LC', department: 'Mining Logistics', fuel: 'Diesel' },
  { make: 'Toyota', model: 'Land Cruiser 79', type: 'Light commercial vehicle', prefix: 'LC', department: 'Construction Plant', fuel: 'Diesel' },
  { make: 'Toyota', model: 'Corolla Cross', type: 'Passenger vehicle', prefix: 'PV', department: 'Corporate Fleet', fuel: 'Hybrid' },
  { make: 'Ford', model: 'Everest', type: 'Passenger vehicle', prefix: 'PV', department: 'Corporate Fleet', fuel: 'Diesel' },
  { make: 'Caterpillar', model: '320 GC Excavator', type: 'Construction vehicle', prefix: 'CP', department: 'Construction Plant', fuel: 'Diesel' },
  { make: 'Bell', model: 'B30E Articulated Dump Truck', type: 'Construction vehicle', prefix: 'CP', department: 'Construction Plant', fuel: 'Diesel' },
];

const OP_STATUS_WEIGHTS: [OperationalStatus, number][] = [
  ['in_operation', 0.56],
  ['in_transit', 0.18],
  ['standby', 0.12],
  ['workshop', 0.09],
  ['off_road', 0.05],
];

const LETTERS = 'ABCDEFGHJKLMNPRSTUVWXYZ';
const VIN_CHARS = 'ABCDEFGHJKLMNPRSTUVWXYZ0123456789';

export const VEHICLE_ISSUER: Partial<Record<ComplianceCategory, string>> = {
  vehicle_licence: 'ZINARA',
  road_user_charge: 'ZINARA',
  roadworthiness: 'Vehicle Inspection Department (VID)',
  toll_card: 'ZINARA toll card (Demo)',
};

/** Categories to generate for a vehicle: required ones always, optional ones sometimes. */
function categoriesFor(type: VehicleType, r: Rng): ComplianceCategory[] {
  const levels = vehicleRequirementLevels(DEFAULT_POLICY, type);
  return (Object.entries(levels) as [ComplianceCategory, string][])
    .filter(([, l]) => l === 'required' || (l === 'optional' && r.chance(0.6)))
    .map(([c]) => c);
}

function classesFor(type: VehicleType): LicenceClass[] {
  if (type === 'Bus') return ['1', '4'];
  if (type === 'Heavy commercial vehicle' || type === 'Truck') return ['2', '4'];
  if (type === 'Construction vehicle') return ['5', '4'];
  return ['4'];
}

/** Expiry offset (days from today) — skewed so most items are valid. */
function expiryOffset(r: Rng): number {
  const roll = r.next();
  if (roll < 0.035) return -r.int(1, 45);
  if (roll < 0.11) return r.int(0, 30);
  if (roll < 0.26) return r.int(31, 90);
  return r.int(91, 360);
}

function validityDays(category: ComplianceCategory): number {
  if (category === 'road_user_charge') return 120;
  if (category === 'roadworthiness') return 182;
  if (category === 'driver_licence') return 365 * 5;
  if (category === 'defensive_driving' || category === 'medical_certificate') return 365 * 2;
  return 365;
}

function vin(r: Rng): string {
  return Array.from({ length: 17 }, () => VIN_CHARS[r.int(0, VIN_CHARS.length - 1)]).join('');
}

function detailsFor(category: ComplianceCategory, type: VehicleType, r: Rng, year: number): RecordDetails {
  switch (category) {
    case 'insurance': {
      const heavy = type === 'Heavy commercial vehicle' || type === 'Truck' || type === 'Bus' || type === 'Construction vehicle';
      return {
        insurer: r.pick(INSURERS),
        broker: r.pick(BROKERS),
        policyNumber: `POL-${year}-${r.int(100000, 999999)}`,
        coverType: type === 'Trailer' ? 'Third party, fire & theft' : r.chance(0.8) ? 'Comprehensive' : 'Third party only',
        premium: heavy ? r.int(1800, 4200) : r.int(450, 1200),
        currency: 'USD',
        paymentStatus: r.chance(0.85) ? 'paid' : r.chance(0.5) ? 'part_paid' : 'outstanding',
      };
    }
    case 'roadworthiness':
      return { inspectionOutcome: r.chance(0.9) ? 'pass' : 'conditional', testingStation: `${r.pick(BRANCHES)} testing station` };
    case 'permit':
      if (type === 'Bus') return { permitType: 'Passenger transport permit', permitCategoryId: 'passenger' };
      return r.chance(0.5)
        ? { permitType: 'Cross-border road transport permit', permitCategoryId: 'cross_border' }
        : { permitType: 'Goods transport operator permit', permitCategoryId: 'goods' };
    case 'vehicle_licence':
    case 'road_user_charge': {
      // Licence fees are paid in either currency. Amounts are never converted.
      const zwg = r.chance(0.3);
      const [lo, hi] = category === 'vehicle_licence' ? [40, 180] : [60, 320];
      return { amount: zwg ? r.int(lo * 26, hi * 26) : r.int(lo, hi), currency: zwg ? 'ZWG' : 'USD', paymentReference: `PAY-${r.int(1000000, 9999999)}`, paymentStatus: r.chance(0.94) ? 'paid' : 'outstanding' };
    }
    case 'toll_card':
      return { amount: r.int(10, 40), currency: 'USD', paymentReference: `TC-${r.int(100000, 999999)}`, paymentStatus: 'paid' };
    default:
      return {};
  }
}

function permitIssuer(permitType: string | undefined): string {
  if (permitType?.startsWith('Cross-border')) return 'C-BRTA (South Africa)';
  return 'Ministry of Transport (Zimbabwe)';
}

function referenceFor(category: ComplianceCategory, r: Rng, year: number): string {
  const prefix: Record<ComplianceCategory, string> = {
    vehicle_licence: 'VL',
    road_user_charge: 'RUC',
    insurance: 'CN',
    roadworthiness: 'RW',
    permit: 'PRM',
    toll_card: 'TC',
    driver_licence: 'DL',
    defensive_driving: 'DDC',
    medical_certificate: 'MED',
    documentation: 'DOC',
  };
  return `${prefix[category]}-${year}-${r.int(10000, 99999)}`;
}

const DOC_CATEGORY: Partial<Record<ComplianceCategory, DocumentCategory>> = {
  vehicle_licence: 'licence_disc',
  road_user_charge: 'payment_receipt',
  insurance: 'insurance_cover_note',
  roadworthiness: 'inspection_certificate',
  permit: 'permit',
  toll_card: 'payment_receipt',
  driver_licence: 'driver_licence',
  defensive_driving: 'driver_certificate',
  medical_certificate: 'driver_certificate',
};

export function generateDataset(organisationId: string, today: Date): MockDataset {
  const isMining = organisationId === 'org-demo-mining';
  const r = createRandom(isMining ? 7741 : 2026);
  const size = isMining ? 38 : 64;
  const domain = isMining ? 'gdm.example' : 'zfh.example';
  const iso = (offset: number) => toIsoDate(addDays(today, offset));
  const stamp = (offset: number, hour = 9) => {
    const d = addDays(today, offset);
    d.setHours(hour, r.int(0, 59));
    return d.toISOString();
  };

  const vehicles: Vehicle[] = [];
  const drivers: Driver[] = [];
  const records: ComplianceRecord[] = [];
  const documents: DocumentMeta[] = [];
  const audit: AuditEvent[] = [];
  let seq = 0;
  const id = (p: string) => `${p}-${organisationId.slice(-4)}-${String(++seq).padStart(4, '0')}`;
  const officerRole = (o: string) => (o === COMPLIANCE_OFFICERS[1] ? 'Fleet Manager' : o === COMPLIANCE_OFFICERS[4] ? 'Operations Manager' : 'Compliance Manager');

  const pushAudit = (e: Omit<AuditEvent, 'id' | 'organisationId'>) => audit.push({ id: id('aud'), organisationId, ...e });

  const addRecordChain = (category: ComplianceCategory, owner: { vehicleId: string | null; driverId: string | null; label: string; type: VehicleType }) => {
    const officer = r.pick(COMPLIANCE_OFFICERS);
    const validity = validityDays(category);
    const currentExpiry = expiryOffset(r) + (category === 'driver_licence' ? r.int(0, 900) : 0);
    const historyCount = category === 'driver_licence' ? 1 : r.int(1, 2);
    let previousId: string | null = null;
    const chain: ComplianceRecord[] = [];
    for (let h = historyCount; h >= 0; h--) {
      const expiry = currentExpiry - h * validity;
      const issue = expiry - validity;
      const year = addDays(today, issue).getFullYear();
      const details = owner.vehicleId ? detailsFor(category, owner.type, r, year) : {};
      const current = h === 0;
      const rec: ComplianceRecord = {
        id: id('rec'),
        organisationId,
        vehicleId: owner.vehicleId,
        driverId: owner.driverId,
        category,
        reference: details.policyNumber ? details.policyNumber.replace('POL', 'CN') : referenceFor(category, r, year),
        issuer:
          category === 'insurance'
            ? (details.insurer ?? '')
            : category === 'permit'
              ? permitIssuer(details.permitType)
              : category === 'driver_licence'
                ? 'Central Vehicle Registry (CVR)'
                : category === 'defensive_driving'
                  ? 'Traffic Safety Council of Zimbabwe'
                  : category === 'medical_certificate'
                    ? 'Registered medical practitioner'
                    : (VEHICLE_ISSUER[category] ?? ''),
        issueDate: iso(issue),
        expiryDate: iso(expiry),
        ...verificationFor(current, r, officer, iso(Math.min(issue + 2, 0))),
        officer,
        details,
        current,
        createdAt: stamp(Math.min(issue, -1)),
        updatedAt: stamp(Math.min(issue, -1)),
      };
      chain.push(rec);
      if (previousId) {
        const prev = chain[chain.length - 2]!;
        prev.supersededById = rec.id;
        if (issue <= 0) {
          pushAudit({
            entity: 'record',
            entityId: rec.id,
            vehicleId: owner.vehicleId,
            driverId: owner.driverId,
            action: 'renewed',
            summary: `recorded a renewal of the ${labelOf(category)} for`,
            actor: officer,
            actorRole: officerRole(officer),
            at: stamp(Math.min(issue, 0), r.int(8, 16)),
          });
        }
      }
      previousId = rec.id;
      const hasDoc = current ? !r.chance(0.04) : true;
      const docCat = DOC_CATEGORY[category];
      if (hasDoc && docCat) {
        documents.push({
          id: id('doc'),
          organisationId,
          name: `${owner.label}_${category}_${rec.reference}.pdf`.replace(/\s+/g, '-'),
          category: docCat,
          mimeType: r.chance(0.8) ? 'application/pdf' : 'image/jpeg',
          sizeBytes: r.int(90_000, 2_400_000),
          uploadedAt: rec.createdAt,
          uploadedBy: officer,
          vehicleId: owner.vehicleId,
          driverId: owner.driverId,
          recordId: rec.id,
          expiryDate: rec.expiryDate,
          version: 1,
          reviewStatus: rec.verification,
          reviewedBy: rec.verifiedBy,
          reviewedAt: rec.verifiedAt,
          rejectionReason: rec.rejectionReason,
          scanStatus: 'clean',
        });
      }
    }
    records.push(...chain);
  };

  // ---- Drivers ----
  const driverCount = isMining ? 22 : 30;
  for (let i = 0; i < driverCount; i++) {
    const name = DRIVER_NAMES[i % DRIVER_NAMES.length]!;
    const [firstName, ...rest] = name.split(' ');
    const lastName = rest.join(' ');
    const d: Driver = {
      id: id('drv'),
      organisationId,
      firstName: firstName!,
      lastName,
      employeeNumber: `EMP-${String(1000 + i * 7 + (isMining ? 500 : 0))}`,
      phone: `+263 7${r.pick(['1', '3', '7', '8'])} ${r.int(100, 999)} ${r.int(1000, 9999)}`,
      email: `${firstName!.toLowerCase()}.${lastName.toLowerCase().replace(/\s+/g, '')}@${domain}`,
      licenceNumber: `${r.int(100000, 999999)}${LETTERS[r.int(0, 22)]}${LETTERS[r.int(0, 22)]}`,
      licenceClasses: ['4'],
      department: '',
      branch: r.pick(BRANCHES),
      status: r.chance(0.86) ? 'active' : r.chance(0.6) ? 'on_leave' : 'suspended',
      hireDate: iso(-r.int(120, 3200)),
      notes: '',
      createdAt: stamp(-r.int(200, 900)),
      updatedAt: stamp(-r.int(1, 120)),
    };
    drivers.push(d);
  }

  // ---- Vehicles ----
  const counters: Record<string, number> = {};
  let driverCursor = 0;
  for (let i = 0; i < size; i++) {
    const spec = r.pick(MODELS);
    counters[spec.prefix] = (counters[spec.prefix] ?? 0) + 1;
    const opRoll = r.next();
    let acc = 0;
    let op: OperationalStatus = 'in_operation';
    for (const [status, w] of OP_STATUS_WEIGHTS) {
      acc += w;
      if (opRoll < acc) {
        op = status;
        break;
      }
    }
    let driverId: string | null = null;
    if (spec.type !== 'Trailer' && r.chance(0.82)) {
      const d = drivers[driverCursor % drivers.length]!;
      driverCursor++;
      driverId = d.id;
      d.licenceClasses = [...new Set([...d.licenceClasses, ...classesFor(spec.type)])].sort() as LicenceClass[];
      if (!d.department) d.department = spec.department;
    }
    const createdOffset = -r.int(20, 900);
    const v: Vehicle = {
      id: id('veh'),
      organisationId,
      fleetNumber: `${spec.prefix}-${String(counters[spec.prefix]).padStart(3, '0')}`,
      registration: `A${LETTERS[r.int(0, 22)]}${LETTERS[r.int(0, 22)]} ${r.int(1000, 9999)}`,
      make: spec.make,
      model: spec.model,
      year: r.int(2014, 2025),
      chassisNumber: vin(r),
      type: spec.type,
      fuelType: spec.fuel,
      department: spec.department,
      branch: r.pick(BRANCHES),
      driverId,
      operationalStatus: op,
      notes: spec.type === 'Construction vehicle' ? 'Site plant — operates mainly off public roads.' : '',
      createdAt: stamp(createdOffset),
      updatedAt: stamp(Math.max(createdOffset, -r.int(1, 60))),
    };
    vehicles.push(v);
    const creator = r.pick(COMPLIANCE_OFFICERS);
    pushAudit({
      entity: 'vehicle',
      entityId: v.id,
      vehicleId: v.id,
      driverId: null,
      action: 'created',
      summary: 'added a vehicle to the register:',
      actor: creator,
      actorRole: officerRole(creator),
      at: v.createdAt,
    });
    if (driverId) {
      pushAudit({
        entity: 'vehicle',
        entityId: v.id,
        vehicleId: v.id,
        driverId,
        action: 'assigned',
        summary: 'assigned a driver to',
        actor: creator,
        actorRole: officerRole(creator),
        at: stamp(Math.min(createdOffset + 1, -1), 11),
      });
    }
    for (const category of categoriesFor(spec.type, r)) {
      addRecordChain(category, { vehicleId: v.id, driverId: null, label: v.fleetNumber, type: spec.type });
    }
  }

  // ---- Driver records ----
  for (const d of drivers) {
    if (!d.department) d.department = r.pick(['Haulage Operations', 'Corporate Fleet', 'Mining Logistics']);
    const owner = { vehicleId: null, driverId: d.id, label: d.employeeNumber, type: 'Passenger vehicle' as VehicleType };
    addRecordChain('driver_licence', owner);
    const levels = driverRequirementLevels(DEFAULT_POLICY, d.licenceClasses);
    if (levels.defensive_driving === 'required' && !r.chance(0.04)) addRecordChain('defensive_driving', owner);
    if (levels.medical_certificate === 'required' && !r.chance(0.04)) addRecordChain('medical_certificate', owner);
  }

  audit.sort((a, b) => b.at.localeCompare(a.at));
  const org = MOCK_ORGANISATIONS.find((o) => o.id === organisationId);
  const settings = createDefaultSettings(
    {
      legalName: org?.name ?? 'Demonstration organisation',
      tradingName: org?.shortName ?? '',
      registrationNumber: isMining ? '7741/2011 (Demo)' : '2026/2009 (Demo)',
      taxNumber: '',
      industry: isMining ? 'Mining' : 'Haulage',
      address: isMining ? '14 Mine Road (Demo)' : '22 Kenneth Kaunda Avenue (Demo)',
      city: org?.city ?? 'Harare',
      country: 'Zimbabwe',
      phone: '+263 24 000 0000',
      email: `compliance@${domain}`,
    },
    today,
  );
  settings.departments = [...new Set([...vehicles.map((v) => v.department), ...drivers.map((d) => d.department)])].sort();
  settings.branches = [...new Set([...vehicles.map((v) => v.branch), ...drivers.map((d) => d.branch)])].sort();
  const ops = generateOperations(organisationId, today, vehicles, records, domain);
  return { vehicles, drivers, records, documents, audit, settings, ...ops, alerts: [], notificationLog: [], alertsReconciledAt: null, integrations: null, workflowTemplates: DEFAULT_WORKFLOW_TEMPLATES.map((t) => ({ ...t, steps: t.steps.map((x) => ({ ...x })) })), workflows: [], exchangeRates: [] };
}

const REJECTION_REASONS = ['Document is illegible.', 'Reference on the document does not match the record.', 'Expiry date on the document differs from the record.'];

/** Most current records are verified; a few await review and a few were rejected. */
function verificationFor(current: boolean, r: Rng, officer: string, at: string): Pick<ComplianceRecord, 'verification' | 'verifiedBy' | 'verifiedAt' | 'rejectionReason'> {
  if (current && r.chance(0.04)) return { verification: 'pending' };
  if (current && r.chance(0.02)) return { verification: 'rejected', verifiedBy: officer, verifiedAt: `${at}T10:00:00.000Z`, rejectionReason: r.pick(REJECTION_REASONS) };
  return { verification: 'verified', verifiedBy: officer, verifiedAt: `${at}T10:00:00.000Z` };
}

function labelOf(category: ComplianceCategory): string {
  return {
    vehicle_licence: 'vehicle licence',
    road_user_charge: 'road user charge',
    insurance: 'insurance policy',
    roadworthiness: 'roadworthiness certificate',
    permit: 'operating permit',
    toll_card: 'toll card',
    driver_licence: 'driver licence',
    defensive_driving: 'defensive driving certificate',
    medical_certificate: 'medical certificate',
    documentation: 'documentation',
  }[category];
}

/**
 * An empty organisation, as created by registration: settings and members
 * only, no fleet data. Nothing is invented for a newly registered customer.
 */
export function createEmptyDataset(settings: OrganisationSettings, members: MockDataset['members']): MockDataset {
  return {
    vehicles: [],
    drivers: [],
    records: [],
    documents: [],
    audit: [],
    settings,
    members,
    insurers: [],
    brokers: [],
    claims: [],
    tollAccounts: [],
    transactions: [],
    inspections: [],
    alerts: [],
    notificationLog: [],
    alertsReconciledAt: null,
    integrations: null,
    workflowTemplates: DEFAULT_WORKFLOW_TEMPLATES.map((t) => ({ ...t, steps: t.steps.map((x) => ({ ...x })) })),
    workflows: [],
    exchangeRates: [],
  };
}
