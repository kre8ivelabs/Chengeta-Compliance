import type { Beneficiary, FeeCategory, FeeScheduleEntry, Obligation } from '@/types/payments';
import type { Vehicle } from '@/types/fleet';
import { createRandom } from '../random';

/**
 * DEMONSTRATION payments data. The beneficiaries are real organisations, but
 * no settlement arrangement with any of them exists: each is set to be paid
 * through its own channel. The only beneficiary a provider pays directly is a
 * fictitious demonstration insurer. Amounts are invented for demonstration,
 * are labelled as such, and are not real fees or arrears.
 */
export const CHENGETA_BENEFICIARY_ID = 'ben-chengeta';

export function seedBeneficiaries(): Beneficiary[] {
  return [
    {
      id: CHENGETA_BENEFICIARY_ID,
      name: 'CHENGETA TECHNOLOGIES',
      type: 'chengeta',
      settlement: 'chengeta_collection',
      providerId: null,
      arrangementReference: null,
      instructions: 'CHENGETA subscription and service invoices.',
      currencies: ['USD'],
      active: true,
      demonstration: false,
    },
    {
      id: 'ben-zinara',
      name: 'ZINARA (Zimbabwe National Road Administration)',
      type: 'authority',
      settlement: 'beneficiary_channel',
      providerId: null,
      arrangementReference: null,
      instructions: 'Pay through ZINARA’s own payment channels, quoting the vehicle registration and the reference shown. Record the receipt number here once paid.',
      currencies: ['USD', 'ZWG'],
      active: true,
      demonstration: false,
    },
    {
      id: 'ben-vid',
      name: 'Vehicle Inspection Department (VID)',
      type: 'authority',
      settlement: 'beneficiary_channel',
      providerId: null,
      arrangementReference: null,
      instructions: 'Pay inspection fees through the channels VID accepts. Record the receipt number here once paid.',
      currencies: ['USD', 'ZWG'],
      active: true,
      demonstration: false,
    },
    {
      id: 'ben-mot',
      name: 'Ministry of Transport — permits',
      type: 'authority',
      settlement: 'manual_transfer',
      providerId: null,
      arrangementReference: null,
      instructions: 'Pay by bank transfer to the account on the permit invoice, quoting the payment reference. Finance confirms receipt.',
      currencies: ['USD', 'ZWG'],
      active: true,
      demonstration: false,
    },
    {
      id: 'ben-demo-insurer',
      name: 'Demo Insurance Co. (demonstration)',
      type: 'insurer',
      settlement: 'provider_split',
      providerId: 'demo-simulator',
      arrangementReference: 'DEMO-SETTLEMENT-001 (demonstration only)',
      instructions: 'Fictitious insurer used to demonstrate direct settlement through a payment provider. No real arrangement exists.',
      currencies: ['USD', 'ZWG'],
      active: true,
      demonstration: true,
    },
    {
      id: 'ben-demo-tolls',
      name: 'Toll operator (demonstration)',
      type: 'toll_operator',
      settlement: 'beneficiary_channel',
      providerId: null,
      arrangementReference: null,
      instructions: 'Top up toll accounts through the operator’s own channels.',
      currencies: ['USD', 'ZWG'],
      active: true,
      demonstration: true,
    },
  ];
}

const DEMO_SOURCE = 'Demonstration statement — not a real fee or arrear';

/** Demonstration fee schedule: what an organisation might have recorded from fee notices it holds. */
export function seedFeeSchedule(orgId: string, at: string): FeeScheduleEntry[] {
  const e = (id: string, category: FeeCategory, beneficiaryId: string, description: string, amountMinor: number, vehicleType: string | null = null): FeeScheduleEntry => ({
    id: `fee-${orgId.slice(-4)}-${id}`,
    organisationId: orgId,
    category,
    vehicleType,
    beneficiaryId,
    description,
    amountMinor,
    currency: 'USD',
    sourceNote: 'Demonstration fee schedule (not official)',
    enteredBy: 'Demonstration data',
    enteredAt: at,
  });
  return [
    e('lic-heavy', 'vehicle_licence', 'ben-zinara', 'Annual vehicle licence', 18_000, 'Heavy commercial vehicle'),
    e('lic', 'vehicle_licence', 'ben-zinara', 'Annual vehicle licence', 9_000),
    e('vid', 'inspection_fee', 'ben-vid', 'Roadworthiness inspection', 4_500),
    e('permit', 'permit_fee', 'ben-mot', 'Operator permit renewal', 12_000),
  ];
}

