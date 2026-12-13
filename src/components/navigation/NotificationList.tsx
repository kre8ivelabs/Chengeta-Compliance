import { useState } from 'react';
import { useNavigate } from 'react-router';
import { BellOff, CircleAlert, CircleCheck, Info, TriangleAlert } from 'lucide-react';
import type { AppNotification, NotificationCategory } from '@/types/notification';
import { useNotifications } from '@/hooks/useNotifications';
import { Tabs } from '@/components/ui/Tabs';
import { Select } from '@/components/forms/Select';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Skeleton } from '@/components/ui/Skeleton';
import { formatRelative } from '@/utils/format';
import { cn } from '@/utils/cn';

export const NOTIFICATION_CATEGORY_LABEL: Record<NotificationCategory, string> = {
  compliance: 'Compliance alerts',
  renewal: 'Renewals',
  document: 'Documents',
  insurance: 'Insurance',
  inspection: 'Inspections',
  permit: 'Permits',
  system: 'System',
  user_activity: 'User activity',
};

const SEVERITY_ICON = {
  critical: { icon: CircleAlert, className: 'bg-danger-soft text-danger' },
  warning: { icon: TriangleAlert, className: 'bg-warning-soft text-warning-text' },
  success: { icon: CircleCheck, className: 'bg-success-soft text-success' },
  info: { icon: Info, className: 'bg-brand-light text-brand' },
} as const;

type ReadFilter = 'all' | 'unread';

/** Filterable notification list shared by the slide-over panel and the notifications page. */
export function NotificationList({ onNavigate, compact }: { onNavigate?: () => void; compact?: boolean }) {
  const { data, isLoading, isError, refetch, markRead, markAllRead } = useNotifications();
  const [readFilter, setReadFilter] = useState<ReadFilter>('all');
  const [category, setCategory] = useState<'' | NotificationCategory>('');
  const navigate = useNavigate();

  const all = data ?? [];
  const unread = all.filter((n) => !n.read).length;
  const visible = all.filter((n) => (readFilter === 'unread' ? !n.read : true) && (!category || n.category === category));

  const open = (n: AppNotification) => {
    if (!n.read) markRead.mutate([n.id]);
    if (n.link) {
      navigate(n.link);
      onNavigate?.();
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className={cn('flex flex-wrap items-center gap-2 border-b border-line px-5 py-3', compact && 'px-4')}>
        <Tabs
          label="Read state"
          value={readFilter}
          onChange={setReadFilter}
          items={[
            { value: 'all', label: 'All', count: all.length },
            { value: 'unread', label: 'Unread', count: unread },
          ]}
        />
        <Select
          size="sm"
          aria-label="Filter by category"
          className="ml-auto w-40"
          value={category}
          onChange={(e) => setCategory(e.target.value as '' | NotificationCategory)}
          placeholder="All categories"
          options={Object.entries(NOTIFICATION_CATEGORY_LABEL).map(([value, label]) => ({ value, label }))}
        />
      </div>
      <div className="flex items-center justify-between px-5 py-2 text-2xs text-ink-secondary">
        <span>{unread} unread</span>
        <Button variant="link" className="text-xs" disabled={unread === 0} onClick={() => markAllRead.mutate()}>
          Mark all as read
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {isLoading ? (
          <div className="space-y-3 px-5 py-2">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-14 w-full" />
            ))}
          </div>
        ) : isError ? (
          <ErrorState message="Notifications could not be loaded." onRetry={() => void refetch()} />
        ) : visible.length === 0 ? (
          <EmptyState icon={<BellOff className="h-5 w-5" />} title="No notifications" description="Nothing matches the selected filters." />
        ) : (
          <ul className="divide-y divide-line/70">
            {visible.map((n) => {
              const sev = SEVERITY_ICON[n.severity];
              const Icon = sev.icon;
              return (
                <li key={n.id}>
                  <div className={cn('flex gap-3 px-5 py-3 transition-colors hover:bg-brand-50', !n.read && 'bg-brand-50/60')}>
                    <span className={cn('mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full', sev.className)}>
                      <Icon className="h-4 w-4" aria-hidden />
                    </span>
                    <button type="button" onClick={() => open(n)} className="min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-secondary rounded">
                      <span className="flex items-center gap-2">
                        <span className={cn('truncate text-xs', n.read ? 'text-ink' : 'font-semibold text-ink')}>{n.title}</span>
                        {!n.read && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-brand-secondary" aria-label="Unread" />}
                      </span>
                      <span className="mt-0.5 block text-xs text-ink-secondary">{n.message}</span>
                      <span className="mt-1 block text-2xs text-ink-muted">
                        {NOTIFICATION_CATEGORY_LABEL[n.category]} · {formatRelative(n.createdAt)}
                      </span>
                    </button>
                    {!n.read && (
                      <Button variant="ghost" size="sm" className="self-start px-2" onClick={() => markRead.mutate([n.id])}>
                        Mark read
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
