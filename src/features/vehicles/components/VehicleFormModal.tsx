import { useEffect, useMemo } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Info } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/forms/FormField';
import { Input } from '@/components/forms/Input';
import { Select } from '@/components/forms/Select';
import { Textarea } from '@/components/forms/Textarea';
import { useToast } from '@/components/feedback/ToastProvider';
import { useDrivers, useSaveVehicle, useVehicles } from '@/hooks/useFleetQueries';
import { OPERATIONAL_STATUS_LABEL } from '@/constants/labels';
import { VEHICLE_TYPES } from '@/types/compliance';
import { FUEL_TYPES, type VehicleSummary } from '@/types/fleet';
import { applyServerErrors, distinctValues } from '@/utils/forms';
import { toVehicleInput, vehicleDefaults, vehicleSchema, VEHICLE_FORM_FIELDS, type VehicleFormValues } from '../schema';

interface VehicleFormModalProps {
  open: boolean;
  onClose: () => void;
  /** Present when editing. */
  vehicle?: VehicleSummary;
  onSaved?: (vehicle: VehicleSummary) => void;
}

export function VehicleFormModal({ open, onClose, vehicle, onSaved }: VehicleFormModalProps) {
  const save = useSaveVehicle();
  const { notify } = useToast();
  const { data: drivers } = useDrivers();
  const { data: vehicles } = useVehicles();
  const { register, handleSubmit, reset, control, setError, setValue, formState } = useForm<VehicleFormValues>({
    resolver: zodResolver(vehicleSchema),
    defaultValues: vehicleDefaults(vehicle),
  });
  const type = useWatch({ control, name: 'type' });
  const isTrailer = type === 'Trailer';

  useEffect(() => {
    if (open) reset(vehicleDefaults(vehicle));
  }, [open, vehicle, reset]);

  useEffect(() => {
    if (isTrailer) setValue('driverId', '');
  }, [isTrailer, setValue]);

  const departments = useMemo(() => distinctValues((vehicles ?? []).map((v) => v.department)), [vehicles]);
  const branches = useMemo(() => distinctValues((vehicles ?? []).map((v) => v.branch)), [vehicles]);
  const driverOptions = useMemo(
    () =>
      (drivers ?? [])
        .filter((d) => d.status === 'active' || d.id === vehicle?.driverId)
        .sort((a, b) => a.lastName.localeCompare(b.lastName))
        .map((d) => {
          const others = d.assignedVehicles.filter((av) => av.id !== vehicle?.id);
          return {
            value: d.id,
            label: `${d.fullName} (${d.employeeNumber})${others.length ? ` · also drives ${others.map((o) => o.fleetNumber).join(', ')}` : ''}`,
          };
        }),
    [drivers, vehicle],
  );

  const onSubmit = handleSubmit(async (values) => {
    try {
      const saved = await save.mutateAsync({ id: vehicle?.id, input: toVehicleInput(values) });
      notify({
        tone: 'success',
        title: vehicle ? 'Vehicle updated' : 'Vehicle added to the register',
        description: `${saved.fleetNumber} · ${saved.registration}`,
      });
      onSaved?.(saved);
      onClose();
    } catch (err) {
      applyServerErrors(err, setError, VEHICLE_FORM_FIELDS);
    }
  });

  const err = formState.errors;
  const text = (name: keyof VehicleFormValues, label: string, opts: { required?: boolean; hint?: string; list?: string; inputMode?: 'numeric'; autoCapitalize?: string } = {}) => (
    <FormField label={label} required={opts.required} hint={opts.hint} error={err[name]?.message}>
      {(ids) => (
        <Input
          id={ids.id}
          aria-describedby={ids.describedBy}
          invalid={ids.invalid}
          list={opts.list}
          inputMode={opts.inputMode}
          autoCapitalize={opts.autoCapitalize}
          autoComplete="off"
          {...register(name)}
        />
      )}
    </FormField>
  );

  return (
    <Modal
      open={open}
      onClose={formState.isSubmitting ? () => undefined : onClose}
      size="lg"
      title={vehicle ? `Edit ${vehicle.fleetNumber}` : 'Add vehicle'}
      description="Internal fleet asset record for your organisation."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={formState.isSubmitting}>
            Cancel
          </Button>
          <Button onClick={onSubmit} loading={formState.isSubmitting}>
            {vehicle ? 'Save changes' : 'Add vehicle'}
          </Button>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate className="space-y-5">
        <p className="flex items-start gap-2 rounded-lg bg-brand-light/70 px-3.5 py-2.5 text-xs text-brand">
          <Info className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
          This adds the vehicle to your company's asset register only. It does not register the vehicle or change ownership with any authority.
        </p>
        <section aria-labelledby="vf-identity" className="space-y-3">
          <h3 id="vf-identity" className="text-2xs font-semibold uppercase tracking-[0.06em] text-ink-secondary">
            Identification
          </h3>
          <div className="grid gap-4 sm:grid-cols-2">
            {text('fleetNumber', 'Fleet number', { required: true, hint: 'Your internal asset number, e.g. HT-0142.', autoCapitalize: 'characters' })}
            {text('registration', 'Registration number', { required: true, hint: 'As shown on the number plate.', autoCapitalize: 'characters' })}
            {text('make', 'Make', { required: true })}
            {text('model', 'Model', { required: true })}
            {text('year', 'Year', { required: true, inputMode: 'numeric' })}
            {text('chassisNumber', 'Chassis / VIN', { autoCapitalize: 'characters' })}
            <FormField label="Vehicle category" required error={err.type?.message}>
              {(ids) => (
                <Select
                  id={ids.id}
                  aria-describedby={ids.describedBy}
                  invalid={ids.invalid}
                  placeholder="Choose a category"
                  options={VEHICLE_TYPES.map((t) => ({ value: t, label: t }))}
                  {...register('type')}
                />
              )}
            </FormField>
            <FormField label="Fuel type" required error={err.fuelType?.message}>
              {(ids) => <Select id={ids.id} invalid={ids.invalid} options={FUEL_TYPES.map((t) => ({ value: t, label: t }))} {...register('fuelType')} />}
            </FormField>
          </div>
        </section>
        <section aria-labelledby="vf-ops" className="space-y-3">
          <h3 id="vf-ops" className="text-2xs font-semibold uppercase tracking-[0.06em] text-ink-secondary">
            Operations
          </h3>
          <div className="grid gap-4 sm:grid-cols-2">
            {text('department', 'Department', { required: true, list: 'vf-departments' })}
            {text('branch', 'Branch or depot', { required: true, list: 'vf-branches' })}
            <FormField label="Assigned driver" hint={isTrailer ? 'Trailers are not assigned a driver.' : undefined} error={err.driverId?.message}>
              {(ids) => (
                <Select
                  id={ids.id}
                  aria-describedby={ids.describedBy}
                  disabled={isTrailer}
                  placeholder="No driver assigned"
                  options={driverOptions}
                  {...register('driverId')}
                />
              )}
            </FormField>
            <FormField label="Operational status" required>
              {(ids) => (
                <Select
                  id={ids.id}
                  options={Object.entries(OPERATIONAL_STATUS_LABEL).map(([value, label]) => ({ value, label }))}
                  {...register('operationalStatus')}
                />
              )}
            </FormField>
          </div>
          <FormField label="Notes" error={err.notes?.message} hint="Up to 1,000 characters.">
            {(ids) => <Textarea id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} rows={3} {...register('notes')} />}
          </FormField>
        </section>
        <datalist id="vf-departments">
          {departments.map((d) => (
            <option key={d} value={d} />
          ))}
        </datalist>
        <datalist id="vf-branches">
          {branches.map((b) => (
            <option key={b} value={b} />
          ))}
        </datalist>
        {err.root?.message && (
          <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-xs font-medium text-danger-text">
            {err.root.message}
          </p>
        )}
      </form>
    </Modal>
  );
}