/** Obligations for demonstration organisations, attached to their (deterministic) vehicles. */
export function seedObligations(orgId: string, vehicles: Vehicle[], at: string): Obligation[] {
  const r = createRandom(orgId.length * 7919 + 17);
  const today = new Date(at);
  const day = (offset: number) => new Date(today.getTime() + offset * 86_400_000).toISOString().slice(0, 10);
  const out: Obligation[] = [];
  let seq = 0;
  const add = (v: Vehicle | null, o: Pick<Obligation, 'category' | 'beneficiaryId' | 'description' | 'amountMinor' | 'currency' | 'source' | 'verification'> & Partial<Obligation>) => {
    seq++;
    out.push({
      id: `obl-${orgId.slice(-4)}-${String(seq).padStart(3, '0')}`,
      organisationId: orgId,
      vehicleId: v?.id ?? null,
      vehicleLabel: v ? `${v.fleetNumber} · ${v.registration}` : null,
      reference: `DEMO-${String(1000 + seq)}`,
      penaltiesMinor: 0,
      dueDate: day(r.int(-40, 45)),
      sourceDetail: o.source === 'manual_entry' ? 'Entered from a demonstration notice' : DEMO_SOURCE,
      verifiedBy: o.verification === 'verified' ? 'Demonstration data' : null,
      verifiedAt: o.verification === 'verified' ? at : null,
      paidMinor: 0,
      status: 'outstanding',
      createdAt: at,
      createdBy: 'Demonstration data',
      updatedAt: at,
      ...o,
    });
  };
  const pool = vehicles.slice(0, 18);
  pool.forEach((v, i) => {
    if (i % 2 === 0) add(v, { category: 'vehicle_licence', beneficiaryId: 'ben-zinara', description: 'Vehicle licence renewal', amountMinor: v.type === 'Heavy commercial vehicle' ? 18_000 : 9_000, currency: 'USD', source: 'imported_statement', verification: 'verified', penaltiesMinor: i % 6 === 0 ? 1_800 : 0 });
    if (i % 3 === 0) add(v, { category: 'road_user_charge', beneficiaryId: 'ben-zinara', description: 'Road user charge balance', amountMinor: r.int(40, 160) * 10_000, currency: 'ZWG', source: 'imported_statement', verification: i % 2 === 0 ? 'verified' : 'unverified' });
    if (i % 4 === 1) add(v, { category: 'insurance_premium', beneficiaryId: 'ben-demo-insurer', description: 'Third-party insurance premium', amountMinor: r.int(18, 45) * 1_000, currency: 'USD', source: 'imported_statement', verification: 'verified' });
    if (i % 5 === 2) add(v, { category: 'inspection_fee', beneficiaryId: 'ben-vid', description: 'Roadworthiness inspection fee', amountMinor: 4_500, currency: 'USD', source: 'manual_entry', verification: 'unverified' });
    if (i % 7 === 3) add(v, { category: 'toll', beneficiaryId: 'ben-demo-tolls', description: 'Toll account shortfall', amountMinor: r.int(2, 9) * 500, currency: 'USD', source: 'manual_entry', verification: 'verified' });
  });
  add(null, { category: 'permit_fee', beneficiaryId: 'ben-mot', description: 'Goods operator permit renewal', amountMinor: 12_000, currency: 'USD', source: 'imported_statement', verification: 'verified' });
  add(pool[4] ?? null, { category: 'zinara_other', beneficiaryId: 'ben-zinara', description: 'Licence penalty under review', amountMinor: 2_500, currency: 'USD', source: 'imported_statement', verification: 'disputed' });
  return out;
}
