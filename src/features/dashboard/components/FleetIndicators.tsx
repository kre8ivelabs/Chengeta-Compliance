import type { FleetIndicator } from '@/types/dashboard';
import { TONE_COLOR } from '@/styles/tokens';
import { RingGauge } from '@/components/charts/RingGauge';
import { Skeleton } from '@/components/ui/Skeleton';
import { cn } from '@/utils/cn';

const TONE_TEXT: Record<FleetIndicator['tone'], string> = {
  brand: 'text-brand-deep',
  success: 'text-success-text',
  warning: 'text-warning-text',
  danger: 'text-danger-text',
  neutral: 'text-ink',
};

/** Right-rail "General indicators" stack from the reference. */
export function FleetIndicators({ indicators }: { indicators?: FleetIndicator[] }) {
  return (
    <section aria-labelledby="indicators-title" className="flex flex-col">
      <h2 id="indicators-title" className="mb-2.5 text-[0.8125rem] font-semibold uppercase tracking-[0.04em] text-ink">
        General indicators
      </h2>
      <ul className="grid flex-1 grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-1">
        {!indicators
          ? Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-[58px] rounded-card" />)
          : indicators.map((ind) => (
              <li
                key={ind.id}
                className="flex items-center gap-3 rounded-card border border-line/70 bg-white px-3.5 py-2.5 shadow-card"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-2xs text-ink-secondary">{ind.label}</p>
                  <p className={cn('text-base font-semibold tabular-nums leading-tight', TONE_TEXT[ind.tone])}>
                    {ind.value} <span className="text-2xs font-normal text-ink-secondary">{ind.caption}</span>
                  </p>
                </div>
                {ind.ratio !== undefined ? (
                  <RingGauge value={ind.ratio} size={38} stroke={4} color={TONE_COLOR[ind.tone]} label={ind.label}>
                    <span className="text-[0.5625rem] font-semibold tabular-nums text-ink">{Math.round(ind.ratio)}%</span>
                  </RingGauge>
                ) : (
                  <span className="h-8 w-1 rounded-full" style={{ background: TONE_COLOR[ind.tone] }} aria-hidden />
                )}
              </li>
            ))}
      </ul>
    </section>
  );
}
