/**
 * Compliance expenditure analysis. CHENGETA records what the organisation
 * paid to authorities, insurers and toll operators; it holds no funds.
 * Every total is kept per currency. Amounts in different currencies are never
 * added together unless a recorded exchange rate with its source is supplied.
 */
import type { Currency } from '../types/compliance';
import { CURRENCIES } from '../types/compliance';
import type { Money } from './money';

export type SpendSource = 'compliance_record' | 'toll_transaction' | 'insurance_excess';
export type SpendPaymentStatus = 'paid' | 'outstanding' | 'part_paid' | 'not_recorded';

export interface SpendEntry {
  id: string;
  date: string;
  source: SpendSource;
  /** Grouping key, e.g. a compliance category or "toll". */
  category: string;
  categoryLabel: string;
  vehicleId: string | null;
  driverId: string | null;
  subjectLabel: string;
  department: string | null;
  reference: string;
  description: string;
  amount: Money;
  paymentStatus: SpendPaymentStatus;
  /** A receipt or supporting document is linked. */
  hasReceipt: boolean;
  /** Toll transactions only. */
  reconciliation?: 'matched' | 'unmatched' | 'disputed' | 'excluded';
}

export interface AmountByKey {
  key: string;
  label: string;
  amount: number;
  entries: number;
}

export interface CurrencySummary {
  currency: Currency;
  total: number;
  outstanding: number;
  entries: number;
  withoutReceipt: number;
  byCategory: AmountByKey[];
  byDepartment: AmountByKey[];
  byMonth: AmountByKey[];
}

/** A conversion the user recorded, with where the rate came from. */
export interface ExchangeRate {
  from: Currency;
  to: Currency;
  rate: number;
  source: string;
  asOf: string;
}

const round = (n: number) => Math.round(n * 100) / 100;

function sumBy(entries: SpendEntry[], key: (e: SpendEntry) => [string, string]): AmountByKey[] {
  const m = new Map<string, AmountByKey>();
  for (const e of entries) {
    const [k, label] = key(e);
    const cur = m.get(k) ?? { key: k, label, amount: 0, entries: 0 };
    cur.amount = round(cur.amount + e.amount.amount);
    cur.entries++;
    m.set(k, cur);
  }
  return [...m.values()];
}

/** Excluded and disputed toll transactions are not counted as expenditure until resolved. */
export function countsAsSpend(e: SpendEntry): boolean {
  return e.reconciliation !== 'excluded' && e.reconciliation !== 'disputed';
}

export function summariseSpend(entries: SpendEntry[]): CurrencySummary[] {
  const counted = entries.filter(countsAsSpend);
  return CURRENCIES.map((currency) => {
    const list = counted.filter((e) => e.amount.currency === currency);
    return {
      currency,
      total: round(list.reduce((s, e) => s + e.amount.amount, 0)),
      outstanding: round(list.filter((e) => e.paymentStatus === 'outstanding' || e.paymentStatus === 'part_paid').reduce((s, e) => s + e.amount.amount, 0)),
      entries: list.length,
      withoutReceipt: list.filter((e) => !e.hasReceipt).length,
      byCategory: sumBy(list, (e) => [e.category, e.categoryLabel]).sort((a, b) => b.amount - a.amount),
      byDepartment: sumBy(list, (e) => [e.department ?? '—', e.department ?? 'Not assigned']).sort((a, b) => b.amount - a.amount),
      byMonth: sumBy(list, (e) => [e.date.slice(0, 7), e.date.slice(0, 7)]).sort((a, b) => a.key.localeCompare(b.key)),
    };
  }).filter((s) => s.entries > 0);
}

/**
 * Converts a total using a rate the user recorded. Returns null when no rate
 * is given: the caller must then show the currencies separately.
 */
export function convert(amount: number, from: Currency, to: Currency, rate: ExchangeRate | null): number | null {
  if (from === to) return amount;
  if (!rate || rate.rate <= 0) return null;
  if (rate.from === from && rate.to === to) return round(amount * rate.rate);
  if (rate.from === to && rate.to === from) return round(amount / rate.rate);
  return null;
}
