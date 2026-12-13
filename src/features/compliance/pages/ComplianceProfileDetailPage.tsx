import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { ArrowLeft, CarFront } from 'lucide-react';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { buttonClasses } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Skeleton';
import { ErrorState } from '@/components/ui/ErrorState';
import { EmptyState } from '@/components/ui/EmptyState';
import { DemoDataBadge } from '@/components/ui/DemoDataBadge';
import { AuditTimeline } from '@/components/ui/AuditTimeline';
import { useToast } from '@/components/feedback/ToastProvider';
import { useVehicle, useVehicleActivity, useVehicleRecords } from '@/hooks/useFleetQueries';
import { usePageCrumb } from '@/hooks/usePageCrumb';
import { isDemonstrationMode } from '@/config/env';
import { ROUTES } from '@/constants/routes';
import { requiredVehicleCategories } from '@/constants/requirements';
import { ApiError, errorMessage } from '@/services/api/errors';
import { formatDateTime } from '@/utils/format';
import { ComplianceScoreCard } from '../components/ComplianceScoreCard';
import { CategoryCards } from '../components/CategoryCards';
import { OutstandingList } from '../components/OutstandingList';
import { ExpiryTimeline } from '../components/ExpiryTimeline';
import { RecordsTable } from '../components/RecordsTable';
import { UpdateRecordModal, type RecordTarget } from '../components/UpdateRecordModal';
import { outstandingRequirements, statusCounts } from '../utils';

export default function ComplianceProfileDetailPage() {
  const { vehicleId } = useParams();
  const [params, setParams] = useSearchParams();
  const vehicle = useVehicle(vehicleId);
  const records = useVehicleRecords(vehicleId);
  const activity = useVehicleActivity(vehicleId);
  const { notify } = useToast();
  const [target, setTarget] = useState<RecordTarget | null>(null);
  const v = vehicle.data;
  usePageCrumb(v?.fleetNumber);

  const required = useMemo(() => (v ? requiredVehicleCategories(v.type) : []), [v]);
  const current = useMemo(() => (records.data ?? []).filter((r) => r.current), [records.data]);
  const history = useMemo(() => (records.data ?? []).filter((r) => !r.current), [records.data]);
  const outstanding = useMemo(() => outstandingRequirements(current, required), [current, required]);
  const complianceEvents = useMemo(() => (activity.data ?? []).filter((e) => e.entity === 'record' || e.entity === 'document'), [activity.data]);

  // Deep link from the dashboard: ?record=<id> opens the update form for that record.
  const recordParam = params.get('record');
  useEffect(() => {
    if (!recordParam || !records.data) return;
    const rec = records.data.find((r) => r.id === recordParam);
    if (rec?.current) setTarget({ record: rec });
    else if (rec) {
      const latest = records.data.find((r) => r.current && r.category === rec.category);
      if (latest) setTarget({ record: latest });
      notify({ tone: 'info', title: 'That record has been renewed', description: 'Showing the current record instead.' });
    }
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        n.delete('record');
        return n;
      },
      { replace: true },
    );
  }, [recordParam, records.data, setParams, notify]);

  if (vehicle.isLoading) return <Skeleton className="h-[480px]" />;
  if (vehicle.error || !v) {
    const notFound = vehicle.error instanceof ApiError && vehicle.error.status === 404;
    return notFound ? (
      <EmptyState
        title="Compliance profile not found"
        action={
          <Link to={ROUTES.complianceProfiles} className={buttonClasses('secondary', 'sm')}>
            Back to Compliance Profiles
          </Link>
        }
      />
    ) : (
      <ErrorState message={errorMessage(vehicle.error)} onRetry={() => vehicle.refetch()} />
    );
  }

  const subject = `${v.fleetNumber} · ${v.registration}`;
  const lastUpdated = [v.updatedAt, ...current.map((r) => r.updatedAt)].sort().at(-1);

  return (
    <div className="space-y-5">
      <Link to={ROUTES.complianceProfiles} className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary hover:text-brand">
        <ArrowLeft className="h-3.5 w-3.5" /> Compliance Profiles
      </Link>

      <Card>
        <div className="flex flex-col gap-5 p-5 lg:flex-row lg:items-center">
          <div className="min-w-0 lg:w-72">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold text-ink">{v.fleetNumber}</h1>
              <span className="rounded-md bg-workspace px-2 py-0.5 font-mono text-xs">{v.registration}</span>
            </div>
            <p className="mt-1 text-sm text-ink-secondary">
              {v.make} {v.model} · {v.department}
            </p>
            {lastUpdated && <p className="mt-1 text-2xs text-ink-muted">Last updated {formatDateTime(lastUpdated)}</p>}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Link to={`${ROUTES.vehicles}/${v.id}`} className={buttonClasses('secondary', 'sm')}>
                <CarFront className="h-3.5 w-3.5" /> Vehicle profile
              </Link>
              {isDemonstrationMode && <DemoDataBadge />}
            </div>
          </div>
          <div className="flex-1 border-line lg:border-l lg:pl-6">
            {records.data ? <ComplianceScoreCard score={v.complianceScore} status={v.complianceStatus} counts={statusCounts(current)} size="lg" /> : <Skeleton className="h-24" />}
          </div>
        </div>
      </Card>

      <section aria-labelledby="cp-categories" className="space-y-3">
        <h2 id="cp-categories" className="text-sm font-semibold text-ink">
          Compliance categories
        </h2>
        {records.data ? <CategoryCards required={required} current={current} vehicleId={v.id} onUpdate={setTarget} /> : <Skeleton className="h-40" />}
      </section>

      <div className="grid items-start gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Outstanding requirements" subtitle={`${outstanding.length} item${outstanding.length === 1 ? ' needs' : 's need'} attention`} />
          <CardBody>{records.data ? <OutstandingList items={outstanding} onUpdate={setTarget} vehicleId={v.id} /> : <Skeleton className="h-24" />}</CardBody>
        </Card>
        <Card>
          <CardHeader title="Expiry timeline" subtitle="Next due first" />
          <CardBody>{records.data ? <ExpiryTimeline records={current} /> : <Skeleton className="h-32" />}</CardBody>
        </Card>
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Renewal history" subtitle="Superseded records are kept for audit." />
          <RecordsTable
            records={history}
            loading={!records.data}
            history
            caption={`Renewal history for ${v.fleetNumber}`}
          />
        </Card>
        <Card>
          <CardHeader title="Audit history" subtitle="Record and document changes" />
          <CardBody className="max-h-[520px] overflow-y-auto">
            <AuditTimeline events={activity.data ? complianceEvents : undefined} subject="this vehicle" />
          </CardBody>
        </Card>
      </div>

      <UpdateRecordModal target={target} subjectLabel={subject} onClose={() => setTarget(null)} />
    </div>
  );
}
