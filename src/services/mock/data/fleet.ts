import type { ComplianceCategory, OperationalStatus, VehicleType } from '@/types/compliance';
import { addDays, toIsoDate } from '@/utils/dates';
import { createRandom } from '../random';
import { BRANCHES, DEPARTMENTS, DRIVER_NAMES, COMPLIANCE_OFFICERS } from './people';

/**
 * DEMONSTRATION DATA — a fictitious internal fleet asset register.
 * Registration numbers are internal identifiers only; they are randomly
 * generated and do not correspond to real vehicles.
 */
export interface MockVehicle {
  id: string;
  organisationId: string;
  fleetNumber: string;
  registration: string;
  make: string;
  model: string;
  year: number;
  type: VehicleType;
  department: string;
  branch: string;
  driver: string | null;
  operationalStatus: OperationalStatus;
  createdAt: string;
}

export interface MockComplianceItem {
  id: string;
  vehicleId: string;
  category: ComplianceCategory;
  expiryDate: string;
  /** Whether the supporting record has been verified by a compliance officer. */
  verified: boolean;
  hasDocument: boolean;
  officer: string;
}

interface ModelSpec {
  make: string;
  model: string;
  type: VehicleType;
  prefix: string;
  department: (typeof DEPARTMENTS)[number];
}

const MODELS: ModelSpec[] = [
  { make: 'Scania', model: 'R460 6x4', type: 'Heavy commercial vehicle', prefix: 'HT', department: 'Haulage Operations' },
  { make: 'Volvo', model: 'FH 440', type: 'Heavy commercial vehicle', prefix: 'HT', department: 'Haulage Operations' },
  { make: 'Mercedes-Benz', model: 'Actros 2645', type: 'Heavy commercial vehicle', prefix: 'HT', department: 'Haulage Operations' },
  { make: 'UD Trucks', model: 'Quon GW 26.460', type: 'Truck', prefix: 'TR', department: 'Mining Logistics' },
  { make: 'Isuzu', model: 'FVZ 1400', type: 'Truck', prefix: 'TR', department: 'Mining Logistics' },
  { make: 'Henred Fruehauf', model: 'Tri-axle side tipper', type: 'Trailer', prefix: 'TL', department: 'Haulage Operations' },
  { make: 'Afrit', model: 'Interlink flat-deck', type: 'Trailer', prefix: 'TL', department: 'Haulage Operations' },
  { make: 'Yutong', model: 'ZK6122H9', type: 'Bus', prefix: 'BS', department: 'Passenger Services' },
  { make: 'Toyota', model: 'Coaster', type: 'Bus', prefix: 'BS', department: 'Passenger Services' },
  { make: 'Toyota', model: 'Hilux 2.4 GD-6', type: 'Light commercial vehicle', prefix: 'LC', department: 'Corporate Fleet' },
  { make: 'Isuzu', model: 'D-Max 250', type: 'Light commercial vehicle', prefix: 'LC', department: 'Mining Logistics' },
  { make: 'Toyota', model: 'Land Cruiser 79', type: 'Light commercial vehicle', prefix: 'LC', department: 'Construction Plant' },
  { make: 'Toyota', model: 'Corolla Cross', type: 'Passenger vehicle', prefix: 'PV', department: 'Corporate Fleet' },
  { make: 'Ford', model: 'Everest', type: 'Passenger vehicle', prefix: 'PV', department: 'Corporate Fleet' },
  { make: 'Caterpillar', model: '320 GC Excavator', type: 'Construction vehicle', prefix: 'CP', department: 'Construction Plant' },
  { make: 'Bell', model: 'B30E Articulated Dump Truck', type: 'Construction vehicle', prefix: 'CP', department: 'Construction Plant' },
];

const OP_STATUS_WEIGHTS: [OperationalStatus, number][] = [
  ['in_operation', 0.56],
  ['in_transit', 0.18],
  ['standby', 0.12],
  ['workshop', 0.09],
  ['off_road', 0.05],
];

const LETTERS = 'ABCDEFGHJKLMNPRSTUVWXYZ';

function categoriesFor(type: VehicleType): ComplianceCategory[] {
  const base: ComplianceCategory[] = ['vehicle_licence', 'insurance', 'roadworthiness'];
  if (type === 'Heavy commercial vehicle' || type === 'Truck' || type === 'Trailer') {
    return [...base, 'road_user_charge', 'permit'];
  }
  if (type === 'Bus') return [...base, 'permit'];
  return base;
}

/** Expiry offset (days from today) — skewed so most items are valid. */
function expiryOffset(r: ReturnType<typeof createRandom>): number {
  const roll = r.next();
  if (roll < 0.035) return -r.int(1, 45); // overdue
  if (roll < 0.11) return r.int(0, 30); // expiring within 30 days
  if (roll < 0.26) return r.int(31, 90); // upcoming
  return r.int(91, 360);
}

export interface MockFleet {
  vehicles: MockVehicle[];
  items: MockComplianceItem[];
}

const fleetCache = new Map<string, MockFleet>();

export function getMockFleet(organisationId: string, today: Date = new Date()): MockFleet {
  const cacheKey = `${organisationId}:${toIsoDate(today)}`;
  const cached = fleetCache.get(cacheKey);
  if (cached) return cached;

  const seed = organisationId === 'org-demo-mining' ? 7741 : 2026;
  const size = organisationId === 'org-demo-mining' ? 38 : 64;
  const r = createRandom(seed);

  const vehicles: MockVehicle[] = [];
  const items: MockComplianceItem[] = [];
  const counters: Record<string, number> = {};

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
    const reg = `A${LETTERS[r.int(0, LETTERS.length - 1)]}${LETTERS[r.int(0, LETTERS.length - 1)]} ${r.int(1000, 9999)}`;
    const vehicle: MockVehicle = {
      id: `veh-${organisationId.slice(-4)}-${String(i + 1).padStart(3, '0')}`,
      organisationId,
      fleetNumber: `${spec.prefix}-${String(counters[spec.prefix]).padStart(3, '0')}`,
      registration: reg,
      make: spec.make,
      model: spec.model,
      year: r.int(2014, 2025),
      type: spec.type,
      department: spec.department,
      branch: r.pick(BRANCHES),
      driver: spec.type === 'Trailer' ? null : r.pick(DRIVER_NAMES),
      operationalStatus: op,
      createdAt: toIsoDate(addDays(today, -r.int(20, 900))),
    };
    vehicles.push(vehicle);

    for (const category of categoriesFor(spec.type)) {
      items.push({
        id: `${vehicle.id}-${category}`,
        vehicleId: vehicle.id,
        category,
        expiryDate: toIsoDate(addDays(today, expiryOffset(r))),
        verified: !r.chance(0.04),
        hasDocument: !r.chance(0.04),
        officer: r.pick(COMPLIANCE_OFFICERS),
      });
    }
  }

  const fleet = { vehicles, items };
  fleetCache.set(cacheKey, fleet);
  return fleet;
}
