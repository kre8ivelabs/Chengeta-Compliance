import { CarFront, FilePlus2, PencilLine, RotateCcw, ShieldCheck, UserPlus } from 'lucide-react';
import type { ActivityItem, ActivityType } from '@/types/dashboard';
import { Card, CardHeader } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Skeleton';
import { formatRelative } from '@/utils/format';

const ICON: Record<ActivityType, typeof CarFront> = {
  vehicle_created: CarFront,
  document_uploaded: FilePlus2,
  record_updated: PencilLine,
  renewal_completed: RotateCcw,
  insurance_updated: ShieldCheck,
  user_invited: UserPlus,
};

export function RecentActivity({ activity, limit = 6, wide }: { activity?: ActivityItem[]; limit?: number; wide?: boolean }) {
  return (
    <Card aria-labelledby="activity-title">
      <CardHeader id="activity-title" title="Recent activity" subtitle="Latest changes across your organisation" />
      <ol className={wide ? 'grid grid-cols-1 gap-x-8 gap-y-1 px-5 pb-4 pt-3 md:grid-cols-2 xl:grid-cols-3' : 'relative px-5 pb-4 pt-3'}>
        {!activity
          ? [0, 1, 2, 3].map((i) => <Skeleton key={i} className="mb-3 h-10" />)
          : activity.slice(0, limit).map((a, i, arr) => {
              const Icon = ICON[a.type];
              return (
                <li key={a.id} className="relative flex gap-3 pb-3.5 last:pb-0">
                  {!wide && i < arr.length - 1 && <span className="absolute left-[13px] top-7 h-[calc(100%-24px)] w-px bg-line" aria-hidden />}
                  <span className="relative z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-line bg-white text-brand">
                    <Icon className="h-3.5 w-3.5" aria-hidden />
                  </span>
                  <div className="min-w-0 pt-0.5">
                    <p className="text-xs text-ink-secondary">
                      <span className="font-medium text-ink">{a.actor}</span> {a.description}{' '}
                      <span className="font-medium text-ink">{a.target}</span>
                    </p>
                    <p className="mt-0.5 text-2xs text-ink-muted">
                      {a.actorRole} · <time dateTime={a.occurredAt}>{formatRelative(a.occurredAt)}</time>
                    </p>
                  </div>
                </li>
              );
            })}
      </ol>
    </Card>
  );
}
