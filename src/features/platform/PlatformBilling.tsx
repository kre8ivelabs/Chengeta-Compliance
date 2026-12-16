import { useState } from 'react';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { ErrorState } from '@/components/ui/ErrorState';
import { Skeleton } from '@/components/ui/Skeleton';
import { FormField } from '@/components/forms/FormField';
import { Input } from '@/components/forms/Input';
import { commercialAdminServerSupport } from '@/services/paymentsService';
import { Select } from '@/components/forms/Select';
import { Textarea } from '@/components/forms/Textarea';
import { useToast } from '@/components/feedback/ToastProvider';
import {
  useCommercialAdmin,
  useCompleteChengetaRefund,
  useConfirmBankTransfer,
  useIssueCreditNote,
  useIssueServiceInvoice,
  useIssueSubscriptionInvoice,
  usePaymentsAdmin,
  useRecordSettlement,
  useSetPaymentInstructions,
  useUpdateProvider,
  useVoidInvoice,
} from '@/hooks/usePaymentsQueries';
import { useRejectPaymentReport } from '@/hooks/useCommercialQueries';
import { errorMessage } from '@/services/api/errors';
import { INVOICE_KIND_LABEL, INVOICE_STATUS_LABEL, INVOICE_STATUS_TONE } from '@/constants/commercialLabels';
import { modeBlocker } from '@/domain/payments/providers';
import type { Invoice } from '@/types/commercial';
import type { PaymentProvider, ProviderMode } from '@/types/payments';
import { formatDate, formatDateTime } from '@/utils/format';
import { CHANNEL_LABEL, LEDGER_LABEL, PAYMENT_STATUS_LABEL, PAYMENT_STATUS_TONE, PROVIDER_MODE_LABEL, PROVIDER_MODE_TONE, TRANSACTION_STATUS_LABEL, TRANSACTION_STATUS_TONE } from '@/features/payments/paymentLabels';
import { SimpleTable, money, parseAmount } from '@/features/payments/parts';

const balance = (i: Invoice) => Math.max(0, i.totalMinor - i.paidMinor - i.creditedMinor);
type Action = { kind: 'confirm' | 'void' | 'credit' | 'reject'; invoice: Invoice } | { kind: 'issue' } | { kind: 'refund'; refundId: string };

