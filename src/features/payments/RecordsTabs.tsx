import { useState } from 'react';
import { Download, FileSpreadsheet } from 'lucide-react';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { ErrorState } from '@/components/ui/ErrorState';
import { Skeleton } from '@/components/ui/Skeleton';
import { Input } from '@/components/forms/Input';
import { Select } from '@/components/forms/Select';
import { useToast } from '@/components/feedback/ToastProvider';
import { useOrganisation } from '@/app/contexts/OrganisationContext';
import { useBilling } from '@/hooks/useCommercialQueries';
import { useLedger, useObligations, usePaymentRequests, usePaymentsReference, useReceipts, useReconcile, useReconciliation, useRefunds, useTransactions } from '@/hooks/usePaymentsQueries';
import { usePermission } from '@/hooks/usePermission';
import { errorMessage } from '@/services/api/errors';
import { downloadReceiptPdf } from '@/features/admin/billing/receiptPdf';
import { obligationOutstanding } from '@/domain/payments/quotation';
import type { LedgerKey } from '@/types/payments';
import { downloadCsv } from '@/utils/csv';
import { formatDate, formatDateTime } from '@/utils/format';
import { CHANNEL_LABEL, FEE_CATEGORY_LABEL, LEDGER_LABEL, PAYMENT_STATUS_LABEL, REFUND_STATUS_LABEL, TRANSACTION_STATUS_LABEL, TRANSACTION_STATUS_TONE, VERIFICATION_LABEL } from './paymentLabels';
import { SimpleTable, money } from './parts';

const dec = (minor: number) => (minor / 100).toFixed(2);

export function HistoryTab() {
  const tx = useTransactions();
  const refunds = useRefunds();
  if (tx.isError) return <ErrorState message={errorMessage(tx.error)} onRetry={() => void tx.refetch()} />;
  if (tx.isLoading) return <Skeleton className="h-64" />;
  const list = tx.data ?? [];
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Payment history" subtitle="Every payment attempt, with the provider’s reference and how it was confirmed." />
        <CardBody className="p-0">
          <SimpleTable
            caption="Payment attempts"
            minWidth={900}
            headers={['Date', 'Payment', 'Provider · channel', 'Provider reference', { label: 'Amount', right: true }, { label: 'Provider fee', right: true }, 'Status']}
            empty={list.length === 0 && <p className="px-5 py-6 text-sm text-ink-secondary">No payments yet.</p>}
          >
            {list.map((t) => (
              <tr key={t.id}>
                <td className="px-3 py-2.5 text-xs text-ink-secondary">{formatDateTime(t.createdAt)}</td>
                <td className="px-3 py-2.5 font-medium text-ink">{t.paymentReference}</td>
                <td className="px-3 py-2.5 text-ink-secondary">
                  {t.providerName}
                  <p className="text-xs text-ink-muted">
                    {CHANNEL_LABEL[t.channel]}
                    {t.mode === 'demonstration' ? ' · demonstration' : ''}
                  </p>
                </td>
                <td className="px-3 py-2.5 text-xs text-ink-secondary">{t.providerReference ?? '—'}</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-ink">{money(t.amountMinor, t.currency)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-ink-secondary">{t.providerFeeMinor != null ? money(t.providerFeeMinor, t.currency) : '—'}</td>
                <td className="px-3 py-2.5">
                  <Badge tone={TRANSACTION_STATUS_TONE[t.status]}>{TRANSACTION_STATUS_LABEL[t.status]}</Badge>
                  {t.failureReason && <p className="mt-1 text-xs text-danger-text">{t.failureReason}</p>}
                </td>
              </tr>
            ))}
          </SimpleTable>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Refunds" />
        <CardBody className="p-0">
          <SimpleTable
            caption="Refunds"
            headers={['Requested', 'Reason', 'Route', { label: 'Amount', right: true }, 'Status']}
            empty={(refunds.data ?? []).length === 0 && <p className="px-5 py-6 text-sm text-ink-secondary">No refunds.</p>}
          >
            {(refunds.data ?? []).map((r) => (
              <tr key={r.id}>
                <td className="px-3 py-2.5 text-xs text-ink-secondary">
                  {formatDateTime(r.requestedAt)}
                  <p className="text-ink-muted">{r.requestedBy}</p>
                </td>
                <td className="px-3 py-2.5 text-ink-secondary">{r.reason}</td>
                <td className="px-3 py-2.5 text-xs text-ink-secondary">{r.note}</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-ink">{money(r.amountMinor, r.currency)}</td>
                <td className="px-3 py-2.5">
                  <Badge tone={r.status === 'completed' ? 'success' : r.status === 'rejected' ? 'neutral' : 'warning'}>{REFUND_STATUS_LABEL[r.status]}</Badge>
                </td>
              </tr>
            ))}
          </SimpleTable>
        </CardBody>
      </Card>
    </div>
  );
}

