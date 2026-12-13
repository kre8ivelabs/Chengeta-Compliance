import { useRef } from 'react';
import { ChevronLeft, ChevronRight, CirclePause, Navigation, PlayCircle, Ban, Wrench } from 'lucide-react';
import type { OperationalCount } from '@/types/dashboard';
import type { OperationalStatus as Op } from '@/types/compliance';
import { OPERATIONAL_STATUS_LABEL } from '@/constants/labels';
import { Skeleton } from '@/components/ui/Skeleton';

const ICON: Record<Op, typeof Wrench> = {
  in_operation: PlayCircle,
  in_transit: Navigation,
  standby: CirclePause,
  workshop: Wrench,
  off_road: Ban,
};

/** Fleet operational status cards, after the reference's "Effectivity indicators" row. */
export function OperationalStatus({ operational }: { operational?: OperationalCount[] }) {
  const scroller = useRef<HTMLUListElement>(null);
  const total = operational?.reduce((s, o) => s + o.count, 0) ?? 0;
  const scroll = (dir: number) => scroller.current?.scrollBy({ left: dir * 220, behavior: 'smooth' });
  const navBtn =
    'hidden h-8 w-8 shrink-0 items-center justify-center rounded-full border border-line-strong bg-white text-ink-secondary hover:text-brand sm:flex 2xl:hidden';

  return (
    <section aria-labelledby="ops-title">
      <div className="mb-2.5 flex items-baseline justify-between">
        <h2 id="ops-title" className="text-[0.8125rem] font-semibold uppercase tracking-[0.04em] text-ink">
          Fleet operational status
        </h2>
        <p className="text-2xs text-ink-secondary">{total} vehicles · operational state as recorded in the register</p>
      </div>
      <div className="flex items-center gap-2">
        <button type="button" className={navBtn} onClick={() => scroll(-1)} aria-label="Scroll left">
          <ChevronLeft className="h-4 w-4" />
        </button>
        <ul ref={scroller} className="flex flex-1 snap-x gap-3 overflow-x-auto pb-1 [scrollbar-width:none]">
          {!operational
            ? Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-24 min-w-[150px] flex-1 rounded-card" />)
            : operational.map((o) => {
                const Icon = ICON[o.status];
                return (
                  <li
                    key={o.status}
                    className="flex min-w-[150px] flex-1 snap-start flex-col items-center rounded-card border border-line/70 bg-white px-3 py-3.5 text-center shadow-card"
                  >
                    <Icon className="h-6 w-6 text-brand" strokeWidth={1.5} aria-hidden />
                    <p className="mt-1.5 text-xl font-semibold tabular-nums text-ink">{o.count}</p>
                    <p className="text-2xs text-ink-secondary">
                      {OPERATIONAL_STATUS_LABEL[o.status]} · {total ? Math.round((o.count / total) * 100) : 0}%
                    </p>
                  </li>
                );
              })}
        </ul>
        <button type="button" className={navBtn} onClick={() => scroll(1)} aria-label="Scroll right">
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </section>
  );
}
