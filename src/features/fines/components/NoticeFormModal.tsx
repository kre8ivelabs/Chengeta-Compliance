import { useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/forms/FormField';
import { Input } from '@/components/forms/Input';
import { Select } from '@/components/forms/Select';
import { Textarea } from '@/components/forms/Textarea';
import { useToast } from '@/components/feedback/ToastProvider';
import { useCreateFine, useUpdateFine } from '@/hooks/useFineQueries';
import { useVehicles } from '@/hooks/useFleetQueries';
import { CURRENCIES, type Currency } from '@/types/compliance';
import type { FineNoticeView } from '@/types/fines';
import { ApiError, errorMessage } from '@/services/api/errors';
import { toIsoDate } from '@/utils/dates';

/** Records a notice by hand, or corrects one. Either way it is unverified until checked on the official portal. */
export function NoticeFormModal({ notice, onClose }: { notice?: FineNoticeView; onClose: () => void }) {
  const vehicles = useVehicles();
  const create = useCreateFine();
  const update = useUpdateFine();
  const { notify } = useToast();
  const today = toIsoDate(new Date());
  const [v, setV] = useState({
    noticeReference: notice?.noticeReference ?? '',
    registration: notice?.registration ?? '',
    offenceDescription: notice?.offenceDescription ?? '',
    offenceCode: notice?.offenceCode ?? '',
    offenceDate: notice?.offenceDate ?? today,
    offenceTime: notice?.offenceTime ?? '',
    noticeDate: notice?.noticeDate ?? today,
    location: notice?.location ?? '',
    amount: notice?.amount ? String(notice.amount.amount) : '',
    currency: (notice?.amount?.currency ?? 'USD') as Currency,
    notes: notice?.notes ?? '',
  });
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const set = (p: Partial<typeof v>) => setV((s) => ({ ...s, ...p }));
  const submit = async () => {
    setError(null);
    setFieldErrors({});
    const input = {
      noticeReference: v.noticeReference.trim(),
      registration: v.registration.trim(),
      offenceDescription: v.offenceDescription.trim(),
      offenceCode: v.offenceCode.trim() || undefined,
      offenceDate: v.offenceDate,
      offenceTime: v.offenceTime || null,
      noticeDate: v.noticeDate,
      location: v.location.trim() || undefined,
      amount: v.amount.trim() ? { amount: Number(v.amount), currency: v.currency } : null,
      notes: v.notes.trim(),
    };
    try {
      if (notice) await update.mutateAsync({ id: notice.id, input });
      else await create.mutateAsync(input);
      notify({ tone: 'success', title: notice ? 'Notice corrected' : 'Notice recorded', description: 'It stays unverified until someone checks it on the official portal.' });
      onClose();
    } catch (e) {
      setError(errorMessage(e));
      if (e instanceof ApiError && e.details) setFieldErrors(e.details);
    }
  };
  const err = (k: string) => fieldErrors[k]?.[0];
  return (
    <Modal
      open
      onClose={onClose}
      title={notice ? `Correct notice ${notice.noticeReference}` : 'Record a traffic notice'}
      description="Copy the details exactly as they appear on the notice or SMS."
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={create.isPending || update.isPending} onClick={() => void submit()}>
            {notice ? 'Save and reset verification' : 'Record notice'}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Notice reference" required error={err('noticeReference')}>{(ids) => <Input id={ids.id} value={v.noticeReference} onChange={(e) => set({ noticeReference: e.target.value })} />}</FormField>
        <FormField label="Registration" required error={err('registration')} hint="Matched to a fleet vehicle automatically.">
          {(ids) => (
            <>
              <Input id={ids.id} list="fine-registrations" value={v.registration} onChange={(e) => set({ registration: e.target.value })} />
              <datalist id="fine-registrations">
                {(vehicles.data ?? []).map((x) => (
                  <option key={x.id} value={x.registration}>
                    {x.fleetNumber}
                  </option>
                ))}
              </datalist>
            </>
          )}
        </FormField>
        <FormField label="Offence" required error={err('offenceDescription')} className="sm:col-span-2">{(ids) => <Input id={ids.id} value={v.offenceDescription} onChange={(e) => set({ offenceDescription: e.target.value })} />}</FormField>
        <FormField label="Offence code">{(ids) => <Input id={ids.id} value={v.offenceCode} onChange={(e) => set({ offenceCode: e.target.value })} />}</FormField>
        <FormField label="Location">{(ids) => <Input id={ids.id} value={v.location} onChange={(e) => set({ location: e.target.value })} />}</FormField>
        <FormField label="Offence date" required error={err('offenceDate')}>{(ids) => <Input id={ids.id} type="date" max={today} value={v.offenceDate} onChange={(e) => set({ offenceDate: e.target.value })} />}</FormField>
        <FormField label="Offence time" hint="As shown on the notice (Central Africa Time). Used to find the driver assigned at that moment." error={err('offenceTime')}>{(ids) => <Input id={ids.id} type="time" value={v.offenceTime} onChange={(e) => set({ offenceTime: e.target.value })} />}</FormField>
        <FormField label="Notice date" required error={err('noticeDate')}>{(ids) => <Input id={ids.id} type="date" max={today} value={v.noticeDate} onChange={(e) => set({ noticeDate: e.target.value })} />}</FormField>
        <FormField label="Amount on the notice" error={err('amount')} hint="Leave blank if the notice shows none.">{(ids) => <Input id={ids.id} inputMode="decimal" value={v.amount} onChange={(e) => set({ amount: e.target.value })} />}</FormField>
        <FormField label="Currency">{(ids) => <Select id={ids.id} value={v.currency} onChange={(e) => set({ currency: e.target.value as Currency })} options={CURRENCIES.map((c) => ({ value: c, label: c }))} />}</FormField>
        <FormField label="Notes" className="sm:col-span-2">{(ids) => <Textarea id={ids.id} value={v.notes} onChange={(e) => set({ notes: e.target.value })} />}</FormField>
      </div>
      {error && (
        <p role="alert" className="mt-3 text-xs text-danger-text">
          {error}
        </p>
      )}
    </Modal>
  );
}
