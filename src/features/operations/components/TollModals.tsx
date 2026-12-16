import { useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/forms/FormField';
import { Input } from '@/components/forms/Input';
import { Select } from '@/components/forms/Select';
import { Textarea } from '@/components/forms/Textarea';
import { useToast } from '@/components/feedback/ToastProvider';
import { useCreateTollAccount, useCreateTollTransaction, useReconcileTolls, useTollAccounts } from '@/hooks/useOperationsQueries';
import { TRANSACTION_CATEGORY_LABEL } from '@/constants/operationsLabels';
import { CURRENCIES, type Currency } from '@/types/compliance';
import type { TollAccount, TransactionCategory } from '@/types/operations';
import { errorMessage } from '@/services/api/errors';
import { toIsoDate } from '@/utils/dates';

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

export function NewTransactionModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const accounts = useTollAccounts();
  const create = useCreateTollTransaction();
  const { notify } = useToast();
  const [v, setV] = useState({ accountId: '', reference: '', date: toIsoDate(new Date()), location: '', registration: '', cardNumber: '', category: 'toll' as TransactionCategory, amount: '', currency: 'USD' as Currency });
  const [error, setError] = useState<string | null>(null);
  if (!open) return null;
  const set = (p: Partial<typeof v>) => setV((s) => ({ ...s, ...p }));
  const submit = async () => {
    setError(null);
    try {
      const tx = await create.mutateAsync({
        accountId: v.accountId,
        reference: v.reference.trim(),
        date: v.date,
        location: v.location.trim(),
        registration: v.registration.trim() || null,
        cardNumber: v.cardNumber.trim() || null,
        category: v.category,
        amount: { amount: Number(v.amount), currency: v.currency },
      });
      notify({ tone: 'success', title: 'Transaction recorded', description: tx.vehicleLabel ? `Suggested match: ${tx.vehicleLabel}. Confirm it under Reconciliation.` : 'No vehicle matched. Resolve it under Reconciliation.' });
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <Modal open onClose={onClose} title="Record a toll transaction" description="Copy the details from the receipt or statement." size="lg" footer={<Footer onClose={onClose} onSubmit={() => void submit()} busy={create.isPending} label="Record transaction" />}>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Account" required>
          {(ids) => <Select id={ids.id} value={v.accountId} onChange={(e) => set({ accountId: e.target.value })} placeholder="Choose an account" options={(accounts.data ?? []).map((a) => ({ value: a.id, label: a.label }))} />}
        </FormField>
        <FormField label="Transaction reference" required hint="As printed on the receipt. Used to prevent duplicates.">
          {(ids) => <Input id={ids.id} value={v.reference} maxLength={64} onChange={(e) => set({ reference: e.target.value })} />}
        </FormField>
        <FormField label="Date" required>{(ids) => <Input id={ids.id} type="date" max={toIsoDate(new Date())} value={v.date} onChange={(e) => set({ date: e.target.value })} />}</FormField>
        <FormField label="Toll plaza or location" required>{(ids) => <Input id={ids.id} value={v.location} maxLength={120} onChange={(e) => set({ location: e.target.value })} />}</FormField>
        <FormField label="Registration" hint="Used to suggest a vehicle match.">{(ids) => <Input id={ids.id} value={v.registration} maxLength={20} onChange={(e) => set({ registration: e.target.value })} />}</FormField>
        <FormField label="Toll card number">{(ids) => <Input id={ids.id} value={v.cardNumber} maxLength={40} onChange={(e) => set({ cardNumber: e.target.value })} />}</FormField>
        <FormField label="Category" required>
          {(ids) => <Select id={ids.id} value={v.category} onChange={(e) => set({ category: e.target.value as TransactionCategory })} options={Object.entries(TRANSACTION_CATEGORY_LABEL).map(([value, label]) => ({ value, label }))} />}
        </FormField>
        <div className="grid grid-cols-[1fr_7rem] gap-2">
          <FormField label="Amount" required>{(ids) => <Input id={ids.id} inputMode="decimal" value={v.amount} onChange={(e) => set({ amount: e.target.value })} placeholder="0.00" />}</FormField>
          <FormField label="Currency">{(ids) => <Select id={ids.id} value={v.currency} onChange={(e) => set({ currency: e.target.value as Currency })} options={CURRENCIES.map((c) => ({ value: c, label: c }))} />}</FormField>
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-4 text-xs text-danger-text">
          {error}
        </p>
      )}
    </Modal>
  );
}

export function NewAccountModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const create = useCreateTollAccount();
  const { notify } = useToast();
  const [v, setV] = useState({ provider: 'ICEcash' as TollAccount['provider'], accountReference: '', label: '' });
  const [error, setError] = useState<string | null>(null);
  if (!open) return null;
  const submit = async () => {
    setError(null);
    try {
      await create.mutateAsync(v);
      notify({ tone: 'success', title: 'Account added', description: 'Record or import its transactions. No balance is shown unless the provider is connected.' });
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <Modal open onClose={onClose} title="Add a toll or fleet account" size="sm" footer={<Footer onClose={onClose} onSubmit={() => void submit()} busy={create.isPending} label="Add account" />}>
      <div className="space-y-4">
        <FormField label="Provider" required>
          {(ids) => <Select id={ids.id} value={v.provider} onChange={(e) => setV((s) => ({ ...s, provider: e.target.value as TollAccount['provider'] }))} options={['ICEcash', 'ZINARA', 'Other'].map((p) => ({ value: p, label: p }))} />}
        </FormField>
        <FormField label="Account reference" required hint="The account number the provider gave you.">
          {(ids) => <Input id={ids.id} value={v.accountReference} maxLength={60} onChange={(e) => setV((s) => ({ ...s, accountReference: e.target.value }))} />}
        </FormField>
        <FormField label="Label" required>{(ids) => <Input id={ids.id} value={v.label} maxLength={80} onChange={(e) => setV((s) => ({ ...s, label: e.target.value }))} placeholder="e.g. Haulage ICEcash account" />}</FormField>
      </div>
      {error && (
        <p role="alert" className="mt-4 text-xs text-danger-text">
          {error}
        </p>
      )}
    </Modal>
  );
}

/** Mark transactions disputed or excluded; a note is required. */
export function ReconcileNoteModal({ ids, status, onClose }: { ids: string[]; status: 'disputed' | 'excluded' | null; onClose: () => void }) {
  const reconcile = useReconcileTolls();
  const { notify } = useToast();
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  if (!status) return null;
  const submit = async () => {
    setError(null);
    try {
      const n = await reconcile.mutateAsync({ ids, status, note });
      notify({ tone: 'success', title: `${n} transaction${n === 1 ? '' : 's'} marked ${status}` });
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <Modal open onClose={onClose} title={status === 'disputed' ? 'Dispute transactions' : 'Exclude transactions'} description={`${ids.length} selected. ${status === 'disputed' ? 'Raise the dispute with the provider; this records it here.' : 'Excluded transactions are kept but left out of fleet expenditure.'}`} size="sm" footer={<Footer onClose={onClose} onSubmit={() => void submit()} busy={reconcile.isPending} label="Save" />}>
      <FormField label="Reason" required error={error ?? undefined}>
        {(ids2) => <Textarea id={ids2.id} invalid={ids2.invalid} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />}
      </FormField>
    </Modal>
  );
}
