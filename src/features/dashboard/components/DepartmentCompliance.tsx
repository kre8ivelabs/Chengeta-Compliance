import type { DepartmentCompliance as Dept } from '@/types/dashboard';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { ProgressBar } from '@/components/ui/ProgressBar';
import { Skeleton } from '@/components/ui/Skeleton';

const tone = (rate: number) => (rate >= 75 ? 'success' : rate >= 55 ? 'warning' : 'danger');

export function DepartmentCompliance({ departments }: { departments?: Dept[] }) {
  return (
    <Card aria-labelledby="dept-title" className="flex flex-col">
      <CardHeader id="dept-title" title="Department compliance" subtitle="Share of each department’s vehicles fully compliant" />
      <CardBody>
        {!departments ? (
          <Skeleton className="h-48 w-full" />
        ) : (
          <ul className="space-y-3.5">
            {departments.map((d) => (
              <li key={d.department}>
                <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
                  <span className="truncate text-ink">{d.department}</span>
                  <span className="shrink-0 tabular-nums font-medium text-ink">{d.rate}%</span>
                </div>
                <ProgressBar value={d.rate} label={`${d.department} compliance`} tone={tone(d.rate)} size="sm" />
                <p className="mt-1 text-2xs text-ink-secondary">
                  {d.compliant} of {d.vehicles} vehicles · {d.outstandingDocuments} missing documents
                </p>
              </li>
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}
