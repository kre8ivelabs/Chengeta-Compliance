import { useMemo, useState } from 'react';
import { FileUp, FilePlus2, FileText } from 'lucide-react';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { ErrorState } from '@/components/ui/ErrorState';
import { Skeleton } from '@/components/ui/Skeleton';
import { FormField } from '@/components/forms/FormField';
import { Input } from '@/components/forms/Input';
import { Select } from '@/components/forms/Select';
import { Textarea } from '@/components/forms/Textarea';
import { Checkbox } from '@/components/forms/Checkbox';
import { useToast } from '@/components/feedback/ToastProvider';
import { useCancelObligation, useCreateObligation, useImportStatement, useObligations, usePaymentsReference, useVerifyObligation } from '@/hooks/usePaymentsQueries';
import { usePermission } from '@/hooks/usePermission';
import { errorMessage } from '@/services/api/errors';
import { obligationOutstanding } from '@/domain/payments/quotation';
import { summariseArrears } from '@/domain/payments/arrears';
import { CURRENCIES, type Currency } from '@/types/compliance';
import type { FeeCategory, Obligation } from '@/types/payments';
import { formatDate } from '@/utils/format';
import { AMOUNT_SOURCE_LABEL, FEE_CATEGORY_LABEL, VERIFICATION_LABEL, VERIFICATION_TONE } from './paymentLabels';
import { Notice, SimpleTable, money, parseAmount } from './parts';

const CATEGORY_OPTIONS = Object.entries(FEE_CATEGORY_LABEL).map(([value, label]) => ({ value, label }));
const TEMPLATE = 'registration,category,reference,description,amount,penalties,currency,due_date\nABC 1234,vehicle_licence,ZIN-000123,Vehicle licence renewal,90.00,0,USD,2026-12-31\n';

