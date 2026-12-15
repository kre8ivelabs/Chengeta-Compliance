import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Download, Plus } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Tabs } from '@/components/ui/Tabs';
import { Skeleton } from '@/components/ui/Skeleton';
import { ErrorState } from '@/components/ui/ErrorState';
import { EmptyState } from '@/components/ui/EmptyState';
import { Pagination } from '@/components/ui/Pagination';
import { DemoDataBadge } from '@/components/ui/DemoDataBadge';
import { FormField } from '@/components/forms/FormField';
import { Input } from '@/components/forms/Input';
import { Select } from '@/components/forms/Select';
import { ScopeFilters, scopeLabel, type Scope } from '@/components/filters/ScopeFilters';
import { useToast } from '@/components/feedback/ToastProvider';
import { useFinance, useRecordExchangeRate } from '@/hooks/useAnalyticsQueries';
import { usePermission } from '@/hooks/usePermission';
import { useTabParam } from '@/hooks/useTabParam';
import { RegulatoryNotice } from '@/features/operations/components/RegulatoryNotice';
import { ROUTES } from '@/constants/routes';
import { RECONCILIATION_LABEL } from '@/constants/operationsLabels';
import { convert, type AmountByKey, type CurrencySummary, type SpendEntry, type SpendPaymentStatus } from '@/domain/finance';
import { formatMoney } from '@/domain/money';
import { CURRENCIES, type Currency } from '@/types/compliance';
import type { RecordedExchangeRate } from '@/types/intelligence';
import { errorMessage } from '@/services/api/errors';
import { downloadCsv } from '@/utils/csv';
import { addDays, toIsoDate } from '@/utils/dates';
import { formatDate, formatDateTime } from '@/utils/format';

const TABS = ['overview', 'ledger', 'rates'] as const;
const PAGE = 25;

const SOURCE_LABEL: Record<SpendEntry['source'], string> = { compliance_record: 'Compliance record', toll_transaction: 'Toll transaction', insurance_excess: 'Insurance excess' };
const PAYMENT_LABEL: Record<SpendPaymentStatus, string> = { paid: 'Paid', outstanding: 'Outstanding', part_paid: 'Part paid', not_recorded: 'Not recorded' };
const PAYMENT_TONE: Record<SpendPaymentStatus, 'success' | 'danger' | 'warning' | 'outline'> = { paid: 'success', outstanding: 'danger', part_paid: 'warning', not_recorded: 'outline' };

type Preset = '30d' | '90d' | 'ytd' | '12m' | 'custom';
function rangeFor(p: Preset, today = new Date()): { from: string; to: string } {
  const to = toIsoDate(today);
  if (p === '30d') return { from: toIsoDate(addDays(today, -30)), to };
  if (p === '90d') return { from: toIsoDate(addDays(today, -90)), to };
  if (p === 'ytd') return { from: `${to.slice(0, 4)}-01-01`, to };
  return { from: toIsoDate(addDays(today, -365)), to };
}

