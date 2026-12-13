import { Link } from 'react-router';
import { CircleAlert, Info, Lightbulb, TrendingUp, TriangleAlert } from 'lucide-react';
import type { Insight } from '@/types/dashboard';
import { Card, CardHeader } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Skeleton';
import { cn } from '@/utils/cn';

const TONE = {
  positive: { icon: TrendingUp, className: 'bg-success-soft text-success' },
  attention: { icon: TriangleAlert, className: 'bg-warning-soft text-warning-text' },
  critical: { icon: CircleAlert, className: 'bg-danger-soft text-danger' },
  info: { icon: Info, className: 'bg-brand-light text-brand' },
} as const;

export function Insights({ insights }: { insights?: Insight[] }) {
  return (
    <Card aria-labelledby="insights-title">
      <CardHeader
        id="insights-title"
        title={
          <span className="inline-flex items-center gap-1.5">
            <Lightbulb className="h-4 w-4 text-brand" aria-hidden /> Insights
          </span>
        }
        subtitle="Observations derived from this period’s figures"
      />
      <ul className="space-y-1 px-3 pb-3 pt-2">
        {!insights
          ? [0, 1, 2].map((i) => <Skeleton key={i} className="mx-2 my-2 h-12" />)
          : insights.map((ins) => {
              const t = TONE[ins.tone];
              const Icon = t.icon;
              return (
                <li key={ins.id} className="flex gap-3 rounded-md px-2 py-2 hover:bg-brand-50">
                  <span className={cn('mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full', t.className)}>
                    <Icon className="h-3.5 w-3.5" aria-hidden />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-ink">{ins.title}</p>
                    <p className="mt-0.5 text-2xs leading-relaxed text-ink-secondary">{ins.detail}</p>
                    {ins.linkPath && (
                      <Link to={ins.linkPath} className="mt-1 inline-block text-2xs font-medium text-brand hover:underline">
                        {ins.linkLabel} →
                      </Link>
                    )}
                  </div>
                </li>
              );
            })}
      </ul>
    </Card>
  );
}
