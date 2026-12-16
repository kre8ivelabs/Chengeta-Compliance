/**
 * DEMONSTRATION DATA — Phase 4 operational records: insurer and broker
 * directories, claims, toll accounts and transactions, inspections and the
 * organisation's members. Everything here is fictitious and deterministic.
 * Toll transactions are labelled as demonstration data; no balance is ever
 * generated, because balances may only come from a connected provider.
 */
import type { Vehicle } from '@/types/fleet';
import type { ComplianceRecord } from '@/types/records';
import type {
  Broker,
  ClaimStatus,
  ClaimType,
  CorrectiveAction,
  Inspection,
  InsuranceClaim,
  Insurer,
  StatusHistoryEntry,
  TollAccount,
  TollTransaction,
  TransactionCategory,
} from '@/types/operations';
import type { OrganisationMember } from '@/types/users';
import type { OrganisationRole } from '@/types/auth';
import { addDays, toIsoDate } from '@/utils/dates';
import { createRandom } from '../random';
import { BRANCHES, BROKERS, COMPLIANCE_OFFICERS, INSURERS } from './people';


export interface OperationsDataset {
  members: OrganisationMember[];
  insurers: Insurer[];
  brokers: Broker[];
  claims: InsuranceClaim[];
  tollAccounts: TollAccount[];
  transactions: TollTransaction[];
  inspections: Inspection[];
}

const PLAZAS = ['Skyline toll plaza', 'Norton toll plaza', 'Ruwa toll plaza', 'Lutope toll plaza', 'Mvuma toll plaza', 'Beitbridge toll plaza', 'Gweru toll plaza', 'Shamva toll plaza'];
const DEFECTS = ['Brake pads worn below limit', 'Headlamp alignment out of tolerance', 'Tyre tread below 1 mm', 'Reflective tape missing on rear', 'Fire extinguisher expired', 'Windscreen crack in driver sight line', 'Oil leak at gearbox seal', 'Hand brake ineffective'];
const CLAIM_DESCRIPTIONS: Record<ClaimType, string> = {
  accident: 'Collision with a stationary vehicle while reversing at the depot.',
  theft: 'Battery and diesel stolen while parked overnight.',
  fire: 'Electrical fire in the cab; extinguished on site.',
  windscreen: 'Windscreen cracked by a stone on the highway.',
  third_party: 'Third-party vehicle damaged at an intersection.',
  goods_in_transit: 'Part of the load damaged when the tarpaulin failed.',
  other: 'Mirror damaged by a passing vehicle.',
};

