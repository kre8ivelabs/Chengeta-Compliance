import { CATEGORY_ICON } from '@/constants/categoryIcons';
import { COMPLIANCE_CATEGORY_LABEL } from '@/constants/labels';
import type { ComplianceRecordView } from '@/types/records';
import { formatDate, formatDaysRemaining } from '@/utils/format';
import { cn } from '@/utils/cn';

const DOT = { compliant: 'bg-success', expiring: 'bg-warning', overdue: 'bg-danger', pending: 'bg-neutral' } as const;

/** Current records ordered by expiry date: what falls due next. */
export function ExpiryTimeline({ records }: { records: ComplianceRecordView[] }) {
  const sorted = [...records].sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
  if (!sorted.length) return <p className="text-xs text-ink-secondary">No records on file.</p>;
  return (
    <ol className="relative space-y-3.5 border-l border-line pl-5">
      {sorted.map((r) => {
        const Icon = CATEGORY_ICON[r.category];
        return (
          <li key={r.id} className="relative">
            <span className={cn('absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-white', DOT[r.status])} aria-hidden />
            <div className="flex items-center justify-between gap-3">
              <span className="flex min-w-0 items-center gap-2 text-sm text-ink">
                <Icon className="h-3.5 w-3.5 shrink-0 text-ink-secondary" aria-hidden />
                <span className="truncate">{COMPLIANCE_CATEGORY_LABEL[r.category]}</span>
              </span>
              <time dateTime={r.expiryDate} className="shrink-0 text-xs tabular-nums text-ink">
                {formatDate(r.expiryDate)}
              </time>
            </div>
            <p className="text-2xs text-ink-secondary">{formatDaysRemaining(r.daysRemaining)}</p>
          </li>
        );
      })}
    </ol>
  );
}
