import { useEffect } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Info } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/forms/FormField';
import { Input } from '@/components/forms/Input';
import { Select } from '@/components/forms/Select';
import { Checkbox } from '@/components/forms/Checkbox';
import { FileUpload } from '@/components/forms/FileUpload';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { useToast } from '@/components/feedback/ToastProvider';
import { useDocumentUploads } from '@/hooks/useDocumentUploads';
import { useCreateRecord, useUpdateRecord } from '@/hooks/useFleetQueries';
import { useSettings } from '@/hooks/useOperationsQueries';
import { CURRENCIES } from '@/types/compliance';
import { SUGGESTED_ISSUER } from '@/constants/requirements';
import { usePermission } from '@/hooks/usePermission';
import { COMPLIANCE_CATEGORY_LABEL, INSPECTION_OUTCOME_LABEL, PAYMENT_STATUS_LABEL } from '@/constants/labels';
import type { ComplianceRecordView, DocumentCategory } from '@/types/records';
import type { ComplianceCategory } from '@/types/compliance';
import { formatDate } from '@/utils/format';
import { cn } from '@/utils/cn';
import { errorMessage } from '@/services/api/errors';
import { defaultNewRecordValues, defaultRecordValues, recordUpdateSchema, toRecordUpdateInput, type RecordUpdateValues } from '../schema';

const DOCUMENT_FOR: Record<ComplianceCategory, DocumentCategory> = {
  vehicle_licence: 'licence_disc',
  road_user_charge: 'payment_receipt',
  toll_card: 'payment_receipt',
  insurance: 'insurance_cover_note',
  roadworthiness: 'inspection_certificate',
  permit: 'permit',
  documentation: 'other',
  driver_licence: 'driver_licence',
  defensive_driving: 'driver_certificate',
  medical_certificate: 'driver_certificate',
};

/** Either an existing current record, or a requirement with nothing on file yet. */
export type RecordTarget =
  | { record: ComplianceRecordView }
  | { record?: undefined; category: ComplianceCategory; vehicleId: string | null; driverId: string | null };

interface UpdateRecordModalProps {
  target: RecordTarget | null;
  subjectLabel: string;
  onClose: () => void;
}

/**
 * Records a renewal (new validity period; the old record is kept as history)
 * or corrects the current record. CHENGETA records what the authority or
 * provider issued; it does not issue or verify anything with them.
 */
