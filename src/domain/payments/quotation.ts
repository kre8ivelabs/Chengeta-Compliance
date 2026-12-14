import type { Currency } from '../../types/compliance';
import type {
  AmountSource,
  AmountVerification,
  Beneficiary,
  FeeCategory,
  FeeScheduleEntry,
  Obligation,
  Quotation,
  QuotationBasis,
  QuotationLine,
} from '../../types/payments';

export const FEE_CATEGORY_LABEL: Record<FeeCategory, string> = {
  vehicle_licence: 'Vehicle licence',
  zinara_other: 'Other ZINARA fees',
  road_user_charge: 'Road user charge',
  insurance_premium: 'Insurance premium',
  inspection_fee: 'VID and inspection fees',
  toll: 'Toll obligations',
  permit_fee: 'Permit fees',
  other: 'Other obligations',
};

export const AMOUNT_SOURCE_LABEL: Record<AmountSource, string> = {
  provider_api: 'Provider integration',
  imported_statement: 'Imported statement',
  manual_entry: 'Entered from a document',
  chengeta_estimate: 'CHENGETA estimate',
};

export const VERIFICATION_LABEL: Record<AmountVerification, string> = {
  verified: 'Verified',
  unverified: 'Not verified',
  disputed: 'Disputed',
};

/** An amount is official only when it is verified and did not come from CHENGETA's own estimate. */
export function basisOf(source: AmountSource, verification: AmountVerification): QuotationBasis {
  return verification === 'verified' && source !== 'chengeta_estimate' ? 'official' : 'estimate';
}

/** What is still owed on an obligation, including confirmed penalties. */
export function obligationOutstanding(o: Pick<Obligation, 'amountMinor' | 'penaltiesMinor' | 'paidMinor'>): number {
  return Math.max(0, o.amountMinor + o.penaltiesMinor - o.paidMinor);
}

export interface QuotationSelection {
  vehicleIds: string[] | 'all';
  categories: FeeCategory[] | 'all';
  /** Add estimates from the fee schedule where nothing is on record for a vehicle and category. */
  includeEstimates: boolean;
}

export interface VehicleRef {
  id: string;
  label: string;
  type: string;
}

let lineSeq = 0;
const lineId = () => `ql-${Date.now().toString(36)}-${(lineSeq++).toString(36)}`;

/**
 * Builds quotation lines from the arrears register and, optionally, the
 * organisation's own fee schedule. Nothing is invented: a vehicle and
 * category with neither a recorded obligation nor a fee-schedule entry
 * produces no line.
 */
export function buildQuotationLines(
  selection: QuotationSelection,
  obligations: Obligation[],
  feeSchedule: FeeScheduleEntry[],
  vehicles: VehicleRef[],
  beneficiaries: Beneficiary[],
): QuotationLine[] {
  const wantVehicle = (id: string | null) => selection.vehicleIds === 'all' || (id != null && selection.vehicleIds.includes(id));
  const wantCategory = (c: FeeCategory) => selection.categories === 'all' || selection.categories.includes(c);
  const beneficiaryName = (id: string) => beneficiaries.find((b) => b.id === id)?.name ?? 'Unknown beneficiary';

  const open = obligations.filter((o) => (o.status === 'outstanding' || o.status === 'part_paid') && obligationOutstanding(o) > 0);
  const lines: QuotationLine[] = open
    .filter((o) => wantCategory(o.category) && (selection.vehicleIds === 'all' ? true : wantVehicle(o.vehicleId)))
    .map((o) => {
      const due = obligationOutstanding(o);
      return {
        id: lineId(),
        obligationId: o.id,
        feeScheduleId: null,
        vehicleId: o.vehicleId,
        vehicleLabel: o.vehicleLabel,
        category: o.category,
        beneficiaryId: o.beneficiaryId,
        beneficiaryName: beneficiaryName(o.beneficiaryId),
        description: o.description,
        reference: o.reference,
        // Payments already made reduce the principal first, then penalties.
        amountMinor: Math.max(0, o.amountMinor - o.paidMinor),
        penaltiesMinor: due - Math.max(0, o.amountMinor - o.paidMinor),
        currency: o.currency,
        basis: basisOf(o.source, o.verification),
        source: o.source,
        verification: o.verification,
        // Only verified official amounts can be paid; others are shown for information.
        payMinor: basisOf(o.source, o.verification) === 'official' ? due : 0,
      };
    });

  if (selection.includeEstimates) {
    const targets = vehicles.filter((v) => wantVehicle(v.id));
    for (const v of targets) {
      const covered = new Set(open.filter((o) => o.vehicleId === v.id).map((o) => o.category));
      for (const f of feeSchedule) {
        if (!wantCategory(f.category) || covered.has(f.category)) continue;
        if (f.vehicleType && f.vehicleType !== v.type) continue;
        // One estimate per vehicle and category: a type-specific entry wins over a general one.
        const specific = feeSchedule.find((x) => x.category === f.category && x.vehicleType === v.type);
        if (specific && specific.id !== f.id) continue;
        covered.add(f.category);
        lines.push({
          id: lineId(),
          obligationId: null,
          feeScheduleId: f.id,
          vehicleId: v.id,
          vehicleLabel: v.label,
          category: f.category,
          beneficiaryId: f.beneficiaryId,
          beneficiaryName: beneficiaryName(f.beneficiaryId),
          description: `${f.description} (estimate)`,
          reference: `Fee schedule: ${f.sourceNote}`,
          amountMinor: f.amountMinor,
          penaltiesMinor: 0,
          currency: f.currency,
          basis: 'estimate',
          source: 'chengeta_estimate',
          verification: 'unverified',
          payMinor: 0,
        });
      }
    }
  }
  return lines.sort((a, b) => (a.vehicleLabel ?? '').localeCompare(b.vehicleLabel ?? '') || a.category.localeCompare(b.category));
}

