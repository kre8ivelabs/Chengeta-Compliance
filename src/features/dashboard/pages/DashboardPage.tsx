import { useState } from 'react';
import { BellRing, Download, RefreshCw } from 'lucide-react';
import type { DashboardFilters, DashboardPeriod, DashboardSummary } from '@/types/dashboard';
import { isDemonstrationMode } from '@/config/env';
import { useAuth } from '@/app/contexts/AuthContext';
import { useOrganisation } from '@/app/contexts/OrganisationContext';
import { ROUTES } from '@/constants/routes';
import { COMPLIANCE_STATUS_LABEL } from '@/constants/labels';
import { ScopeFilters, scopeLabel } from '@/components/filters/ScopeFilters';
import { PageHeader } from '@/components/layout/PageHeader';
import { DateRangeSelector } from '@/components/forms/DateRangeSelector';
import { Button } from '@/components/ui/Button';
import { ButtonLink } from '@/components/ui/ButtonLink';
import { Card } from '@/components/ui/Card';
import { ErrorState } from '@/components/ui/ErrorState';
import { DemoDataBadge } from '@/components/ui/DemoDataBadge';
import { useToast } from '@/components/feedback/ToastProvider';
import { errorMessage } from '@/services/api/errors';
import { downloadCsv } from '@/utils/csv';
import { addDays, toIsoDate } from '@/utils/dates';
import { APP_TIME_ZONE, formatDate, formatDateTime } from '@/utils/format';
import { useDashboardSummary } from '../hooks/useDashboardSummary';
import { DASHBOARD_PERIODS, DEFAULT_DASHBOARD_PERIOD, PERIOD_DAYS } from '../constants';
import { KpiCards } from '../components/KpiCards';
import { ReadinessStrip } from '../components/ReadinessStrip';
import { ComplianceOverview } from '../components/ComplianceOverview';
import { PriorityActions } from '../components/PriorityActions';
import { FleetIndicators } from '../components/FleetIndicators';
import { UpcomingRenewalsTable } from '../components/UpcomingRenewalsTable';
import { Insights } from '../components/Insights';
import { OnboardingBanner } from '@/features/onboarding/OnboardingBanner';
import { RecentActivity } from '../components/RecentActivity';
import { TrendsCard } from '../components/TrendsCard';
import { ExpenditureCard } from '../components/ExpenditureCard';
import { DepartmentCompliance } from '../components/DepartmentCompliance';
import { OperationalStatus } from '../components/OperationalStatus';

function greeting(now: Date): string {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: APP_TIME_ZONE }).format(now));
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function exportSummary(d: DashboardSummary, orgName: string) {
  const rows: (string | number)[][] = [
    ['Organisation', orgName],
    ['Generated', d.generatedAt],
    ['Period', DASHBOARD_PERIODS.find((p) => p.value === d.period)?.label ?? d.period],
    ['Scope', scopeLabel(d.filters)],
    [],
    ['KPI', 'Value'],
    ...d.kpis.map((k) => [k.label, k.unit === '%' ? `${k.value}%` : k.value]),
    [],
    ['Compliance status', 'Items'],
    ...d.distribution.map((x) => [COMPLIANCE_STATUS_LABEL[x.status], x.count]),
    [],
    ['Department', 'Vehicles', 'Fully compliant', 'Rate %', 'Missing documents'],
    ...d.departments.map((x) => [x.department, x.vehicles, x.compliant, x.rate, x.outstandingDocuments]),
    [],
    ['Expenditure category', 'Currency', 'Amount'],
    ...d.expenditure.flatMap((c) => c.byCategory.map((x) => [x.label, c.currency, x.amount])),
    ...d.expenditure.map((c) => ['Total', c.currency, c.total]),
  ];
  downloadCsv(`chengeta-executive-summary-${toIsoDate(new Date())}.csv`, ['CHENGETA Compliance — Executive summary', ''], rows);
}

