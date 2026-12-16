import { totalsByCurrency, formatMoney, type Money } from '@/domain/money';
import { CURRENCIES } from '@/types/compliance';
import { cn } from '@/utils/cn';

/**
 * Totals shown per currency, side by side. USD and ZWG are never added
 * together: no exchange rate is recorded, so no combined figure is shown.
 */
export function MoneyTotals({ items, className, size = 'md' }: { items: Money[]; className?: string; size?: 'md' | 'lg' }) {
  const totals = totalsByCurrency(items);
  const shown = CURRENCIES.filter((c) => totals[c] !== 0 || c === 'USD');
  return (
    <div className={cn('flex flex-wrap items-baseline gap-x-4 gap-y-1', className)}>
      {shown.map((c) => (
        <span key={c} className={cn('font-semibold tabular-nums text-brand-deep', size === 'lg' ? 'text-2xl' : 'text-base')}>
          {formatMoney({ amount: totals[c], currency: c })}
        </span>
      ))}
    </div>
  );
}

export const moneyText = (m: Money | undefined | null) => (m ? formatMoney(m) : '—');