export function ArrearsTab({ onQuote }: { onQuote: (vehicleIds: string[], categories: FeeCategory[]) => void }) {
  const obligations = useObligations();
  const ref = usePaymentsReference();
  const canManage = usePermission('payments.initiate');
  const canApprove = usePermission('payments.verify');
  const [verification, setVerification] = useState('');
  const [currency, setCurrency] = useState('');
  const [showSettled, setShowSettled] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [deciding, setDeciding] = useState<{ o: Obligation; action: 'verified' | 'disputed' | 'cancel' } | null>(null);

  const all = obligations.data ?? [];
  const rows = useMemo(
    () => all.filter((o) => (showSettled || (o.status !== 'settled' && o.status !== 'cancelled')) && (!verification || o.verification === verification) && (!currency || o.currency === currency)),
    [all, showSettled, verification, currency],
  );
  const benName = (id: string) => ref.data?.beneficiaries.find((b) => b.id === id)?.name ?? id;
  const summary = useMemo(() => summariseArrears(all, { vehicle: (id) => id ?? 'Organisation', category: (c) => FEE_CATEGORY_LABEL[c], beneficiary: benName }, new Date().toISOString().slice(0, 10)), [all, ref.data]); // eslint-disable-line react-hooks/exhaustive-deps

  if (obligations.isError) return <ErrorState message={errorMessage(obligations.error)} onRetry={() => void obligations.refetch()} />;
  if (obligations.isLoading) return <Skeleton className="h-64" />;

  const toggle = (id: string) => setSelected((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });
  const quoteSelection = () => {
    const chosen = all.filter((o) => selected.has(o.id));
    onQuote([...new Set(chosen.map((o) => o.vehicleId).filter((v): v is string => !!v))], [...new Set(chosen.map((o) => o.category))]);
  };

  return (
    <div className="space-y-5">
      <div className="grid gap-4 md:grid-cols-2">
        {CURRENCIES.map((c) => {
          const t = summary.totals[c];
          return (
            <Card key={c}>
              <CardHeader title={`Outstanding in ${c}`} subtitle="Verified balances and unverified amounts are never added together." />
              <CardBody>
                <dl className="grid grid-cols-3 gap-3 text-sm">
                  <div>
                    <dt className="text-xs text-ink-muted">Verified</dt>
                    <dd className="text-lg font-semibold tabular-nums text-ink">{money(t?.verifiedMinor ?? 0, c)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-ink-muted">Unverified</dt>
                    <dd className="text-lg font-semibold tabular-nums text-warning-text">{money(t?.unverifiedMinor ?? 0, c)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-ink-muted">Disputed</dt>
                    <dd className="text-lg font-semibold tabular-nums text-danger-text">{money(t?.disputedMinor ?? 0, c)}</dd>
                  </div>
                </dl>
                <p className="mt-2 text-xs text-ink-secondary">
                  {t?.count ?? 0} open item{t?.count === 1 ? '' : 's'}; {money(t?.overdueMinor ?? 0, c)} past due.
                </p>
              </CardBody>
            </Card>
          );
        })}
      </div>

      <Notice>
        Amounts come only from beneficiary statements, notices and connected providers, or from your own records. CHENGETA does not calculate official fees or arrears. An amount can be paid only after
        someone other than the person who recorded it verifies it against the beneficiary’s own document.
      </Notice>

      <Card>
        <CardHeader
          title="Arrears register"
          actions={
            canManage && (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" onClick={() => setImporting(true)}>
                  <FileUp className="h-4 w-4" aria-hidden /> Import statement
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>
                  <FilePlus2 className="h-4 w-4" aria-hidden /> Record amount
                </Button>
                <Button size="sm" disabled={!selected.size} onClick={quoteSelection}>
                  <FileText className="h-4 w-4" aria-hidden /> Quote selected ({selected.size})
                </Button>
              </div>
            )
          }
        />
        <CardBody className="space-y-3 p-0">
          <div className="flex flex-wrap items-center gap-3 px-5 pt-1">
            <Select aria-label="Verification" size="sm" className="w-44" value={verification} onChange={(e) => setVerification(e.target.value)} placeholder="All verification states" options={Object.entries(VERIFICATION_LABEL).map(([value, label]) => ({ value, label }))} />
            <Select aria-label="Currency" size="sm" className="w-32" value={currency} onChange={(e) => setCurrency(e.target.value)} placeholder="All currencies" options={CURRENCIES.map((c) => ({ value: c, label: c }))} />
            <Checkbox label="Include settled and cancelled" checked={showSettled} onChange={(e) => setShowSettled(e.target.checked)} />
          </div>
          <SimpleTable
            caption="Obligations"
            minWidth={1000}
            headers={[{ label: 'Select', srOnly: true }, 'Vehicle', 'Category', 'Beneficiary · reference', 'Due', 'Source', 'Verification', { label: 'Outstanding', right: true }, { label: 'Actions', srOnly: true }]}
            empty={rows.length === 0 && <p className="px-5 py-6 text-sm text-ink-secondary">No obligations match these filters.</p>}
          >
            {rows.map((o) => {
              const open = o.status !== 'settled' && o.status !== 'cancelled';
              return (
                <tr key={o.id}>
                  <td className="px-3 py-2.5">{open && <input type="checkbox" aria-label={`Select ${o.reference}`} className="h-4 w-4 accent-brand-secondary" checked={selected.has(o.id)} onChange={() => toggle(o.id)} />}</td>
                  <td className="px-3 py-2.5 text-ink">{o.vehicleLabel ?? <span className="text-ink-muted">Organisation</span>}</td>
                  <td className="px-3 py-2.5 text-ink-secondary">
                    {FEE_CATEGORY_LABEL[o.category]}
                    <p className="text-xs text-ink-muted">{o.description}</p>
                  </td>
                  <td className="px-3 py-2.5 text-ink-secondary">
                    {benName(o.beneficiaryId)}
                    <p className="text-xs text-ink-muted">{o.reference}</p>
                  </td>
                  <td className="px-3 py-2.5 text-ink-secondary">{formatDate(o.dueDate)}</td>
                  <td className="px-3 py-2.5 text-xs text-ink-secondary">
                    {AMOUNT_SOURCE_LABEL[o.source]}
                    <p className="text-ink-muted">{o.sourceDetail}</p>
                  </td>
                  <td className="px-3 py-2.5">
                    <Badge tone={VERIFICATION_TONE[o.verification]}>{VERIFICATION_LABEL[o.verification]}</Badge>
                    {o.status !== 'outstanding' && <p className="mt-1 text-xs text-ink-muted">{o.status.replace('_', ' ')}</p>}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-ink">
                    {money(obligationOutstanding(o), o.currency)}
                    {o.penaltiesMinor > 0 && <p className="text-xs text-ink-muted">incl. {money(o.penaltiesMinor, o.currency)} confirmed penalties</p>}
                    {o.paidMinor > 0 && <p className="text-xs text-ink-muted">{money(o.paidMinor, o.currency)} paid</p>}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    {open && (
                      <div className="flex justify-end gap-1">
                        {canApprove && o.verification !== 'verified' && (
                          <Button size="sm" variant="ghost" onClick={() => setDeciding({ o, action: 'verified' })}>
                            Verify
                          </Button>
                        )}
                        {canApprove && o.verification !== 'disputed' && (
                          <Button size="sm" variant="ghost" onClick={() => setDeciding({ o, action: 'disputed' })}>
                            Dispute
                          </Button>
                        )}
                        {canManage && o.paidMinor === 0 && (
                          <Button size="sm" variant="ghost" onClick={() => setDeciding({ o, action: 'cancel' })}>
                            Cancel
                          </Button>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </SimpleTable>
        </CardBody>
      </Card>
      {adding && <RecordObligationModal onClose={() => setAdding(false)} />}
      {importing && <ImportStatementModal onClose={() => setImporting(false)} />}
      {deciding && <DecideModal {...deciding} onClose={() => setDeciding(null)} />}
    </div>
  );
}

function RecordObligationModal({ onClose }: { onClose: () => void }) {
  const ref = usePaymentsReference();
  const create = useCreateObligation();
  const { notify } = useToast();
  const [f, setF] = useState({ vehicleId: '', beneficiaryId: '', category: 'vehicle_licence', description: '', reference: '', amount: '', penalties: '0', currency: 'USD', dueDate: '', source: 'manual_entry', sourceDetail: '' });
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const err = (k: string) => errors[k]?.[0];
  const submit = async () => {
    try {
      await create.mutateAsync([
        {
          vehicleId: f.vehicleId || null,
          beneficiaryId: f.beneficiaryId,
          category: f.category as FeeCategory,
          description: f.description,
          reference: f.reference,
          amountMinor: parseAmount(f.amount),
          penaltiesMinor: parseAmount(f.penalties || '0'),
          currency: f.currency as Currency,
          dueDate: f.dueDate,
          source: f.source as 'manual_entry' | 'imported_statement',
          sourceDetail: f.sourceDetail,
        },
      ]);
      notify({ tone: 'success', title: 'Amount recorded as unverified', description: 'Another approver must verify it before it can be paid.' });
      onClose();
    } catch (e) {
      const d = (e as { details?: Record<string, string[]> }).details;
      setErrors(d ?? { form: [errorMessage(e)] });
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Record an amount owed"
      description="Enter it exactly as the beneficiary’s statement or notice shows. Do not enter estimates here; use the fee schedule for those."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={create.isPending} onClick={() => void submit()}>
            Record
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label="Vehicle" hint="Leave empty for an organisation-level amount.">
          {(ids) => <Select id={ids.id} aria-describedby={ids.describedBy} value={f.vehicleId} onChange={set('vehicleId')} placeholder="Organisation-level" options={(ref.data?.vehicles ?? []).map((v) => ({ value: v.id, label: v.label }))} />}
        </FormField>
        <FormField label="Beneficiary" required error={err('beneficiaryId')}>
          {(ids) => <Select id={ids.id} value={f.beneficiaryId} onChange={set('beneficiaryId')} placeholder="Choose…" options={(ref.data?.beneficiaries ?? []).filter((b) => b.type !== 'chengeta').map((b) => ({ value: b.id, label: b.name }))} />}
        </FormField>
        <FormField label="Category" required>
          {(ids) => <Select id={ids.id} value={f.category} onChange={set('category')} options={CATEGORY_OPTIONS} />}
        </FormField>
        <FormField label="Beneficiary reference" required error={err('reference')}>
          {(ids) => <Input id={ids.id} invalid={ids.invalid} value={f.reference} maxLength={60} onChange={set('reference')} />}
        </FormField>
        <FormField label="Description" required error={err('description')} className="sm:col-span-2">
          {(ids) => <Input id={ids.id} invalid={ids.invalid} value={f.description} maxLength={120} onChange={set('description')} />}
        </FormField>
        <FormField label="Amount" required error={err('amountMinor') ?? err('amount')}>
          {(ids) => <Input id={ids.id} invalid={ids.invalid} inputMode="decimal" value={f.amount} onChange={set('amount')} />}
        </FormField>
        <FormField label="Confirmed penalties" hint="Only penalties the beneficiary has stated." error={err('penaltiesMinor')}>
          {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} inputMode="decimal" value={f.penalties} onChange={set('penalties')} />}
        </FormField>
        <FormField label="Currency" required>
          {(ids) => <Select id={ids.id} value={f.currency} onChange={set('currency')} options={CURRENCIES.map((c) => ({ value: c, label: c }))} />}
        </FormField>
        <FormField label="Due date" required error={err('dueDate')}>
          {(ids) => <Input id={ids.id} type="date" invalid={ids.invalid} value={f.dueDate} onChange={set('dueDate')} />}
        </FormField>
        <FormField label="Source" required>
          {(ids) => <Select id={ids.id} value={f.source} onChange={set('source')} options={[{ value: 'manual_entry', label: 'Notice or letter (manual entry)' }, { value: 'imported_statement', label: 'Beneficiary statement' }]} />}
        </FormField>
        <FormField label="Source document" required hint="e.g. “ZINARA notice 14 Nov 2026”" error={err('sourceDetail')}>
          {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} value={f.sourceDetail} maxLength={120} onChange={set('sourceDetail')} />}
        </FormField>
      </div>
      {errors.form && (
        <p role="alert" className="mt-3 text-sm font-medium text-danger-text">
          {errors.form[0]}
        </p>
      )}
    </Modal>
  );
}

function ImportStatementModal({ onClose }: { onClose: () => void }) {
  const ref = usePaymentsReference();
  const imp = useImportStatement();
  const { notify } = useToast();
  const [beneficiaryId, setBeneficiaryId] = useState('');
  const [name, setName] = useState('');
  const [csv, setCsv] = useState('');
  const [result, setResult] = useState<{ rows: { line: number; ok: boolean; message: string; label: string }[]; created: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = async (dryRun: boolean) => {
    setError(null);
    try {
      const r = await imp.mutateAsync([beneficiaryId, name, csv, dryRun]);
      setResult(r);
      if (!dryRun) {
        notify({ tone: 'success', title: `${r.created} amount${r.created === 1 ? '' : 's'} imported`, description: 'They are unverified until checked.' });
        onClose();
      }
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const ok = result?.rows.filter((r) => r.ok).length ?? 0;
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Import a beneficiary statement"
      description="Paste or upload a CSV built from the statement. Check the preview first; nothing is saved until you import."
      footer={
        <>
          <Button variant="ghost" onClick={() => setCsv(TEMPLATE)}>
            Use template
          </Button>
          <Button variant="secondary" loading={imp.isPending && imp.variables?.[3] === true} disabled={!beneficiaryId || !csv} onClick={() => void run(true)}>
            Check file
          </Button>
          <Button loading={imp.isPending && imp.variables?.[3] === false} disabled={!result || ok === 0} onClick={() => void run(false)}>
            Import {ok} row{ok === 1 ? '' : 's'}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="Beneficiary" required>
            {(ids) => <Select id={ids.id} value={beneficiaryId} onChange={(e) => setBeneficiaryId(e.target.value)} placeholder="Choose…" options={(ref.data?.beneficiaries ?? []).filter((b) => b.type !== 'chengeta').map((b) => ({ value: b.id, label: b.name }))} />}
          </FormField>
          <FormField label="Statement name" required>
            {(ids) => <Input id={ids.id} value={name} maxLength={120} placeholder="ZINARA statement November 2026" onChange={(e) => setName(e.target.value)} />}
          </FormField>
        </div>
        <FormField label="CSV file">
          {(ids) => (
            <input
              id={ids.id}
              type="file"
              accept=".csv,text/csv"
              className="block text-sm"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void file.text().then((t) => { setCsv(t); setResult(null); });
              }}
            />
          )}
        </FormField>
        <FormField label="Or paste CSV" hint="Columns: registration, category, reference, description, amount, penalties, currency, due_date.">
          {(ids) => <Textarea id={ids.id} aria-describedby={ids.describedBy} rows={6} value={csv} onChange={(e) => { setCsv(e.target.value); setResult(null); }} className="font-mono text-xs" />}
        </FormField>
        {error && (
          <p role="alert" className="text-sm font-medium text-danger-text">
            {error}
          </p>
        )}
        {result && (
          <ul className="max-h-56 space-y-1 overflow-y-auto rounded-md border border-line p-2 text-xs" aria-label="Import preview">
            {result.rows.map((r) => (
              <li key={r.line} className={r.ok ? 'text-ink-secondary' : 'text-danger-text'}>
                Line {r.line}: {r.label} — {r.message}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}

function DecideModal({ o, action, onClose }: { o: Obligation; action: 'verified' | 'disputed' | 'cancel'; onClose: () => void }) {
  const verify = useVerifyObligation();
  const cancel = useCancelObligation();
  const { notify } = useToast();
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    try {
      if (action === 'cancel') await cancel.mutateAsync([o.id, note]);
      else await verify.mutateAsync([o.id, action, note]);
      notify({ tone: 'success', title: action === 'cancel' ? 'Obligation cancelled' : action === 'verified' ? 'Amount verified' : 'Amount marked as disputed' });
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const title = action === 'cancel' ? 'Cancel this obligation' : action === 'verified' ? 'Verify this amount' : 'Dispute this amount';
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={title}
      description={`${o.reference} · ${money(o.amountMinor + o.penaltiesMinor, o.currency)}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Back
          </Button>
          <Button variant={action === 'cancel' ? 'danger' : 'primary'} loading={verify.isPending || cancel.isPending} onClick={() => void submit()}>
            {action === 'cancel' ? 'Cancel obligation' : action === 'verified' ? 'Verify' : 'Mark disputed'}
          </Button>
        </>
      }
    >
      <FormField label={action === 'verified' ? 'What did you check it against?' : 'Reason'} required error={error ?? undefined}>
        {(ids) => <Textarea id={ids.id} invalid={ids.invalid} rows={3} value={note} onChange={(e) => setNote(e.target.value)} />}
      </FormField>
    </Modal>
  );
}
