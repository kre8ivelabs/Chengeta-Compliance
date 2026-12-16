import type { Currency } from '../types/compliance';

export interface Money {
  amount: number;
  currency: Currency;
}

/**
 * Totals per currency. Amounts in different currencies are never added
 * together; converting requires a recorded exchange rate with its source.
 */
export function totalsByCurrency(items: Money[]): Record<Currency, number> {
  const out: Record<Currency, number> = { USD: 0, ZWG: 0 };
  for (const m of items) out[m.currency] = Math.round((out[m.currency] + m.amount) * 100) / 100;
  return out;
}

export function formatMoney(m: Money): string {
  const n = new Intl.NumberFormat('en-ZW', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(m.amount);
  return m.currency === 'USD' ? `US$${n}` : `ZWG ${n}`;
}
