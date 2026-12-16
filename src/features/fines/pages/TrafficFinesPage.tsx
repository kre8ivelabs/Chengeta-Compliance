import { useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { ColumnDef } from '@tanstack/react-table';
import { Download, ExternalLink, FileUp, Plus } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { StatTile } from '@/components/ui/StatTile';
import { Tabs } from '@/components/ui/Tabs';
import { ErrorState } from '@/components/ui/ErrorState';
import { DemoDataBadge } from '@/components/ui/DemoDataBadge';
import { MoneyTotals } from '@/components/ui/MoneyTotals';
import { DataTable } from '@/components/tables/DataTable';
import { FilterBar } from '@/components/tables/FilterBar';
import { SearchInput } from '@/components/forms/SearchInput';
import { Select } from '@/components/forms/Select';
import { FormField } from '@/components/forms/FormField';
import { Input } from '@/components/forms/Input';
import { Textarea } from '@/components/forms/Textarea';
import { useToast } from '@/components/feedback/ToastProvider';
import { useAttributionRequests, useCheckFineProvider, useFineNotices, useFinePayments, useFineProviders, useFineSummary, useImportFines, useRematchAll, useStartBulkFinePayment, useUpdateFineConnection } from '@/hooks/useFineQueries';
import { useDrivers, useVehicles } from '@/hooks/useFleetQueries';
import { ATTRIBUTION_STATUS_LABEL, REPEAT_OFFENDER_MONTHS, REPEAT_OFFENDER_THRESHOLD, type AttributionStatus } from '@/domain/fineAttribution';
import { useFeatureEntitlement, usePermission } from '@/hooks/usePermission';
import { useTabParam } from '@/hooks/useTabParam';
import { isDemonstrationMode } from '@/config/env';
import { ROUTES } from '@/constants/routes';
import { FINE_ATTEMPT_LABEL, FINE_DISPUTE_LABEL, FINE_PAYMENT_LABEL, FINE_SOURCE_LABEL, OFFICIAL_FINE_PORTAL, type FineAttemptStatus, type FineDisputeStatus, type FinePaymentStatus, type FineSummary } from '@/domain/fines';
import { formatMoney } from '@/domain/money';
import { toCsv } from '@/domain/csv';
import { CURRENCIES } from '@/types/compliance';
import type { FineNoticeView, FinePaymentHistoryRow } from '@/types/fines';
import type { FineImportResult } from '@/services/mock/fines.mock';
import { fineService } from '@/services/finesService';
import { useOrgId } from '@/hooks/useFleetQueries';
import { errorMessage } from '@/services/api/errors';
import { formatDate, formatDateTime } from '@/utils/format';
import { toIsoDate } from '@/utils/dates';
import { RegulatoryNotice } from '@/features/operations/components/RegulatoryNotice';
import { AttributionBadge, DisputeBadge, PaymentBadge, VERIFICATION_LABEL, VerificationBadge } from '../components/FineBadges';
import { FineNoticePanel } from '../components/FineNoticePanel';
import { NoticeFormModal } from '../components/NoticeFormModal';

const TABS = ['overview', 'notices', 'drivers', 'review', 'payments', 'import', 'provider'] as const;
const IMPORT_COLUMNS = ['notice_reference', 'registration', 'offence', 'offence_date', 'offence_time', 'notice_date', 'offence_code', 'location', 'amount', 'currency'];
const CONNECTION_LABEL: Record<string, string> = {
  not_connected: 'Not connected',
  under_review: 'Under review',
  agreement_signed: 'Agreement signed',
  sandbox: 'Sandbox',
  testing: 'Testing',
  approved: 'Approved',
  live: 'Live',
  suspended: 'Suspended',
};

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([`﻿${text}`], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

// ---------------- Overview ----------------

/** Single-series monthly bars: notices recorded by offence month. Values on hover and in the table view. */
function MonthlyNotices({ trend }: { trend: FineSummary['trend'] }) {
  const max = Math.max(1, ...trend.map((t) => t.notices));
  const [table, setTable] = useState(false);
  const label = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' });
  return (
    <Card>
      <CardHeader
        title="Notices by offence month"
        subtitle="Last 12 months. Verified amounts are shown per currency on hover."
        actions={
          <Button size="sm" variant="ghost" onClick={() => setTable((x) => !x)}>
            {table ? 'Show chart' : 'Show table'}
          </Button>
        }
      />
      <CardBody>
        {table ? (
          <table className="w-full text-xs">
            <caption className="sr-only">Notices by offence month</caption>
            <thead>
              <tr className="text-left text-ink-secondary">
                <th className="py-1 font-medium">Month</th>
                <th className="py-1 text-right font-medium">Notices</th>
                {CURRENCIES.map((c) => (
                  <th key={c} className="py-1 text-right font-medium">
                    Verified {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {trend.map((t) => (
                <tr key={t.month} className="border-t border-line">
                  <td className="py-1">{t.month}</td>
                  <td className="py-1 text-right tabular-nums">{t.notices}</td>
                  {CURRENCIES.map((c) => (
                    <td key={c} className="py-1 text-right tabular-nums">
                      {formatMoney({ amount: t.verified[c], currency: c })}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="flex h-40 items-end gap-1.5" role="img" aria-label={`Notices per month: ${trend.map((t) => `${t.month} ${t.notices}`).join(', ')}`}>
            {trend.map((t) => (
              <div key={t.month} className="group relative flex h-full flex-1 flex-col items-center justify-end">
                <div className="pointer-events-none absolute bottom-full mb-1 hidden whitespace-nowrap rounded-md border border-line bg-white px-2 py-1 text-2xs text-ink shadow-card group-hover:block">
                  <span className="font-medium">{t.month}</span> · {t.notices} notice{t.notices === 1 ? '' : 's'}
                  {CURRENCIES.filter((c) => t.verified[c] > 0).map((c) => (
                    <span key={c} className="block text-ink-secondary">
                      Verified {formatMoney({ amount: t.verified[c], currency: c })}
                    </span>
                  ))}
                </div>
                <span className="mb-0.5 text-2xs tabular-nums text-ink-secondary">{t.notices || ''}</span>
                <div className="w-full max-w-[28px] rounded-t bg-brand" style={{ height: `${(t.notices / max) * 100}%`, minHeight: t.notices ? 2 : 0 }} />
                <span className="mt-1 text-2xs text-ink-secondary">{label(t.month)}</span>
              </div>
            ))}
          </div>
        )}
      </CardBody>
    </Card>
  );
}

function GroupTable({ title, rows }: { title: string; rows: { key: string; notices: number; outstanding: number }[] }) {
  return (
    <Card>
      <CardHeader title={title} />
      <div className="max-h-80 overflow-y-auto px-5 pb-4">
        <table className="w-full text-xs">
          <caption className="sr-only">{title}</caption>
          <thead>
            <tr className="text-left text-2xs uppercase tracking-[0.05em] text-ink-secondary">
              <th className="py-2 font-medium">Name</th>
              <th className="py-2 text-right font-medium">Notices</th>
              <th className="py-2 text-right font-medium">Outstanding</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-t border-line">
                <td className="py-2 text-ink">{r.key}</td>
                <td className="py-2 text-right tabular-nums">{r.notices}</td>
                <td className="py-2 text-right tabular-nums">{r.outstanding}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p className="py-3 text-xs text-ink-secondary">No notices yet.</p>}
      </div>
    </Card>
  );
}

function OverviewTab({ onFilter, onReview }: { onFilter: (f: Partial<Filters>) => void; onReview: () => void }) {
  const s = useFineSummary();
  if (s.error) return <ErrorState message={errorMessage(s.error)} onRetry={() => s.refetch()} />;
  const d = s.data;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatTile label="Outstanding notices" value={d?.outstanding ?? '—'} tone="danger" caption={`${d?.total ?? 0} on record`} onClick={() => onFilter({ open: 'open' })} />
        <StatTile label="Verified amount outstanding" value={d ? <MoneyTotals items={CURRENCIES.map((c) => ({ amount: d.verifiedOutstanding[c], currency: c }))} className="[&>span]:text-xl" /> : '—'} caption={d?.outstandingUnverifiedAmount ? `${d.outstandingUnverifiedAmount} outstanding without a verified amount` : 'Per currency, never combined'} />
        <StatTile label="Unverified" value={d?.unverified ?? '—'} tone="warning" caption="Check on the official portal" onClick={() => onFilter({ verification: 'unverified' })} />
        <StatTile label="Disputed" value={d?.disputed ?? '—'} tone="neutral" caption="Payment blocked while open" onClick={() => onFilter({ disputeStatus: 'open' })} />
        <StatTile label="Paid" value={d?.paid ?? '—'} tone="success" caption="Against a verified official receipt" onClick={() => onFilter({ paymentStatus: 'paid' })} />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Linked to a driver" value={d?.attribution.matched ?? '—'} tone="success" caption="Matched at the offence time or confirmed" onClick={() => onFilter({ attributionStatus: 'matched' })} />
        <StatTile label="No driver assigned" value={d?.attribution.unassigned ?? '—'} tone="neutral" caption="No assignment at the offence time" onClick={() => onFilter({ attributionStatus: 'unassigned' })} />
        <StatTile label="Awaiting driver review" value={d?.attribution.awaitingReview ?? '—'} tone="warning" caption="Several possible drivers or assumed dates" onClick={() => onReview()} />
        <StatTile label="Driver needs verification" value={d?.attribution.needsVerification ?? '—'} tone="warning" caption="Suggested, linked once the notice is verified" onClick={() => onFilter({ attributionStatus: 'unverified' })} />
      </div>
      {d && <MonthlyNotices trend={d.trend} />}
      {d && (
        <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
          <Card className="lg:col-span-2 2xl:col-span-1">
            <CardHeader title="By vehicle" />
            <DataTable
              data={d.byVehicle}
              caption="Notices by vehicle"
              getRowId={(r) => r.vehicleId ?? 'unmatched'}
              pageSize={6}
              columns={[
                { accessorKey: 'label', header: 'Vehicle', cell: ({ row }) => (row.original.vehicleId ? <Link className="text-brand hover:underline" to={`${ROUTES.vehicles}/${row.original.vehicleId}`}>{row.original.label}</Link> : <span className="text-ink-muted">{row.original.label}</span>) },
                { accessorKey: 'notices', header: 'Notices', meta: { align: 'right' } },
                { accessorKey: 'outstanding', header: 'Outstanding', meta: { align: 'right' } },
              ]}
            />
          </Card>
          <GroupTable title="By department" rows={d.byDepartment} />
          <GroupTable title="By branch" rows={d.byBranch} />
        </div>
      )}
    </div>
  );
}

// ---------------- Notices ----------------

interface Filters {
  q: string;
  paymentStatus: '' | FinePaymentStatus;
  verification: '' | 'unverified' | 'verified';
  disputeStatus: '' | FineDisputeStatus;
  /** "open" keeps only notices that are neither paid nor cancelled. */
  open: '' | 'open';
  driverId: string;
  vehicleId: string;
  attributionStatus: '' | AttributionStatus;
  from: string;
  to: string;
}
const EMPTY: Filters = { q: '', paymentStatus: '', verification: '', disputeStatus: '', open: '', driverId: '', vehicleId: '', attributionStatus: '', from: '', to: '' };

function NoticesTab({ filters, setFilters, onOpen }: { filters: Filters; setFilters: (f: Filters) => void; onOpen: (id: string) => void }) {
  const list = useFineNotices({ verification: filters.verification || undefined, paymentStatus: filters.paymentStatus || undefined, disputeStatus: filters.disputeStatus || undefined, driverId: filters.driverId || undefined, vehicleId: filters.vehicleId || undefined, attributionStatus: filters.attributionStatus || undefined, from: filters.from || undefined, to: filters.to || undefined });
  const drivers = useDrivers();
  const vehicles = useVehicles();
  // Bulk processing is a Professional-plan feature; the API refuses it otherwise.
  const bulkInPlan = useFeatureEntitlement('fine_bulk_processing').available;
  const canPay = usePermission('fines.payment.initiate') && bulkInPlan;
  const bulk = useStartBulkFinePayment();
  const [selected, setSelected] = useState<string[]>([]);
  const [bulkResult, setBulkResult] = useState<import('@/types/fines').BulkPaymentResult | null>(null);
  const bulkKey = useRef(`bulk-${crypto.randomUUID()}`);
  const canWrite = usePermission('fines.create');
  const canExport = usePermission('fines.export');
  const org = useOrgId();
  const { notify } = useToast();
  const [creating, setCreating] = useState(false);
  const [exporting, setExporting] = useState(false);
  const rows = useMemo(() => {
    const q = filters.q.trim().toLowerCase();
    return (list.data ?? []).filter((n) => (!filters.open || !['paid', 'cancelled'].includes(n.paymentStatus)) && (!q || [n.noticeReference, n.registration, n.offenceDescription, n.vehicleLabel ?? '', n.location ?? ''].some((x) => x.toLowerCase().includes(q))));
  }, [list.data, filters]);
  const columns = useMemo<ColumnDef<FineNoticeView>[]>(
    () => [
      { accessorKey: 'noticeDate', header: 'Notice date', cell: ({ getValue }) => <span className="whitespace-nowrap">{formatDate(getValue<string>())}</span> },
      {
        accessorKey: 'noticeReference',
        header: 'Notice',
        cell: ({ row }) => (
          <button type="button" className="text-left" onClick={() => onOpen(row.original.id)}>
            <span className="font-mono text-xs text-brand hover:underline">{row.original.noticeReference}</span>
            <span className="block text-2xs text-ink-secondary">{FINE_SOURCE_LABEL[row.original.source]}</span>
          </button>
        ),
      },
      {
        id: 'vehicle',
        header: 'Vehicle',
        accessorFn: (n) => n.vehicleLabel ?? n.registration,
        cell: ({ row }) => (
          <div className="min-w-[8rem]">
            {row.original.vehicleLabel ?? <span className="text-ink-muted">Not matched</span>}
            <span className="block font-mono text-2xs text-ink-secondary">{row.original.registration}</span>
          </div>
        ),
      },
      {
        id: 'driver',
        header: 'Driver',
        accessorFn: (n) => n.driverName ?? '',
        cell: ({ row }) => (
          <div className="min-w-[8rem]">
            {row.original.driverName ? <Link className="text-brand hover:underline" to={`${ROUTES.drivers}/${row.original.driverId}?tab=fines`} onClick={(e) => e.stopPropagation()}>{row.original.driverName}</Link> : <span className="text-ink-muted">{row.original.attribution.suggestedDriverName ? `Suggested: ${row.original.attribution.suggestedDriverName}` : '—'}</span>}
            <span className="block"><AttributionBadge value={row.original.attributionStatus} /></span>
          </div>
        ),
      },
      { accessorKey: 'offenceDescription', header: 'Offence', meta: { className: 'hidden lg:table-cell' }, cell: ({ row }) => <div className="min-w-[10rem]">{row.original.offenceDescription}<span className="block text-2xs text-ink-secondary">{row.original.location ?? ''}</span></div> },
      { id: 'amount', header: 'Amount', accessorFn: (n) => n.amount?.amount ?? -1, meta: { align: 'right' }, cell: ({ row }) => (row.original.amount ? <span className="whitespace-nowrap tabular-nums">{formatMoney(row.original.amount)}{!row.original.amountVerified && <span className="block text-2xs text-warning-text">Not verified</span>}</span> : <span className="text-ink-muted">—</span>) },
      { accessorKey: 'verification', header: 'Verification', cell: ({ row }) => <VerificationBadge value={row.original.verification} /> },
      { accessorKey: 'paymentStatus', header: 'Payment', cell: ({ row }) => <PaymentBadge value={row.original.paymentStatus} /> },
      { accessorKey: 'disputeStatus', header: 'Dispute', meta: { className: 'hidden xl:table-cell' }, cell: ({ row }) => (row.original.disputeStatus === 'none' ? <span className="text-ink-muted">—</span> : <DisputeBadge value={row.original.disputeStatus} />) },
    ],
    [onOpen],
  );
  if (list.error) return <ErrorState message={errorMessage(list.error)} onRetry={() => list.refetch()} />;
  const dirty = JSON.stringify(filters) !== JSON.stringify(EMPTY);
  return (
    <Card>
      <FilterBar canClear={dirty} onClear={() => setFilters(EMPTY)} resultLabel={`${rows.length} notice${rows.length === 1 ? '' : 's'}`}>
        <SearchInput value={filters.q} onChange={(q) => setFilters({ ...filters, q })} label="Search notices" placeholder="Reference, registration, offence…" className="w-full sm:w-60" />
        <Select size="sm" aria-label="Filter by payment" value={filters.paymentStatus} onChange={(e) => setFilters({ ...filters, paymentStatus: e.target.value as Filters['paymentStatus'], open: '' })} placeholder="Any payment status" options={Object.entries(FINE_PAYMENT_LABEL).map(([value, label]) => ({ value, label }))} />
        <Select size="sm" aria-label="Filter by verification" value={filters.verification} onChange={(e) => setFilters({ ...filters, verification: e.target.value as Filters['verification'] })} placeholder="Any verification" options={Object.entries(VERIFICATION_LABEL).map(([value, label]) => ({ value, label }))} />
        <Select size="sm" aria-label="Filter by dispute" value={filters.disputeStatus} onChange={(e) => setFilters({ ...filters, disputeStatus: e.target.value as Filters['disputeStatus'] })} placeholder="Any dispute status" options={Object.entries(FINE_DISPUTE_LABEL).map(([value, label]) => ({ value, label }))} />
        <Select size="sm" aria-label="Filter by driver" value={filters.driverId} onChange={(e) => setFilters({ ...filters, driverId: e.target.value })} placeholder="Any driver" options={(drivers.data ?? []).map((d) => ({ value: d.id, label: `${d.firstName} ${d.lastName}` }))} />
        <Select size="sm" aria-label="Filter by vehicle" value={filters.vehicleId} onChange={(e) => setFilters({ ...filters, vehicleId: e.target.value })} placeholder="Any vehicle" options={(vehicles.data ?? []).map((v) => ({ value: v.id, label: `${v.fleetNumber} · ${v.registration}` }))} />
        <Select size="sm" aria-label="Filter by driver attribution" value={filters.attributionStatus} onChange={(e) => setFilters({ ...filters, attributionStatus: e.target.value as Filters['attributionStatus'] })} placeholder="Any attribution" options={Object.entries(ATTRIBUTION_STATUS_LABEL).map(([value, label]) => ({ value, label }))} />
        <Input type="date" aria-label="Offence from" className="h-8 w-36 text-xs" value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value })} />
        <Input type="date" aria-label="Offence to" className="h-8 w-36 text-xs" value={filters.to} onChange={(e) => setFilters({ ...filters, to: e.target.value })} />
        {filters.open && <Badge tone="brand">Outstanding only</Badge>}
        {canExport && (
          <Button
            size="sm"
            variant="secondary"
            leadingIcon={<Download className="h-3.5 w-3.5" />}
            loading={exporting}
            onClick={async () => {
              setExporting(true);
              try {
                download(`traffic-notices-${toIsoDate(new Date())}.csv`, await fineService.exportCsv(org));
              } catch (e) {
                notify({ tone: 'error', title: 'Export failed', description: errorMessage(e) });
              } finally {
                setExporting(false);
              }
            }}
          >
            Export CSV
          </Button>
        )}
        {canWrite && (
          <Button size="sm" leadingIcon={<Plus className="h-3.5 w-3.5" />} onClick={() => setCreating(true)}>
            Record notice
          </Button>
        )}
      </FilterBar>
      {canPay && selected.length > 0 && (
        <BulkPayBar
          notices={(list.data ?? []).filter((n) => selected.includes(n.id))}
          pending={bulk.isPending}
          onClear={() => setSelected([])}
          onPay={async () => {
            try {
              const r = await bulk.mutateAsync({ noticeIds: selected, idempotencyKey: bulkKey.current });
              bulkKey.current = `bulk-${crypto.randomUUID()}`;
              setBulkResult(r);
              setSelected([]);
              if (r.started.length) window.open(r.officialUrl, '_blank', 'noopener,noreferrer');
            } catch (e) {
              notify({ tone: 'error', title: 'Could not start the payments', description: errorMessage(e) });
            }
          }}
        />
      )}
      {bulkResult && <BulkResult result={bulkResult} onClose={() => setBulkResult(null)} onOpen={onOpen} />}
      <DataTable data={rows} columns={columns} loading={list.isLoading} caption="Traffic notices" getRowId={(n) => n.id} selectedIds={canPay ? selected : undefined} onSelectedIdsChange={canPay ? setSelected : undefined} onRowClick={(n) => onOpen(n.id)} rowLabel={(n) => `Open notice ${n.noticeReference}`} initialSorting={[{ id: 'noticeDate', desc: true }]} pageSize={15} emptyTitle="No notices match these filters" emptyDescription="Record a notice from the ZRP SMS or paper notice, or import a file." />
      {creating && <NoticeFormModal onClose={() => setCreating(false)} />}
    </Card>
  );
}

/** Bulk selection: totals per currency and what will happen. Every notice still needs its own verified receipt. */
function BulkPayBar({ notices, pending, onPay, onClear }: { notices: FineNoticeView[]; pending: boolean; onPay: () => void; onClear: () => void }) {
  const payable = notices.filter((n) => !n.paymentBlocker);
  const totals = CURRENCIES.map((c) => ({ currency: c, amount: payable.reduce((t, n) => (n.amount?.currency === c && n.amountVerified ? Math.round((t + n.amount.amount) * 100) / 100 : t), 0) }));
  const drivers = new Set(notices.map((n) => n.driverName ?? 'No driver'));
  return (
    <div className="flex flex-wrap items-center gap-3 border-y border-line bg-brand-soft/40 px-5 py-3 text-xs" role="region" aria-label="Selected notices">
      <span className="font-medium text-ink">
        {notices.length} selected · {drivers.size} driver{drivers.size === 1 ? '' : 's'}
      </span>
      <span className="text-ink-secondary">
        {payable.length} payable · verified total <MoneyTotals items={totals} className="inline-flex" />
      </span>
      {payable.length < notices.length && <span className="text-warning-text">{notices.length - payable.length} cannot be paid yet (unverified, disputed or already in progress) and will be skipped.</span>}
      <span className="ml-auto flex gap-2">
        <Button size="sm" variant="ghost" onClick={onClear}>
          Clear
        </Button>
        <Button size="sm" loading={pending} disabled={payable.length === 0} onClick={onPay}>
          Pay selected on the official portal
        </Button>
      </span>
      <p className="basis-full text-2xs text-ink-secondary">CHENGETA opens the official ZRP portal and records one payment attempt per notice. It does not take the money. Each notice stays Pending payment until its official receipt is recorded and verified by a second person.</p>
    </div>
  );
}

function BulkResult({ result, onClose, onOpen }: { result: import('@/types/fines').BulkPaymentResult; onClose: () => void; onOpen: (id: string) => void }) {
  return (
    <div className="space-y-2 border-b border-line px-5 py-3 text-xs" role="status">
      <div className="flex items-center justify-between gap-2">
        <p className="font-medium text-ink">
          {result.started.length} payment attempt{result.started.length === 1 ? '' : 's'} opened · verified total <MoneyTotals items={CURRENCIES.map((c) => ({ amount: result.totals[c], currency: c }))} className="inline-flex" />
        </p>
        <Button size="sm" variant="ghost" onClick={onClose}>
          Dismiss
        </Button>
      </div>
      {result.blocked.length > 0 && (
        <ul className="space-y-0.5 text-ink-secondary">
          {result.blocked.map((b) => (
            <li key={b.noticeId}>
              <button type="button" className="font-mono text-brand hover:underline" onClick={() => onOpen(b.noticeId)}>
                {b.noticeReference}
              </button>{' '}
              skipped: {b.reason}
            </li>
          ))}
        </ul>
      )}
      <a href={result.officialUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-brand hover:underline">
        Open the official portal again <ExternalLink className="h-3 w-3" />
      </a>
    </div>
  );
}

// ---------------- By driver ----------------

function DriversTab({ onDriver }: { onDriver: (driverId: string) => void }) {
  const s = useFineSummary();
  const [repeatOnly, setRepeatOnly] = useState(false);
  if (s.error) return <ErrorState message={errorMessage(s.error)} onRetry={() => s.refetch()} />;
  const rows = (s.data?.byDriver ?? []).filter((d) => !repeatOnly || d.repeatOffender);
  return (
    <Card>
      <CardHeader
        title="Fines by driver"
        subtitle={`Only notices linked to a driver count. A driver with ${REPEAT_OFFENDER_THRESHOLD} or more notices in ${REPEAT_OFFENDER_MONTHS} months is flagged for attention; this is not a finding of fault.`}
        actions={
          <Button size="sm" variant={repeatOnly ? 'primary' : 'secondary'} onClick={() => setRepeatOnly((x) => !x)}>
            {repeatOnly ? 'Show all drivers' : 'Repeat notices only'}
          </Button>
        }
      />
      <DataTable
        data={rows}
        loading={s.isLoading}
        caption="Fines by driver"
        getRowId={(r) => r.driverId}
        pageSize={15}
        onRowClick={(r) => onDriver(r.driverId)}
        rowLabel={(r) => `Show notices for ${r.name}`}
        emptyTitle="No notices are linked to drivers yet"
        emptyDescription="Notices are linked once they are verified and the assignment history shows one driver at the offence time."
        columns={[
          { accessorKey: 'name', header: 'Driver', cell: ({ row }) => <span className="inline-flex flex-wrap items-center gap-1.5"><Link className="text-brand hover:underline" to={`${ROUTES.drivers}/${row.original.driverId}?tab=fines`} onClick={(e) => e.stopPropagation()}>{row.original.name}</Link>{row.original.repeatOffender && <Badge tone="warning">Repeat notices</Badge>}</span> },
          { accessorKey: 'notices', header: 'Notices', meta: { align: 'right' } },
          { accessorKey: 'recent', header: `Last ${REPEAT_OFFENDER_MONTHS} months`, meta: { align: 'right' } },
          { accessorKey: 'outstanding', header: 'Outstanding', meta: { align: 'right' } },
          { id: 'amount', header: 'Verified outstanding', meta: { align: 'right' }, accessorFn: (r) => r.verifiedOutstanding.USD, cell: ({ row }) => <MoneyTotals items={CURRENCIES.map((c) => ({ amount: row.original.verifiedOutstanding[c], currency: c }))} /> },
          { accessorKey: 'paid', header: 'Paid', meta: { align: 'right' } },
          { accessorKey: 'disputed', header: 'Disputed', meta: { align: 'right' } },
        ]}
      />
    </Card>
  );
}

// ---------------- Driver review ----------------

function ReviewTab({ onOpen }: { onOpen: (id: string) => void }) {
  const ambiguous = useFineNotices({ attributionStatus: 'ambiguous' });
  const review = useFineNotices({ attributionStatus: 'manual_review' });
  const unassigned = useFineNotices({ attributionStatus: 'unassigned' });
  const requests = useAttributionRequests('open');
  const rematch = useRematchAll();
  const canManage = usePermission('fines.attribution.manage');
  const { notify } = useToast();
  const queue = [...(ambiguous.data ?? []), ...(review.data ?? []), ...(unassigned.data ?? [])].filter((n) => !['paid', 'cancelled'].includes(n.paymentStatus));
  const error = ambiguous.error ?? review.error ?? unassigned.error;
  if (error) return <ErrorState message={errorMessage(error)} onRetry={() => { void ambiguous.refetch(); void review.refetch(); void unassigned.refetch(); }} />;
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title="Notices waiting for a driver"
          subtitle="Several possible drivers, assumed assignment dates, or no assignment at the offence time. Open a notice to confirm, correct or assign the driver with a reason."
          actions={
            canManage ? (
              <Button
                size="sm"
                variant="secondary"
                loading={rematch.isPending}
                onClick={async () => {
                  try {
                    const r = await rematch.mutateAsync();
                    notify({ tone: 'success', title: 'Matching re-run', description: `${r.checked} notices checked; ${r.changed} changed. Reviewer decisions were kept.` });
                  } catch (e) {
                    notify({ tone: 'error', title: 'Could not re-run matching', description: errorMessage(e) });
                  }
                }}
              >
                Re-run matching
              </Button>
            ) : undefined
          }
        />
        <DataTable
          data={queue}
          loading={ambiguous.isLoading || review.isLoading || unassigned.isLoading}
          caption="Notices waiting for a driver"
          getRowId={(n) => n.id}
          pageSize={12}
          onRowClick={(n) => onOpen(n.id)}
          rowLabel={(n) => `Open notice ${n.noticeReference}`}
          emptyTitle="Nothing waiting"
          emptyDescription="Every outstanding notice is linked to a driver or waiting for verification."
          columns={[
            { accessorKey: 'offenceDate', header: 'Offence', cell: ({ row }) => <span className="whitespace-nowrap">{formatDate(row.original.offenceDate)}{row.original.offenceTime ? ` ${row.original.offenceTime}` : ''}</span> },
            { accessorKey: 'noticeReference', header: 'Notice', cell: ({ getValue }) => <span className="font-mono text-xs text-brand">{getValue<string>()}</span> },
            { id: 'vehicle', header: 'Vehicle', accessorFn: (n) => n.vehicleLabel ?? n.registration },
            { accessorKey: 'attributionStatus', header: 'Attribution', cell: ({ row }) => <AttributionBadge value={row.original.attributionStatus} /> },
            { id: 'reason', header: 'Why', accessorFn: (n) => n.attribution.reason, cell: ({ getValue }) => <span className="block max-w-md text-ink-secondary">{getValue<string>()}</span> },
          ]}
        />
      </Card>
      <Card>
        <CardHeader title="Open requests" subtitle="Driver identification and correction requests from staff. Someone other than the requester decides." />
        <DataTable
          data={requests.data ?? []}
          loading={requests.isLoading}
          caption="Open attribution requests"
          getRowId={(r) => r.id}
          pageSize={10}
          onRowClick={(r) => onOpen(r.noticeId)}
          rowLabel={(r) => `Open notice ${r.noticeReference}`}
          emptyTitle="No open requests"
          columns={[
            { accessorKey: 'createdAt', header: 'Requested', cell: ({ getValue }) => <span className="whitespace-nowrap">{formatDateTime(getValue<string>())}</span> },
            { accessorKey: 'noticeReference', header: 'Notice', cell: ({ getValue }) => <span className="font-mono text-xs text-brand">{getValue<string>()}</span> },
            { accessorKey: 'kind', header: 'Request', cell: ({ getValue }) => (getValue<string>() === 'correction' ? 'Correction' : 'Identification') },
            { accessorKey: 'requestedBy', header: 'By' },
            { accessorKey: 'proposedDriverName', header: 'Proposed driver', cell: ({ getValue }) => getValue<string | null>() ?? '—' },
            { accessorKey: 'reason', header: 'Reason', cell: ({ getValue }) => <span className="block max-w-md text-ink-secondary">{getValue<string>()}</span> },
          ]}
        />
      </Card>
    </div>
  );
}

// ---------------- Payments ----------------

const STATUS_LABEL = (r: FinePaymentHistoryRow) => (r.kind === 'attempt' ? FINE_ATTEMPT_LABEL[r.status as FineAttemptStatus] : r.status === 'pending_verification' ? 'Receipt awaiting verification' : r.status === 'verified' ? 'Receipt verified' : 'Receipt rejected');

function PaymentsTab({ onOpen }: { onOpen: (id: string) => void }) {
  const p = useFinePayments();
  if (p.error) return <ErrorState message={errorMessage(p.error)} onRetry={() => p.refetch()} />;
  return (
    <Card>
      <CardHeader title="Payment and receipt history" subtitle="Every handoff to the official portal and every official receipt, with who did what. CHENGETA holds no funds." />
      <DataTable
        data={p.data ?? []}
        loading={p.isLoading}
        caption="Payment history"
        getRowId={(r) => `${r.kind}-${r.id}`}
        pageSize={15}
        initialSorting={[{ id: 'at', desc: true }]}
        emptyTitle="No payments yet"
        columns={[
          { accessorKey: 'at', header: 'When', cell: ({ getValue }) => <span className="whitespace-nowrap">{formatDateTime(getValue<string>())}</span> },
          { accessorKey: 'noticeReference', header: 'Notice', cell: ({ row }) => <button type="button" className="font-mono text-xs text-brand hover:underline" onClick={() => onOpen(row.original.noticeId)}>{row.original.noticeReference}</button> },
          { accessorKey: 'registration', header: 'Registration', cell: ({ getValue }) => <span className="font-mono text-xs">{getValue<string>()}</span> },
          { id: 'event', header: 'Event', accessorFn: STATUS_LABEL },
          { accessorKey: 'reference', header: 'Receipt', cell: ({ getValue }) => <span className="font-mono text-xs">{getValue<string | null>() ?? '—'}</span> },
          { id: 'amount', header: 'Amount', meta: { align: 'right' }, accessorFn: (r) => r.amount?.amount ?? -1, cell: ({ row }) => (row.original.amount ? formatMoney(row.original.amount) : '—') },
          { accessorKey: 'actor', header: 'By' },
          { accessorKey: 'note', header: 'Note', cell: ({ getValue }) => <span className="text-ink-secondary">{getValue<string | null>() ?? ''}</span> },
        ]}
      />
    </Card>
  );
}

// ---------------- Import ----------------

function ImportTab() {
  const importer = useImportFines();
  const canWrite = usePermission('fines.create');
  const { notify } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [csv, setCsv] = useState('');
  const [fileName, setFileName] = useState('');
  const [result, setResult] = useState<FineImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<'validate' | 'import' | null>(null);
  if (!canWrite) return <ErrorState title="Import is not available for your role" message="Ask a compliance, fleet or operations user to import notices." />;
  const run = async (dryRun: boolean) => {
    setError(null);
    setPending(dryRun ? 'validate' : 'import');
    try {
      const r = await importer.mutateAsync({ csv, dryRun });
      setResult(r);
      if (!dryRun) {
        notify({ tone: 'success', title: `${r.imported} notice${r.imported === 1 ? '' : 's'} imported as unverified`, description: `${r.duplicates} duplicate and ${r.invalid} invalid row(s) skipped.` });
        setCsv('');
        setFileName('');
      }
    } catch (e) {
      setError(errorMessage(e));
      setResult(null);
    } finally {
      setPending(null);
    }
  };
  return (
    <div className="grid items-start gap-4 xl:grid-cols-3">
      <Card className="xl:col-span-1">
        <CardHeader title="Import notices" subtitle="From a spreadsheet you keep. Validate first; nothing is saved until you import. Imported notices are unverified." />
        <CardBody className="space-y-4">
          <div>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              aria-label="Choose a CSV file"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                if (f.size > 2_000_000) return void setError('The file is larger than 2 MB. Split it into smaller files.');
                setFileName(f.name);
                setCsv(await f.text());
                setResult(null);
                e.target.value = '';
              }}
            />
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" leadingIcon={<FileUp className="h-3.5 w-3.5" />} onClick={() => fileRef.current?.click()}>
                Choose CSV file
              </Button>
              <Button size="sm" variant="ghost" leadingIcon={<Download className="h-3.5 w-3.5" />} onClick={() => download('traffic-notices-template.csv', toCsv(IMPORT_COLUMNS, [['ZRP-0001', 'AAB 1234', 'Exceeding the speed limit', toIsoDate(new Date()), '08:45', toIsoDate(new Date()), '', 'Harare CBD', '20.00', 'USD']]))}>
                Download template
              </Button>
            </div>
            {fileName && <p className="mt-1.5 text-2xs text-ink-secondary">{fileName}</p>}
          </div>
          <FormField label="Or paste CSV" hint={`Columns: ${IMPORT_COLUMNS.join(', ')}. Dates as YYYY-MM-DD; offence_time as HH:MM (optional, Central Africa Time); currency USD or ZWG.`}>
            {(ids) => <Textarea id={ids.id} value={csv} onChange={(e) => { setCsv(e.target.value); setResult(null); }} className="min-h-[120px] font-mono text-2xs" />}
          </FormField>
          {error && (
            <p role="alert" className="text-xs text-danger-text">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" disabled={!csv.trim()} loading={pending === 'validate'} onClick={() => void run(true)}>
              Validate
            </Button>
            <Button size="sm" disabled={!result || !result.dryRun || result.ready === 0} loading={pending === 'import'} onClick={() => void run(false)}>
              Import {result?.dryRun ? result.ready : ''} row{result?.ready === 1 ? '' : 's'}
            </Button>
          </div>
        </CardBody>
      </Card>
      <Card className="xl:col-span-2">
        <CardHeader title={result && !result.dryRun ? 'Import result' : 'Validation result'} subtitle={result ? `${result.dryRun ? `${result.ready} ready` : `${result.imported} imported`} · ${result.duplicates} duplicate · ${result.invalid} invalid` : 'Validate a file to see each row checked here.'} />
        {result && (
          <DataTable
            data={result.rows}
            caption="Import rows"
            getRowId={(r) => String(r.row)}
            pageSize={12}
            columns={[
              { accessorKey: 'row', header: 'Row' },
              { accessorKey: 'reference', header: 'Reference', cell: ({ getValue }) => <span className="font-mono text-xs">{getValue<string>() ?? '—'}</span> },
              { accessorKey: 'status', header: 'Result', cell: ({ row }) => <Badge tone={row.original.status === 'imported' ? 'success' : row.original.status === 'duplicate' ? 'outline' : 'danger'}>{row.original.status === 'imported' ? (result.dryRun ? 'Ready' : 'Imported') : row.original.status === 'duplicate' ? 'Duplicate' : 'Invalid'}</Badge> },
              { id: 'messages', header: 'Detail', accessorFn: (r) => r.messages.join(' '), cell: ({ getValue }) => <span className="text-ink-secondary">{getValue<string>()}</span> },
            ]}
          />
        )}
      </Card>
    </div>
  );
}

// ---------------- Provider ----------------

function ProviderTab() {
  const providers = useFineProviders();
  const update = useUpdateFineConnection();
  const check = useCheckFineProvider();
  const canManage = usePermission('integrations.manage');
  const { notify } = useToast();
  const p = providers.data?.[0];
  const [evidence, setEvidence] = useState<string | null>(null);
  const [credential, setCredential] = useState('');
  const [error, setError] = useState<string | null>(null);
  if (providers.error) return <ErrorState message={errorMessage(providers.error)} onRetry={() => providers.refetch()} />;
  if (!p) return null;
  const act = async (fn: () => Promise<unknown>, title: string) => {
    setError(null);
    try {
      await fn();
      notify({ tone: 'success', title });
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <div className="grid items-start gap-4 xl:grid-cols-3">
      <Card className="xl:col-span-2">
        <CardHeader title={p.name} subtitle="Connection status for automated notice lookup and payment confirmation." actions={<Badge tone={p.status === 'live' ? 'success' : p.status === 'suspended' ? 'danger' : 'outline'}>{CONNECTION_LABEL[p.status] ?? p.status}</Badge>} />
        <CardBody className="space-y-4 text-xs">
          <dl className="grid gap-3 sm:grid-cols-2">
            <div>
              <dt className="text-ink-secondary">Public API</dt>
              <dd className="text-ink">{p.apiAvailable ? 'Documented' : 'None found'}</dd>
            </div>
            <div>
              <dt className="text-ink-secondary">Assessed</dt>
              <dd className="text-ink">{formatDate(p.assessedAt)}</dd>
            </div>
            <div>
              <dt className="text-ink-secondary">Credentials</dt>
              <dd className="text-ink">{p.credentialConfigured ? `Stored, encrypted (${p.credentialHint})` : 'None stored'}</dd>
            </div>
            <div>
              <dt className="text-ink-secondary">Last health check</dt>
              <dd className="text-ink">{p.lastHealthAt ? `${formatDateTime(p.lastHealthAt)} · ${p.lastHealthStatus === 'ok' ? 'OK' : 'Unavailable'}` : 'Never'}</dd>
              {p.lastError && <dd className="text-ink-secondary">{p.lastError}</dd>}
            </div>
          </dl>
          <p className="text-ink">{p.assessment}</p>
          <a href={p.officialUrl || OFFICIAL_FINE_PORTAL} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-brand hover:underline">
            Open the official portal <ExternalLink className="h-3 w-3" />
          </a>
          {error && (
            <p role="alert" className="text-danger-text">
              {error}
            </p>
          )}
          {canManage && (
            <div className="space-y-3 border-t border-line pt-4">
              <FormField label="Evidence of authorisation" hint="Correspondence with ZRP, agreements or documentation references. CHENGETA staff review it before any connection moves beyond Under review.">
                {(ids) => <Textarea id={ids.id} value={evidence ?? p.evidence ?? ''} onChange={(e) => setEvidence(e.target.value)} />}
              </FormField>
              {!isDemonstrationMode && (
                <FormField label="Issued credential" hint="Stored encrypted on the server. It is never shown again.">
                  {(ids) => <Input id={ids.id} type="password" autoComplete="off" value={credential} onChange={(e) => setCredential(e.target.value)} />}
                </FormField>
              )}
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" loading={update.isPending} disabled={evidence === null && !credential} onClick={() => void act(async () => { await update.mutateAsync({ code: p.code, evidence: evidence ?? undefined, credential: credential || undefined }); setCredential(''); setEvidence(null); }, 'Connection details saved')}>
                  Save
                </Button>
                {p.status === 'not_connected' && (
                  <Button size="sm" loading={update.isPending} onClick={() => void act(() => update.mutateAsync({ code: p.code, requestReview: true, evidence: evidence ?? undefined }), 'Review requested')}>
                    Request review
                  </Button>
                )}
                <Button size="sm" variant="ghost" loading={check.isPending} onClick={() => void act(() => check.mutateAsync(p.code), 'Health check recorded')}>
                  Check connection
                </Button>
              </div>
            </div>
          )}
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Connection history" />
        <CardBody>
          {p.history.length === 0 ? (
            <p className="text-xs text-ink-secondary">No changes yet.</p>
          ) : (
            <ol className="space-y-1 text-xs">
              {[...p.history].reverse().map((h, i) => (
                <li key={i}>
                  <span className="text-ink-secondary">{formatDateTime(h.at)}</span> · {h.actor} · {h.action.replace(/_/g, ' ')}
                </li>
              ))}
            </ol>
          )}
        </CardBody>
      </Card>
    </div>
  );
}

// ---------------- Page ----------------

export default function TrafficFinesPage() {
  const attribution = useFeatureEntitlement('fine_driver_attribution').available;
  const tabs = TABS.filter((t) => attribution || (t !== 'drivers' && t !== 'review'));
  const [tab, setTab] = useTabParam(tabs, 'overview');
  const [params, setParams] = useSearchParams();
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const openId = params.get('notice');
  const open = (id: string) =>
    setParams((p) => {
      p.set('notice', id);
      return p;
    });
  const close = () =>
    setParams((p) => {
      p.delete('notice');
      return p;
    });
  return (
    <div className="space-y-5">
      <PageHeader title="Traffic Fines" eyebrow={<DemoDataBadge label="Demonstration notices" />} description="Traffic notices by vehicle and driver, with verification, disputes and payment on the official ZRP portal." />
      <RegulatoryNotice>
        PayMyFines is not connected: it publishes no API, so CHENGETA cannot look up notices or confirm payments. Notices are recorded from the ZRP SMS or paper notice, or imported. Payment is made on the official portal; CHENGETA never collects or holds fine money and is not a ZRP agent. A notice is Paid only when an official receipt is verified by a second person.
      </RegulatoryNotice>
      <Tabs
        label="Traffic fines"
        value={tab}
        onChange={setTab}
        items={[
          { value: 'overview', label: 'Overview' },
          { value: 'notices', label: 'Notices' },
          ...(attribution
            ? ([
                { value: 'drivers', label: 'By driver' },
                { value: 'review', label: 'Driver review' },
              ] as const)
            : []),
          { value: 'payments', label: 'Payment history' },
          { value: 'import', label: 'Import' },
          { value: 'provider', label: 'Provider connection' },
        ]}
      />
      <div id={`${tab}-panel`} role="tabpanel">
        {tab === 'overview' && (
          <OverviewTab
            onFilter={(f) => {
              setFilters({ ...EMPTY, ...f });
              setTab('notices');
            }}
            onReview={() => setTab('review')}
          />
        )}
        {tab === 'drivers' && (
          <DriversTab
            onDriver={(driverId) => {
              setFilters({ ...EMPTY, driverId });
              setTab('notices');
            }}
          />
        )}
        {tab === 'review' && <ReviewTab onOpen={open} />}
        {tab === 'notices' && <NoticesTab filters={filters} setFilters={setFilters} onOpen={open} />}
        {tab === 'payments' && <PaymentsTab onOpen={open} />}
        {tab === 'import' && <ImportTab />}
        {tab === 'provider' && <ProviderTab />}
      </div>
      {openId && <FineNoticePanel key={openId} id={openId} onClose={close} />}
    </div>
  );
}