export function ReceiptsTab() {
  const receipts = useReceipts();
  const { current } = useOrganisation();
  const { notify } = useToast();
  if (receipts.isError) return <ErrorState message={errorMessage(receipts.error)} onRetry={() => void receipts.refetch()} />;
  if (receipts.isLoading) return <Skeleton className="h-64" />;
  const list = receipts.data ?? [];
  return (
    <Card>
      <CardHeader title="Receipts" subtitle="Issued only for confirmed payments. A receipt for a third-party payment is CHENGETA’s record, not the beneficiary’s official receipt." />
      <CardBody className="p-0">
        <SimpleTable
          caption="Receipts"
          headers={['Receipt', 'For', 'Paid to', 'Confirmed', { label: 'Amount', right: true }, { label: 'Download', srOnly: true }]}
          empty={list.length === 0 && <p className="px-5 py-6 text-sm text-ink-secondary">No receipts yet.</p>}
        >
          {list.map((r) => (
            <tr key={r.id}>
              <td className="px-3 py-2.5 font-medium text-ink">{r.number}</td>
              <td className="px-3 py-2.5 text-ink-secondary">
                {r.subjectNumber}
                <p className="text-xs text-ink-muted">{r.subject === 'invoice' ? 'CHENGETA invoice' : 'Compliance payment'}</p>
              </td>
              <td className="px-3 py-2.5 text-ink-secondary">{r.beneficiaryName}</td>
              <td className="px-3 py-2.5 text-xs text-ink-secondary">
                {formatDateTime(r.issuedAt)}
                <p className="text-ink-muted">{r.confirmedBy}</p>
              </td>
              <td className="px-3 py-2.5 text-right tabular-nums text-ink">{money(r.amountMinor, r.currency)}</td>
              <td className="px-3 py-2.5 text-right">
                <Button size="sm" variant="ghost" onClick={() => void downloadReceiptPdf(r, current?.name ?? '', true).catch((e: unknown) => notify({ tone: 'error', title: 'Could not create the receipt', description: errorMessage(e) }))}>
                  <Download className="h-4 w-4" aria-hidden /> PDF
                </Button>
              </td>
            </tr>
          ))}
        </SimpleTable>
      </CardBody>
    </Card>
  );
}

const LEDGERS = Object.keys(LEDGER_LABEL) as LedgerKey[];

