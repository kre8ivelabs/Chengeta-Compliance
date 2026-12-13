import { Link } from 'react-router';
import type { ComplianceDistributionItem } from '@/types/dashboard';
import { COMPLIANCE_STATUS_LABEL } from '@/constants/labels';
import { ROUTES } from '@/constants/routes';
import { STATUS_COLOR } from '@/styles/tokens';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { DonutChart } from '@/components/charts/DonutChart';
import { Skeleton } from '@/components/ui/Skeleton';
import { formatNumber } from '@/utils/format';

const DESCRIPTIONS = {
  compliant: 'Valid and verified',
  expiring: 'Expire within 30 days',
  overdue: 'Past expiry date',
  pending: 'Awaiting verification',
} as const;

export function ComplianceOverview({ distribution }: { distribution?: ComplianceDistributionItem[] }) {
  const total = distribution?.reduce((s, d) => s + d.count, 0) ?? 0;
  return (
    <Card aria-labelledby="overview-title" className="flex flex-col">
      <CardHeader id="overview-title" title="Compliance overview" subtitle="All tracked compliance items by status" />
      <CardBody className="flex flex-1 flex-col items-center gap-5 sm:flex-row sm:items-center xl:flex-col 2xl:flex-row">
        {!distribution ? (
          <Skeleton className="h-44 w-full" />
        ) : (
          <>
            <DonutChart
              ariaLabel={`Compliance distribution: ${distribution.map((d) => `${COMPLIANCE_STATUS_LABEL[d.status]} ${d.count}`).join(', ')}`}
              centerValue={formatNumber(total)}
              centerLabel="tracked items"
              size={164}
              data={distribution.map((d) => ({
                key: d.status,
                label: COMPLIANCE_STATUS_LABEL[d.status],
                value: d.count,
                color: STATUS_COLOR[d.status],
              }))}
            />
            <ul className="w-full flex-1 space-y-2.5">
              {distribution.map((d) => (
                <li key={d.status} className="flex items-center gap-2.5">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: STATUS_COLOR[d.status] }} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-ink">{COMPLIANCE_STATUS_LABEL[d.status]}</p>
                    <p className="text-2xs text-ink-secondary">{DESCRIPTIONS[d.status]}</p>
                  </div>
                  <p className="text-right text-xs tabular-nums">
                    <span className="font-semibold text-ink">{formatNumber(d.count)}</span>
                    <span className="ml-1.5 text-ink-secondary">{total ? Math.round((d.count / total) * 100) : 0}%</span>
                  </p>
                </li>
              ))}
              <li className="pt-1">
                <Link to={ROUTES.complianceProfiles} className="text-xs font-medium text-brand hover:underline">
                  View compliance profiles
                </Link>
              </li>
            </ul>
          </>
        )}
      </CardBody>
    </Card>
  );
}
