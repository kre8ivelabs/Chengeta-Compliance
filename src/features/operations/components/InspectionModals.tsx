import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/forms/FormField';
import { Input } from '@/components/forms/Input';
import { Select } from '@/components/forms/Select';
import { Textarea } from '@/components/forms/Textarea';
import { useToast } from '@/components/feedback/ToastProvider';
import { useVehicles } from '@/hooks/useFleetQueries';
import { useBookInspection, useCancelInspection, useCompleteCorrectiveAction, useMembers, useRecordInspectionOutcome } from '@/hooks/useOperationsQueries';
import { INSPECTION_RESULT_LABEL } from '@/constants/operationsLabels';
import type { InspectionResult, InspectionView } from '@/types/operations';
import { errorMessage } from '@/services/api/errors';
import { addDays, toIsoDate } from '@/utils/dates';
import { cn } from '@/utils/cn';

function ErrorLine({ error }: { error: string | null }) {
  return error ? (
    <p role="alert" className="mt-4 text-xs text-danger-text">
      {error}
    </p>
  ) : null;
}
function Footer({ onClose, onSubmit, busy, label }: { onClose: () => void; onSubmit: () => void; busy: boolean; label: string }) {
  return (
    <>
      <Button variant="secondary" onClick={onClose}>
        Cancel
      </Button>
      <Button loading={busy} onClick={onSubmit}>
        {label}
      </Button>
    </>
  );
}

export interface BookingPreset {
  vehicleId?: string;
  reinspectionOf?: InspectionView;
  station?: string;
}

