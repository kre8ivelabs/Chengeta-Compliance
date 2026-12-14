import { useState } from 'react';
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
import { useToast } from '@/components/feedback/ToastProvider';
import { useAuth } from '@/app/contexts/AuthContext';
import {
  useApprovalPolicy,
  useCancelPayment,
  useCompleteRefund,
  useConfirmDirectPayment,
  useDecidePayment,
  useDecideRefund,
  useLookupTransaction,
  usePaymentRequests,
  useRefunds,
  useRequestRefund,
  useTransactions,
} from '@/hooks/usePaymentsQueries';
import { usePermission } from '@/hooks/usePermission';
import { errorMessage } from '@/services/api/errors';
import { approvalBlocker, approvalsGiven } from '@/domain/payments/approval';
import { canStartPayment, remainingDue } from '@/domain/payments/lifecycle';
import type { PaymentRequest, PaymentStatus } from '@/types/payments';
import { formatDateTime } from '@/utils/format';
import { PayDialog } from './PayDialog';
import { CHANNEL_LABEL, PAYMENT_STATUS_LABEL, PAYMENT_STATUS_TONE, REFUND_STATUS_LABEL, SETTLEMENT_LABEL, TRANSACTION_STATUS_LABEL, TRANSACTION_STATUS_TONE } from './paymentLabels';
import { Notice, SimpleTable, money, parseAmount } from './parts';

const GROUPS: { value: string; label: string; statuses: PaymentStatus[] }[] = [
  { value: 'action', label: 'Needs action', statuses: ['quoted', 'approved', 'pending_payment', 'processing', 'failed', 'partially_paid', 'refund_pending'] },
  { value: 'done', label: 'Completed', statuses: ['paid', 'reconciled', 'refunded'] },
  { value: 'closed', label: 'Cancelled', statuses: ['cancelled', 'disputed', 'draft'] },
];

