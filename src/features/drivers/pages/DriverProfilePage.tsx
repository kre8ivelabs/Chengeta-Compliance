import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ArrowLeft, CarFront, Pencil, Plus, Unlink } from 'lucide-react';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Button, buttonClasses } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Avatar } from '@/components/ui/Avatar';
import { Tabs } from '@/components/ui/Tabs';
import { Skeleton } from '@/components/ui/Skeleton';
import { ErrorState } from '@/components/ui/ErrorState';
import { EmptyState } from '@/components/ui/EmptyState';
import { DemoDataBadge } from '@/components/ui/DemoDataBadge';
import { DescriptionList } from '@/components/ui/DescriptionList';
import { AuditTimeline } from '@/components/ui/AuditTimeline';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { useToast } from '@/components/feedback/ToastProvider';
import { DocumentsPanel } from '@/features/documents/components/DocumentsPanel';
import { CategoryCards } from '@/features/compliance/components/CategoryCards';
import { RecordsTable } from '@/features/compliance/components/RecordsTable';
import { UpdateRecordModal, type RecordTarget } from '@/features/compliance/components/UpdateRecordModal';
import { useAssignVehicle, useDriver, useDriverActivity, useDriverDocuments, useDriverEvaluation, useDriverRecords } from '@/hooks/useFleetQueries';
import { useFeatureEntitlement, usePermission } from '@/hooks/usePermission';
import { usePageCrumb } from '@/hooks/usePageCrumb';
import { useTabParam } from '@/hooks/useTabParam';
import { isDemonstrationMode } from '@/config/env';
import { ROUTES } from '@/constants/routes';
import { COMPLIANCE_CATEGORY_LABEL, DRIVER_STATUS_LABEL, LICENCE_CLASS_LABEL, REQUIREMENT_LEVEL_LABEL } from '@/constants/labels';
import { visibleRequirements } from '@/features/compliance/utils';
import { VerifyRecordModal } from '@/features/compliance/components/VerifyRecordModal';
import type { ComplianceRecordView } from '@/types/records';
import { ApiError, errorMessage } from '@/services/api/errors';
import { formatDate } from '@/utils/format';
import { DriverFormModal } from '../components/DriverFormModal';
import { AssignVehicleModal } from '../components/AssignVehicleModal';
import { DRIVER_STATUS_TONE } from '../constants';
import { AssignmentHistory } from '../components/AssignmentHistory';
import { DriverFinesTab } from '@/features/fines/components/DriverFinesTab';

const TABS = ['overview', 'licences', 'documents', 'vehicles', 'fines', 'activity'] as const;
type Tab = (typeof TABS)[number];
const TAB_LABEL: Record<Tab, string> = { overview: 'Overview', licences: 'Licences & certificates', documents: 'Documents', vehicles: 'Vehicles', fines: 'Traffic fines', activity: 'Activity' };