export default function DashboardPage() {
  const [period, setPeriod] = useState<DashboardPeriod>(DEFAULT_DASHBOARD_PERIOD);
  const [filters, setFilters] = useState<DashboardFilters>({});
  const { user } = useAuth();
  const { current } = useOrganisation();
  const { notify } = useToast();
  const { data, isLoading, isError, error, refetch, isFetching } = useDashboardSummary(period, filters);

  const now = new Date();
  const periodCaption = `${formatDate(addDays(now, -PERIOD_DAYS[period]).toISOString())} – ${formatDate(now.toISOString())}`;

  const refresh = async () => {
    const result = await refetch();
    if (result.isSuccess) notify({ tone: 'success', title: 'Dashboard refreshed', description: `Figures updated ${formatDateTime(new Date().toISOString())}.` });
    else notify({ tone: 'error', title: 'Refresh failed', description: errorMessage(result.error) });
  };

  return (
    <div className="space-y-5">
      <OnboardingBanner />
      <PageHeader
        eyebrow={<DemoDataBadge />}
        title="Executive Dashboard"
        description={
          <>
            {greeting(now)}, {user?.firstName}. Compliance position for <span className="font-medium text-ink">{current?.name}</span>.
          </>
        }
        actions={
          <>
            <DateRangeSelector value={period} presets={DASHBOARD_PERIODS} onChange={setPeriod} caption={periodCaption} />
            <Button
              variant="secondary"
              size="icon"
              onClick={refresh}
              disabled={isFetching}
              aria-label="Refresh dashboard"
              title="Refresh"
            >
              <RefreshCw className={isFetching ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} />
            </Button>
            <Button
              variant="secondary"
              leadingIcon={<Download className="h-4 w-4" />}
              disabled={!data}
              onClick={() => {
                if (!data || !current) return;
                exportSummary(data, current.name);
                notify({ tone: 'success', title: 'Executive summary exported', description: 'CSV downloaded to your device.' });
              }}
            >
              <span className="hidden sm:inline">Export summary</span>
              <span className="sm:hidden">Export</span>
            </Button>
            <ButtonLink to={ROUTES.renewals} className="gap-2">
              <BellRing className="h-4 w-4" aria-hidden />
              Renewals
            </ButtonLink>
          </>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <ScopeFilters value={filters} onChange={setFilters} options={data?.options} />
        {(filters.department || filters.vehicleType) && (
          <Button size="sm" variant="ghost" onClick={() => setFilters({})}>
            Clear filters
          </Button>
        )}
      </div>

      {isError ? (
        <Card>
          <ErrorState message={errorMessage(error)} onRetry={() => void refetch()} />
        </Card>
      ) : (
        <>
          <section aria-label="Key indicators" className="space-y-3">
            <KpiCards kpis={data?.kpis} loading={isLoading} />
            <ReadinessStrip readiness={data?.readiness} generatedAt={data?.generatedAt} />
          </section>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 xl:grid-cols-12">
            <div className="xl:col-span-4">
              <ComplianceOverview distribution={data?.distribution} />
            </div>
            <div className="lg:col-span-2 lg:row-start-2 xl:col-span-5 xl:row-start-auto">
              <PriorityActions actions={data?.priorityActions} />
            </div>
            <div className="xl:col-span-3">
              <FleetIndicators indicators={data?.indicators} />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            <div className="min-w-0 xl:col-span-8">
              <UpcomingRenewalsTable renewals={data?.renewals} loading={isLoading} />
            </div>
            <div className="xl:col-span-4">
              <Insights insights={data?.insights} />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 xl:grid-cols-12">
            <div className="min-w-0 lg:col-span-2 xl:col-span-6">
              <TrendsCard trend={data?.trend} />
            </div>
            <div className="xl:col-span-3">
              <ExpenditureCard expenditure={data?.expenditure} />
            </div>
            <div className="xl:col-span-3">
              <DepartmentCompliance departments={data?.departments} />
            </div>
          </div>

          <OperationalStatus operational={data?.operational} />

          <RecentActivity activity={data?.activity} wide />

          <p className="text-center text-2xs text-ink-muted">
            {data && `Generated ${formatDateTime(data.generatedAt)} · `}Figures are calculated from records captured in CHENGETA Compliance.
            {isDemonstrationMode && ' Demonstration data — no external integrations are connected in this environment.'}
          </p>
        </>
      )}
    </div>
  );
}
