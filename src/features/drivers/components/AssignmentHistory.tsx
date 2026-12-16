import { useState } from 'react';
import { Link } from 'react-router';
import { History, Plus } from 'lucide-react';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Skeleton } from '@/components/ui/Skeleton';
import { Modal } from '@/components/ui/Modal';
import { FormField } from '@/components/forms/FormField';
import { Input } from '@/components/forms/Input';
import { Select } from '@/components/forms/Select';
import { Checkbox } from '@/components/forms/Checkbox';
import { Textarea } from '@/components/forms/Textarea';
import { useToast } from '@/components/feedback/ToastProvider';
import { useDrivers, useVehicles } from '@/hooks/useFleetQueries';
import { useConfirmAssignmentStart, useDriverAssignments, useEndAssignment, useRecordAssignment, useVehicleAssignments, useVoidAssignment } from '@/hooks/useFineQueries';
import { usePermission } from '@/hooks/usePermission';
import { ROUTES } from '@/constants/routes';
import { FINE_LOCAL_OFFSET, FINE_LOCAL_ZONE_LABEL, localDateTime } from '@/domain/fineAttribution';
import type { VehicleAssignmentView } from '@/types/fleet';
import { errorMessage } from '@/services/api/errors';

/** A local (Central Africa Time) datetime-local value as an ISO instant. */
const toInstant = (local: string) => (local ? new Date(`${local}:00${FINE_LOCAL_OFFSET}`).toISOString() : null);

type Edit = { kind: 'new' } | { kind: 'end' | 'void' | 'confirm'; a: VehicleAssignmentView };

/**
 * Who drove the vehicle, and when. Periods are never deleted: changing the
 * driver ends one and starts another, and a mistake is voided with a reason.
 * Traffic notices are matched to the driver assigned at the offence time.
 */