export function quotationTotals(lines: QuotationLine[]): Quotation['totals'] {
  const out: Quotation['totals'] = {};
  for (const l of lines) {
    const t = (out[l.currency] ??= { officialMinor: 0, estimateMinor: 0, payMinor: 0 });
    const gross = l.amountMinor + l.penaltiesMinor;
    if (l.basis === 'official') {
      t.officialMinor += gross;
      t.payMinor += l.payMinor;
    } else t.estimateMinor += gross;
  }
  return out;
}

/** Validates a partial amount for one line. Returns an error message or null. */
export function partialError(line: Pick<QuotationLine, 'amountMinor' | 'penaltiesMinor' | 'basis'>, payMinor: number, allowPartial: boolean): string | null {
  const gross = line.amountMinor + line.penaltiesMinor;
  if (!Number.isInteger(payMinor) || payMinor <= 0) return 'Enter an amount greater than zero.';
  if (payMinor > gross) return 'The amount cannot be more than what is owed.';
  if (payMinor < gross && !allowPartial) return 'Partial payment is not enabled for this quotation.';
  if (line.basis !== 'official') return 'Estimates cannot be paid. Verify the amount with the beneficiary first.';
  return null;
}

export interface PaymentGroup {
  beneficiaryId: string;
  currency: Currency;
  lines: QuotationLine[];
  amountMinor: number;
}

/**
 * Splits a quotation into payment requests: one per beneficiary and currency,
 * because a payment can reach only one beneficiary unless a settlement
 * arrangement says otherwise. Estimates and unverified amounts are excluded.
 */
export function groupForPayment(q: Pick<Quotation, 'lines'>): { groups: PaymentGroup[]; excluded: { line: QuotationLine; reason: string }[] } {
  const groups = new Map<string, PaymentGroup>();
  const excluded: { line: QuotationLine; reason: string }[] = [];
  for (const l of q.lines) {
    if (l.basis !== 'official') {
      excluded.push({ line: l, reason: l.source === 'chengeta_estimate' ? 'CHENGETA estimate: obtain the official amount first.' : 'Amount not verified with the beneficiary.' });
      continue;
    }
    if (l.payMinor <= 0) continue;
    const key = `${l.beneficiaryId}|${l.currency}`;
    const g = groups.get(key) ?? { beneficiaryId: l.beneficiaryId, currency: l.currency, lines: [], amountMinor: 0 };
    g.lines.push(l);
    g.amountMinor += l.payMinor;
    groups.set(key, g);
  }
  return { groups: [...groups.values()], excluded };
}

export function isExpired(q: Pick<Quotation, 'expiresAt' | 'status'>, now: Date): boolean {
  return (q.status === 'issued' || q.status === 'draft') && new Date(q.expiresAt) < now;
}
