import { useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/forms/FormField';
import { Input } from '@/components/forms/Input';
import { Checkbox } from '@/components/forms/Checkbox';
import { useToast } from '@/components/feedback/ToastProvider';
import { useSaveBroker, useSaveInsurer } from '@/hooks/useOperationsQueries';
import type { Broker, Insurer } from '@/types/operations';
import { errorMessage } from '@/services/api/errors';

type Entry = { kind: 'insurer'; value: Insurer | null } | { kind: 'broker'; value: Broker | null };

/** Add or edit an insurer or broker in the organisation's directory. */
export function DirectoryModal({ entry, onClose }: { entry: Entry | null; onClose: () => void }) {
  const saveInsurer = useSaveInsurer();
  const saveBroker = useSaveBroker();
  const { notify } = useToast();
  const v = entry?.value;
  const [form, setForm] = useState({
    name: v?.name ?? '',
    contactName: v?.contactName ?? '',
    phone: v?.phone ?? '',
    email: v?.email ?? '',
    claimsPhone: entry?.kind === 'insurer' ? (entry.value?.claimsPhone ?? '') : '',
    active: v?.active ?? true,
  });
  const [error, setError] = useState<string | null>(null);
  if (!entry) return null;
  const noun = entry.kind === 'insurer' ? 'insurer' : 'broker';
  const set = (p: Partial<typeof form>) => setForm((f) => ({ ...f, ...p }));
  const busy = saveInsurer.isPending || saveBroker.isPending;

  const submit = async () => {
    setError(null);
    try {
      const base = { name: form.name, contactName: form.contactName.trim(), phone: form.phone.trim(), email: form.email.trim(), active: form.active };
      if (entry.kind === 'insurer') await saveInsurer.mutateAsync({ ...base, claimsPhone: form.claimsPhone.trim(), id: entry.value?.id });
      else await saveBroker.mutateAsync({ ...base, id: entry.value?.id });
      notify({ tone: 'success', title: `${noun === 'insurer' ? 'Insurer' : 'Broker'} saved`, description: form.name });
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={v ? `Edit ${noun}` : `Add ${noun}`}
      description="Contact details your team uses for renewals and claims."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} onClick={() => void submit()}>
            Save
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Name" required className="sm:col-span-2">
          {(ids) => <Input id={ids.id} value={form.name} maxLength={120} onChange={(e) => set({ name: e.target.value })} />}
        </FormField>
        <FormField label="Contact person">{(ids) => <Input id={ids.id} value={form.contactName} maxLength={120} onChange={(e) => set({ contactName: e.target.value })} />}</FormField>
        <FormField label="Phone">{(ids) => <Input id={ids.id} type="tel" value={form.phone} maxLength={40} onChange={(e) => set({ phone: e.target.value })} />}</FormField>
        <FormField label="Email">{(ids) => <Input id={ids.id} type="email" value={form.email} maxLength={160} onChange={(e) => set({ email: e.target.value })} />}</FormField>
        {entry.kind === 'insurer' && <FormField label="Claims line">{(ids) => <Input id={ids.id} type="tel" value={form.claimsPhone} maxLength={40} onChange={(e) => set({ claimsPhone: e.target.value })} />}</FormField>}
        <Checkbox className="sm:col-span-2" label="Active" checked={form.active} onChange={(e) => set({ active: e.target.checked })} />
      </div>
      {error && (
        <p role="alert" className="mt-4 text-xs text-danger-text">
          {error}
        </p>
      )}
    </Modal>
  );
}
