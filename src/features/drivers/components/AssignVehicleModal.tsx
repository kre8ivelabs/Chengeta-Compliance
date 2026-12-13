import { useEffect, useMemo, useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/forms/FormField';
import { Select } from '@/components/forms/Select';
import { useToast } from '@/components/feedback/ToastProvider';
import { useAssignVehicle, useVehicles } from '@/hooks/useFleetQueries';
import { LICENCE_CLASS_LABEL } from '@/constants/labels';
import type { DriverSummary, LicenceClass } from '@/types/fleet';
import type { VehicleType } from '@/types/compliance';
import { errorMessage } from '@/services/api/errors';

/** Licence class normally needed for a vehicle category in Zimbabwe. Guidance only. */
const CLASS_FOR: Partial<Record<VehicleType, LicenceClass>> = {
  'Heavy commercial vehicle': '2',
  Truck: '2',
  Bus: '1',
  'Light commercial vehicle': '4',
  'Passenger vehicle': '4',
  'Construction vehicle': '5',
};

export function AssignVehicleModal({ driver, open, onClose }: { driver: DriverSummary; open: boolean; onClose: () => void }) {
  const { data: vehicles } = useVehicles();
  const assign = useAssignVehicle();
  const { notify } = useToast();
  const [vehicleId, setVehicleId] = useState('');

  useEffect(() => {
    if (open) {
      setVehicleId('');
      assign.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const options = useMemo(
    () =>
      (vehicles ?? [])
        .filter((v) => v.type !== 'Trailer' && v.driverId !== driver.id)
        .sort((a, b) => a.fleetNumber.localeCompare(b.fleetNumber))
        .map((v) => ({ value: v.id, label: `${v.fleetNumber} · ${v.registration} · ${v.make} ${v.model}${v.driverName ? ` (driven by ${v.driverName})` : ''}` })),
    [vehicles, driver.id],
  );
  const chosen = vehicles?.find((v) => v.id === vehicleId);
  const neededClass = chosen ? CLASS_FOR[chosen.type] : undefined;
  const classMismatch = neededClass && !driver.licenceClasses.includes(neededClass);

  const submit = async () => {
    if (!chosen) return;
    try {
      await assign.mutateAsync({ driverId: driver.id, vehicleId: chosen.id });
      notify({ tone: 'success', title: 'Vehicle assigned', description: `${driver.fullName} now drives ${chosen.fleetNumber}.` });
      onClose();
    } catch {
      /* shown below */
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Assign a vehicle to ${driver.fullName}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} loading={assign.isPending} disabled={!chosen}>
            Assign vehicle
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <FormField label="Vehicle" required>
          {(f) => <Select id={f.id} value={vehicleId} onChange={(e) => setVehicleId(e.target.value)} placeholder="Choose a vehicle" options={options} />}
        </FormField>
        {chosen?.driverName && (
          <p className="flex items-start gap-2 rounded-md bg-warning-soft px-3 py-2 text-2xs font-medium text-warning-text">
            <TriangleAlert className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
            {chosen.fleetNumber} is currently assigned to {chosen.driverName}. Assigning it here removes that assignment.
          </p>
        )}
        {chosen && neededClass && classMismatch && (
          <p className="flex items-start gap-2 rounded-md bg-warning-soft px-3 py-2 text-2xs font-medium text-warning-text">
            <TriangleAlert className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
            A {chosen.type.toLowerCase()} usually needs {LICENCE_CLASS_LABEL[neededClass]}. That class is not on this driver's record.
          </p>
        )}
        <p className="text-2xs text-ink-secondary">Trailers are not listed because they are not assigned a driver.</p>
        {assign.error && (
          <p role="alert" className="text-xs font-medium text-danger-text">
            {errorMessage(assign.error)}
          </p>
        )}
      </div>
    </Modal>
  );
}