export function RequestsTab() {
  const requests = usePaymentRequests();
  const transactions = useTransactions();
  const refunds = useRefunds();
  const canApprove = usePermission('payments:approve');
  const [group, setGroup] = useState('action');
  const [open, setOpen] = useState<string | null>(null);
  const [paying, setPaying] = useState<PaymentRequest | null>(null);
  const confirmDirect = useConfirmDirectPayment();
  const decideRefund = useDecideRefund();
  const completeRefund = useCompleteRefund();
  const { notify } = useToast();
  const [prompt, setPrompt] = useState<{ title: string; label: string; confirm: string; run: (note: string) => Promise<unknown> } | null>(null);

  if (requests.isError) return <ErrorState message={errorMessage(requests.error)} onRetry={() => void requests.refetch()} />;
  if (requests.isLoading) return <Skeleton className="h-64" />;
  const all = requests.data ?? [];
  const statuses = GROUPS.find((g) => g.value === group)!.statuses;
  const rows = all.filter((r) => statuses.includes(r.status));
  const awaitingDirect = (transactions.data ?? []).filter((t) => t.providerId === 'direct' && t.status === 'processing');
  const pendingRefunds = (refunds.data ?? []).filter((r) => r.paymentRequestId && (r.status === 'requested' || r.status === 'approved'));
  const selected = open ? all.find((r) => r.id === open) : null;

  return (
    <div className="space-y-5">
      {canApprove && (awaitingDirect.length > 0 || pendingRefunds.length > 0) && (
        <Card>
          <CardHeader title="Waiting for an approver" subtitle="Direct payments to confirm against the beneficiary’s receipt, and refunds to decide." />
          <CardBody className="space-y-2 text-sm">
            {awaitingDirect.map((t) => (
              <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line px-3 py-2">
                <span>
                  <span className="font-medium text-ink">{t.paymentReference}</span> · {t.providerName} · receipt {t.providerReference} · <span className="tabular-nums">{money(t.amountMinor, t.currency)}</span>
                </span>
                <span className="flex gap-1.5">
                  <Button size="sm" variant="secondary" onClick={() => setPrompt({ title: 'Reject this payment record', label: 'Reason', confirm: 'Reject', run: (n) => confirmDirect.mutateAsync([t.id, 'rejected', n]) })}>
                    Reject
                  </Button>
                  <Button size="sm" onClick={() => setPrompt({ title: 'Confirm this payment', label: 'How did you confirm it?', confirm: 'Confirm payment', run: (n) => confirmDirect.mutateAsync([t.id, 'confirmed', n]) })}>
                    Confirm
                  </Button>
                </span>
              </div>
            ))}
            {pendingRefunds.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line px-3 py-2">
                <span>
                  Refund of <span className="tabular-nums">{money(r.amountMinor, r.currency)}</span> — {r.reason} <span className="text-ink-muted">({REFUND_STATUS_LABEL[r.status]}; requested by {r.requestedBy})</span>
                </span>
                <span className="flex gap-1.5">
                  {r.status === 'requested' && (
                    <>
                      <Button size="sm" variant="secondary" onClick={() => setPrompt({ title: 'Reject refund', label: 'Reason', confirm: 'Reject', run: (n) => decideRefund.mutateAsync([r.id, 'rejected', n]) })}>
                        Reject
                      </Button>
                      <Button size="sm" onClick={() => setPrompt({ title: 'Approve refund', label: 'Note (optional)', confirm: 'Approve', run: (n) => decideRefund.mutateAsync([r.id, 'approved', n]) })}>
                        Approve
                      </Button>
                    </>
                  )}
                  {r.status === 'approved' && (
                    <Button size="sm" onClick={() => setPrompt({ title: 'Record that the money came back', label: 'Refund reference', confirm: 'Record', run: (n) => completeRefund.mutateAsync([r.id, n]) })}>
                      Record refund received
                    </Button>
                  )}
                </span>
              </div>
            ))}
          </CardBody>
        </Card>
      )}

      <Card>
        <CardHeader
          title="Payment requests"
          subtitle="One request per beneficiary and currency. CHENGETA invoices and third-party obligations are never combined."
          actions={<Select aria-label="Show" size="sm" className="w-40" value={group} onChange={(e) => setGroup(e.target.value)} options={GROUPS.map((g) => ({ value: g.value, label: `${g.label} (${all.filter((r) => g.statuses.includes(r.status)).length})` }))} />}
        />
        <CardBody className="p-0">
          <SimpleTable
            caption="Payment requests"
            headers={['Reference', 'Paid to', 'Raised', { label: 'Amount', right: true }, { label: 'Paid', right: true }, 'Status', { label: 'Actions', srOnly: true }]}
            empty={rows.length === 0 && <p className="px-5 py-6 text-sm text-ink-secondary">Nothing here.</p>}
          >
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="px-3 py-2.5">
                  <button type="button" className="font-medium text-brand-secondary underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-secondary" onClick={() => setOpen(r.id)}>
                    {r.reference}
                  </button>
                  <p className="text-xs text-ink-muted">
                    {r.kind === 'chengeta_invoice' ? 'CHENGETA invoice' : 'Compliance'} · from {r.sourceNumber}
                  </p>
                </td>
                <td className="px-3 py-2.5 text-ink-secondary">
                  {r.beneficiaryName}
                  <p className="text-xs text-ink-muted">{SETTLEMENT_LABEL[r.settlement]}</p>
                </td>
                <td className="px-3 py-2.5 text-xs text-ink-secondary">
                  {formatDateTime(r.createdAt)}
                  <p className="text-ink-muted">{r.requestedBy}</p>
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums text-ink">{money(r.amountMinor, r.currency)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-ink-secondary">
                  {money(r.paidMinor, r.currency)}
                  {r.refundedMinor > 0 && <p className="text-xs">−{money(r.refundedMinor, r.currency)} refunded</p>}
                </td>
                <td className="px-3 py-2.5">
                  <Badge tone={PAYMENT_STATUS_TONE[r.status]}>{PAYMENT_STATUS_LABEL[r.status]}</Badge>
                  {r.status === 'quoted' && (
                    <p className="mt-1 text-xs text-ink-muted">
                      {approvalsGiven(r.approvals)} of {Math.max(1, r.approvalsRequired)} approvals
                    </p>
                  )}
                </td>
                <td className="px-3 py-2.5 text-right">
                  {canStartPayment(r.status) && r.status !== 'processing' && (
                    <Button size="sm" onClick={() => setPaying(r)}>
                      Pay
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </SimpleTable>
        </CardBody>
      </Card>
      {selected && <RequestModal r={selected} onClose={() => setOpen(null)} onPay={() => { setOpen(null); setPaying(selected); }} />}
      <PayDialog request={paying} onClose={() => setPaying(null)} />
      {prompt && (
        <NotePrompt
          {...prompt}
          onClose={() => setPrompt(null)}
          onDone={(title) => {
            setPrompt(null);
            notify({ tone: 'success', title });
          }}
        />
      )}
    </div>
  );
}

