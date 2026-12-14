import { useState } from 'react';
import { Link } from 'react-router';
import type { ExpenditureByCurrency } from '@/types/dashboard';
import { ROUTES } from '@/constants/routes';
import { formatMoney } from '@/domain/money';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Skeleton';
import { Tabs } from '@/components/ui/Tabs';

/**
 * Recorded spend by category for one currency at a time. USD and ZWG are
 * never added together; each has its own total.
 */
export function ExpenditureCard({ expenditure }: { expenditure?: ExpenditureByCurrency[] }) {
  const [currency, setCurrency] = useState<string | null>(null);
  const active = expenditure?.find((e) => e.currency === currency) ?? expenditure?.[0];
  const max = Math.max(1, ...(active?.byCategory.map((e) => e.amount) ?? [1]));
  return (
    <Card aria-labelledby="spend-title" className="flex flex-col">
      <CardHeader
        id="spend-title"
        title="Compliance expenditure"
        subtitle="Recorded payments in period, per currency"
        actions={
          expenditure && expenditure.length > 1 && active ? (
            <Tabs label="Currency" value={active.currency} onChange={setCurrency} items={expenditure.map((e) => ({ value: e.currency, label: e.currency }))} />
          ) : undefined
        }
      />
      <CardBody className="flex flex-1 flex-col">
        {!expenditure ? (
          <Skeleton className="h-48 w-full" />
        ) : !active ? (
          <p className="text-sm text-ink-secondary">No payments recorded in this period.</p>
        ) : (
          <>
            <p className="text-2xl font-semibold tabular-nums text-brand-deep">{formatMoney({ amount: active.total, currency: active.currency })}</p>
            <p className="text-2xs text-ink-secondary">
              Total recorded in {active.currency}
              {active.outstanding > 0 && ` · ${formatMoney({ amount: active.outstanding, currency: active.currency })} outstanding`}
            </p>
            <ul className="mt-4 space-y-3">
              {active.byCategory.slice(0, 6).map((e) => (
                <li key={e.key} className="group">
                  <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
                    <span className="truncate text-ink">{e.label}</span>
                    <span className="tabular-nums text-ink">
                      {formatMoney({ amount: e.amount, currency: active.currency })}{' '}
                      <span className="text-2xs text-ink-secondary">{active.total ? Math.round((e.amount / active.total) * 100) : 0}%</span>
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[#EEF3F8]">
                    <div className="h-2 rounded-full bg-brand transition-colors group-hover:bg-brand-secondary" style={{ width: `${(e.amount / max) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
            <Link to={ROUTES.finance} className="mt-auto pt-4 text-xs font-medium text-brand hover:underline">
              Open Finance & Reconciliation
            </Link>
          </>
        )}
      </CardBody>
    </Card>
  );
}
