import type { Currency } from '../../types/compliance';
import type { LedgerEntry, LedgerKey } from '../../types/payments';

export const LEDGER_LABEL: Record<LedgerKey, string> = {
  revenue: 'A. CHENGETA subscription and service revenue',
  obligations: 'B. External compliance obligations and payments',
  gateway_fees: 'C. Payment gateway charges',
  refunds_adjustments: 'D. Refunds and adjustments',
  settlements: 'E. Beneficiary settlements',
};

export type NewLedgerEntry = Omit<LedgerEntry, 'id' | 'correctsEntryId'> & { correctsEntryId?: string | null };

/** Balance (debits − credits) per ledger and currency. Currencies are never combined. */
export function ledgerBalances(entries: LedgerEntry[]): Record<LedgerKey, Partial<Record<Currency, number>>> {
  const out = { revenue: {}, obligations: {}, gateway_fees: {}, refunds_adjustments: {}, settlements: {} } as Record<LedgerKey, Partial<Record<Currency, number>>>;
  for (const e of entries) {
    const b = out[e.ledger];
    b[e.currency] = (b[e.currency] ?? 0) + e.debitMinor - e.creditMinor;
  }
  return out;
}

/**
 * A correction is a new entry that reverses the original. The original stays
 * as it was, so the history shows both.
 */
export function reversalOf(original: LedgerEntry, at: string, by: string, reason: string): NewLedgerEntry {
  return {
    ledger: original.ledger,
    organisationId: original.organisationId,
    at,
    type: 'correction',
    reference: original.reference,
    description: `Reversal of “${original.description}”: ${reason}`,
    debitMinor: original.creditMinor,
    creditMinor: original.debitMinor,
    currency: original.currency,
    relatedId: original.relatedId,
    correctsEntryId: original.id,
    createdBy: by,
  };
}

export function validateEntry(e: NewLedgerEntry): string | null {
  if (!Number.isInteger(e.debitMinor) || !Number.isInteger(e.creditMinor) || e.debitMinor < 0 || e.creditMinor < 0) return 'Ledger amounts must be whole, non-negative minor units.';
  if ((e.debitMinor === 0) === (e.creditMinor === 0)) return 'A ledger entry must be either a debit or a credit.';
  return null;
}
