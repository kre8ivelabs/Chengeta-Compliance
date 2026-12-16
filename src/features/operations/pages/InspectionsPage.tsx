import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import type { ColumnDef } from '@tanstack/react-table';
import { CalendarPlus, CheckCircle2, ClipboardCheck, RotateCcw, XCircle } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { StatTile } from '@/components/ui/StatTile';
import { Tabs } from '@/components/ui/Tabs';
import { ErrorState } from '@/components/ui/ErrorState';
import { DemoDataBadge } from '@/components/ui/DemoDataBadge';
import { DataTable } from '@/components/tables/DataTable';
import { useInspections, useRecordRows } from '@/hooks/useOperationsQueries';
import { usePermission } from '@/hooks/usePermission';
import { useTabParam } from '@/hooks/useTabParam';
import { INSPECTION_RESULT_LABEL, INSPECTION_RESULT_TONE, INSPECTION_STATUS_LABEL } from '@/constants/operationsLabels';
import { ROUTES } from '@/constants/routes';
import type { CorrectiveAction, InspectionView } from '@/types/operations';
import type { RecordRow } from '@/services/operationsService';
import { errorMessage } from '@/services/api/errors';
import { formatDate, formatDaysRemaining } from '@/utils/format';
import { toIsoDate } from '@/utils/dates';
import { RecordRegister } from '../components/RecordRegister';
import { RegulatoryNotice } from '../components/RegulatoryNotice';
import { BookInspectionModal, CancelInspectionModal, CompleteActionModal, OutcomeModal, type BookingPreset } from '../components/InspectionModals';

const TABS = ['schedule', 'actions', 'history', 'certificates'] as const;

const vehicleCell: ColumnDef<InspectionView> = {
  accessorKey: 'vehicleLabel',
  header: 'Vehicle',
  cell: ({ row }) => (
    <Link to={`${ROUTES.complianceProfiles}/${row.original.vehicleId}`} className="font-medium text-brand hover:underline">
      {row.original.vehicleLabel}
    </Link>
  ),
};

