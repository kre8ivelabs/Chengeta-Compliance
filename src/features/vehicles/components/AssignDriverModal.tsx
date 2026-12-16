import { useEffect, useMemo, useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/forms/FormField';
import { Select } from '@/components/forms/Select';
import { useToast } from '@/components/feedback/ToastProvider';
import { useAssignVehicle, useDrivers } from '@/hooks/useFleetQueries';
import type { VehicleSummary } from '@/types/fleet';
import { errorMessage } from '@/services/api/errors';

/** Change or remove the driver assigned to one vehicle. */
export function AssignDriverModal({ vehicle, open, onClose }: { vehicle: VehicleSummary; open: boolean; onClose: () => void }) {
  const { data: drivers } = useDrivers();
  const assign = useAssignVehicle();
  const { notify } = useToast();
  const [driverId, setDriverId] = useState(vehicle.driverId ?? '');

  useEffect(() => {
    if (open) {
      setDriverId(vehicle.driverId ?? '');
      assign.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, vehicle.driverId]);

  const options = useMemo(
    () =>
      (drivers ?? [])
        .filter((d) => d.status === 'active' || d.id === vehicle.driverId)
        .sort((a, b) => a.lastName.localeCompare(b.lastName))
        .map((d) => ({ value: d.id, label: `${d.fullName} (${d.employeeNumber})` })),
    [drivers, vehicle.driverId],
  );
  const chosen = drivers?.find((d) => d.id === driverId);
  const otherVehicles = chosen?.assignedVehicles.filter((v) => v.id !== vehicle.id) ?? [];
  const licenceIssue = chosen && chosen.complianceStatus === 'overdue';

  const submit = async () => {
    try {
      await assign.mutateAsync({ driverId: driverId || null, vehicleId: vehicle.id });
      notify({
        tone: 'success',
        title: driverId ? 'Driver assigned' : 'Driver assignment removed',
        description: driverId ? `${chosen?.fullName} now drives ${vehicle.fleetNumber}.` : `${vehicle.fleetNumber} has no assigned driver.`,
      });
      onClose();
    } catch {
      /* shown below */
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      title={`Assign driver to ${vehicle.fleetNumber}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} loading={assign.isPending} disabled={driverId === (vehicle.driverId ?? '')}>
            Save assignment
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <FormField label="Driver">
          {(f) => <Select id={f.id} value={driverId} onChange={(e) => setDriverId(e.target.value)} placeholder="No driver assigned" options={options} />}
        </FormField>
        {otherVehicles.length > 0 && (
          <p className="text-2xs text-ink-secondary">
            {chosen?.fullName} is also assigned to {otherVehicles.map((v) => v.fleetNumber).join(', ')}. Those assignments stay in place.
          </p>
        )}
        {licenceIssue && (
          <p className="flex items-start gap-2 rounded-md bg-warning-soft px-3 py-2 text-2xs font-medium text-warning-text">
            <TriangleAlert className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
            This driver has an expired licence or certificate on record.
          </p>
        )}
        {assign.error && (
          <p role="alert" className="text-xs font-medium text-danger-text">
            {errorMessage(assign.error)}
          </p>
        )}
      </div>
    </Modal>
  );
}