function NotePrompt({ title, label, confirm, run, onClose, onDone }: { title: string; label: string; confirm: string; run: (note: string) => Promise<unknown>; onClose: () => void; onDone: (title: string) => void }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      await run(note);
      onDone(`${confirm} — done`);
    } catch (e) {
      setError(errorMessage(e));
    }
    setBusy(false);
  };
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={title}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Back
          </Button>
          <Button loading={busy} onClick={() => void go()}>
            {confirm}
          </Button>
        </>
      }
    >
      <FormField label={label} error={error ?? undefined}>
        {(ids) => <Textarea id={ids.id} invalid={ids.invalid} rows={3} value={note} onChange={(e) => setNote(e.target.value)} />}
      </FormField>
    </Modal>
  );
}

function RequestModal({ r, onClose, onPay }: { r: PaymentRequest; onClose: () => void; onPay: () => void }) {
  const { user } = useAuth();
  const policy = useApprovalPolicy();
  const transactions = useTransactions();
  const canApprove = usePermission('payments:approve');
  const canManage = usePermission('payments:manage');
  const decide = useDecidePayment();
  const cancel = useCancelPayment();
  const refund = useRequestRefund();
  const lookup = useLookupTransaction();
  const { notify } = useToast();
  const [mode, setMode] = useState<null | 'reject' | 'cancel' | 'refund'>(null);
  const [note, setNote] = useState('');
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string | null>(null);
  const blocker = policy.data && user ? approvalBlocker(policy.data, r, { email: user.email, role: user.role }) : null;
  const txs = (transactions.data ?? []).filter((t) => t.paymentRequestId === r.id);
  const refundable = r.paidMinor - r.refundedMinor;

  const act = async (fn: () => Promise<unknown>, title: string) => {
    setError(null);
    try {
      await fn();
      notify({ tone: 'success', title });
      setMode(null);
      setNote('');
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={`${r.reference} — ${r.beneficiaryName}`}
      description={`${PAYMENT_STATUS_LABEL[r.status]} · ${money(remainingDue(r.amountMinor, r.paidMinor, r.refundedMinor), r.currency)} outstanding of ${money(r.amountMinor, r.currency)}`}
      footer={
        <div className="flex w-full flex-wrap justify-end gap-2">
          {mode === null && (
            <>
              {canManage && !['paid', 'reconciled', 'refunded', 'cancelled', 'processing', 'refund_pending'].includes(r.status) && r.paidMinor === 0 && (
                <Button variant="ghost" onClick={() => setMode('cancel')}>
                  Cancel request
                </Button>
              )}
              {canManage && refundable > 0 && r.status !== 'refund_pending' && (
                <Button variant="secondary" onClick={() => setMode('refund')}>
                  Request refund
                </Button>
              )}
              {canApprove && r.status === 'quoted' && (
                <>
                  <Button variant="secondary" onClick={() => setMode('reject')}>
                    Reject
                  </Button>
                  <Button disabled={!policy.data || !!blocker} title={blocker ?? undefined} loading={decide.isPending} onClick={() => void act(() => decide.mutateAsync([r.id, 'approved', '']), 'Approval recorded')}>
                    Approve
                  </Button>
                </>
              )}
              {canStartPayment(r.status) && r.status !== 'processing' && <Button onClick={onPay}>Pay</Button>}
            </>
          )}
          {mode !== null && (
            <>
              <Button variant="secondary" onClick={() => setMode(null)}>
                Back
              </Button>
              <Button
                variant={mode === 'refund' ? 'primary' : 'danger'}
                loading={decide.isPending || cancel.isPending || refund.isPending}
                onClick={() =>
                  void act(
                    () => (mode === 'reject' ? decide.mutateAsync([r.id, 'rejected', note]) : mode === 'cancel' ? cancel.mutateAsync([r.id, note]) : refund.mutateAsync([r.id, parseAmount(amount), note])),
                    mode === 'reject' ? 'Payment rejected' : mode === 'cancel' ? 'Payment request cancelled' : 'Refund requested — another approver must approve it',
                  )
                }
              >
                {mode === 'reject' ? 'Reject payment' : mode === 'cancel' ? 'Cancel request' : 'Request refund'}
              </Button>
            </>
          )}
        </div>
      }
    >
      <div className="space-y-4 text-sm">
        {canApprove && r.status === 'quoted' && blocker && <Notice tone="warning">{blocker}</Notice>}
        {mode && (
          <div className="grid gap-3 sm:grid-cols-2">
            {mode === 'refund' && (
              <FormField label={`Refund amount (${r.currency})`} required hint={`Up to ${money(refundable, r.currency)}`}>
                {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />}
              </FormField>
            )}
            <FormField label="Reason" required className={mode === 'refund' ? '' : 'sm:col-span-2'}>
              {(ids) => <Textarea id={ids.id} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />}
            </FormField>
          </div>
        )}
        {error && (
          <p role="alert" className="font-medium text-danger-text">
            {error}
          </p>
        )}
        <section>
          <h3 className="mb-1 text-xs font-medium uppercase tracking-wide text-ink-muted">What is being paid</h3>
          <ul className="divide-y divide-line rounded-md border border-line">
            {r.allocations.map((a) => (
              <li key={a.description} className="flex justify-between gap-3 px-3 py-2">
                <span className="text-ink-secondary">{a.description}</span>
                <span className="tabular-nums text-ink">{money(a.amountMinor, r.currency)}</span>
              </li>
            ))}
          </ul>
        </section>
        {txs.length > 0 && (
          <section>
            <h3 className="mb-1 text-xs font-medium uppercase tracking-wide text-ink-muted">Payment attempts</h3>
            <ul className="divide-y divide-line rounded-md border border-line">
              {txs.map((t) => (
                <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <span className="text-ink-secondary">
                    {formatDateTime(t.createdAt)} · {t.providerName} · {CHANNEL_LABEL[t.channel]} · <span className="tabular-nums">{money(t.amountMinor, t.currency)}</span>
                    {t.providerReference && <span className="text-ink-muted"> · {t.providerReference}</span>}
                    {t.failureReason && <span className="block text-xs text-danger-text">{t.failureReason}</span>}
                  </span>
                  <span className="flex items-center gap-2">
                    <Badge tone={TRANSACTION_STATUS_TONE[t.status]}>{TRANSACTION_STATUS_LABEL[t.status]}</Badge>
                    {(t.status === 'initiated' || t.status === 'processing') && t.providerId !== 'direct' && (
                      <Button size="sm" variant="ghost" loading={lookup.isPending} onClick={() => void act(() => lookup.mutateAsync([t.id]), 'Status checked with the provider')}>
                        Check status
                      </Button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
        <section>
          <h3 className="mb-1 text-xs font-medium uppercase tracking-wide text-ink-muted">History</h3>
          <ol className="space-y-1.5">
            {r.history.map((h, i) => (
              <li key={`${h.at}-${i}`} className="text-xs">
                <span className="text-ink">{h.note}</span>{' '}
                <span className="text-ink-muted">
                  — {h.actor}, {formatDateTime(h.at)}
                </span>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </Modal>
  );
}
