import { useEffect, useMemo } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/forms/FormField';
import { Input } from '@/components/forms/Input';
import { Select } from '@/components/forms/Select';
import { Textarea } from '@/components/forms/Textarea';
import { useToast } from '@/components/feedback/ToastProvider';
import { useCreateDriver, useDrivers, useUpdateDriver } from '@/hooks/useFleetQueries';
import { DRIVER_STATUS_LABEL, LICENCE_CLASS_LABEL } from '@/constants/labels';
import { LICENCE_CLASSES, type DriverSummary } from '@/types/fleet';
import { applyServerErrors, distinctValues } from '@/utils/forms';
import { cn } from '@/utils/cn';
import { driverDefaults, driverSchema, newDriverSchema, toDriverInput, toNewDriverInput, DRIVER_FORM_FIELDS, type DriverFormValues } from '../schema';

interface DriverFormModalProps {
  open: boolean;
  onClose: () => void;
  driver?: DriverSummary;
  onSaved?: (driver: DriverSummary) => void;
}

export function DriverFormModal({ open, onClose, driver, onSaved }: DriverFormModalProps) {
  const create = useCreateDriver();
  const update = useUpdateDriver();
  const { data: drivers } = useDrivers();
  const { notify } = useToast();
  const { register, handleSubmit, reset, control, setError, formState } = useForm<DriverFormValues>({
    resolver: zodResolver(driver ? driverSchema : newDriverSchema),
    defaultValues: driverDefaults(driver),
  });

  useEffect(() => {
    if (open) reset(driverDefaults(driver));
  }, [open, driver, reset]);

  const departments = useMemo(() => distinctValues((drivers ?? []).map((d) => d.department)), [drivers]);
  const branches = useMemo(() => distinctValues((drivers ?? []).map((d) => d.branch)), [drivers]);

  const onSubmit = handleSubmit(async (values) => {
    try {
      const saved = driver ? await update.mutateAsync({ id: driver.id, input: toDriverInput(values) }) : await create.mutateAsync(toNewDriverInput(values));
      notify({ tone: 'success', title: driver ? 'Driver updated' : 'Driver added', description: `${saved.fullName} (${saved.employeeNumber})` });
      onSaved?.(saved);
      onClose();
    } catch (err) {
      applyServerErrors(err, setError, DRIVER_FORM_FIELDS);
    }
  });

  const err = formState.errors;
  const text = (name: keyof DriverFormValues, label: string, opts: { required?: boolean; type?: string; hint?: string; list?: string; autoComplete?: string } = {}) => (
    <FormField label={label} required={opts.required} hint={opts.hint} error={err[name]?.message as string | undefined}>
      {(ids) => (
        <Input
          id={ids.id}
          aria-describedby={ids.describedBy}
          invalid={ids.invalid}
          type={opts.type ?? 'text'}
          list={opts.list}
          autoComplete={opts.autoComplete ?? 'off'}
          {...register(name)}
        />
      )}
    </FormField>
  );
  const heading = (id: string, label: string) => (
    <h3 id={id} className="text-2xs font-semibold uppercase tracking-[0.06em] text-ink-secondary">
      {label}
    </h3>
  );

  return (
    <Modal
      open={open}
      onClose={formState.isSubmitting ? () => undefined : onClose}
      size="lg"
      title={driver ? `Edit ${driver.fullName}` : 'Add driver'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={formState.isSubmitting}>
            Cancel
          </Button>
          <Button onClick={onSubmit} loading={formState.isSubmitting}>
            {driver ? 'Save changes' : 'Add driver'}
          </Button>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate className="space-y-5">
        <section aria-labelledby="df-person" className="space-y-3">
          {heading('df-person', 'Personal and contact')}
          <div className="grid gap-4 sm:grid-cols-2">
            {text('firstName', 'First name', { required: true })}
            {text('lastName', 'Surname', { required: true })}
            {text('phone', 'Phone', { type: 'tel', hint: 'Include the country code.' })}
            {text('email', 'Email', { type: 'email' })}
          </div>
        </section>
        <section aria-labelledby="df-employment" className="space-y-3">
          {heading('df-employment', 'Employment')}
          <div className="grid gap-4 sm:grid-cols-2">
            {text('employeeNumber', 'Employee number', { required: true })}
            {text('hireDate', 'Hire date', { type: 'date' })}
            {text('department', 'Department', { required: true, list: 'df-departments' })}
            {text('branch', 'Branch or depot', { required: true, list: 'df-branches' })}
            <FormField label="Status" required>
              {(ids) => <Select id={ids.id} options={Object.entries(DRIVER_STATUS_LABEL).map(([value, label]) => ({ value, label }))} {...register('status')} />}
            </FormField>
          </div>
        </section>
        <section aria-labelledby="df-licence" className="space-y-3">
          {heading('df-licence', 'Licence')}
          <div className="grid gap-4 sm:grid-cols-2">
            {text('licenceNumber', 'Driving licence number', { required: true })}
            {!driver && text('licenceExpiry', 'Licence expiry date', { required: true, type: 'date' })}
          </div>
          <Controller
            control={control}
            name="licenceClasses"
            render={({ field }) => (
              <fieldset aria-describedby={err.licenceClasses ? 'df-classes-error' : undefined}>
                <legend className="mb-1.5 text-xs font-medium text-ink">
                  Licence classes<span className="ml-0.5 text-danger" aria-hidden>*</span>
                </legend>
                <div className="flex flex-wrap gap-2">
                  {LICENCE_CLASSES.map((c) => {
                    const on = field.value.includes(c);
                    return (
                      <label
                        key={c}
                        className={cn(
                          'flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs',
                          on ? 'border-brand-secondary bg-brand-light text-brand' : 'border-line-strong text-ink hover:bg-workspace',
                        )}
                      >
                        <input
                          type="checkbox"
                          className="accent-brand"
                          checked={on}
                          onChange={() => field.onChange(on ? field.value.filter((x) => x !== c) : [...field.value, c])}
                        />
                        {LICENCE_CLASS_LABEL[c]}
                      </label>
                    );
                  })}
                </div>
                {err.licenceClasses && (
                  <p id="df-classes-error" role="alert" className="mt-1.5 text-2xs font-medium text-danger-text">
                    {err.licenceClasses.message}
                  </p>
                )}
              </fieldset>
            )}
          />
          {!driver && (
            <div className="grid gap-4 sm:grid-cols-2">
              {text('defensiveDrivingExpiry', 'Defensive driving certificate expiry', { type: 'date', hint: 'Optional' })}
              {text('medicalCertificateExpiry', 'Medical certificate expiry', { type: 'date', hint: 'Optional' })}
            </div>
          )}
          {!driver && (
            <p className="text-2xs text-ink-secondary">
              These dates create records marked as pending verification. Attach the documents from the driver's profile.
            </p>
          )}
        </section>
        <FormField label="Notes" error={err.notes?.message}>
          {(ids) => <Textarea id={ids.id} invalid={ids.invalid} rows={3} {...register('notes')} />}
        </FormField>
        <datalist id="df-departments">
          {departments.map((d) => (
            <option key={d} value={d} />
          ))}
        </datalist>
        <datalist id="df-branches">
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
