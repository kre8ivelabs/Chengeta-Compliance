import { Download, MessageSquare, Settings2, XCircle, BadgeCheck, CarFront, FilePlus2, PencilLine, RotateCcw, ToggleRight, UserMinus, UserPlus } from 'lucide-react';
import type { AuditAction, AuditEvent } from '@/types/records';
import { formatDateTime, formatRelative } from '@/utils/format';
import { EmptyState } from './EmptyState';
import { Skeleton } from './Skeleton';

const ICON: Partial<Record<AuditAction, typeof CarFront>> = {
  rejected: XCircle,
  document_downloaded: Download,
  exported: Download,
  resolved: BadgeCheck,
  commented: MessageSquare,
  settings_changed: Settings2,
  created: CarFront,
  updated: PencilLine,
  renewed: RotateCcw,
  verified: BadgeCheck,
  document_uploaded: FilePlus2,
  assigned: UserPlus,
  unassigned: UserMinus,
  status_changed: ToggleRight,
};

interface AuditTimelineProps {
  events?: AuditEvent[];
  /** Describes the subject, e.g. "this vehicle". */
  subject: string;
  limit?: number;
  perspective?: 'vehicle' | 'driver';
}

function describe(e: AuditEvent, subject: string, perspective: 'vehicle' | 'driver'): string {
  if (e.action === 'assigned' || e.action === 'unassigned') {
    const verb = e.action === 'assigned' ? 'assigned' : 'removed';
    const link = e.action === 'assigned' ? 'to' : 'from';
    if (perspective === 'driver' && e.vehicleLabel) return `${verb} ${subject} ${link} ${e.vehicleLabel}`;
    if (perspective === 'vehicle' && e.driverLabel) return `${verb} ${e.driverLabel} ${link} ${subject}`;
  }
  if (e.summary.endsWith(':') || e.summary.endsWith('.')) return e.summary.slice(0, -1);
  return `${e.summary} ${subject}`;
}

/** Chronological audit trail with field-level changes where recorded. */
export function AuditTimeline({ events, subject, limit, perspective = 'vehicle' }: AuditTimelineProps) {
  if (!events) {
    return (
      <div className="space-y-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-10" />
        ))}
      </div>
    );
  }
  if (events.length === 0) return <EmptyState title="No activity recorded" description={`Changes to ${subject} will appear here.`} />;
  const shown = limit ? events.slice(0, limit) : events;
  return (
    <ol className="relative">
      {shown.map((e, i) => {
        const Icon = ICON[e.action] ?? PencilLine;
        return (
          <li key={e.id} className="relative flex gap-3 pb-4 last:pb-0">
            {i < shown.length - 1 && <span className="absolute left-[13px] top-7 h-[calc(100%-24px)] w-px bg-line" aria-hidden />}
            <span className="relative z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-line bg-white text-brand">
              <Icon className="h-3.5 w-3.5" aria-hidden />
            </span>
            <div className="min-w-0 pt-0.5">
              <p className="text-xs text-ink-secondary">
                <span className="font-medium text-ink">{e.actor}</span> {describe(e, subject, perspective)}
              </p>
              {e.changes && e.changes.length > 0 && (
                <ul className="mt-1 space-y-0.5">
                  {e.changes.map((c) => (
                    <li key={c.field} className="text-2xs text-ink-secondary">
                      {c.field}: <span className="text-ink-muted line-through">{c.from}</span> → <span className="text-ink">{c.to}</span>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-0.5 text-2xs text-ink-muted">
                {e.actorRole && `${e.actorRole} · `}
                <time dateTime={e.at} title={formatDateTime(e.at)}>
                  {formatRelative(e.at)}
                </time>
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
