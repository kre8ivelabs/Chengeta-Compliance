import { Link } from 'react-router';
import type { ExpenditureByCategory } from '@/types/dashboard';
import { COMPLIANCE_CATEGORY_LABEL } from '@/constants/labels';
import { ROUTES } from '@/constants/routes';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Skeleton';
import { formatCurrency } from '@/utils/format';

/** Horizontal magnitude bars in a single hue — category is the label, not a colour. */
export function ExpenditureCard({ expenditure, total }: { expenditure?: ExpenditureByCategory[]; total?: number }) {
  const max = Math.max(...(expenditure?.map((e) => e.amount) ?? [1]));
  return (
    <Card aria-labelledby="spend-title" className="flex flex-col">
      <CardHeader id="spend-title" title="Compliance expenditure" subtitle="Recorded spend by category in period" />
      <CardBody className="flex flex-1 flex-col">
        {!expenditure || total === undefined ? (
          <Skeleton className="h-48 w-full" />
        ) : (
          <>
            <p className="text-2xl font-semibold tabular-nums text-brand-deep">{formatCurrency(total)}</p>
            <p className="text-2xs text-ink-secondary">Total recorded · USD</p>
            <ul className="mt-4 space-y-3">
              {expenditure.map((e) => (
                <li key={e.category} className="group">
                  <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
                    <span className="truncate text-ink">{COMPLIANCE_CATEGORY_LABEL[e.category]}</span>
                    <span className="tabular-nums text-ink">
                      {formatCurrency(e.amount)} <span className="text-2xs text-ink-secondary">{Math.round((e.amount / total) * 100)}%</span>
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