function Breakdown({ title, rows, currency, total }: { title: string; rows: AmountByKey[]; currency: Currency; total: number }) {
  const max = Math.max(1, ...rows.map((r) => r.amount));
  return (
    <div>
      <p className="mb-2 text-2xs font-medium uppercase tracking-wide text-ink-secondary">{title}</p>
      <ul className="space-y-2.5">
        {rows.map((r) => (
          <li key={r.key}>
            <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
              <span className="truncate text-ink">{r.label}</span>
              <span className="tabular-nums text-ink">
                {formatMoney({ amount: r.amount, currency })} <span className="text-2xs text-ink-secondary">{total ? Math.round((r.amount / total) * 100) : 0}%</span>
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-[#EEF3F8]">
              <div className="h-1.5 rounded-full bg-brand" style={{ width: `${(r.amount / max) * 100}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

const MONTH = new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });

function CurrencyPanel({ s, rate }: { s: CurrencySummary; rate: RecordedExchangeRate | null }) {
  const other: Currency = s.currency === 'USD' ? 'ZWG' : 'USD';
  const converted = convert(s.total, s.currency, other, rate);
  return (
    <Card aria-label={`${s.currency} expenditure`}>
      <CardHeader
        title={`${s.currency} expenditure`}
        subtitle={`${s.entries} payment${s.entries === 1 ? '' : 's'} recorded in ${s.currency}`}
        actions={<Badge tone="outline">{s.currency}</Badge>}
      />
      <CardBody className="space-y-5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <p className="text-2xs text-ink-secondary">Total recorded</p>
            <p className="text-xl font-semibold tabular-nums text-brand-deep">{formatMoney({ amount: s.total, currency: s.currency })}</p>
            {converted != null && rate && (
              <p className="text-2xs text-ink-secondary">
                ≈ {formatMoney({ amount: converted, currency: other })} at 1 {rate.from} = {rate.rate} {rate.to} ({rate.source}, {formatDate(rate.asOf)})
              </p>
            )}
          </div>
          <div>
            <p className="text-2xs text-ink-secondary">Outstanding or part paid</p>
            <p className="text-xl font-semibold tabular-nums text-ink">{formatMoney({ amount: s.outstanding, currency: s.currency })}</p>
          </div>
          <div>
            <p className="text-2xs text-ink-secondary">Without a receipt</p>
            <p className="text-xl font-semibold tabular-nums text-ink">{s.withoutReceipt}</p>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <Breakdown title="By category" rows={s.byCategory} currency={s.currency} total={s.total} />
          <Breakdown title="By department" rows={s.byDepartment} currency={s.currency} total={s.total} />
          <Breakdown title="By month" rows={s.byMonth.map((m) => ({ ...m, label: MONTH.format(new Date(`${m.key}-15T12:00:00Z`)) }))} currency={s.currency} total={s.total} />
        </div>
      </CardBody>
    </Card>
  );
}

function RateModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const save = useRecordExchangeRate();
  const { notify } = useToast();
  const [from, setFrom] = useState<Currency>('USD');
  const [rate, setRate] = useState('');
  const [source, setSource] = useState('');
  const [asOf, setAsOf] = useState(toIsoDate(new Date()));
  const [error, setError] = useState<string | null>(null);
  const to: Currency = from === 'USD' ? 'ZWG' : 'USD';
  const submit = async () => {
    const n = Number(rate);
    if (!rate || !(n > 0)) return setError('Enter a positive rate.');
    if (!source.trim()) return setError('Record where the rate comes from.');
    try {
      await save.mutateAsync({ from, to, rate: n, source, asOf });
      notify({ tone: 'success', title: 'Exchange rate recorded', description: `1 ${from} = ${n} ${to}` });
      setRate('');
      setSource('');
      setError(null);
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Record an exchange rate"
      description="Used only to show an indicative equivalent next to each currency's total. Totals are never merged, and the rate and its source are shown with every conversion."
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={save.isPending} onClick={() => void submit()}>
            Record rate
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <p className="rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-xs text-danger">{error}</p>}
        <FormField label="From currency">
          {(ids) => <Select id={ids.id} value={from} onChange={(e) => setFrom(e.target.value as Currency)} options={CURRENCIES.map((c) => ({ value: c, label: c }))} />}
        </FormField>
        <FormField label={`Rate (1 ${from} in ${to})`} required>
          {(ids) => <Input id={ids.id} inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="e.g. 26.75" />}
        </FormField>
        <FormField label="Source" required hint="For example, the Reserve Bank of Zimbabwe interbank rate.">
          {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} value={source} onChange={(e) => setSource(e.target.value)} maxLength={120} />}
        </FormField>
        <FormField label="Rate date" required>
          {(ids) => <Input id={ids.id} type="date" value={asOf} max={toIsoDate(new Date())} onChange={(e) => setAsOf(e.target.value)} />}
        </FormField>
      </div>
    </Modal>
  );
}

export default function FinancePage() {
  const [tab, setTab] = useTabParam(TABS, 'overview');
  const [preset, setPreset] = useState<Preset>('12m');
  const [range, setRange] = useState(rangeFor('12m'));
  const [scope, setScope] = useState<Scope>({});
  const q = useFinance({ ...scope, ...range });
  const canFinance = usePermission('finance.manage');
  const canExport = usePermission('reports.export');
  const { notify } = useToast();
  const [rateOpen, setRateOpen] = useState(false);
  const [source, setSource] = useState('');
  const [payment, setPayment] = useState('');
  const [currency, setCurrency] = useState('');
  const [page, setPage] = useState(0);
  const d = q.data;

  const latestRate = d?.exchangeRates[0] ?? null;
  const ledger = useMemo(
    () => (d?.entries ?? []).filter((e) => (!source || e.source === source) && (!payment || e.paymentStatus === payment) && (!currency || e.amount.currency === currency)),
    [d, source, payment, currency],
  );
  const pageCount = Math.max(1, Math.ceil(ledger.length / PAGE));
  const shown = ledger.slice(page * PAGE, page * PAGE + PAGE);

  const exportLedger = () => {
    downloadCsv(
      `chengeta-compliance-expenditure-${range.from}-to-${range.to}.csv`,
      ['Date', 'Source', 'Category', 'Vehicle or driver', 'Department', 'Reference', 'Description', 'Currency', 'Amount', 'Payment status', 'Receipt', 'Reconciliation'],
      ledger.map((e) => [e.date, SOURCE_LABEL[e.source], e.categoryLabel, e.subjectLabel, e.department ?? '', e.reference, e.description, e.amount.currency, e.amount.amount, PAYMENT_LABEL[e.paymentStatus], e.hasReceipt ? 'Yes' : 'No', e.reconciliation ? RECONCILIATION_LABEL[e.reconciliation] : '']),
    );
    notify({ tone: 'success', title: 'Ledger exported', description: `${ledger.length} rows, amounts in their own currency.` });
  };

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={<DemoDataBadge />}
        title="Finance & Reconciliation"
        description="Compliance expenditure recorded against licences, insurance, permits, inspections and tolls, kept per currency."
        actions={
          canFinance && (
            <Button variant="secondary" leadingIcon={<Plus className="h-4 w-4" />} onClick={() => setRateOpen(true)}>
              Record exchange rate
            </Button>
          )
        }
      />
      <RegulatoryNotice>
        CHENGETA records what your organisation paid to authorities, insurers and toll operators. It does not process payments or hold funds. USD and ZWG are reported separately and never added together.
      </RegulatoryNotice>

      <div className="flex flex-wrap items-center gap-2">
        <Select
          size="sm"
          aria-label="Period"
          className="w-40"
          value={preset}
          onChange={(e) => {
            const p = e.target.value as Preset;
            setPreset(p);
            if (p !== 'custom') setRange(rangeFor(p));
            setPage(0);
          }}
          options={[
            { value: '30d', label: 'Last 30 days' },
            { value: '90d', label: 'Last 90 days' },
            { value: 'ytd', label: 'This year' },
            { value: '12m', label: 'Last 12 months' },
            { value: 'custom', label: 'Custom range' },
          ]}
        />
        {preset === 'custom' && (
          <>
            <Input type="date" aria-label="From" className="h-8 w-40 text-xs" value={range.from} max={range.to} onChange={(e) => e.target.value && setRange((r) => ({ ...r, from: e.target.value }))} />
            <Input type="date" aria-label="To" className="h-8 w-40 text-xs" value={range.to} min={range.from} onChange={(e) => e.target.value && setRange((r) => ({ ...r, to: e.target.value }))} />
          </>
        )}
        <ScopeFilters value={scope} onChange={(s) => (setScope(s), setPage(0))} options={d?.options} />
        <span className="ml-auto text-2xs text-ink-secondary">
          {formatDate(range.from)} – {formatDate(range.to)} · {scopeLabel(scope)}
        </span>
      </div>

      <Tabs
        label="Finance"
        value={tab}
        onChange={setTab}
        items={[
          { value: 'overview', label: 'Overview' },
          { value: 'ledger', label: 'Expenditure ledger', count: d?.entries.length },
          { value: 'rates', label: 'Exchange rates', count: d?.exchangeRates.length },
        ]}
      />

      <div id={`${tab}-panel`} role="tabpanel" className="space-y-5">
        {q.error ? (
          <Card>
            <ErrorState message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
          </Card>
        ) : !d ? (
          <Skeleton className="h-80 w-full" />
        ) : tab === 'overview' ? (
          <>
            {d.summaries.length === 0 ? (
              <Card>
                <CardBody>
                  <EmptyState title="No expenditure recorded in this period" description="Payments appear here when they are recorded on compliance records or imported as toll transactions." />
                </CardBody>
              </Card>
            ) : (
              d.summaries.map((s) => <CurrencyPanel key={s.currency} s={s} rate={latestRate} />)
            )}
            <Card>
              <CardHeader title="Reconciliation" subtitle="Toll transactions must be matched to a vehicle before they count as reconciled" />
              <CardBody className="space-y-2 text-xs text-ink-secondary">
                {(() => {
                  const tolls = d.entries.filter((e) => e.source === 'toll_transaction');
                  const unmatched = tolls.filter((e) => e.reconciliation === 'unmatched').length;
                  return (
                    <p>
                      {tolls.length} toll transactions in the period: {tolls.length - unmatched} reconciled, {unmatched} still to match. Disputed and excluded transactions are not counted as expenditure.{' '}
                      <Link to={`${ROUTES.tolls}?tab=reconciliation`} className="font-medium text-brand hover:underline">
                        Open reconciliation
                      </Link>
                    </p>
                  );
                })()}
                {d.topUps.length > 0 && (
                  <p>
                    Toll card top-ups ({d.topUps.map((t) => formatMoney({ amount: t.amount, currency: t.currency })).join(' · ')}) move money onto a toll account and are not counted again as expenditure.
                  </p>
                )}
              </CardBody>
            </Card>
          </>
        ) : tab === 'ledger' ? (
          <Card>
            <CardHeader
              title="Expenditure ledger"
              subtitle={`${ledger.length} entries`}
              actions={
                canExport && (
                  <Button size="sm" variant="secondary" leadingIcon={<Download className="h-3.5 w-3.5" />} onClick={exportLedger} disabled={!ledger.length}>
                    Export CSV
                  </Button>
                )
              }
            />
            <div className="flex flex-wrap gap-2 px-5 pb-3">
              <Select size="sm" aria-label="Source" className="w-44" value={source} onChange={(e) => (setSource(e.target.value), setPage(0))} options={[{ value: '', label: 'All sources' }, ...Object.entries(SOURCE_LABEL).map(([value, label]) => ({ value, label }))]} />
              <Select size="sm" aria-label="Payment status" className="w-44" value={payment} onChange={(e) => (setPayment(e.target.value), setPage(0))} options={[{ value: '', label: 'All payment states' }, ...Object.entries(PAYMENT_LABEL).map(([value, label]) => ({ value, label }))]} />
              <Select size="sm" aria-label="Currency" className="w-36" value={currency} onChange={(e) => (setCurrency(e.target.value), setPage(0))} options={[{ value: '', label: 'All currencies' }, ...CURRENCIES.map((c) => ({ value: c, label: c }))]} />
            </div>
            <div className="relative overflow-x-auto">
              <table className="w-full text-sm">
                <caption className="sr-only">Expenditure ledger</caption>
                <thead className="border-y border-line bg-[#F8FAFD] text-left text-2xs uppercase tracking-wide text-ink-secondary">
                  <tr>
                    <th className="px-5 py-2 font-medium">Date</th>
                    <th className="px-3 py-2 font-medium">Category</th>
                    <th className="px-3 py-2 font-medium">Vehicle or driver</th>
                    <th className="px-3 py-2 font-medium">Reference</th>
                    <th className="px-3 py-2 text-right font-medium">Amount</th>
                    <th className="px-3 py-2 font-medium">Payment</th>
                    <th className="px-5 py-2 font-medium">Receipt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {shown.map((e) => (
                    <tr key={e.id}>
                      <td className="whitespace-nowrap px-5 py-2.5 tabular-nums">{formatDate(e.date)}</td>
                      <td className="px-3 py-2.5">
                        <p className="text-ink">{e.categoryLabel}</p>
                        <p className="text-2xs text-ink-secondary">{SOURCE_LABEL[e.source]}</p>
                      </td>
                      <td className="px-3 py-2.5">
                        <p className="text-ink">{e.subjectLabel}</p>
                        <p className="text-2xs text-ink-secondary">{e.department ?? 'Not assigned'}</p>
                      </td>
                      <td className="px-3 py-2.5 text-xs">{e.reference}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">{formatMoney(e.amount)}</td>
                      <td className="px-3 py-2.5">
                        <Badge tone={PAYMENT_TONE[e.paymentStatus]}>{PAYMENT_LABEL[e.paymentStatus]}</Badge>
                        {e.reconciliation && <p className="mt-0.5 text-2xs text-ink-secondary">{RECONCILIATION_LABEL[e.reconciliation]}</p>}
                      </td>
                      <td className="px-5 py-2.5 text-xs">{e.hasReceipt ? 'Linked' : <span className="text-warning-text">Missing</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {shown.length === 0 && <EmptyState title="No entries match these filters" />}
            </div>
            <Pagination className="px-5 py-3" page={page} pageCount={pageCount} pageSize={PAGE} total={ledger.length} onPageChange={setPage} />
          </Card>
        ) : (
          <Card>
            <CardHeader title="Recorded exchange rates" subtitle="The latest rate is used for the indicative equivalents on the overview. Earlier rates are kept for audit." />
            <CardBody>
              {d.exchangeRates.length === 0 ? (
                <EmptyState
                  title="No exchange rates recorded"
                  description="Without a recorded rate, USD and ZWG totals are shown separately with no conversion."
                  action={
                    canFinance && (
                      <Button size="sm" onClick={() => setRateOpen(true)}>
                        Record exchange rate
                      </Button>
                    )
                  }
                />
              ) : (
                <ul className="divide-y divide-line">
                  {d.exchangeRates.map((r, i) => (
                    <li key={r.id} className="flex flex-wrap items-center gap-2 py-2.5 first:pt-0 last:pb-0">
                      <span className="text-sm font-medium tabular-nums text-ink">
                        1 {r.from} = {r.rate} {r.to}
                      </span>
                      {i === 0 && <Badge tone="brand">In use</Badge>}
                      <span className="text-xs text-ink-secondary">
                        {r.source} · rate date {formatDate(r.asOf)} · recorded by {r.recordedBy}, {formatDateTime(r.recordedAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>
        )}
      </div>
      <RateModal open={rateOpen} onClose={() => setRateOpen(false)} />
    </div>
  );
}