export function ReconciliationTab() {
  const rec = useReconciliation();
  const reconcile = useReconcile();
  const canWrite = usePermission('finance.manage');
  const { notify } = useToast();
  const [ledgerKey, setLedgerKey] = useState<LedgerKey>('obligations');
  const ledger = useLedger(ledgerKey);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [statement, setStatement] = useState('');

  if (rec.isError) return <ErrorState message={errorMessage(rec.error)} onRetry={() => void rec.refetch()} />;
  if (rec.isLoading || !rec.data) return <Skeleton className="h-64" />;
  const { unmatched, awaiting, matched } = rec.data;

  const run = async () => {
    try {
      const n = await reconcile.mutateAsync([[...chosen], statement]);
      notify({ tone: 'success', title: `${n} payment${n === 1 ? '' : 's'} reconciled` });
      setChosen(new Set());
      setStatement('');
    } catch (e) {
      notify({ tone: 'error', title: 'Could not reconcile', description: errorMessage(e) });
    }
  };

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Unmatched confirmed payments" subtitle="Tick the payments you have found on your bank or beneficiary statement." />
        <CardBody className="space-y-3 p-0">
          <SimpleTable
            caption="Unmatched payments"
            headers={[{ label: 'Select', srOnly: true }, 'Confirmed', 'Payment', 'Provider reference', { label: 'Amount', right: true }]}
            empty={unmatched.length === 0 && <p className="px-5 py-6 text-sm text-ink-secondary">Everything confirmed has been reconciled.</p>}
          >
            {unmatched.map((t) => (
              <tr key={t.id}>
                <td className="px-3 py-2.5">
                  {canWrite && (
                    <input
                      type="checkbox"
                      aria-label={`Select ${t.paymentReference}`}
                      className="h-4 w-4 accent-brand-secondary"
                      checked={chosen.has(t.id)}
                      onChange={() => setChosen((s) => {
                        const n = new Set(s);
                        if (n.has(t.id)) n.delete(t.id);
                        else n.add(t.id);
                        return n;
                      })}
                    />
                  )}
                </td>
                <td className="px-3 py-2.5 text-xs text-ink-secondary">{t.confirmedAt ? formatDateTime(t.confirmedAt) : '—'}</td>
                <td className="px-3 py-2.5 font-medium text-ink">{t.paymentReference}</td>
                <td className="px-3 py-2.5 text-xs text-ink-secondary">{t.providerReference}</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-ink">{money(t.amountMinor, t.currency)}</td>
              </tr>
            ))}
          </SimpleTable>
          {canWrite && unmatched.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 px-5 pb-4">
              <Input aria-label="Statement reference" className="w-72" placeholder="Statement, e.g. CBZ statement Nov 2026" value={statement} onChange={(e) => setStatement(e.target.value)} />
              <Button disabled={!chosen.size} loading={reconcile.isPending} onClick={() => void run()}>
                Mark {chosen.size} as reconciled
              </Button>
            </div>
          )}
          <p className="px-5 pb-4 text-xs text-ink-muted">
            {awaiting.length} payment{awaiting.length === 1 ? '' : 's'} still waiting for provider or approver confirmation · {matched.length} reconciled.
          </p>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Ledgers"
          subtitle="Append-only. Corrections are recorded as reversing entries; nothing is edited or deleted."
          actions={<Select aria-label="Ledger" size="sm" className="w-72" value={ledgerKey} onChange={(e) => setLedgerKey(e.target.value as LedgerKey)} options={LEDGERS.map((k) => ({ value: k, label: LEDGER_LABEL[k] }))} />}
        />
        <CardBody className="space-y-3 p-0">
          <div className="flex flex-wrap gap-4 px-5 text-sm">
            {Object.entries(ledger.data?.balances[ledgerKey] ?? {}).map(([c, b]) => (
              <p key={c}>
                {c} balance (debits less credits): <span className="font-semibold tabular-nums">{money(b ?? 0, c)}</span>
              </p>
            ))}
          </div>
          <SimpleTable
            caption={LEDGER_LABEL[ledgerKey]}
            headers={['Date', 'Type', 'Reference', 'Description', { label: 'Debit', right: true }, { label: 'Credit', right: true }]}
            empty={(ledger.data?.entries ?? []).length === 0 && <p className="px-5 py-6 text-sm text-ink-secondary">No entries.</p>}
          >
            {(ledger.data?.entries ?? []).slice(0, 200).map((e) => (
              <tr key={e.id}>
                <td className="px-3 py-2 text-xs text-ink-secondary">{formatDateTime(e.at)}</td>
                <td className="px-3 py-2 text-xs text-ink-secondary">
                  {e.type.replace(/_/g, ' ')}
                  {e.correctsEntryId && <Badge tone="outline" className="ml-1">correction</Badge>}
                </td>
                <td className="px-3 py-2 text-xs text-ink">{e.reference}</td>
                <td className="px-3 py-2 text-xs text-ink-secondary">{e.description}</td>
                <td className="px-3 py-2 text-right text-xs tabular-nums text-ink">{e.debitMinor ? money(e.debitMinor, e.currency) : ''}</td>
                <td className="px-3 py-2 text-right text-xs tabular-nums text-ink">{e.creditMinor ? money(e.creditMinor, e.currency) : ''}</td>
              </tr>
            ))}
          </SimpleTable>
        </CardBody>
      </Card>
    </div>
  );
}