export function UpdateRecordModal({ target, subjectLabel, onClose }: UpdateRecordModalProps) {
  const record = target?.record ?? null;
  const isNew = !!target && !target.record;
  const category = target ? (target.record ? target.record.category : target.category) : null;
  const canVerify = usePermission('compliance:verify');
  const mutation = useUpdateRecord();
  const create = useCreateRecord();
  const uploads = useDocumentUploads();
  const { notify } = useToast();
  const form = useForm<RecordUpdateValues>({ resolver: zodResolver(recordUpdateSchema) });
  const { register, handleSubmit, reset, control, setError, formState } = form;
  const mode = useWatch({ control, name: 'mode' });
  const permitCategoryId = useWatch({ control, name: 'permitCategoryId' });
  const settings = useSettings();

  const targetKey = target ? (target.record ? target.record.id : `${target.category}:${target.vehicleId ?? target.driverId}`) : null;
  useEffect(() => {
    if (!target) return;
    reset(target.record ? defaultRecordValues(target.record, 'renewal') : defaultNewRecordValues(target.category, SUGGESTED_ISSUER[target.category] ?? ''));
    uploads.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetKey]);

  if (!target || !category) return null;
  const label = COMPLIANCE_CATEGORY_LABEL[category];
  const vehicleId = target.record ? target.record.vehicleId : target.vehicleId;
  const driverId = target.record ? target.record.driverId : target.driverId;

  const switchMode = (next: RecordUpdateValues['mode']) => {
    if (record && next !== mode) reset(defaultRecordValues(record, next));
  };

  const onSubmit = handleSubmit(async (values) => {
    if (category === 'permit') {
      const pc = settings.data?.permitCategories.find((c) => c.id === values.permitCategoryId);
      if (!pc) {
        setError('permitCategoryId', { message: 'Choose the permit category.' });
        return;
      }
      values = { ...values, permitType: pc.name };
    }
    let documentIds: string[] = [];
    try {
      if (uploads.items.length) {
        documentIds = await uploads.uploadAll({
          category: DOCUMENT_FOR[category],
          vehicleId,
          driverId,
          recordId: record?.id ?? null,
          expiryDate: values.expiryDate,
        });
      }
    } catch (err) {
      setError('root', { message: errorMessage(err) });
      return;
    }
    try {
      const input = toRecordUpdateInput({ ...values, verified: canVerify && values.verified }, category, documentIds);
      if (record) await mutation.mutateAsync({ recordId: record.id, input });
      else {
        const { mode: _mode, ...rest } = input;
        void _mode;
        await create.mutateAsync({ ...rest, category, vehicleId, driverId });
      }
      notify({
        tone: 'success',
        title: isNew ? `${label} captured` : values.mode === 'renewal' ? `${label} renewal recorded` : `${label} record corrected`,
        description: `${subjectLabel} · valid to ${formatDate(values.expiryDate)}`,
      });
      onClose();
    } catch (err) {
      setError('root', { message: errorMessage(err) });
    }
  });

  const busy = formState.isSubmitting || uploads.uploading;
  const err = formState.errors;
  const field = (name: keyof RecordUpdateValues, title: string, opts: { type?: string; required?: boolean; hint?: string; placeholder?: string; className?: string } = {}) => (
    <FormField label={title} required={opts.required} hint={opts.hint} error={err[name]?.message} className={opts.className}>
      {(ids) => (
        <Input
          id={ids.id}
          aria-describedby={ids.describedBy}
          invalid={ids.invalid}
          type={opts.type ?? 'text'}
          placeholder={opts.placeholder}
          inputMode={name === 'premium' || name === 'amount' ? 'decimal' : undefined}
          {...register(name)}
        />
      )}
    </FormField>
  );

  return (
    <Modal
      open
      onClose={busy ? () => undefined : onClose}
      size="lg"
      title={isNew ? `Capture ${label.toLowerCase()}` : `Update ${label.toLowerCase()}`}
      description={subjectLabel}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={onSubmit} loading={busy}>
            {isNew ? 'Save record' : mode === 'renewal' ? 'Record renewal' : 'Save correction'}
          </Button>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate className="space-y-5">
        {record ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-workspace px-3.5 py-2.5 text-xs text-ink-secondary">
            <span>
              Current: <span className="font-medium text-ink">{record.reference}</span>
            </span>
            <span>Expires {formatDate(record.expiryDate)}</span>
            <StatusBadge status={record.status} />
          </div>
        ) : (
          <p className="rounded-lg bg-workspace px-3.5 py-2.5 text-xs text-ink-secondary">
            Nothing is on file for this requirement yet. Enter the details from the document issued by the authority or provider.
          </p>
        )}

        {record && (
        <fieldset>
          <legend className="mb-2 text-xs font-medium text-ink">What are you recording?</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {(
              [
                ['renewal', 'A renewal', 'A new validity period. The current record is kept in the history.'],
                ['correction', 'A correction', 'Fix details of the current record, such as a mistyped reference.'],
              ] as const
            ).map(([value, title, desc]) => (
              <label
                key={value}
                className={cn(
                  'flex cursor-pointer gap-2.5 rounded-lg border px-3 py-2.5',
                  mode === value ? 'border-brand-secondary bg-brand-light/60' : 'border-line-strong hover:bg-workspace',
                )}
              >
                <input type="radio" value={value} checked={mode === value} onChange={() => switchMode(value)} className="mt-0.5 accent-brand" />
                <span>
                  <span className="block text-sm font-medium text-ink">{title}</span>
                  <span className="block text-2xs text-ink-secondary">{desc}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          {field('reference', category === 'insurance' ? 'Cover note reference' : 'Reference number', { required: true })}
          {field('issuer', 'Issued by', { required: true, hint: 'The authority or provider that issued the original.' })}
          {field('issueDate', 'Issue date', { type: 'date', required: true })}
          {field('expiryDate', 'Expiry date', { type: 'date', required: true })}
        </div>

        {category === 'insurance' && (
          <div className="grid gap-4 sm:grid-cols-2">
            {field('insurer', 'Insurer')}
            {field('broker', 'Broker')}
            {field('policyNumber', 'Policy number')}
            {field('coverType', 'Cover type')}
            {field('premium', 'Premium', { placeholder: '0.00', hint: 'In the currency selected below.' })}
          </div>
        )}
        {category === 'roadworthiness' && (
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Inspection outcome">
              {(ids) => (
                <Select
                  id={ids.id}
                  placeholder="Not recorded"
                  options={Object.entries(INSPECTION_OUTCOME_LABEL).map(([value, l]) => ({ value, label: l }))}
                  {...register('inspectionOutcome')}
                />
              )}
            </FormField>
            {field('testingStation', 'Testing station')}
          </div>
        )}
        {category === 'permit' && (
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Permit category" required hint="Categories are managed under Permits & Regulatory." error={err.permitCategoryId?.message}>
              {(ids) => (
                <Select
                  id={ids.id}
                  placeholder="Choose a category"
                  options={(settings.data?.permitCategories ?? []).filter((c) => c.active || c.id === permitCategoryId).map((c) => ({ value: c.id, label: c.name }))}
                  {...register('permitCategoryId')}
                />
              )}
            </FormField>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          {field('amount', 'Amount paid', { placeholder: '0.00', hint: 'Recorded for reporting. Payment is made with the provider.' })}
          <FormField label="Currency" hint="Amounts are kept in the currency paid and never converted.">
            {(ids) => <Select id={ids.id} options={CURRENCIES.map((c) => ({ value: c, label: c === 'USD' ? 'US dollar (USD)' : 'Zimbabwe Gold (ZWG)' }))} {...register('currency')} />}
          </FormField>
          {field('paymentReference', 'Payment or receipt reference')}
          <FormField label="Payment status">
            {(ids) => (
              <Select
                id={ids.id}
                placeholder="Not recorded"
                options={Object.entries(PAYMENT_STATUS_LABEL).map(([value, l]) => ({ value, label: l }))}
                {...register('paymentStatus')}
              />
            )}
          </FormField>
        </div>

        <div>
          <p className="mb-2 text-xs font-medium text-ink">Supporting document</p>
          <FileUpload items={uploads.items} onAdd={uploads.add} onRemove={uploads.remove} disabled={busy} label="Supporting document" />
          {uploads.rejected.map((m) => (
            <p key={m} role="alert" className="mt-1.5 text-xs font-medium text-danger-text">
              {m}
            </p>
          ))}
        </div>

        {canVerify ? (
          <Checkbox label="I have checked this record against the original document" {...register('verified')} />
        ) : (
          <p className="flex items-start gap-2 text-2xs text-ink-secondary">
            <Info className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
            The record will be saved as pending verification. A compliance manager or administrator verifies it against the original.
          </p>
        )}

        {err.root?.message && (
          <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-xs font-medium text-danger-text">
            {err.root.message}
          </p>
        )}
      </form>
    </Modal>
  );
}