export default function DriverProfilePage() {
  const { driverId } = useParams();
  const driver = useDriver(driverId);
  const records = useDriverRecords(driverId);
  const evaluation = useDriverEvaluation(driverId);
  const documents = useDriverDocuments(driverId);
  const activity = useDriverActivity(driverId);
  const canWrite = usePermission('drivers.update');
  const canAssign = usePermission('drivers.assign');
  const assign = useAssignVehicle();
  const { notify } = useToast();
  // The driver's fines view is driver attribution: Professional plan and above, with the fines module.
  const fines = useFeatureEntitlement('fine_driver_attribution');
  const tabs = TABS.filter((t) => t !== 'fines' || fines.canOpen);
  const [tab, setTab] = useTabParam(tabs, 'overview');
  const [editOpen, setEditOpen] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [unassign, setUnassign] = useState<{ id: string; fleetNumber: string } | null>(null);
  const [target, setTarget] = useState<RecordTarget | null>(null);
  const [review, setReview] = useState<ComplianceRecordView | null>(null);
  const d = driver.data;
  usePageCrumb(d?.fullName);

  const current = useMemo(() => (records.data ?? []).filter((r) => r.current), [records.data]);
  const history = useMemo(() => (records.data ?? []).filter((r) => !r.current), [records.data]);

  if (driver.isLoading) return <Skeleton className="h-[420px]" />;
  if (driver.error || !d) {
    const notFound = driver.error instanceof ApiError && driver.error.status === 404;
    return notFound ? (
      <EmptyState
        title="Driver not found"
        action={
          <Link to={ROUTES.drivers} className={buttonClasses('secondary', 'sm')}>
            Back to Drivers
          </Link>
        }
      />
    ) : (
      <ErrorState message={errorMessage(driver.error)} onRetry={() => driver.refetch()} />
    );
  }

  const confirmUnassign = async () => {
    if (!unassign) return;
    try {
      await assign.mutateAsync({ driverId: null, vehicleId: unassign.id });
      notify({ tone: 'success', title: 'Vehicle unassigned', description: `${d.fullName} no longer drives ${unassign.fleetNumber}.` });
    } catch (err) {
      notify({ tone: 'error', title: 'Could not unassign the vehicle', description: errorMessage(err) });
    }
    setUnassign(null);
  };

  return (
    <div className="space-y-5">
      <Link to={ROUTES.drivers} className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary hover:text-brand">
        <ArrowLeft className="h-3.5 w-3.5" /> Drivers
      </Link>
      <Card className="overflow-hidden">
        <div className="flex flex-col gap-4 p-5 md:flex-row md:items-center">
          <Avatar name={d.fullName} size="lg" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold text-ink">{d.fullName}</h1>
              {isDemonstrationMode && <DemoDataBadge />}
            </div>
            <p className="mt-1 text-sm text-ink-secondary">
              {d.employeeNumber} · {d.department} · {d.branch}
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <Badge tone={DRIVER_STATUS_TONE[d.status]} dot>
                {DRIVER_STATUS_LABEL[d.status]}
              </Badge>
              <StatusBadge status={d.complianceStatus} />
            </div>
          </div>
          {canWrite && (
            <Button leadingIcon={<Pencil className="h-4 w-4" />} onClick={() => setEditOpen(true)}>
              Edit driver
            </Button>
          )}
        </div>
        <Tabs
          label="Driver profile sections"
          value={tab}
          onChange={setTab}
          className="px-5"
          items={tabs.map((t) => ({
            value: t,
            label: TAB_LABEL[t],
            count: t === 'documents' ? documents.data?.length : t === 'vehicles' ? d.assignedVehicles.length : undefined,
          }))}
        />
      </Card>

      <div role="tabpanel" aria-label={TAB_LABEL[tab]}>
        {tab === 'overview' && (
          <div className="grid items-start gap-5 xl:grid-cols-3">
            <div className="space-y-5 xl:col-span-2">
              <Card>
                <CardHeader title="Personal and contact" />
                <CardBody>
                  <DescriptionList
                    columns={3}
                    items={[
                      { label: 'First name', value: d.firstName },
                      { label: 'Surname', value: d.lastName },
                      { label: 'Phone', value: d.phone && <a href={`tel:${d.phone.replace(/\s/g, '')}`} className="text-brand hover:underline">{d.phone}</a> },
                      { label: 'Email', value: d.email && <a href={`mailto:${d.email}`} className="text-brand hover:underline">{d.email}</a> },
                    ]}
                  />
                </CardBody>
              </Card>
              <Card>
                <CardHeader title="Employment and licence" />
                <CardBody>
                  <DescriptionList
                    columns={3}
                    items={[
                      { label: 'Employee number', value: d.employeeNumber },
                      { label: 'Department', value: d.department },
                      { label: 'Branch or depot', value: d.branch },
                      { label: 'Hire date', value: d.hireDate && formatDate(d.hireDate) },
                      { label: 'Licence number', value: <span className="font-mono">{d.licenceNumber}</span> },
                      { label: 'Licence classes', value: d.licenceClasses.map((c) => LICENCE_CLASS_LABEL[c]).join('; ') },
                    ]}
                  />
                  {d.notes && <p className="mt-4 whitespace-pre-line border-t border-line pt-4 text-sm text-ink">{d.notes}</p>}
                </CardBody>
              </Card>
            </div>
            <Card>
              <CardHeader title="Licences and certificates" actions={<Button size="sm" variant="link" onClick={() => setTab('licences')}>View all</Button>} />
              <CardBody className="space-y-3">
                {records.data && evaluation.data ? (
                  visibleRequirements(evaluation.data).map((req) => {
                    const r = current.find((x) => x.category === req.category);
                    return (
                      <div key={req.category} className="flex items-center justify-between gap-3 text-sm">
                        <span className="text-ink">
                          {COMPLIANCE_CATEGORY_LABEL[req.category]}
                          {req.level !== 'required' && <span className="ml-1 text-2xs text-ink-secondary">({REQUIREMENT_LEVEL_LABEL[req.level].toLowerCase()})</span>}
                        </span>
                        {r ? (
                          <span className="flex items-center gap-2">
                            <span className="text-xs text-ink-secondary">{formatDate(r.expiryDate)}</span>
                            <StatusBadge status={req.status} />
                          </span>
                        ) : req.level === 'required' ? (
                          <StatusBadge status="missing" />
                        ) : (
                          <Badge tone="outline">Not held</Badge>
                        )}
                      </div>
                    );
                  })
                ) : (
                  <Skeleton className="h-24" />
                )}
              </CardBody>
            </Card>
          </div>
        )}

        {tab === 'licences' && (
          <div className="space-y-5">
            {records.data && evaluation.data ? (
              <CategoryCards requirements={visibleRequirements(evaluation.data)} current={current} driverId={d.id} onUpdate={setTarget} onReview={setReview} />
            ) : (
              <Skeleton className="h-40" />
            )}
            <Card>
              <CardHeader title="History" subtitle="Earlier licences and certificates are kept when a renewal is recorded." />
              <RecordsTable records={history} loading={!records.data} history caption={`Licence and certificate history for ${d.fullName}`} />
            </Card>
          </div>
        )}

        {tab === 'documents' && (
          <DocumentsPanel
            documents={documents.data}
            isLoading={documents.isLoading}
            error={documents.error}
            onRetry={() => documents.refetch()}
            subjectLabel={d.fullName}
            driverId={d.id}
            categories={['driver_licence', 'driver_certificate', 'other']}
          />
        )}

        {tab === 'vehicles' && (
          <Card>
            <CardHeader
              title="Assigned vehicles"
              actions={
                canAssign && d.status === 'active' ? (
                  <Button size="sm" leadingIcon={<Plus className="h-3.5 w-3.5" />} onClick={() => setAssignOpen(true)}>
                    Assign vehicle
                  </Button>
                ) : undefined
              }
            />
            <CardBody>
              {d.status !== 'active' && <p className="mb-3 text-xs text-ink-secondary">Only active drivers can be assigned vehicles.</p>}
              {d.assignedVehicles.length === 0 ? (
                <EmptyState title="No vehicles assigned" icon={<CarFront className="h-5 w-5" />} />
              ) : (
                <ul className="divide-y divide-line/70">
                  {d.assignedVehicles.map((v) => (
                    <li key={v.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                      <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-light text-brand">
                        <CarFront className="h-4 w-4" aria-hidden />
                      </span>
                      <div className="min-w-0 flex-1">
                        <Link to={`${ROUTES.vehicles}/${v.id}`} className="text-sm font-semibold text-brand hover:underline">
                          {v.fleetNumber}
                        </Link>
                        <p className="font-mono text-2xs text-ink-secondary">{v.registration}</p>
                      </div>
                      {canAssign && (
                        <Button size="sm" variant="secondary" leadingIcon={<Unlink className="h-3.5 w-3.5" />} onClick={() => setUnassign(v)}>
                          Unassign
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>
        )}
        {tab === 'vehicles' && (
          <div className="mt-5">
            <AssignmentHistory driverId={d.id} />
          </div>
        )}

        {tab === 'fines' && fines.canOpen && <DriverFinesTab driverId={d.id} />}

        {tab === 'activity' && (
          <Card>
            <CardHeader title="Activity" />
            <CardBody>
              <AuditTimeline events={activity.data} subject="this driver" perspective="driver" />
            </CardBody>
          </Card>
        )}
      </div>

      <DriverFormModal open={editOpen} onClose={() => setEditOpen(false)} driver={d} />
      <AssignVehicleModal open={assignOpen} onClose={() => setAssignOpen(false)} driver={d} />
      <ConfirmDialog
        open={!!unassign}
        title="Unassign vehicle?"
        message={unassign ? `${d.fullName} will no longer be the assigned driver of ${unassign.fleetNumber}.` : ''}
        confirmLabel="Unassign"
        tone="danger"
        loading={assign.isPending}
        onConfirm={confirmUnassign}
        onCancel={() => setUnassign(null)}
      />
      <UpdateRecordModal target={target} subjectLabel={`${d.fullName} (${d.employeeNumber})`} onClose={() => setTarget(null)} />
      <VerifyRecordModal record={review} onClose={() => setReview(null)} />
    </div>
  );
}
