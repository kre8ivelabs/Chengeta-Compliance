import { ProgressBar } from '@/components/ui/ProgressBar';
import { Skeleton } from '@/components/ui/Skeleton';
import { formatDate, formatNumber } from '@/utils/format';

interface ReadinessStripProps {
  readiness?: { rate: number; compliantItems: number; totalItems: number };
  generatedAt?: string;
}

/** "Data in numbers" strip from the reference: one headline progress measure. */
export function ReadinessStrip({ readiness, generatedAt }: ReadinessStripProps) {
  if (!readiness || !generatedAt) return <Skeleton className="h-12 w-full rounded-card" />;
  return (
    <div className="flex flex-col gap-2 rounded-card border border-line/70 bg-white px-5 py-3 shadow-card sm:flex-row sm:items-center sm:gap-6">
      <p className="shrink-0 text-2xs font-semibold uppercase tracking-[0.06em] text-ink">
        Compliance readiness <span className="font-normal normal-case tracking-normal text-ink-secondary">as of {formatDate(generatedAt)}</span>
      </p>
      <ProgressBar value={readiness.rate} label="Compliance readiness" className="sm:flex-1" />
      <p className="shrink-0 text-xs text-ink-secondary">
        {formatNumber(readiness.compliantItems)} of {formatNumber(readiness.totalItems)} items compliant ·{' '}
        <span className="text-base font-semibold tabular-nums text-brand-deep">{readiness.rate.toFixed(1)}%</span>
      </p>
    </div>
  );
}