export function generateOperations(organisationId: string, today: Date, vehicles: Vehicle[], records: ComplianceRecord[], domain: string): OperationsDataset {
  const r = createRandom(organisationId.length * 977 + 31);
  const iso = (offset: number) => toIsoDate(addDays(today, offset));
  const stamp = (offset: number, hour = 10) => {
    const d = addDays(today, offset);
    d.setHours(hour, r.int(0, 59), 0, 0);
    return d.toISOString();
  };
  let seq = 0;
  const id = (p: string) => `${p}-${organisationId.slice(-4)}-${String(++seq).padStart(4, '0')}`;
  const emailOf = (name: string) => `${name.toLowerCase().replace(/[^a-z]+/g, '.')}@${domain}`;

  // ---- Members ----
  const memberRoles: [string, OrganisationRole][] = [
    [COMPLIANCE_OFFICERS[0], 'compliance_manager'],
    [COMPLIANCE_OFFICERS[1], 'fleet_manager'],
    [COMPLIANCE_OFFICERS[2], 'compliance_manager'],
    [COMPLIANCE_OFFICERS[3], 'finance_officer'],
    [COMPLIANCE_OFFICERS[4], 'operations_manager'],
    ['Tatenda Sibanda', 'organisation_admin'],
    ['Chipo Marufu', 'auditor'],
  ];
  const members: OrganisationMember[] = memberRoles.map(([name, role], i) => ({
    id: id('usr'),
    organisationId,
    name,
    email: emailOf(name),
    role,
    status: 'active',
    invitedAt: stamp(-400 + i * 9),
    lastActiveAt: stamp(-r.int(0, 6), r.int(8, 17)),
  }));

  // ---- Insurers and brokers (derived from names used on policies) ----
  const insurers: Insurer[] = INSURERS.map((name, i) => ({
    id: id('ins'),
    organisationId,
    name,
    contactName: ['Account manager (Demo)', 'Corporate desk (Demo)', 'Fleet underwriter (Demo)'][i] ?? 'Contact (Demo)',
    phone: `+263 24 2${r.int(100000, 999999)}`,
    email: `fleet@${name.split(' ')[0]!.toLowerCase()}.example`,
    claimsPhone: `+263 8677 ${r.int(100000, 999999)}`,
    active: true,
  }));
  const brokers: Broker[] = BROKERS.filter((b) => !b.startsWith('Direct')).map((name) => ({
    id: id('brk'),
    organisationId,
    name,
    contactName: 'Broker contact (Demo)',
    phone: `+263 24 2${r.int(100000, 999999)}`,
    email: `service@${name.split(' ')[0]!.toLowerCase()}.example`,
    active: true,
  }));

  // ---- Claims ----
  const policies = records.filter((x) => x.category === 'insurance' && x.vehicleId);
  const claims: InsuranceClaim[] = [];
  const claimTypes = Object.keys(CLAIM_DESCRIPTIONS) as ClaimType[];
  const flow: ClaimStatus[] = ['reported', 'submitted', 'under_assessment', 'approved', 'settled', 'closed'];
  const claimCount = Math.min(14, Math.round(vehicles.length / 5));
  for (let i = 0; i < claimCount; i++) {
    const policy = r.pick(policies);
    const incident = -r.int(5, 300);
    const type = r.pick(claimTypes);
    const finalIndex = incident < -120 ? r.int(4, 5) : r.int(0, 4);
    const rejected = r.chance(0.12) && incident < -60;
    const statuses: ClaimStatus[] = rejected ? ['reported', 'submitted', 'under_assessment', 'rejected'] : flow.slice(0, finalIndex + 1);
    const officer = r.pick(COMPLIANCE_OFFICERS);
    const history: StatusHistoryEntry<ClaimStatus>[] = statuses.map((s, k) => ({
      at: stamp(Math.min(incident + 2 + k * 9, 0)),
      actor: officer,
      from: k === 0 ? null : statuses[k - 1]!,
      to: s,
      note: s === 'rejected' ? 'Insurer declined: incident outside policy cover (Demo).' : undefined,
    }));
    const amount = type === 'windscreen' ? r.int(180, 650) : r.int(400, 9000);
    const status = statuses.at(-1)!;
    claims.push({
      id: id('clm'),
      organisationId,
      vehicleId: policy.vehicleId!,
      driverId: vehicles.find((v) => v.id === policy.vehicleId)?.driverId ?? null,
      policyRecordId: policy.id,
      claimNumber: `CLM-${today.getFullYear()}-${String(1000 + i)}`,
      insurerReference: statuses.includes('submitted') ? `IR-${r.int(100000, 999999)}` : undefined,
      type,
      incidentDate: iso(incident),
      reportedDate: iso(Math.min(incident + 1, 0)),
      location: `${r.pick(BRANCHES)} (Demo)`,
      description: CLAIM_DESCRIPTIONS[type],
      amountClaimed: { amount, currency: 'USD' },
      excess: { amount: Math.round(amount * 0.1), currency: 'USD' },
      amountSettled: status === 'settled' || status === 'closed' ? { amount: Math.round(amount * 0.85), currency: 'USD' } : undefined,
      status,
      history,
      documentIds: [],
      createdAt: history[0]!.at,
      updatedAt: history.at(-1)!.at,
    });
  }

  // ---- Toll accounts and transactions ----
  const tollAccounts: TollAccount[] = [
    { id: id('tac'), organisationId, provider: 'ICEcash', accountReference: `ICE-${r.int(100000, 999999)}`, label: 'ICEcash fleet account (Demo)', connection: 'not_connected', createdAt: stamp(-500) },
    { id: id('tac'), organisationId, provider: 'ZINARA', accountReference: `ZTC-${r.int(100000, 999999)}`, label: 'ZINARA toll cards (Demo)', connection: 'not_connected', createdAt: stamp(-500) },
  ];
  const cards = records.filter((x) => x.category === 'toll_card' && x.current && x.vehicleId);
  const tollVehicles = vehicles.filter((v) => v.operationalStatus !== 'off_road' && v.type !== 'Construction vehicle');
  const transactions: TollTransaction[] = [];
  const txCount = Math.round(tollVehicles.length * 4.5);
  for (let i = 0; i < txCount; i++) {
    const v = r.pick(tollVehicles);
    const card = cards.find((c) => c.vehicleId === v.id);
    const account = card && r.chance(0.5) ? tollAccounts[1]! : tollAccounts[0]!;
    const day = -r.int(0, 120);
    const category: TransactionCategory = r.chance(0.86) ? 'toll' : r.chance(0.5) ? 'card_top_up' : 'card_fee';
    // A few transactions arrive with a mistyped registration and no card, so they cannot be matched.
    const mistyped = r.chance(0.06);
    const registration = mistyped ? `${v.registration.slice(0, 3)}${r.int(1000, 9999)}` : v.registration;
    const heavy = v.type === 'Heavy commercial vehicle' || v.type === 'Truck' || v.type === 'Trailer';
    const zwg = r.chance(0.15);
    const usd = category === 'toll' ? (heavy ? r.pick([5, 10]) : r.pick([2, 3])) : category === 'card_top_up' ? r.pick([50, 100, 200]) : 5;
    transactions.push({
      id: id('ttx'),
      organisationId,
      accountId: account.id,
      reference: `${account.provider === 'ICEcash' ? 'ICX' : 'ZTX'}${r.int(10000000, 99999999)}`,
      date: iso(day),
      location: category === 'toll' ? r.pick(PLAZAS) : `${account.provider} service centre`,
      registration,
      cardNumber: account.provider === 'ZINARA' && card && !mistyped ? card.reference : null,
      vehicleId: mistyped ? null : v.id,
      category,
      amount: zwg ? { amount: usd * 26, currency: 'ZWG' } : { amount: usd, currency: 'USD' },
      source: 'demonstration',
      reconciliation: mistyped ? 'unmatched' : day < -30 || r.chance(0.6) ? 'matched' : 'unmatched',
      createdAt: stamp(day, r.int(6, 20)),
    });
  }
  // Unmatched rows that do resolve to a vehicle are still awaiting a person's confirmation.
  transactions.sort((a, b) => b.date.localeCompare(a.date));

  // ---- Inspections ----
  const inspections: Inspection[] = [];
  const roadworthiness = records.filter((x) => x.category === 'roadworthiness' && x.current && x.vehicleId);
  for (const rec of roadworthiness) {
    const v = vehicles.find((x) => x.id === rec.vehicleId)!;
    const days = Math.round((Date.parse(rec.expiryDate) - today.getTime()) / 86_400_000);
    const station = rec.details.testingStation ?? `${v.branch} testing station`;
    // Past completed inspection that produced the current certificate.
    inspections.push({
      id: id('isp'),
      organisationId,
      vehicleId: v.id,
      scheduledDate: rec.issueDate,
      station,
      bookingReference: `VIDB-${r.int(100000, 999999)}`,
      status: 'completed',
      result: rec.details.inspectionOutcome === 'conditional' ? 'conditional' : 'pass',
      completedDate: rec.issueDate,
      certificateReference: rec.reference,
      certificateRecordId: rec.id,
      examiner: 'VID examiner (Demo)',
      defects: [],
      history: [
        { at: `${rec.issueDate}T08:00:00.000Z`, actor: rec.officer, from: null, to: 'scheduled' },
        { at: `${rec.issueDate}T14:00:00.000Z`, actor: rec.officer, from: 'scheduled', to: 'pass', note: 'Outcome recorded from the VID certificate.' },
      ],
      createdAt: `${rec.issueDate}T08:00:00.000Z`,
      updatedAt: `${rec.issueDate}T14:00:00.000Z`,
    });
    // Upcoming booking for certificates expiring soon.
    if (days <= 45 && days >= -10 && r.chance(0.7)) {
      const when = Math.max(1, days - r.int(3, 10));
      inspections.push({
        id: id('isp'),
        organisationId,
        vehicleId: v.id,
        scheduledDate: iso(when),
        station,
        bookingReference: `VIDB-${r.int(100000, 999999)}`,
        status: 'scheduled',
        defects: [],
        history: [{ at: stamp(-r.int(1, 10)), actor: rec.officer, from: null, to: 'scheduled' }],
        createdAt: stamp(-5),
        updatedAt: stamp(-5),
      });
    }
  }
  // A few recent failures with corrective actions, some already re-booked.
  const failCandidates = roadworthiness.slice(0, Math.max(3, Math.round(roadworthiness.length / 12)));
  failCandidates.forEach((rec, k) => {
    const v = vehicles.find((x) => x.id === rec.vehicleId)!;
    const day = -r.int(4, 25);
    const officer = r.pick(COMPLIANCE_OFFICERS);
    const defects: CorrectiveAction[] = Array.from({ length: r.int(1, 3) }, () => {
      const done = r.chance(0.4);
      return {
        id: id('cra'),
        description: r.pick(DEFECTS),
        assignee: COMPLIANCE_OFFICERS[4],
        dueDate: iso(day + r.int(5, 14)),
        status: done ? 'completed' : 'open',
        completedAt: done ? stamp(day + 3) : undefined,
        completedBy: done ? COMPLIANCE_OFFICERS[4] : undefined,
      };
    });
    const failed: Inspection = {
      id: id('isp'),
      organisationId,
      vehicleId: v.id,
      scheduledDate: iso(day),
      station: `${v.branch} testing station`,
      bookingReference: `VIDB-${r.int(100000, 999999)}`,
      status: 'completed',
      result: 'fail',
      completedDate: iso(day),
      examiner: 'VID examiner (Demo)',
      defects,
      notes: 'Pre-renewal inspection (Demo).',
      history: [
        { at: stamp(day - 7), actor: officer, from: null, to: 'scheduled' },
        { at: stamp(day, 15), actor: officer, from: 'scheduled', to: 'fail', note: `${defects.length} defect${defects.length === 1 ? '' : 's'} recorded.` },
      ],
      createdAt: stamp(day - 7),
      updatedAt: stamp(day, 15),
    };
    inspections.push(failed);
    if (k % 2 === 0) {
      inspections.push({
        id: id('isp'),
        organisationId,
        vehicleId: v.id,
        scheduledDate: iso(r.int(2, 12)),
        station: failed.station,
        bookingReference: `VIDB-${r.int(100000, 999999)}`,
        status: 'scheduled',
        reinspectionOfId: failed.id,
        defects: [],
        history: [{ at: stamp(-1), actor: officer, from: null, to: 'scheduled', note: 'Re-inspection booked.' }],
        createdAt: stamp(-1),
        updatedAt: stamp(-1),
      });
    }
  });

  return { members, insurers, brokers, claims, tollAccounts, transactions, inspections };
}