/** Downloadable reports. Each keeps currencies in separate columns or rows; nothing is converted. */
export function ReportsTab() {
  const tx = useTransactions();
  const obligations = useObligations();
  const requests = usePaymentRequests();
  const refunds = useRefunds();
  const billing = useBilling();
  const ref = usePaymentsReference();
  const ledger = useLedger();
  const { current } = useOrganisation();
  const [day, setDay] = useState(new Date().toISOString().slice(0, 10));
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const slug = (current?.name ?? 'organisation').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const ben = (id: string) => ref.data?.beneficiaries.find((b) => b.id === id)?.name ?? id;
  const ready = tx.data && obligations.data && requests.data && refunds.data && billing.data && ledger.data;

  const reports: { title: string; description: string; control?: React.ReactNode; run: () => void }[] = [
    {
      title: 'Daily payments',
      description: 'Payments confirmed on one day.',
      control: <Input type="date" aria-label="Day" className="w-40" value={day} onChange={(e) => setDay(e.target.value)} />,
      run: () =>
        downloadCsv(
          `${slug}-payments-${day}.csv`,
          ['Confirmed at', 'Payment reference', 'Provider', 'Channel', 'Provider reference', 'Currency', 'Amount', 'Provider fee'],
          tx.data!.filter((t) => t.status === 'succeeded' && (t.confirmedAt ?? '').startsWith(day)).map((t) => [t.confirmedAt ?? '', t.paymentReference, t.providerName, CHANNEL_LABEL[t.channel], t.providerReference ?? '', t.currency, dec(t.amountMinor), t.providerFeeMinor != null ? dec(t.providerFeeMinor) : '']),
        ),
    },
    {
      title: 'Monthly statement',
      description: 'All ledger entries for one month, by ledger and currency.',
      control: <Input type="month" aria-label="Month" className="w-40" value={month} onChange={(e) => setMonth(e.target.value)} />,
      run: () =>
        downloadCsv(
          `${slug}-statement-${month}.csv`,
          ['Date', 'Ledger', 'Type', 'Reference', 'Description', 'Currency', 'Debit', 'Credit', 'Corrects entry'],
          ledger.data!.entries.filter((e) => e.at.startsWith(month)).map((e) => [e.at, LEDGER_LABEL[e.ledger], e.type, e.reference, e.description, e.currency, dec(e.debitMinor), dec(e.creditMinor), e.correctsEntryId ?? '']),
        ),
    },
    {
      title: 'Outstanding arrears',
      description: 'Open obligations with source and verification.',
      run: () =>
        downloadCsv(
          `${slug}-arrears.csv`,
          ['Vehicle', 'Category', 'Beneficiary', 'Reference', 'Due date', 'Currency', 'Outstanding', 'Confirmed penalties', 'Source', 'Source detail', 'Verification'],
          obligations.data!.filter((o) => o.status === 'outstanding' || o.status === 'part_paid').map((o) => [o.vehicleLabel ?? 'Organisation', FEE_CATEGORY_LABEL[o.category], ben(o.beneficiaryId), o.reference, o.dueDate, o.currency, dec(obligationOutstanding(o)), dec(o.penaltiesMinor), o.source, o.sourceDetail, VERIFICATION_LABEL[o.verification]]),
        ),
    },
    {
      title: 'Payment requests',
      description: 'Every request with approvals and status.',
      run: () =>
        downloadCsv(
          `${slug}-payment-requests.csv`,
          ['Reference', 'Raised', 'Raised by', 'Paid to', 'Kind', 'Currency', 'Amount', 'Paid', 'Refunded', 'Status', 'Approvals'],
          requests.data!.map((r) => [r.reference, r.createdAt, r.requestedBy, r.beneficiaryName, r.kind, r.currency, dec(r.amountMinor), dec(r.paidMinor), dec(r.refundedMinor), PAYMENT_STATUS_LABEL[r.status], r.approvals.map((a) => `${a.decision} by ${a.by} ${a.at}`).join('; ')]),
        ),
    },
    {
      title: 'Unmatched transactions',
      description: 'Confirmed payments not yet reconciled.',
      run: () =>
        downloadCsv(
          `${slug}-unmatched.csv`,
          ['Confirmed at', 'Payment reference', 'Provider', 'Provider reference', 'Currency', 'Amount'],
          tx.data!.filter((t) => t.status === 'succeeded' && !t.reconciledAt).map((t) => [t.confirmedAt ?? '', t.paymentReference, t.providerName, t.providerReference ?? '', t.currency, dec(t.amountMinor)]),
        ),
    },
    {
      title: 'Refunds',
      description: 'Refund requests, approvals and outcomes.',
      run: () =>
        downloadCsv(
          `${slug}-refunds.csv`,
          ['Requested', 'Requested by', 'Reason', 'Currency', 'Amount', 'Status', 'Approved by', 'Completed', 'Note'],
          refunds.data!.map((r) => [r.requestedAt, r.requestedBy, r.reason, r.currency, dec(r.amountMinor), REFUND_STATUS_LABEL[r.status], r.approvedBy ?? '', r.completedAt ?? '', r.note]),
        ),
    },
    {
      title: 'CHENGETA invoices',
      description: 'Subscription and service invoices, payments and credits.',
      run: () =>
        downloadCsv(
          `${slug}-chengeta-invoices.csv`,
          ['Invoice', 'Kind', 'Issued', 'Due', 'Period start', 'Period end', 'Currency', 'Total', 'Paid', 'Credited', 'Status'],
          billing.data!.invoices.map((i) => [i.number, i.kind, i.issuedAt, i.dueDate, i.periodStart ?? '', i.periodEnd ?? '', i.currency, dec(i.totalMinor), dec(i.paidMinor), dec(i.creditedMinor), i.status]),
        ),
    },
  ];

  return (
    <Card>
      <CardHeader title="Financial reports" subtitle="CSV files for your own accounting. USD and ZWG are reported separately and never converted." />
      <CardBody>
        <ul className="divide-y divide-line">
          {reports.map((r) => (
            <li key={r.title} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div>
                <p className="font-medium text-ink">{r.title}</p>
                <p className="text-xs text-ink-secondary">{r.description}</p>
              </div>
              <div className="flex items-center gap-2">
                {r.control}
                <Button size="sm" variant="secondary" disabled={!ready} onClick={r.run}>
                  <FileSpreadsheet className="h-4 w-4" aria-hidden /> Download CSV
                </Button>
              </div>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-ink-muted">Reports were last refreshed {formatDate(new Date().toISOString())}. Demonstration data is not real financial information.</p>
      </CardBody>
    </Card>
  );
}