export function AssignmentHistory({ vehicleId, driverId }: { vehicleId?: string; driverId?: string }) {
  const byVehicle = useVehicleAssignments(vehicleId);
  const byDriver = useDriverAssignments(vehicleId ? undefined : driverId);
  const q = vehicleId ? byVehicle : byDriver;
  const canAssign = usePermission('drivers.assign');
  const [edit, setEdit] = useState<Edit | null>(null);
  const rows = q.data ?? [];
  return (
    <Card>
      <CardHeader
        title="Assignment history"
        subtitle={`Used to match traffic notices to the driver at the offence time. Times in ${FINE_LOCAL_ZONE_LABEL}.`}
        actions={
          canAssign ? (
            <Button size="sm" variant="secondary" leadingIcon={<Plus className="h-3.5 w-3.5" />} onClick={() => setEdit({ kind: 'new' })}>
              Record past assignment
            </Button>
          ) : undefined
        }
      />
      <CardBody>
        {q.isLoading && <Skeleton className="h-24" />}
        {q.error && <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />}
        {q.data && rows.length === 0 && <EmptyState title="No assignment history yet" icon={<History className="h-5 w-5" />} description="Record past assignments from dispatch logs or trip sheets so older notices can be matched." />}
        {rows.length > 0 && (
          <ul className="divide-y divide-line/70">
            {rows.map((a) => (
              <li key={a.id} className={`flex flex-wrap items-start gap-3 py-3 first:pt-0 last:pb-0 ${a.status === 'void' ? 'opacity-60' : ''}`}>
                <div className="min-w-0 flex-1 text-xs">
                  <p className="text-sm text-ink">
                    {vehicleId ? (
                      <Link className="font-medium text-brand hover:underline" to={`${ROUTES.drivers}/${a.driverId}`}>
                        {a.driverName}
                      </Link>
                    ) : (
                      <Link className="font-medium text-brand hover:underline" to={`${ROUTES.vehicles}/${a.vehicleId}`}>
                        {a.vehicleLabel}
                      </Link>
                    )}
                  </p>
                  <p className="text-ink-secondary">
                    {localDateTime(a.startsAt)} to {a.endsAt ? localDateTime(a.endsAt) : 'now'}
                    {a.reason && ` · ${a.reason}`}
                  </p>
                  <p className="text-2xs text-ink-secondary">
                    Recorded by {a.assignedBy}
                    {a.endedBy && a.status !== 'void' && ` · ended by ${a.endedBy}${a.endReason ? ` (${a.endReason})` : ''}`}
                    {a.status === 'void' && ` · voided: ${a.history.find((h) => h.action === 'voided')?.note ?? ''}`}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge tone={a.status === 'active' ? 'success' : a.status === 'void' ? 'outline' : 'neutral'}>{a.status === 'active' ? 'Current' : a.status === 'ended' ? 'Ended' : 'Void'}</Badge>
                  {!a.exclusive && <Badge tone="outline">Shared</Badge>}
                  {a.evidence === 'inferred' && <Badge tone="warning">Start assumed</Badge>}
                  {canAssign && a.status === 'active' && (
                    <Button size="sm" variant="ghost" onClick={() => setEdit({ kind: 'end', a })}>
                      End
                    </Button>
                  )}
                  {canAssign && a.evidence === 'inferred' && a.status !== 'void' && (
                    <Button size="sm" variant="ghost" onClick={() => setEdit({ kind: 'confirm', a })}>
                      Confirm start
                    </Button>
                  )}
                  {canAssign && a.status !== 'void' && (
                    <Button size="sm" variant="ghost" onClick={() => setEdit({ kind: 'void', a })}>
                      Void
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardBody>
      {edit && <AssignmentModal edit={edit} vehicleId={vehicleId} driverId={driverId} onClose={() => setEdit(null)} />}
    </Card>
  );
}

function AssignmentModal({ edit, vehicleId, driverId, onClose }: { edit: Edit; vehicleId?: string; driverId?: string; onClose: () => void }) {
  const vehicles = useVehicles();
  const drivers = useDrivers();
  const record = useRecordAssignment();
  const end = useEndAssignment();
  const voidIt = useVoidAssignment();
  const confirm = useConfirmAssignmentStart();
  const { notify } = useToast();
  const [v, setV] = useState({ vehicleId: vehicleId ?? '', driverId: driverId ?? '', startsAt: '', endsAt: '', shared: false, reason: '' });
  const [error, setError] = useState<string | null>(null);
  const set = (p: Partial<typeof v>) => setV((s) => ({ ...s, ...p }));
  const pending = record.isPending || end.isPending || voidIt.isPending || confirm.isPending;
  const title = edit.kind === 'new' ? 'Record a past assignment' : edit.kind === 'end' ? 'End assignment' : edit.kind === 'void' ? 'Void assignment' : 'Confirm the start date';
  const submit = async () => {
    setError(null);
    try {
      if (edit.kind === 'new') await record.mutateAsync({ vehicleId: v.vehicleId, input: { driverId: v.driverId, startsAt: toInstant(v.startsAt)!, endsAt: toInstant(v.endsAt), exclusive: !v.shared, reason: v.reason.trim() } });
      if (edit.kind === 'end') await end.mutateAsync({ vehicleId: edit.a.vehicleId, id: edit.a.id, endsAt: toInstant(v.endsAt), reason: v.reason.trim() });
      if (edit.kind === 'void') await voidIt.mutateAsync({ vehicleId: edit.a.vehicleId, id: edit.a.id, reason: v.reason.trim() });
      if (edit.kind === 'confirm') await confirm.mutateAsync({ vehicleId: edit.a.vehicleId, id: edit.a.id, startsAt: toInstant(v.startsAt)!, reason: v.reason.trim() });
      notify({ tone: 'success', title: 'Assignment history updated', description: 'Traffic notices for this vehicle were matched again. Reviewer decisions were kept.' });
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const disabled =
    pending ||
    (edit.kind === 'new' && (!v.vehicleId || !v.driverId || !v.startsAt || v.reason.trim().length < 3)) ||
    (edit.kind === 'void' && v.reason.trim().length < 10) ||
    (edit.kind === 'confirm' && (!v.startsAt || v.reason.trim().length < 3));
  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      description={edit.kind === 'new' ? `From dispatch logs, trip sheets or rosters. Times in ${FINE_LOCAL_ZONE_LABEL}.` : `${edit.a.driverName} · ${edit.a.vehicleLabel}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant={edit.kind === 'void' ? 'danger' : 'primary'} loading={pending} disabled={disabled} onClick={() => void submit()}>
            {edit.kind === 'new' ? 'Record assignment' : edit.kind === 'end' ? 'End assignment' : edit.kind === 'void' ? 'Void assignment' : 'Confirm start'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {edit.kind === 'new' && (
          <div className="grid gap-4 sm:grid-cols-2">
            {!vehicleId && (
              <FormField label="Vehicle" required>
                {(ids) => <Select id={ids.id} value={v.vehicleId} onChange={(e) => set({ vehicleId: e.target.value })} placeholder="Choose a vehicle" options={(vehicles.data ?? []).filter((x) => x.type !== 'Trailer').map((x) => ({ value: x.id, label: `${x.fleetNumber} · ${x.registration}` }))} />}
              </FormField>
            )}
            {!driverId && (
              <FormField label="Driver" required>
                {(ids) => <Select id={ids.id} value={v.driverId} onChange={(e) => set({ driverId: e.target.value })} placeholder="Choose a driver" options={(drivers.data ?? []).map((d) => ({ value: d.id, label: `${d.firstName} ${d.lastName} · ${d.employeeNumber}` }))} />}
              </FormField>
            )}
            <FormField label="From" required>
              {(ids) => <Input id={ids.id} type="datetime-local" value={v.startsAt} onChange={(e) => set({ startsAt: e.target.value })} />}
            </FormField>
            <FormField label="To" hint="Leave empty if the assignment is still current.">
              {(ids) => <Input id={ids.id} type="datetime-local" value={v.endsAt} onChange={(e) => set({ endsAt: e.target.value })} />}
            </FormField>
          </div>
        )}
        {edit.kind === 'new' && <Checkbox label="Shared vehicle: other drivers may be assigned at the same time" checked={v.shared} onChange={(e) => set({ shared: e.target.checked })} />}
        {edit.kind === 'end' && (
          <FormField label="Ended at" hint="Leave empty for now.">
            {(ids) => <Input id={ids.id} type="datetime-local" value={v.endsAt} onChange={(e) => set({ endsAt: e.target.value })} />}
          </FormField>
        )}
        {edit.kind === 'confirm' && (
          <>
            <p className="text-xs text-ink-secondary">This assignment was carried over when history tracking began, so its start ({localDateTime(edit.a.startsAt)}) is assumed. Enter the real start date.</p>
            <FormField label="Actual start" required>
              {(ids) => <Input id={ids.id} type="datetime-local" value={v.startsAt} onChange={(e) => set({ startsAt: e.target.value })} />}
            </FormField>
          </>
        )}
        {edit.kind === 'void' && <p className="text-xs text-ink-secondary">Voiding marks the period as entered in error. It stays in the history and no longer counts when matching notices.</p>}
        <FormField label={edit.kind === 'void' ? 'Why was it entered in error?' : 'Source or reason'} required={edit.kind !== 'end'} hint={edit.kind === 'void' ? 'At least 10 characters.' : 'For example the dispatch log or trip sheet.'}>
          {(ids) => <Textarea id={ids.id} value={v.reason} onChange={(e) => set({ reason: e.target.value })} />}
        </FormField>
        {error && (
          <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-xs text-danger-text">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
