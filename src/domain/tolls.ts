/**
 * Toll transaction matching and import validation. Pure and shared with the
 * backend. Matching links a transaction to a vehicle by toll card number first,
 * then by registration; anything else stays unmatched for a person to resolve.
 */
import type { Currency } from '../types/compliance';
import { CURRENCIES } from '../types/compliance';
import type { TollTransactionInput, TransactionCategory } from '../types/operations';

export const normaliseRegistration = (s: string) => s.replace(/[\s-]+/g, '').toUpperCase();

export interface MatchIndex {
  byRegistration: Map<string, string>;
  byCard: Map<string, string>;
}

export function buildMatchIndex(vehicles: { id: string; registration: string }[], cards: { vehicleId: string | null; reference: string }[]): MatchIndex {
  const byRegistration = new Map(vehicles.map((v) => [normaliseRegistration(v.registration), v.id]));
  const byCard = new Map<string, string>();
  for (const c of cards) if (c.vehicleId) byCard.set(normaliseRegistration(c.reference), c.vehicleId);
  return { byRegistration, byCard };
}

export function matchVehicle(tx: { registration: string | null; cardNumber: string | null }, index: MatchIndex): string | null {
  if (tx.cardNumber) {
    const v = index.byCard.get(normaliseRegistration(tx.cardNumber));
    if (v) return v;
  }
  if (tx.registration) return index.byRegistration.get(normaliseRegistration(tx.registration)) ?? null;
  return null;
}

export const TRANSACTION_CATEGORIES: readonly TransactionCategory[] = ['toll', 'card_top_up', 'card_fee', 'road_access_fee', 'other'];

/** Columns of the toll import template, in order. */
export const TOLL_IMPORT_COLUMNS = ['reference', 'date', 'location', 'registration', 'card_number', 'category', 'amount', 'currency'] as const;

export function validateTollRow(
  row: Record<string, string>,
  accountId: string,
  today: Date,
): { input: TollTransactionInput | null; messages: string[] } {
  const messages: string[] = [];
  const reference = row.reference ?? '';
  const date = row.date ?? '';
  const amountText = (row.amount ?? '').replace(/,/g, '');
  const currency = (row.currency ?? '').toUpperCase();
  const category = (row.category || 'toll').toLowerCase().replace(/[\s-]+/g, '_') as TransactionCategory;
  if (!reference) messages.push('Reference is required.');
  else if (reference.length > 64) messages.push('Reference is longer than 64 characters.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) messages.push('Date must be in YYYY-MM-DD format.');
  else if (Date.parse(date) > today.getTime() + 86_400_000) messages.push('Date is in the future.');
  const amount = Number(amountText);
  if (!amountText || !Number.isFinite(amount)) messages.push('Amount must be a number.');
  else if (amount <= 0) messages.push('Amount must be greater than zero.');
  if (!(CURRENCIES as readonly string[]).includes(currency)) messages.push(`Currency must be one of ${CURRENCIES.join(', ')}.`);
  if (!TRANSACTION_CATEGORIES.includes(category)) messages.push(`Category must be one of ${TRANSACTION_CATEGORIES.join(', ')}.`);
  if (!row.location) messages.push('Location is required.');
  if (messages.length) return { input: null, messages };
  return {
    input: {
      accountId,
      reference,
      date,
      location: row.location!,
      registration: row.registration || null,
      cardNumber: row.card_number || null,
      category,
      amount: { amount: Math.round(amount * 100) / 100, currency: currency as Currency },
    },
    messages,
  };
}
