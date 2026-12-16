import { useMemo, useState } from 'react';
import { CircleCheck } from 'lucide-react';
import type { PriorityAction } from '@/types/dashboard';
import type { Priority } from '@/types/compliance';
import { Card, CardHeader } from '@/components/ui/Card';
import { Tabs } from '@/components/ui/Tabs';
import { PriorityBadge, StatusBadge } from '@/components/ui/StatusBadge';
import { ButtonLink } from '@/components/ui/ButtonLink';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { formatDate, formatDaysRemaining } from '@/utils/format';
import { cn } from '@/utils/cn';
import { CATEGORY_ICON } from '@/constants/categoryIcons';

type Filter = 'all' | 'critical' | 'high' | 'documents';
const PRIORITY_RANK: Record<Priority, number> = { critical: 0, high: 1, medium: 2, low: 3 };
const PAGE = 6;

export function PriorityActions({ actions }: { actions?: PriorityAction[] }) {
  const [filter, setFilter] = useState<Filter>('all');
  const [expanded, setExpanded] = useState(false);

  const sorted = useMemo(
    () =>
      [...(actions ?? [])].sort(
        (a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.daysRemaining - b.daysRemaining,
      ),
    [actions],
  );
  const filtered = sorted.filter((a) =>
    filter === 'all'
      ? true
      : filter === 'documents'
        ? a.category === 'documentation'
        : a.priority === filter,
  );
  const visible = expanded ? filtered : filtered.slice(0, PAGE);
  const count = (f: Filter) =>
    sorted.filter((a) => (f === 'all' ? true : f === 'documents' ? a.category === 'documentation' : a.priority === f)).length;

  return (
    <Card aria-labelledby="priority-title" className="flex flex-col">
      <CardHeader id="priority-title" title="Priority actions" subtitle="Expired, imminent and incomplete items needing action" />
      <div className="px-5 pt-3">
        <Tabs
          label="Filter priority actions"
          value={filter}
          onChange={(f) => {
            setFilter(f);
            setExpanded(false);
          }}
          items={[
            { value: 'all', label: 'All', count: actions ? count('all') : undefined },
            { value: 'critical', label: 'Critical', count: actions ? count('critical') : undefined },
            { value: 'high', label: 'High', count: actions ? count('high') : undefined },
            { value: 'documents', label: 'Documents', count: actions ? count('documents') : undefined },
          ]}
        />
      </div>
      <div className={cn('mt-2 flex-1', expanded && 'max-h-[460px] overflow-y-auto')}>
        {!actions ? (
          <div className="space-y-2 px-5 py-2">
            {[0, 1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState icon={<CircleCheck className="h-5 w-5" />} title="Nothing to action" description="No items match this filter." />
        ) : (
          <ul className="divide-y divide-line/70">
            {visible.map((a) => {
              const Icon = CATEGORY_ICON[a.category];
              return (
                <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-2.5 hover:bg-brand-50">
                  <span
                    className={cn(
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-md',
                      a.priority === 'critical' ? 'bg-danger-soft text-danger' : 'bg-brand-light text-brand',
                    )}
                  >
                    <Icon className="h-4 w-4" aria-hidden />
                  </span>
                  <div className="min-w-[11rem] flex-1">
                    <p className="truncate text-xs font-medium text-ink">{a.issue}</p>
                    <p className="truncate text-2xs text-ink-secondary">
                      <span className="font-medium text-ink">{a.fleetNumber}</span> · {a.registration} · {a.category === 'documentation' ? 'Record' : 'Due'}{' '}
                      {formatDate(a.dueDate)}
                      {a.category !== 'documentation' && (
                        <span className={cn('ml-1', a.daysRemaining < 0 ? 'font-medium text-danger-text' : 'text-warning-text')}>
                          ({formatDaysRemaining(a.daysRemaining)})
                        </span>
                      )}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <PriorityBadge priority={a.priority} />
                    <StatusBadge status={a.status} className="hidden sm:inline-flex xl:hidden 2xl:inline-flex" />
                  </div>
                  <ButtonLink to={a.actionPath} variant="secondary" size="sm" aria-label={`${a.actionLabel} for ${a.fleetNumber}`}>
                    {a.actionLabel}
                  </ButtonLink>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {filtered.length > PAGE && (
        <div className="border-t border-line px-5 py-2.5 text-center">
          <Button variant="link" className="text-xs" onClick={() => setExpanded((e) => !e)} aria-expanded={expanded}>
            {expanded ? 'Show fewer' : `Show all ${filtered.length} actions`}
          </Button>
        </div>
      )}
    </Card>
  );
}
