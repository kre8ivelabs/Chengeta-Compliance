import { ArrowDownRight, ArrowUpRight, CalendarClock, Gauge, ShieldCheck, Truck, TriangleAlert, type LucideIcon } from 'lucide-react';
import type { KpiMetric } from '@/types/dashboard';
import { formatNumber } from '@/utils/format';
import { Skeleton } from '@/components/ui/Skeleton';
import { cn } from '@/utils/cn';

const META: Record<KpiMetric['id'], { icon: LucideIcon; iconClass: string; featured?: boolean }> = {
  fleet: { icon: Truck, iconClass: 'text-white', featured: true },
  compliant: { icon: ShieldCheck, iconClass: 'bg-success-soft text-success' },
  expiring: { icon: CalendarClock, iconClass: 'bg-warning-soft text-warning-text' },
  overdue: { icon: TriangleAlert, iconClass: 'bg-danger-soft text-danger' },
  rate: { icon: Gauge, iconClass: 'bg-brand-light text-brand' },
};

function Change({ value, good, featured, suffix }: { value: number; good: boolean; featured?: boolean; suffix: string }) {
  if (value === 0) return null;
  const up = value > 0;
  const positive = up === good;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-0.5 text-2xs font-medium',
        featured ? 'text-white/90' : positive ? 'text-success-text' : 'text-danger-text',
      )}
    >
      <Icon className="h-3 w-3" aria-hidden />
      {up ? '+' : ''}
      {value}
      {suffix}
    </span>
  );
}

export function KpiCard({ metric }: { metric: KpiMetric }) {
  const meta = META[metric.id];
  const Icon = meta.icon;
  const featured = !!meta.featured;
  return (
    <article
      className={cn(
        'flex h-full min-w-0 items-stretch overflow-hidden rounded-card border shadow-card',
        featured ? 'border-brand bg-brand text-white' : 'border-line/70 bg-white',
      )}
    >
      <div className={cn('w-14 shrink-0 items-center justify-center border-r', featured ? 'flex' : 'hidden min-[400px]:flex', featured ? 'border-white/15 bg-brand-deep/30' : 'border-line/70')}>
        <span className={cn('flex h-9 w-9 items-center justify-center rounded-md', meta.iconClass)}>
          <Icon className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden />
        </span>
      </div>
      <div className="min-w-0 flex-1 px-4 py-3">
        <p className={cn('truncate text-right text-2xs', featured ? 'text-white/75' : 'text-ink-secondary')}>{metric.label}</p>
        <p className={cn('mt-0.5 text-right text-2xl font-semibold leading-tight tabular-nums', featured ? 'text-white' : 'text-ink')}>
          {metric.unit === '%' ? metric.value.toFixed(1) : formatNumber(metric.value)}
          {metric.unit && <span className="ml-0.5 text-base font-medium">{metric.unit}</span>}
        </p>
        <p className={cn('mt-0.5 flex items-center justify-end gap-1.5 truncate text-2xs', featured ? 'text-white/75' : 'text-ink-secondary')}>
          {metric.change !== undefined && (
            <Change value={metric.change} good={metric.changeIsGood ?? true} featured={featured} suffix={metric.unit === '%' ? '' : '%'} />
          )}
          <span className="truncate">{metric.description}</span>
        </p>
      </div>
    </article>
  );
}

export function KpiCards({ kpis, loading }: { kpis?: KpiMetric[]; loading: boolean }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
      {loading || !kpis
        ? Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-[86px] rounded-card" />)
        : kpis.map((k) => (
            <div key={k.id} className={k.id === 'fleet' ? 'col-span-2 sm:col-span-1' : 'min-w-0'}>
              <KpiCard metric={k} />
            </div>
          ))}
    </div>
  );
}
