import type { Currency } from '../../types/compliance';
import type { FeeCategory, Obligation } from '../../types/payments';
import { obligationOutstanding } from './quotation';

export interface ArrearsBucket {
  key: string;
  label: string;
  currency: Currency;
  verifiedMinor: number;
  unverifiedMinor: number;
  penaltiesMinor: number;
  count: number;
  overdue: number;
}

export interface ArrearsSummary {
  /** Per currency; USD and ZWG never combined. */
  totals: Partial<Record<Currency, { verifiedMinor: number; unverifiedMinor: number; disputedMinor: number; overdueMinor: number; count: number }>>;
  byVehicle: ArrearsBucket[];
  byCategory: ArrearsBucket[];
  byBeneficiary: ArrearsBucket[];
}

/**
 * Aggregates open obligations. Verified balances and unverified estimates are
 * reported separately so a total never mixes the two.
 */
export function summariseArrears(
  obligations: Obligation[],
  labels: { vehicle: (id: string | null) => string; category: (c: FeeCategory) => string; beneficiary: (id: string) => string },
  today: string,
): ArrearsSummary {
  const open = obligations.filter((o) => o.status === 'outstanding' || o.status === 'part_paid');
  const totals: ArrearsSummary['totals'] = {};
  const buckets = { byVehicle: new Map<string, ArrearsBucket>(), byCategory: new Map<string, ArrearsBucket>(), byBeneficiary: new Map<string, ArrearsBucket>() };
  for (const o of open) {
    const due = obligationOutstanding(o);
    if (due <= 0) continue;
    const overdue = o.dueDate < today;
    const t = (totals[o.currency] ??= { verifiedMinor: 0, unverifiedMinor: 0, disputedMinor: 0, overdueMinor: 0, count: 0 });
    if (o.verification === 'verified') t.verifiedMinor += due;
    else if (o.verification === 'disputed') t.disputedMinor += due;
    else t.unverifiedMinor += due;
    if (overdue) t.overdueMinor += due;
    t.count++;
    const add = (map: Map<string, ArrearsBucket>, key: string, label: string) => {
      const k = `${key}|${o.currency}`;
      const b = map.get(k) ?? { key, label, currency: o.currency, verifiedMinor: 0, unverifiedMinor: 0, penaltiesMinor: 0, count: 0, overdue: 0 };
      if (o.verification === 'verified') b.verifiedMinor += due;
      else b.unverifiedMinor += due;
      b.penaltiesMinor += o.penaltiesMinor;
      b.count++;
      if (overdue) b.overdue++;
      map.set(k, b);
    };
    add(buckets.byVehicle, o.vehicleId ?? 'organisation', labels.vehicle(o.vehicleId));
    add(buckets.byCategory, o.category, labels.category(o.category));
    add(buckets.byBeneficiary, o.beneficiaryId, labels.beneficiary(o.beneficiaryId));
  }
  const sorted = (m: Map<string, ArrearsBucket>) => [...m.values()].sort((a, b) => b.verifiedMinor + b.unverifiedMinor - (a.verifiedMinor + a.unverifiedMinor));
  return { totals, byVehicle: sorted(buckets.byVehicle), byCategory: sorted(buckets.byCategory), byBeneficiary: sorted(buckets.byBeneficiary) };
}

/** Validates a new or edited obligation. Returns field errors. */
export function validateObligation(o: {
  amountMinor: number;
  penaltiesMinor: number;
  currency: string;
  dueDate: string;
  reference: string;
  description: string;
  source: string;
  sourceDetail: string;
}): Record<string, string> {
  const e: Record<string, string> = {};
  if (!Number.isInteger(o.amountMinor) || o.amountMinor <= 0) e.amount = 'Enter the amount owed.';
  if (!Number.isInteger(o.penaltiesMinor) || o.penaltiesMinor < 0) e.penalties = 'Penalties cannot be negative.';
  if (o.currency !== 'USD' && o.currency !== 'ZWG') e.currency = 'Choose USD or ZWG.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(o.dueDate)) e.dueDate = 'Enter the due date.';
  if (o.reference.trim().length < 2) e.reference = 'Enter the beneficiary’s reference.';
  if (o.description.trim().length < 3) e.description = 'Describe the obligation.';
  if (o.sourceDetail.trim().length < 3) e.sourceDetail = o.source === 'imported_statement' ? 'Name the statement.' : 'Say which document the amount came from.';
  return e;
}