export function BookInspectionModal({ preset, onClose }: { preset: BookingPreset | null; onClose: () => void }) {
  const vehicles = useVehicles();
  const book = useBookInspection();
  const { notify } = useToast();
  const [v, setV] = useState({
    vehicleId: preset?.reinspectionOf?.vehicleId ?? preset?.vehicleId ?? '',
    scheduledDate: toIsoDate(addDays(new Date(), 7)),
    station: preset?.reinspectionOf?.station ?? preset?.station ?? '',
    bookingReference: '',
    notes: '',
  });
  const [error, setError] = useState<string | null>(null);
  if (!preset) return null;
  const set = (p: Partial<typeof v>) => setV((s) => ({ ...s, ...p }));
  const submit = async () => {
    setError(null);
    try {
      await book.mutateAsync({ ...v, reinspectionOfId: preset.reinspectionOf?.id, notes: v.notes || undefined });
      notify({ tone: 'success', title: preset.reinspectionOf ? 'Re-inspection booked' : 'Inspection booked', description: `${v.station} on ${v.scheduledDate}` });
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={preset.reinspectionOf ? 'Book a re-inspection' : 'Record a VID booking'}
      description="Book with the Vehicle Inspection Department, then record the booking here so it is tracked."
      footer={<Footer onClose={onClose} onSubmit={() => void submit()} busy={book.isPending} label="Save booking" />}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Vehicle" required className="sm:col-span-2">
          {(ids) => <Select id={ids.id} value={v.vehicleId} disabled={!!preset.reinspectionOf} onChange={(e) => set({ vehicleId: e.target.value })} placeholder="Choose a vehicle" options={(vehicles.data ?? []).map((x) => ({ value: x.id, label: `${x.fleetNumber} · ${x.registration}` }))} />}
        </FormField>
        <FormField label="Inspection date" required>{(ids) => <Input id={ids.id} type="date" value={v.scheduledDate} onChange={(e) => set({ scheduledDate: e.target.value })} />}</FormField>
        <FormField label="VID booking reference" required>{(ids) => <Input id={ids.id} value={v.bookingReference} maxLength={40} onChange={(e) => set({ bookingReference: e.target.value })} />}</FormField>
        <FormField label="Testing station" required className="sm:col-span-2">{(ids) => <Input id={ids.id} value={v.station} maxLength={120} onChange={(e) => set({ station: e.target.value })} placeholder="e.g. Harare testing station" />}</FormField>
        <FormField label="Notes" className="sm:col-span-2">{(ids) => <Textarea id={ids.id} value={v.notes} maxLength={500} onChange={(e) => set({ notes: e.target.value })} className="min-h-[60px]" />}</FormField>
      </div>
      <ErrorLine error={error} />
    </Modal>
  );
}

export function OutcomeModal({ inspection, onClose }: { inspection: InspectionView | null; onClose: () => void }) {
  const record = useRecordInspectionOutcome();
  const members = useMembers();
  const { notify } = useToast();
  const today = toIsoDate(new Date());
  const [result, setResult] = useState<InspectionResult>('pass');
  const [v, setV] = useState({ completedDate: inspection && inspection.scheduledDate <= today ? inspection.scheduledDate : today, examiner: '', certificateReference: '', certificateExpiryDate: toIsoDate(addDays(new Date(), 182)), notes: '' });
  const [defects, setDefects] = useState([{ description: '', dueDate: toIsoDate(addDays(new Date(), 7)), assignee: '' }]);
  const [error, setError] = useState<string | null>(null);
  if (!inspection) return null;
  const set = (p: Partial<typeof v>) => setV((s) => ({ ...s, ...p }));
  const submit = async () => {
    setError(null);
    const list = defects.filter((d) => d.description.trim());
    try {
      await record.mutateAsync({
        id: inspection.id,
        input: {
          result,
          completedDate: v.completedDate,
          examiner: v.examiner || undefined,
          certificateReference: result === 'fail' ? undefined : v.certificateReference,
          certificateExpiryDate: result === 'fail' ? undefined : v.certificateExpiryDate,
          defects: result === 'pass' ? [] : list.map((d) => ({ description: d.description, dueDate: d.dueDate, assignee: members.data?.find((m) => m.id === d.assignee)?.name ?? null })),
          notes: v.notes || undefined,
        },
      });
      notify({
        tone: result === 'fail' ? 'warning' : 'success',
        title: `Outcome recorded: ${INSPECTION_RESULT_LABEL[result]}`,
        description: result === 'fail' ? 'Corrective actions created. Book a re-inspection once repairs are done.' : 'A new roadworthiness record was captured and awaits verification against the certificate.',
      });
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Record inspection outcome"
      description={`${inspection.vehicleLabel} · ${inspection.station}. Enter the outcome exactly as issued by VID.`}
      size="lg"
      footer={<Footer onClose={onClose} onSubmit={() => void submit()} busy={record.isPending} label="Save outcome" />}
    >
      <div className="space-y-4">
        <fieldset>
          <legend className="mb-2 text-xs font-medium text-ink">Result</legend>
          <div className="flex flex-wrap gap-2">
            {(['pass', 'conditional', 'fail'] as const).map((r) => (
              <label key={r} className={cn('cursor-pointer rounded-md border px-3 py-2 text-sm', result === r ? 'border-brand bg-brand-light text-brand' : 'border-line-strong text-ink')}>
                <input type="radio" name="result" value={r} checked={result === r} onChange={() => setResult(r)} className="sr-only" />
                {INSPECTION_RESULT_LABEL[r]}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Inspection date" required>{(ids) => <Input id={ids.id} type="date" max={today} value={v.completedDate} onChange={(e) => set({ completedDate: e.target.value })} />}</FormField>
          <FormField label="Examiner">{(ids) => <Input id={ids.id} value={v.examiner} maxLength={80} onChange={(e) => set({ examiner: e.target.value })} />}</FormField>
          {result !== 'fail' && (
            <>
              <FormField label="Certificate number" required hint="As printed on the VID certificate.">{(ids) => <Input id={ids.id} value={v.certificateReference} maxLength={40} onChange={(e) => set({ certificateReference: e.target.value })} />}</FormField>
              <FormField label="Certificate expiry" required>{(ids) => <Input id={ids.id} type="date" value={v.certificateExpiryDate} onChange={(e) => set({ certificateExpiryDate: e.target.value })} />}</FormField>
            </>
          )}
        </div>
        {result !== 'pass' && (
          <fieldset className="space-y-2">
            <legend className="text-xs font-medium text-ink">{result === 'fail' ? 'Defects found (required)' : 'Conditions to address'}</legend>
            {defects.map((d, i) => (
              <div key={i} className="grid gap-2 sm:grid-cols-[1fr_9rem_11rem_auto]">
                <Input aria-label={`Defect ${i + 1}`} value={d.description} maxLength={200} placeholder="Defect as listed by the examiner" onChange={(e) => setDefects((ds) => ds.map((x, k) => (k === i ? { ...x, description: e.target.value } : x)))} />
                <Input aria-label={`Due date for defect ${i + 1}`} type="date" value={d.dueDate} onChange={(e) => setDefects((ds) => ds.map((x, k) => (k === i ? { ...x, dueDate: e.target.value } : x)))} />
                <Select aria-label={`Owner of defect ${i + 1}`} value={d.assignee} placeholder="Owner" onChange={(e) => setDefects((ds) => ds.map((x, k) => (k === i ? { ...x, assignee: e.target.value } : x)))} options={(members.data ?? []).filter((m) => m.role !== 'auditor').map((m) => ({ value: m.id, label: m.name }))} />
                <Button variant="ghost" size="icon-sm" aria-label={`Remove defect ${i + 1}`} disabled={defects.length === 1} onClick={() => setDefects((ds) => ds.filter((_, k) => k !== i))}>
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            ))}
            <Button size="sm" variant="ghost" leadingIcon={<Plus className="h-3.5 w-3.5" />} onClick={() => setDefects((ds) => [...ds, { description: '', dueDate: toIsoDate(addDays(new Date(), 7)), assignee: '' }])}>
              Add defect
            </Button>
          </fieldset>
        )}
        <FormField label="Notes">{(ids) => <Textarea id={ids.id} value={v.notes} maxLength={500} onChange={(e) => set({ notes: e.target.value })} className="min-h-[60px]" />}</FormField>
        {result !== 'fail' && <p className="text-2xs text-ink-secondary">The certificate is saved as a new roadworthiness record with status Pending verification. Upload the certificate and verify it on the vehicle’s compliance profile.</p>}
      </div>
      <ErrorLine error={error} />
    </Modal>
  );
}

export function CancelInspectionModal({ inspection, onClose }: { inspection: InspectionView | null; onClose: () => void }) {
  const cancel = useCancelInspection();
  const { notify } = useToast();
  const [status, setStatus] = useState<'cancelled' | 'missed'>('cancelled');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  if (!inspection) return null;
  const submit = async () => {
    setError(null);
    try {
      await cancel.mutateAsync({ id: inspection.id, status, reason });
      notify({ tone: 'success', title: status === 'cancelled' ? 'Booking cancelled' : 'Marked as missed' });
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <Modal open onClose={onClose} title="Cancel or mark missed" description={`${inspection.vehicleLabel} · ${inspection.bookingReference}`} size="sm" footer={<Footer onClose={onClose} onSubmit={() => void submit()} busy={cancel.isPending} label="Save" />}>
      <div className="space-y-4">
        <FormField label="What happened">
          {(ids) => <Select id={ids.id} value={status} onChange={(e) => setStatus(e.target.value as 'cancelled' | 'missed')} options={[{ value: 'cancelled', label: 'Booking cancelled' }, { value: 'missed', label: 'Vehicle did not attend' }]} />}
        </FormField>
        <FormField label="Reason" required>{(ids) => <Textarea id={ids.id} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />}</FormField>
      </div>
      <ErrorLine error={error} />
    </Modal>
  );
}

export function CompleteActionModal({ target, onClose }: { target: { inspection: InspectionView; actionId: string } | null; onClose: () => void }) {
  const complete = useCompleteCorrectiveAction();
  const { notify } = useToast();
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  if (!target) return null;
  const action = target.inspection.defects.find((d) => d.id === target.actionId);
  const submit = async () => {
    setError(null);
    try {
      await complete.mutateAsync({ inspectionId: target.inspection.id, actionId: target.actionId, note });
      notify({ tone: 'success', title: 'Corrective action completed' });
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <Modal open onClose={onClose} title="Complete corrective action" description={action?.description} size="sm" footer={<Footer onClose={onClose} onSubmit={() => void submit()} busy={complete.isPending} label="Mark complete" />}>
      <FormField label="What was done" hint="For example the job card number.">{(ids) => <Textarea id={ids.id} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />}</FormField>
      <ErrorLine error={error} />
    </Modal>
  );
}
