import { formatDate, formatDaysRemaining } from '@/utils/format';
import { daysBetween } from '@/utils/dates';
import { cn } from '@/utils/cn';
import { EXPIRING_WINDOW_DAYS } from '@/utils/compliance';

/** Expiry date with a coloured hint when it is close or past. */
export function ExpiryCell({ date, label }: { date: string | null; label?: string }) {
  if (!date) return <span className="block whitespace-nowrap text-ink-muted">{label ? `${label}: none on record` : '—'}</span>;
  const days = daysBetween(new Date(), new Date(`${date}T00:00:00`));
  const tone = days < 0 ? 'text-danger-text font-semibold' : days <= EXPIRING_WINDOW_DAYS ? 'text-warning-text font-semibold' : 'text-ink';
  return (
    <span className="block whitespace-nowrap">
      {label && <span className="text-ink-secondary">{label}: </span>}
      <span className={cn(tone)} title={formatDaysRemaining(days)}>
        {formatDate(date)}
      </span>
      {days < 0 && <span className="sr-only"> (expired)</span>}
    </span>
  );
}
