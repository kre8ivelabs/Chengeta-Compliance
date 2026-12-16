import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ArrowLeft, Pencil, ShieldCheck } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Button, buttonClasses } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { OperationalBadge } from '@/components/ui/OperationalBadge';
import { Tabs } from '@/components/ui/Tabs';
import { Skeleton } from '@/components/ui/Skeleton';
import { ErrorState } from '@/components/ui/ErrorState';
import { EmptyState } from '@/components/ui/EmptyState';
import { DemoDataBadge } from '@/components/ui/DemoDataBadge';
import { AuditTimeline } from '@/components/ui/AuditTimeline';
import { CardBody, CardHeader } from '@/components/ui/Card';
import { DocumentsPanel } from '@/features/documents/components/DocumentsPanel';
import { UpdateRecordModal, type RecordTarget } from '@/features/compliance/components/UpdateRecordModal';
import { useVehicle, useVehicleActivity, useVehicleDocuments, useVehicleEvaluation, useVehicleRecords } from '@/hooks/useFleetQueries';
import { usePermission } from '@/hooks/usePermission';
import { usePageCrumb } from '@/hooks/usePageCrumb';
import { useTabParam } from '@/hooks/useTabParam';
import { isDemonstrationMode } from '@/config/env';
import { ROUTES } from '@/constants/routes';
import { ApiError, errorMessage } from '@/services/api/errors';
import { VehicleFormModal } from '../components/VehicleFormModal';
import { AssignDriverModal } from '../components/AssignDriverModal';
import { AssignmentHistory } from '@/features/drivers/components/AssignmentHistory';
import { ComplianceTab, InsuranceTab, InspectionsTab, OverviewTab, PermitsTab } from '../components/VehicleProfileTabs';

const TABS = ['overview', 'compliance', 'documents', 'insurance', 'inspections', 'permits', 'activity'] as const;
type Tab = (typeof TABS)[number];
const TAB_LABEL: Record<Tab, string> = {
  overview: 'Overview',
  compliance: 'Compliance',
  documents: 'Documents',
  insurance: 'Insurance',
  inspections: 'Inspections',
  permits: 'Permits',
  activity: 'Activity',
};

export default function VehicleProfilePage() {
  const { vehicleId } = useParams();
  const vehicle = useVehicle(vehicleId);
  const records = useVehicleRecords(vehicleId);
  const documents = useVehicleDocuments(vehicleId);
  const activity = useVehicleActivity(vehicleId);
  const canWrite = usePermission('vehicles.update');
  const [tab, setTab] = useTabParam(TABS, 'overview');
  const [editOpen, setEditOpen] = useState(false);
  const [driverOpen, setDriverOpen] = useState(false);
  const [target, setTarget] = useState<RecordTarget | null>(null);
  const v = vehicle.data;
  usePageCrumb(v?.fleetNumber);

  const evaluation = useVehicleEvaluation(vehicleId);
  const required = useMemo(() => (evaluation.data?.items ?? []).filter((i) => i.level === 'required').map((i) => i.category), [evaluation.data]);

  if (vehicle.isLoading) {
    return (
      <div className="space-y-5">
        <Skeleton className="h-32" />
        <Skeleton className="h-96" />
      </div>
    );
  }
  if (vehicle.error || !v) {
    const notFound = vehicle.error instanceof ApiError && vehicle.error.status === 404;
    return notFound ? (
      <EmptyState
        title="Vehicle not found"
        description="It may have been removed, or it belongs to another organisation."
        action={
          <Link to={ROUTES.vehicles} className={buttonClasses('secondary', 'sm')}>
            Back to Vehicle Register
          </Link>
        }
      />
    ) : (
      <ErrorState message={errorMessage(vehicle.error)} onRetry={() => vehicle.refetch()} />
    );
  }

  const subject = `${v.fleetNumber} · ${v.registration}`;
  const tabProps = { vehicle: v, records: records.data, required, evaluation: evaluation.data, onUpdate: setTarget };
  const docCount = documents.data?.length;

  return (
    <div className="space-y-5">
      <Link to={ROUTES.vehicles} className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary hover:text-brand">
        <ArrowLeft className="h-3.5 w-3.5" /> Vehicle Register
      </Link>

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-4 p-5 md:flex-row md:items-center">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold text-ink">{v.fleetNumber}</h1>
              <span className="rounded-md bg-workspace px-2 py-0.5 font-mono text-xs text-ink">{v.registration}</span>
              {isDemonstrationMode && <DemoDataBadge />}
            </div>
            <p className="mt-1 text-sm text-ink-secondary">
              {v.year} {v.make} {v.model} · {v.type} · {v.department}
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <StatusBadge status={v.complianceStatus} />
              <OperationalBadge status={v.operationalStatus} />
              <span className="text-xs text-ink-secondary">Score {v.complianceScore}%</span>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link to={`${ROUTES.complianceProfiles}/${v.id}`} className={buttonClasses('secondary', 'md')}>
              <ShieldCheck className="h-4 w-4" /> Compliance profile
            </Link>
            {canWrite && (
              <Button leadingIcon={<Pencil className="h-4 w-4" />} onClick={() => setEditOpen(true)}>
                Edit vehicle
              </Button>
            )}
          </div>
        </div>
        <Tabs
          label="Vehicle profile sections"
          value={tab}
          onChange={setTab}
          className="px-5"
          items={TABS.map((t) => ({ value: t, label: TAB_LABEL[t], count: t === 'documents' ? docCount : undefined }))}
        />
      </Card>

      <div role="tabpanel" aria-label={TAB_LABEL[tab]}>
        {tab === 'overview' && (
          <div className="space-y-5">
            <OverviewTab {...tabProps} activity={activity.data} onChangeDriver={() => setDriverOpen(true)} />
            {tabProps.vehicle.type !== 'Trailer' && <AssignmentHistory vehicleId={tabProps.vehicle.id} />}
          </div>
        )}
        {tab === 'compliance' && <ComplianceTab {...tabProps} />}
        {tab === 'documents' && (
          <DocumentsPanel
            documents={documents.data}
            isLoading={documents.isLoading}
            error={documents.error}
            onRetry={() => documents.refetch()}
            subjectLabel={subject}
            vehicleId={v.id}
            categories={['licence_disc', 'insurance_cover_note', 'insurance_policy', 'inspection_certificate', 'permit', 'payment_receipt', 'vehicle_record', 'other']}
          />
        )}
        {tab === 'insurance' && <InsuranceTab {...tabProps} />}
        {tab === 'inspections' && <InspectionsTab {...tabProps} />}
        {tab === 'permits' && <PermitsTab {...tabProps} />}
        {tab === 'activity' && (
          <Card>
            <CardHeader title="Activity" subtitle="Every change to this vehicle and its records." />
            <CardBody>
              <AuditTimeline events={activity.data} subject="this vehicle" />
            </CardBody>
          </Card>
        )}
      </div>

      <VehicleFormModal open={editOpen} onClose={() => setEditOpen(false)} vehicle={v} />
      <AssignDriverModal open={driverOpen} onClose={() => setDriverOpen(false)} vehicle={v} />
      <UpdateRecordModal target={target} subjectLabel={subject} onClose={() => setTarget(null)} />
    </div>
  );
}