export function PlatformInvoices() {
  const view = useCommercialAdmin();
  const payments = usePaymentsAdmin();
  const [action, setAction] = useState<Action | null>(null);
  const [status, setStatus] = useState('open');
  if (view.isError) return <ErrorState message={errorMessage(view.error)} onRetry={() => void view.refetch()} />;
  if (!view.data) return <Skeleton className="h-64" />;
  const v = view.data;
  const org = (id: string) => v.customTerms.find((c) => c.organisationId === id)?.organisationName ?? id;
  const list = v.invoices.filter((i) => status === 'all' || (status === 'open' ? ['issued', 'overdue', 'partially_paid', 'payment_reported'].includes(i.status) : i.status === status));
  const owed = (payments.data?.refunds ?? []).filter((r) => r.invoiceId && r.status === 'approved');
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader
          title="CHENGETA invoices"
          subtitle="Subscription, onboarding, training, integration and service invoices. Kept separate from customers’ third-party obligations."
          actions={
            <div className="flex gap-2">
              <Select aria-label="Show" size="sm" className="w-44" value={status} onChange={(e) => setStatus(e.target.value)} options={[{ value: 'open', label: 'Awaiting payment' }, { value: 'paid', label: 'Paid' }, { value: 'void', label: 'Void' }, { value: 'all', label: 'All' }]} />
              {commercialAdminServerSupport.invoiceIssuing && (
                <Button size="sm" onClick={() => setAction({ kind: 'issue' })}>
                  Issue invoice
                </Button>
              )}
            </div>
          }
        />
        <CardBody className="p-0">
          <SimpleTable
            caption="Invoices"
            minWidth={1000}
            headers={['Invoice', 'Customer', 'Issued · due', { label: 'Total', right: true }, { label: 'Balance', right: true }, 'Status', { label: 'Actions', srOnly: true }]}
            empty={list.length === 0 && <p className="px-5 py-6 text-sm text-ink-secondary">No invoices.</p>}
          >
            {list.map((i) => (
              <tr key={i.id}>
                <td className="px-3 py-2.5">
                  <span className="font-medium text-ink">{i.number}</span>
                  <p className="text-xs text-ink-muted">
                    {INVOICE_KIND_LABEL[i.kind]}
                    {i.pricingVersion != null ? ` · pricing v${i.pricingVersion}` : ''}
                  </p>
                </td>
                <td className="px-3 py-2.5 text-ink-secondary">{org(i.organisationId)}</td>
                <td className="px-3 py-2.5 text-xs text-ink-secondary">
                  {formatDate(i.issuedAt)} · {formatDate(i.dueDate)}
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums">{money(i.totalMinor, i.currency)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{i.status === 'void' ? '—' : money(balance(i), i.currency)}</td>
                <td className="px-3 py-2.5">
                  <Badge tone={INVOICE_STATUS_TONE[i.status]}>{INVOICE_STATUS_LABEL[i.status]}</Badge>
                  {i.paymentReference && <p className="mt-1 text-xs text-ink-muted">Customer ref. {i.paymentReference}</p>}
                </td>
                <td className="px-3 py-2.5 text-right">
                  <div className="flex justify-end gap-1">
                    {balance(i) > 0 && i.status !== 'void' && (
                      <Button size="sm" variant="secondary" onClick={() => setAction({ kind: 'confirm', invoice: i })}>
                        Confirm transfer
                      </Button>
                    )}
                    {i.status === 'payment_reported' && (
                      <Button size="sm" variant="ghost" onClick={() => setAction({ kind: 'reject', invoice: i })}>
                        Not found
                      </Button>
                    )}
                    {i.status !== 'void' && commercialAdminServerSupport.creditNotes && (
                      <Button size="sm" variant="ghost" onClick={() => setAction({ kind: 'credit', invoice: i })}>
                        Credit
                      </Button>
                    )}
                    {i.paidMinor === 0 && i.status !== 'void' && (
                      <Button size="sm" variant="ghost" onClick={() => setAction({ kind: 'void', invoice: i })}>
                        Void
                      </Button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </SimpleTable>
        </CardBody>
      </Card>
      {owed.length > 0 && commercialAdminServerSupport.chengetaRefunds && (
        <Card>
          <CardHeader title="Refunds owed to customers" subtitle="From credit notes on invoices that were already paid." />
          <CardBody className="space-y-2 text-sm">
            {owed.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line px-3 py-2">
                <span>
                  {org(r.organisationId)} · <span className="tabular-nums">{money(r.amountMinor, r.currency)}</span> · {r.reason}
                </span>
                <Button size="sm" onClick={() => setAction({ kind: 'refund', refundId: r.id })}>
                  Record refund paid
                </Button>
              </div>
            ))}
          </CardBody>
        </Card>
      )}
      {v.creditNotes.length > 0 && (
        <Card>
          <CardHeader title="Credit notes" />
          <CardBody className="p-0">
            <SimpleTable caption="Credit notes" headers={['Number', 'Invoice', 'Customer', 'Reason', 'Issued', { label: 'Amount', right: true }]}>
              {v.creditNotes.map((c) => (
                <tr key={c.id}>
                  <td className="px-3 py-2 font-medium text-ink">{c.number}</td>
                  <td className="px-3 py-2 text-ink-secondary">{c.invoiceNumber}</td>
                  <td className="px-3 py-2 text-ink-secondary">{org(c.organisationId)}</td>
                  <td className="px-3 py-2 text-ink-secondary">{c.reason}</td>
                  <td className="px-3 py-2 text-xs text-ink-secondary">
                    {formatDate(c.issuedAt)} · {c.issuedBy}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{money(c.amountMinor, c.currency)}</td>
                </tr>
              ))}
            </SimpleTable>
          </CardBody>
        </Card>
      )}
      <InstructionsCard key={v.manualPaymentInstructions ?? ''} text={v.manualPaymentInstructions} />
      {action && <ActionModal action={action} orgs={v.customTerms.map((c) => ({ value: c.organisationId, label: c.organisationName }))} fees={v.settings.serviceFees} onClose={() => setAction(null)} />}
    </div>
  );
}

function InstructionsCard({ text }: { text: string | null }) {
  const set = useSetPaymentInstructions();
  const { notify } = useToast();
  const [value, setValue] = useState(text ?? '');
  const [reason, setReason] = useState('');
  return (
    <Card>
      <CardHeader title="Bank-transfer instructions" subtitle="Shown to customers on the billing page. Enter CHENGETA TECHNOLOGIES’ real account details only." />
      <CardBody className="space-y-3">
        <Textarea aria-label="Bank-transfer instructions" rows={4} value={value} onChange={(e) => setValue(e.target.value)} placeholder="Bank, branch, account name, account number, reference to quote" />
        <Input aria-label="Reason for the change" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason for the change (kept in the audit log)" />
        <Button size="sm" loading={set.isPending} onClick={() => set.mutateAsync({ text: value, reason }).then(() => { setReason(''); notify({ tone: 'success', title: 'Instructions saved' }); }).catch((e: unknown) => notify({ tone: 'error', title: 'Not saved', description: errorMessage(e) }))}>
          Save instructions
        </Button>
      </CardBody>
    </Card>
  );
}

function ActionModal({ action, orgs, fees, onClose }: { action: Action; orgs: { value: string; label: string }[]; fees: { code: string; name: string; amountMinor: number | null; active: boolean }[]; onClose: () => void }) {
  const confirm = useConfirmBankTransfer();
  const voidInv = useVoidInvoice();
  const credit = useIssueCreditNote();
  const issueSub = useIssueSubscriptionInvoice();
  const issueSvc = useIssueServiceInvoice();
  const refund = useCompleteChengetaRefund();
  const reject = useRejectPaymentReport();
  const { notify } = useToast();
  const [text, setText] = useState('');
  const [reason, setReason] = useState('');
  const [amount, setAmount] = useState('');
  const [orgId, setOrgId] = useState(orgs[0]?.value ?? '');
  const [what, setWhat] = useState('subscription');
  const [qty, setQty] = useState('1');
  const [error, setError] = useState<string | null>(null);
  const busy = reject.isPending || confirm.isPending || voidInv.isPending || credit.isPending || issueSub.isPending || issueSvc.isPending || refund.isPending;
  const inv = 'invoice' in action ? action.invoice : null;
  const title = action.kind === 'reject' ? `Reported payment not found for ${inv!.number}` : action.kind === 'confirm' ? `Confirm bank transfer for ${inv!.number}` : action.kind === 'void' ? `Void ${inv!.number}` : action.kind === 'credit' ? `Credit note on ${inv!.number}` : action.kind === 'issue' ? 'Issue an invoice' : 'Record refund paid';
  const run = async () => {
    setError(null);
    try {
      if (action.kind === 'confirm') await confirm.mutateAsync({ invoiceId: action.invoice.id, statementReference: text, amountMinor: amount.trim() ? parseAmount(amount) : null, reason });
      if (action.kind === 'reject') await reject.mutateAsync({ invoiceId: action.invoice.id, reason: text });
      if (action.kind === 'void') await voidInv.mutateAsync({ invoiceId: action.invoice.id, reason: text });
      if (action.kind === 'credit') await credit.mutateAsync({ invoiceId: action.invoice.id, amountMinor: parseAmount(amount), reason: text });
      if (action.kind === 'issue') {
        if (what === 'subscription') await issueSub.mutateAsync(orgId);
        else await issueSvc.mutateAsync({ orgId, feeCode: what, quantity: Number(qty), note: text });
      }
      if (action.kind === 'refund') await refund.mutateAsync({ refundId: action.refundId, bankReference: text });
      notify({ tone: 'success', title: `${title} — done` });
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={title}
      description={action.kind === 'reject' ? 'Use when the customer’s reported transfer cannot be found on CHENGETA’s bank statement. The invoice goes back to awaiting payment and the customer sees your reason.' : action.kind === 'confirm' ? 'Only after you have found the money on CHENGETA’s bank statement.' : action.kind === 'credit' ? 'The invoice itself is not changed. A credit beyond the unpaid balance becomes a refund owed.' : undefined}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant={action.kind === 'void' ? 'danger' : 'primary'} loading={busy} onClick={() => void run()}>
            {action.kind === 'issue' ? 'Issue' : action.kind === 'void' ? 'Void invoice' : 'Save'}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {action.kind === 'issue' && (
          <>
            <FormField label="Customer">{(ids) => <Select id={ids.id} value={orgId} onChange={(e) => setOrgId(e.target.value)} options={orgs} />}</FormField>
            <FormField label="Invoice for">
              {(ids) => (
                <Select
                  id={ids.id}
                  value={what}
                  onChange={(e) => setWhat(e.target.value)}
                  options={[{ value: 'subscription', label: 'Current subscription period' }, ...fees.map((f) => ({ value: f.code, label: `${f.name}${f.amountMinor == null || !f.active ? ' (price not set)' : ` — ${money(f.amountMinor, 'USD')}`}` }))]}
                />
              )}
            </FormField>
            {what !== 'subscription' && <FormField label="Quantity">{(ids) => <Input id={ids.id} type="number" min={1} value={qty} onChange={(e) => setQty(e.target.value)} />}</FormField>}
          </>
        )}
        {(action.kind === 'confirm' || action.kind === 'credit') && (
          <FormField label={action.kind === 'confirm' ? 'Amount received (empty = full balance)' : 'Credit amount'} hint={inv ? `Balance ${money(balance(inv), inv.currency)}` : undefined}>
            {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />}
          </FormField>
        )}
        <FormField label={action.kind === 'confirm' ? 'Bank statement reference' : action.kind === 'refund' ? 'Bank reference of the refund' : action.kind === 'issue' ? 'Note on the invoice line (optional)' : 'Reason'}>
          {(ids) => <Input id={ids.id} value={text} onChange={(e) => setText(e.target.value)} />}
        </FormField>
        {action.kind === 'confirm' && (
          <FormField label="Reason / verification note" required hint="For example: “Matched on the CBZ statement of 14 Dec”. Kept in the audit log.">
            {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} value={reason} onChange={(e) => setReason(e.target.value)} />}
          </FormField>
        )}
        {error && (
          <p role="alert" className="text-sm font-medium text-danger-text">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------

export function PlatformPayments() {
  const view = usePaymentsAdmin();
  const [provider, setProvider] = useState<PaymentProvider | null>(null);
  const [settling, setSettling] = useState(false);
  if (view.isError) return <ErrorState message={errorMessage(view.error)} onRetry={() => void view.refetch()} />;
  if (!view.data) return <Skeleton className="h-64" />;
  const v = view.data;
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Payment providers" subtitle="Live mode is refused until an agreement, server-side credentials, certification and a live test transaction are recorded. Credentials are never entered here." />
        <CardBody className="grid gap-3 md:grid-cols-2">
          {v.providers.map((p) => (
            <div key={p.id} className="rounded-md border border-line p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-ink">{p.name}</span>
                <Badge tone={PROVIDER_MODE_TONE[p.mode]}>{PROVIDER_MODE_LABEL[p.mode]}</Badge>
              </div>
              <p className="mt-1 text-xs text-ink-secondary">{p.summary}</p>
              <dl className="mt-2 grid grid-cols-2 gap-x-3 text-xs text-ink-secondary">
                <dt>Credentials on server</dt>
                <dd>{p.credentialsConfigured ? 'Yes' : 'No'}</dd>
                <dt>Agreement signed</dt>
                <dd>{p.agreementSignedAt ? formatDate(p.agreementSignedAt) : '—'}</dd>
                <dt>Certification</dt>
                <dd>{p.certificationCompletedAt ? formatDate(p.certificationCompletedAt) : '—'}</dd>
                <dt>Live test</dt>
                <dd>{p.liveTestPassedAt ? formatDate(p.liveTestPassedAt) : '—'}</dd>
                <dt>Refunds · payouts · split</dt>
                <dd>
                  {p.capabilities.refunds} · {p.capabilities.payouts} · {p.capabilities.splitSettlement}
                </dd>
              </dl>
              <Button size="sm" variant="secondary" className="mt-2" onClick={() => setProvider(p)}>
                Update evidence & mode
              </Button>
            </div>
          ))}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Ledger balances" subtitle="Platform-wide, per ledger and currency. Currencies are never combined." />
        <CardBody>
          <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-5">
            {Object.entries(v.balances).map(([k, b]) => (
              <div key={k} className="rounded-md border border-line p-3">
                <dt className="text-xs text-ink-muted">{LEDGER_LABEL[k as keyof typeof LEDGER_LABEL]}</dt>
                <dd className="mt-1 tabular-nums text-ink">
                  {Object.entries(b).length === 0
                    ? '—'
                    : Object.entries(b).map(([c, n]) => (
                        <p key={c}>{money(n ?? 0, c)}</p>
                      ))}
                </dd>
              </div>
            ))}
          </dl>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Transactions"
          subtitle="Amounts, references and statuses only. Customer documents are not visible here."
          actions={
            commercialAdminServerSupport.settlements ? (
              <Button size="sm" disabled={v.unsettled.length === 0} onClick={() => setSettling(true)}>
                Record settlement ({v.unsettled.length})
              </Button>
            ) : (
              <span className="text-xs text-ink-muted">Settlement recording is not yet available in the live service.</span>
            )
          }
        />
        <CardBody className="p-0">
          <SimpleTable caption="Transactions" minWidth={1000} headers={['Date', 'Customer', 'Payment', 'Provider · channel', { label: 'Amount', right: true }, { label: 'Fee', right: true }, 'Status', 'Settled']} empty={v.transactions.length === 0 && <p className="px-5 py-6 text-sm text-ink-secondary">No transactions.</p>}>
            {v.transactions.slice(0, 100).map((t) => (
              <tr key={t.id}>
                <td className="px-3 py-2 text-xs text-ink-secondary">{formatDateTime(t.createdAt)}</td>
                <td className="px-3 py-2 text-ink-secondary">{t.organisationName}</td>
                <td className="px-3 py-2 font-medium text-ink">{t.paymentReference}</td>
                <td className="px-3 py-2 text-xs text-ink-secondary">
                  {t.providerName} · {CHANNEL_LABEL[t.channel]}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{money(t.amountMinor, t.currency)}</td>
                <td className="px-3 py-2 text-right tabular-nums text-ink-secondary">{t.providerFeeMinor != null ? money(t.providerFeeMinor, t.currency) : '—'}</td>
                <td className="px-3 py-2">
                  <Badge tone={TRANSACTION_STATUS_TONE[t.status]}>{TRANSACTION_STATUS_LABEL[t.status]}</Badge>
                </td>
                <td className="px-3 py-2 text-xs text-ink-secondary">{t.settlementBatchId ? 'Yes' : t.providerId === 'direct' ? 'Paid directly' : 'No'}</td>
              </tr>
            ))}
          </SimpleTable>
        </CardBody>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="Webhook log" subtitle="Every provider notification and what happened to it." />
          <CardBody>
            {v.webhookEvents.length === 0 ? (
              <p className="text-sm text-ink-secondary">No notifications yet.</p>
            ) : (
              <ul className="space-y-1.5 text-xs">
                {v.webhookEvents.slice(0, 30).map((e) => (
                  <li key={e.id} className="flex flex-wrap gap-2">
                    <Badge tone={e.outcome === 'applied' ? 'success' : e.outcome === 'rejected' ? 'danger' : 'neutral'}>{e.outcome}</Badge>
                    <span className="text-ink-secondary">{e.detail}</span>
                    <span className="text-ink-muted">{formatDateTime(e.receivedAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Settlements" />
          <CardBody>
            {v.settlements.length === 0 ? (
              <p className="text-sm text-ink-secondary">No settlement statements recorded.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {v.settlements.map((s) => (
                  <li key={s.id} className="rounded-md border border-line px-3 py-2">
                    <span className="font-medium text-ink">{s.statementReference}</span> · {s.providerName} → {s.beneficiaryName}{' '}
                    <Badge tone={s.status === 'confirmed' ? 'success' : 'danger'}>{s.status}</Badge>
                    <p className="text-xs text-ink-secondary">
                      Gross {money(s.grossMinor, s.currency)} · fees {money(s.feesMinor, s.currency)} · net {money(s.netMinor, s.currency)} · {s.transactionIds.length} payments
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader title="Payment requests across customers" />
        <CardBody className="p-0">
          <SimpleTable caption="Payment requests" headers={['Reference', 'Customer', 'Paid to', { label: 'Amount', right: true }, 'Status']}>
            {v.paymentRequests.slice(0, 100).map((r) => (
              <tr key={r.id}>
                <td className="px-3 py-2 font-medium text-ink">{r.reference}</td>
                <td className="px-3 py-2 text-ink-secondary">{r.organisationName}</td>
                <td className="px-3 py-2 text-ink-secondary">{r.beneficiaryName}</td>
                <td className="px-3 py-2 text-right tabular-nums">{money(r.amountMinor, r.currency)}</td>
                <td className="px-3 py-2">
                  <Badge tone={PAYMENT_STATUS_TONE[r.status]}>{PAYMENT_STATUS_LABEL[r.status]}</Badge>
                </td>
              </tr>
            ))}
          </SimpleTable>
        </CardBody>
      </Card>
      {provider && <ProviderModal p={provider} onClose={() => setProvider(null)} />}
      {settling && <SettlementModal unsettled={v.unsettled} beneficiaries={v.beneficiaries} onClose={() => setSettling(false)} />}
    </div>
  );
}

function ProviderModal({ p, onClose }: { p: PaymentProvider; onClose: () => void }) {
  const update = useUpdateProvider();
  const { notify } = useToast();
  const [mode, setMode] = useState<ProviderMode>(p.mode);
  const [agreement, setAgreement] = useState(p.agreementSignedAt?.slice(0, 10) ?? '');
  const [cert, setCert] = useState(p.certificationCompletedAt?.slice(0, 10) ?? '');
  const [live, setLive] = useState(p.liveTestPassedAt?.slice(0, 10) ?? '');
  const [pct, setPct] = useState(p.feePercent == null ? '' : String(p.feePercent));
  const [fixed, setFixed] = useState(p.feeFixedMinor == null ? '' : (p.feeFixedMinor / 100).toFixed(2));
  const [error, setError] = useState<string | null>(null);
  const draft = { ...p, agreementSignedAt: agreement || null, certificationCompletedAt: cert || null, liveTestPassedAt: live || null };
  const blocker = modeBlocker(draft, mode);
  const save = async () => {
    setError(null);
    try {
      await update.mutateAsync({ id: p.id, input: { mode, agreementSignedAt: agreement || null, certificationCompletedAt: cert || null, liveTestPassedAt: live || null, feePercent: pct.trim() ? Number(pct) : null, feeFixedMinor: fixed.trim() ? parseAmount(fixed) : null } });
      notify({ tone: 'success', title: `${p.name} updated` });
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      size="md"
      title={p.name}
      description="Record evidence from the signed agreement and provider certification. Dates you enter are audited."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={update.isPending} disabled={!!blocker} onClick={() => void save()}>
            Save
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label="Mode" className="sm:col-span-2" error={blocker ?? undefined}>
          {(ids) => <Select id={ids.id} value={mode} onChange={(e) => setMode(e.target.value as ProviderMode)} options={(Object.keys(PROVIDER_MODE_LABEL) as ProviderMode[]).map((m) => ({ value: m, label: PROVIDER_MODE_LABEL[m] }))} />}
        </FormField>
        <FormField label="Merchant agreement signed">{(ids) => <Input id={ids.id} type="date" value={agreement} onChange={(e) => setAgreement(e.target.value)} />}</FormField>
        <FormField label="Certification completed">{(ids) => <Input id={ids.id} type="date" value={cert} onChange={(e) => setCert(e.target.value)} />}</FormField>
        <FormField label="Live test passed">{(ids) => <Input id={ids.id} type="date" value={live} onChange={(e) => setLive(e.target.value)} />}</FormField>
        <FormField label="Credentials on server">{(ids) => <Input id={ids.id} readOnly value={p.credentialsConfigured ? 'Configured' : 'Not configured (set on the API server)'} />}</FormField>
        <FormField label="Fee (%)">{(ids) => <Input id={ids.id} inputMode="decimal" value={pct} onChange={(e) => setPct(e.target.value)} />}</FormField>
        <FormField label="Fixed fee (US$)">{(ids) => <Input id={ids.id} inputMode="decimal" value={fixed} onChange={(e) => setFixed(e.target.value)} />}</FormField>
      </div>
      {error && (
        <p role="alert" className="mt-3 text-sm font-medium text-danger-text">
          {error}
        </p>
      )}
    </Modal>
  );
}

function SettlementModal({ unsettled, beneficiaries, onClose }: { unsettled: { id: string; providerId: string; providerName: string; paymentReference: string; amountMinor: number; providerFeeMinor: number | null; currency: 'USD' | 'ZWG'; paymentRequestId: string }[]; beneficiaries: { id: string; name: string }[]; onClose: () => void }) {
  const record = useRecordSettlement();
  const { notify } = useToast();
  const providers = [...new Map(unsettled.map((t) => [t.providerId, t.providerName])).entries()];
  const [providerId, setProviderId] = useState(providers[0]?.[0] ?? '');
  const [beneficiaryId, setBeneficiaryId] = useState('');
  const [currency, setCurrency] = useState<'USD' | 'ZWG'>('USD');
  const [chosen, setChosen] = useState<string[]>([]);
  const [ref, setRef] = useState('');
  const [net, setNet] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const rows = unsettled.filter((t) => t.providerId === providerId && t.currency === currency);
  const expected = rows.filter((t) => chosen.includes(t.id)).reduce((s, t) => s + t.amountMinor - (t.providerFeeMinor ?? 0), 0);
  const save = async () => {
    setError(null);
    try {
      const b = await record.mutateAsync({ providerId, beneficiaryId, currency, transactionIds: chosen, statementReference: ref, netMinor: parseAmount(net), note });
      notify({ tone: b.status === 'confirmed' ? 'success' : 'warning', title: b.status === 'confirmed' ? 'Settlement matched' : 'Settlement recorded with a discrepancy' });
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Record a provider settlement"
      description="Match a provider settlement statement to the payments it covers."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={record.isPending} disabled={!chosen.length || !beneficiaryId} onClick={() => void save()}>
            Record settlement
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-3">
          <FormField label="Provider">{(ids) => <Select id={ids.id} value={providerId} onChange={(e) => { setProviderId(e.target.value); setChosen([]); }} options={providers.map(([value, label]) => ({ value, label }))} />}</FormField>
          <FormField label="Settled to">{(ids) => <Select id={ids.id} value={beneficiaryId} onChange={(e) => setBeneficiaryId(e.target.value)} placeholder="Choose…" options={beneficiaries.map((b) => ({ value: b.id, label: b.name }))} />}</FormField>
          <FormField label="Currency">{(ids) => <Select id={ids.id} value={currency} onChange={(e) => { setCurrency(e.target.value as 'USD' | 'ZWG'); setChosen([]); }} options={[{ value: 'USD', label: 'USD' }, { value: 'ZWG', label: 'ZWG' }]} />}</FormField>
        </div>
        <ul className="max-h-48 space-y-1 overflow-y-auto rounded-md border border-line p-2 text-sm">
          {rows.length === 0 && <li className="text-ink-secondary">No unsettled payments for this provider and currency.</li>}
          {rows.map((t) => (
            <li key={t.id}>
              <label className="flex items-center gap-2">
                <input type="checkbox" className="h-4 w-4 accent-brand-secondary" checked={chosen.includes(t.id)} onChange={(e) => setChosen(e.target.checked ? [...chosen, t.id] : chosen.filter((x) => x !== t.id))} />
                {t.paymentReference} · {money(t.amountMinor, t.currency)}
              </label>
            </li>
          ))}
        </ul>
        <div className="grid gap-3 sm:grid-cols-3">
          <FormField label="Settlement reference">{(ids) => <Input id={ids.id} value={ref} onChange={(e) => setRef(e.target.value)} />}</FormField>
          <FormField label="Net amount on statement" hint={`Expected ${money(expected, currency)}`}>{(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} inputMode="decimal" value={net} onChange={(e) => setNet(e.target.value)} />}</FormField>
          <FormField label="Note">{(ids) => <Input id={ids.id} value={note} onChange={(e) => setNote(e.target.value)} />}</FormField>
        </div>
        {error && (
          <p role="alert" className="text-sm font-medium text-danger-text">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