export default function InspectionsPage() {
  const [tab, setTab] = useTabParam(TABS, 'schedule');
  const inspections = useInspections();
  const certificates = useRecordRows(['roadworthiness']);
  const canWrite = usePermission('inspections.manage');
  const [booking, setBooking] = useState<BookingPreset | null>(null);
  const [outcome, setOutcome] = useState<InspectionView | null>(null);
  const [cancelling, setCancelling] = useState<InspectionView | null>(null);
  const [completing, setCompleting] = useState<{ inspection: InspectionView; actionId: string } | null>(null);

  const all = inspections.data ?? [];
  const scheduled = all.filter((i) => i.status === 'scheduled').sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));
  const history = all.filter((i) => i.status !== 'scheduled');
  // Latest completed inspection per vehicle decides whether a failure is still outstanding.
  const outstandingFailures = useMemo(() => {
    const latest = new Map<string, InspectionView>();
    for (const i of all.filter((x) => x.status === 'completed').sort((a, b) => (a.completedDate ?? '').localeCompare(b.completedDate ?? ''))) latest.set(i.vehicleId, i);
    return [...latest.values()].filter((i) => i.result === 'fail');
  }, [all]);
  const actions = useMemo(
    () => outstandingFailures.flatMap((i) => i.defects.map((d) => ({ ...d, inspection: i }))).sort((a, b) => Number(a.status === 'completed') - Number(b.status === 'completed') || a.dueDate.localeCompare(b.dueDate)),
    [outstandingFailures],
  );
  const bookedVehicles = new Set(scheduled.map((i) => i.vehicleId));
  const needsBooking = (certificates.data ?? []).filter((c) => c.daysRemaining <= 30 && c.vehicleId && !bookedVehicles.has(c.vehicleId));
  const today = toIsoDate(new Date());

  const scheduleColumns: ColumnDef<InspectionView>[] = [
    { accessorKey: 'scheduledDate', header: 'Date', cell: ({ row }) => <div className="whitespace-nowrap">{formatDate(row.original.scheduledDate)}<span className="block text-2xs text-ink-secondary">{formatDaysRemaining(row.original.daysUntil).replace('overdue', 'ago')}</span></div> },
    vehicleCell,
    { accessorKey: 'station', header: 'Station', meta: { className: 'hidden lg:table-cell' } },
    { accessorKey: 'bookingReference', header: 'Booking', cell: ({ row }) => <div><span className="font-mono text-xs">{row.original.bookingReference}</span>{row.original.reinspectionOfId && <Badge tone="warning" className="ml-1.5">Re-inspection</Badge>}</div> },
    {
      id: 'actions',
      header: '',
      enableSorting: false,
      meta: { align: 'right' },
      cell: ({ row }) =>
        canWrite && (
          <div className="flex justify-end gap-1.5">
            <Button size="sm" variant="secondary" leadingIcon={<ClipboardCheck className="h-3.5 w-3.5" />} disabled={row.original.scheduledDate > today} title={row.original.scheduledDate > today ? 'Available on or after the inspection date' : undefined} onClick={() => setOutcome(row.original)}>
              Record outcome
            </Button>
            <Button size="sm" variant="ghost" aria-label={`Cancel booking ${row.original.bookingReference}`} onClick={() => setCancelling(row.original)}>
              <XCircle className="h-3.5 w-3.5" />
            </Button>
          </div>
        ),
    },
  ];
  const historyColumns: ColumnDef<InspectionView>[] = [
    { id: 'date', accessorFn: (i) => i.completedDate ?? i.scheduledDate, header: 'Date', cell: ({ getValue }) => <span className="whitespace-nowrap">{formatDate(getValue<string>())}</span> },
    vehicleCell,
    { accessorKey: 'station', header: 'Station', meta: { className: 'hidden lg:table-cell' } },
    {
      id: 'outcome',
      header: 'Outcome',
      accessorFn: (i) => i.result ?? i.status,
      cell: ({ row }) => {
        const i = row.original;
        return i.result ? <Badge tone={INSPECTION_RESULT_TONE[i.result]}>{INSPECTION_RESULT_LABEL[i.result]}</Badge> : <Badge tone="outline">{INSPECTION_STATUS_LABEL[i.status]}</Badge>;
      },
    },
    { id: 'certificate', accessorFn: (i) => i.certificateReference ?? '', header: 'Certificate', cell: ({ getValue }) => <span className="font-mono text-xs">{getValue<string>() || '—'}</span> },
    { id: 'defects', accessorFn: (i) => i.defects.length, header: 'Defects', meta: { align: 'right', className: 'hidden md:table-cell' } },
    { id: 'note', accessorFn: (i) => i.history.at(-1)?.note ?? i.notes ?? '', header: 'Note', meta: { className: 'hidden xl:table-cell' }, cell: ({ getValue }) => <span className="text-ink-secondary">{getValue<string>()}</span> },
  ];
  type ActionRow = CorrectiveAction & { inspection: InspectionView };
  const actionColumns: ColumnDef<ActionRow>[] = [
    { accessorKey: 'description', header: 'Corrective action', cell: ({ row }) => <span className="min-w-[14rem] font-medium text-ink">{row.original.description}</span> },
    { id: 'vehicle', accessorFn: (a) => a.inspection.vehicleLabel, header: 'Vehicle' },
    { id: 'failed', accessorFn: (a) => a.inspection.completedDate ?? '', header: 'Failed on', meta: { className: 'hidden lg:table-cell' }, cell: ({ getValue }) => formatDate(getValue<string>()) },
    { accessorKey: 'dueDate', header: 'Due', cell: ({ row }) => <span className={row.original.status === 'open' && row.original.dueDate < today ? 'font-medium text-danger-text' : ''}>{formatDate(row.original.dueDate)}</span> },
    { accessorKey: 'assignee', header: 'Owner', meta: { className: 'hidden md:table-cell' }, cell: ({ getValue }) => getValue<string | null>() ?? <span className="text-ink-muted">Unassigned</span> },
    { accessorKey: 'status', header: 'Status', cell: ({ row }) => <Badge tone={row.original.status === 'completed' ? 'success' : 'warning'}>{row.original.status === 'completed' ? 'Completed' : 'Open'}</Badge> },
    {
      id: 'act',
      header: '',
      enableSorting: false,
      meta: { align: 'right' },
      cell: ({ row }) =>
        canWrite && row.original.status === 'open' ? (
          <Button size="sm" variant="secondary" leadingIcon={<CheckCircle2 className="h-3.5 w-3.5" />} onClick={() => setCompleting({ inspection: row.original.inspection, actionId: row.original.id })}>
            Complete
          </Button>
        ) : null,
    },
  ];

  if (inspections.error) return <ErrorState message={errorMessage(inspections.error)} onRetry={() => inspections.refetch()} />;

  return (
    <div className="space-y-5">
      <PageHeader
        title="VID & Roadworthiness"
        eyebrow={<DemoDataBadge />}
        description="Inspection bookings, outcomes, corrective actions and roadworthiness certificates."
        actions={
          canWrite && (
            <Button leadingIcon={<CalendarPlus className="h-4 w-4" />} onClick={() => setBooking({})}>
              Record booking
            </Button>
          )
        }
      />
      <RegulatoryNotice>Inspections are conducted and certified by the Vehicle Inspection Department. CHENGETA tracks your bookings and the outcomes VID issues; it does not approve inspections or issue certificates.</RegulatoryNotice>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Upcoming bookings" value={scheduled.length} onClick={() => setTab('schedule')} />
        <StatTile label="Certificates due, not booked" value={needsBooking.length} tone="warning" caption="Expiring within 30 days or expired" onClick={() => setTab('schedule')} />
        <StatTile label="Outstanding failures" value={outstandingFailures.length} tone="danger" caption="Awaiting a passed re-inspection" onClick={() => setTab('actions')} />
        <StatTile label="Open corrective actions" value={actions.filter((a) => a.status === 'open').length} tone="neutral" onClick={() => setTab('actions')} />
      </div>
      <Tabs
        label="Inspections"
        value={tab}
        onChange={setTab}
        items={[
          { value: 'schedule', label: 'Schedule', count: scheduled.length },
          { value: 'actions', label: 'Failures and actions', count: outstandingFailures.length || undefined },
          { value: 'history', label: 'History' },
          { value: 'certificates', label: 'Certificates', count: certificates.data?.length },
        ]}
      />
      <div id={`${tab}-panel`} role="tabpanel" className="space-y-4">
        {tab === 'schedule' && (
          <>
            <Card>
              <CardHeader title="Booked inspections" subtitle="Next first" />
              <DataTable data={scheduled} columns={scheduleColumns} loading={inspections.isLoading} caption="Booked inspections" getRowId={(i) => i.id} emptyTitle="No inspections booked" />
            </Card>
            <Card>
              <CardHeader title="Certificates due without a booking" subtitle="Roadworthiness certificates expiring within 30 days, or already expired, with no inspection booked." />
              <DataTable<RecordRow>
                data={needsBooking}
                loading={certificates.isLoading}
                caption="Certificates due without a booking"
                getRowId={(r) => r.id}
                emptyTitle="Every certificate due soon has a booking"
                columns={[
                  { accessorKey: 'subjectLabel', header: 'Vehicle' },
                  { accessorKey: 'reference', header: 'Certificate', cell: ({ getValue }) => <span className="font-mono text-xs">{getValue<string>()}</span> },
                  { accessorKey: 'expiryDate', header: 'Expiry', cell: ({ row }) => <div className="whitespace-nowrap">{formatDate(row.original.expiryDate)}<span className="block text-2xs text-ink-secondary">{formatDaysRemaining(row.original.daysRemaining)}</span></div> },
                  {
                    id: 'book',
                    header: '',
                    enableSorting: false,
                    meta: { align: 'right' },
                    cell: ({ row }) =>
                      canWrite && (
                        <Button size="sm" variant="secondary" leadingIcon={<CalendarPlus className="h-3.5 w-3.5" />} onClick={() => setBooking({ vehicleId: row.original.vehicleId!, station: row.original.details.testingStation })}>
                          Record booking
                        </Button>
                      ),
                  },
                ]}
              />
            </Card>
          </>
        )}
        {tab === 'actions' && (
          <>
            {outstandingFailures.length > 0 && (
              <Card>
                <CardHeader title="Failed inspections" subtitle="Each stays here until a re-inspection passes." />
                <ul className="divide-y divide-line">
                  {outstandingFailures.map((i) => {
                    const rebooked = scheduled.find((s) => s.reinspectionOfId === i.id || s.vehicleId === i.vehicleId);
                    return (
                      <li key={i.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-ink">{i.vehicleLabel}</p>
                          <p className="text-2xs text-ink-secondary">
                            Failed {formatDate(i.completedDate!)} at {i.station} · {i.openActions} of {i.defects.length} action{i.defects.length === 1 ? '' : 's'} open
                          </p>
                        </div>
                        {rebooked ? (
                          <Badge tone="brand">Re-inspection {formatDate(rebooked.scheduledDate)}</Badge>
                        ) : (
                          canWrite && (
                            <Button size="sm" variant="secondary" leadingIcon={<RotateCcw className="h-3.5 w-3.5" />} onClick={() => setBooking({ reinspectionOf: i })}>
                              Book re-inspection
                            </Button>
                          )
                        )}
                      </li>
                    );
                  })}
                </ul>
              </Card>
            )}
            <Card>
              <CardHeader title="Corrective actions" subtitle="From the defects listed on failed inspections." />
              <DataTable data={actions} columns={actionColumns} loading={inspections.isLoading} caption="Corrective actions" getRowId={(a) => a.id} emptyTitle="No corrective actions outstanding" />
            </Card>
          </>
        )}
        {tab === 'history' && (
          <Card>
            <DataTable data={history} columns={historyColumns} loading={inspections.isLoading} caption="Inspection history" getRowId={(i) => i.id} initialSorting={[{ id: 'date', desc: true }]} />
          </Card>
        )}
        {tab === 'certificates' && (
          <RecordRegister rows={certificates.data} loading={certificates.isLoading} error={certificates.error} onRetry={() => certificates.refetch()} caption="Roadworthiness certificates" noun="certificates" exportName="roadworthiness-certificates" />
        )}
      </div>
      <BookInspectionModal key={booking ? JSON.stringify({ v: booking.vehicleId, r: booking.reinspectionOf?.id }) : 'none'} preset={booking} onClose={() => setBooking(null)} />
      <OutcomeModal key={outcome?.id ?? 'none'} inspection={outcome} onClose={() => setOutcome(null)} />
      <CancelInspectionModal key={cancelling?.id ?? 'none-c'} inspection={cancelling} onClose={() => setCancelling(null)} />
      <CompleteActionModal key={completing?.actionId ?? 'none-a'} target={completing} onClose={() => setCompleting(null)} />
    </div>
  );
}
