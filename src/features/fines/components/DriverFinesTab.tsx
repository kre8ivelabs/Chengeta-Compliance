import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import type { ColumnDef } from '@tanstack/react-table';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { StatTile } from '@/components/ui/StatTile';
import { ErrorState } from '@/components/ui/ErrorState';
import { Skeleton } from '@/components/ui/Skeleton';
import { MoneyTotals } from '@/components/ui/MoneyTotals';
import { DataTable } from '@/components/tables/DataTable';
import { FilterBar } from '@/components/tables/FilterBar';
import { Select } from '@/components/forms/Select';
import { Input } from '@/components/forms/Input';
import { useDriverFines } from '@/hooks/useFineQueries';
import { ROUTES } from '@/constants/routes';
import { FINE_ATTEMPT_LABEL, FINE_PAYMENT_LABEL, type FineAttemptStatus } from '@/domain/fines';
import { formatMoney } from '@/domain/money';
import { CURRENCIES } from '@/types/compliance';
import type { FineNoticeView } from '@/types/fines';
import { errorMessage } from '@/services/api/errors';
import { formatDate, formatDateTime } from '@/utils/format';
import { AttributionBadge, DisputeBadge, PaymentBadge, VerificationBadge } from './FineBadges';
import { EVENT_LABEL } from './AttributionSection';
import { FineNoticePanel } from './FineNoticePanel';

type FineStatus = '' | 'outstanding' | 'paid' | 'disputed' | 'unverified' | 'suggested';
const FINE_STATUS_LABEL: Record<Exclude<FineStatus, ''>, string> = {
  outstanding: 'Outstanding',
  paid: 'Paid',
  disputed: 'Disputed',
  unverified: 'Not verified',
  suggested: 'Suggested, not yet linked',
};
const EMPTY = { from: '', to: '', vehicleId: '', status: '' as FineStatus, paymentStatus: '' };

const LIMIT = 8;

function ShowAll({ all, total, onToggle }: { all: boolean; total: number; onToggle: () => void }) {
  return (
    <button type="button" className="mt-3 text-xs font-medium text-brand hover:underline" onClick={onToggle}>
      {all ? 'Show fewer' : `Show all ${total}`}
    </button>
  );
}

const OPEN_PAYMENT = new Set(['outstanding', 'pending_payment', 'payment_processing', 'failed']);
const linked = (n: FineNoticeView, driverId: string) => n.driverId === driverId;

/**
 * Traffic notices for one driver: those matched to them at the offence time or
 * confirmed by a reviewer, plus notices only suggested for them. A suggestion is
 * not a finding: it stays apart until the notice is verified or reviewed.
 */
export function DriverFinesTab({ driverId }: { driverId: string }) {
  const q = useDriverFines(driverId);
  const [f, setF] = useState(EMPTY);
  const [openId, setOpenId] = useState<string | null>(null);
  const [allPayments, setAllPayments] = useState(false);
  const [allEvents, setAllEvents] = useState(false);
  const d = q.data;
  const rows = useMemo(() => {
    if (!d) return [];
    return d.notices.filter((n) => {
      if (f.from && n.offenceDate < f.from) return false;
      if (f.to && n.offenceDate > f.to) return false;
      if (f.vehicleId && (n.vehicleId ?? 'unmatched') !== f.vehicleId) return false;
      if (f.paymentStatus && n.paymentStatus !== f.paymentStatus) return false;
      switch (f.status) {
        case 'outstanding':
          return linked(n, driverId) && OPEN_PAYMENT.has(n.paymentStatus);
        case 'paid':
          return linked(n, driverId) && n.paymentStatus === 'paid';
        case 'disputed':
          return n.disputeStatus === 'open' || n.disputeStatus === 'under_review';
        case 'unverified':
          return n.verification !== 'verified';
        case 'suggested':
          return !linked(n, driverId);
        default:
          return true;
      }
    });
  }, [d, f, driverId]);
  const columns = useMemo<ColumnDef<FineNoticeView>[]>(
    () => [
      { accessorKey: 'noticeReference', header: 'Notice', cell: ({ row }) => <span className="font-mono text-xs">{row.original.noticeReference}</span> },
      { accessorKey: 'offenceDate', header: 'Offence', cell: ({ row }) => <span className="whitespace-nowrap">{formatDate(row.original.offenceDate)}{row.original.offenceTime && <span className="block text-2xs text-ink-secondary">{row.original.offenceTime}</span>}</span> },
      { id: 'vehicle', header: 'Vehicle', accessorFn: (n) => n.vehicleLabel ?? n.registration, cell: ({ row }) => (row.original.vehicleId ? <Link className="text-brand hover:underline" to={`${ROUTES.vehicles}/${row.original.vehicleId}`} onClick={(e) => e.stopPropagation()}>{row.original.vehicleLabel}</Link> : <span className="font-mono text-xs">{row.original.registration}</span>) },
      { accessorKey: 'offenceDescription', header: 'Description', meta: { className: 'hidden lg:table-cell' } },
      { id: 'driver', header: 'Driver link', cell: ({ row }) => <AttributionBadge value={row.original.attributionStatus} /> },
      { id: 'amount', header: 'Amount', meta: { align: 'right' }, accessorFn: (n) => n.amount?.amount ?? -1, cell: ({ row }) => (row.original.amount ? <span className="whitespace-nowrap tabular-nums">{formatMoney(row.original.amount)}{!row.original.amountVerified && <span className="block text-2xs text-warning-text">Not verified</span>}</span> : <span className="text-ink-muted">—</span>) },
      { accessorKey: 'verification', header: 'Verification', cell: ({ row }) => <VerificationBadge value={row.original.verification} /> },
      { accessorKey: 'paymentStatus', header: 'Payment', cell: ({ row }) => <PaymentBadge value={row.original.paymentStatus} /> },
      { accessorKey: 'disputeStatus', header: 'Dispute', meta: { className: 'hidden xl:table-cell' }, cell: ({ row }) => (row.original.disputeStatus === 'none' ? <span className="text-ink-muted">—</span> : <DisputeBadge value={row.original.disputeStatus} />) },
    ],
    [],
  );
  if (q.isLoading) return <Skeleton className="h-64" />;
  if (q.error || !d) return <ErrorState message={q.error ? errorMessage(q.error) : 'Traffic notices could not be loaded.'} onRetry={() => q.refetch()} />;
  const s = d.summary;
  const set = (p: Partial<typeof EMPTY>) => setF((x) => ({ ...x, ...p }));
  return (
    <div className="space-y-5">
      <p className="text-xs text-ink-secondary">
        Notices are linked to the driver assigned to the vehicle at the offence date and time, never simply the current driver. A notice is not a finding of fault: the driver may dispute it or ask for a correction.
      </p>
      <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <StatTile label="Linked notices" value={s.total} caption="Matched or confirmed" onClick={() => set({ ...EMPTY })} />
        <StatTile label="Outstanding" value={s.outstanding} tone="danger" caption="Not yet paid" onClick={() => set({ status: 'outstanding' })} />
        <StatTile label="Paid" value={s.paid} tone="success" caption="Against a verified receipt" onClick={() => set({ status: 'paid' })} />
        <StatTile label="Disputed" value={s.disputed} tone="neutral" caption="Open disputes" onClick={() => set({ status: 'disputed' })} />
        <StatTile label="Not verified" value={s.unverified} tone="warning" caption="Check on the official portal" onClick={() => set({ status: 'unverified' })} />
        <StatTile label="Suggested only" value={s.suggested} tone="warning" caption="Not linked until verified or reviewed" onClick={() => set({ status: 'suggested' })} />
      </div>
      <Card>
        <CardHeader title="Verified amount outstanding" subtitle="Linked notices with a verified amount. Each currency is shown separately and never combined." />
        <CardBody>
          <MoneyTotals items={CURRENCIES.map((c) => ({ amount: s.verifiedOutstanding[c], currency: c }))} className="[&>span]:text-xl" />
        </CardBody>
      </Card>

      <Card>
        <FilterBar canClear={JSON.stringify(f) !== JSON.stringify(EMPTY)} onClear={() => setF(EMPTY)} resultLabel={`${rows.length} notice${rows.length === 1 ? '' : 's'}`}>
          <Input type="date" aria-label="Offence from" value={f.from} onChange={(e) => set({ from: e.target.value })} className="w-auto" />
          <Input type="date" aria-label="Offence to" value={f.to} onChange={(e) => set({ to: e.target.value })} className="w-auto" />
          <Select size="sm" aria-label="Filter by vehicle" value={f.vehicleId} onChange={(e) => set({ vehicleId: e.target.value })} placeholder="Any vehicle" options={d.vehicles.map((v) => ({ value: v.vehicleId ?? 'unmatched', label: v.label }))} />
          <Select size="sm" aria-label="Filter by fine status" value={f.status} onChange={(e) => set({ status: e.target.value as FineStatus })} placeholder="Any fine status" options={Object.entries(FINE_STATUS_LABEL).map(([value, label]) => ({ value, label }))} />
          <Select size="sm" aria-label="Filter by payment" value={f.paymentStatus} onChange={(e) => set({ paymentStatus: e.target.value })} placeholder="Any payment status" options={Object.entries(FINE_PAYMENT_LABEL).map(([value, label]) => ({ value, label }))} />
        </FilterBar>
        <DataTable data={rows} columns={columns} caption="Traffic notices for this driver" getRowId={(n) => n.id} onRowClick={(n) => setOpenId(n.id)} rowLabel={(n) => `Open notice ${n.noticeReference}`} initialSorting={[{ id: 'offenceDate', desc: true }]} pageSize={10} emptyTitle="No traffic notices" emptyDescription="No notices are linked to or suggested for this driver with these filters." />
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="Vehicles" subtitle="Vehicles this driver was assigned when the notices were issued." />
          <CardBody>
            {d.vehicles.length === 0 ? (
              <p className="text-xs text-ink-secondary">No notices yet.</p>
            ) : (
              <ul className="divide-y divide-line/70 text-sm">
                {d.vehicles.map((v) => (
                  <li key={v.vehicleId ?? 'unmatched'} className="flex items-center justify-between py-2 first:pt-0 last:pb-0">
                    {v.vehicleId ? <Link className="text-brand hover:underline" to={`${ROUTES.vehicles}/${v.vehicleId}`}>{v.label}</Link> : <span className="text-ink-muted">{v.label}</span>}
                    <span className="tabular-nums text-ink-secondary">{v.notices} notice{v.notices === 1 ? '' : 's'}</span>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Payments and receipts" subtitle="Payments are made on the official portal. A notice is paid only once its official receipt is verified." />
          <CardBody>
            {d.payments.length === 0 ? (
              <p className="text-xs text-ink-secondary">No payment attempts or receipts.</p>
            ) : (
              <ul className="divide-y divide-line/70 text-xs">
                {(allPayments ? d.payments : d.payments.slice(0, LIMIT)).map((p) => (
                  <li key={p.id} className="py-2 first:pt-0 last:pb-0">
                    <p className="text-sm text-ink">
                      <button type="button" className="font-mono text-brand hover:underline" onClick={() => setOpenId(p.noticeId)}>{p.noticeReference}</button> · {p.kind === 'receipt' ? `Receipt ${p.reference ?? ''}` : 'Payment attempt'}
                      {p.amount && ` · ${formatMoney(p.amount)}`}
                    </p>
                    <p className="text-ink-secondary">
                      {formatDateTime(p.at)} · {p.actor} · {p.kind === 'attempt' ? (FINE_ATTEMPT_LABEL[p.status as FineAttemptStatus] ?? p.status) : p.status}
                    </p>
                  </li>
                ))}
              </ul>
            )}
            {d.payments.length > LIMIT && <ShowAll all={allPayments} total={d.payments.length} onToggle={() => setAllPayments((x) => !x)} />}
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader title="Driver identification log" subtitle="Every match, confirmation and correction. Entries cannot be edited or deleted." />
        <CardBody>
          {d.events.length === 0 ? (
            <p className="text-xs text-ink-secondary">No identification decisions yet.</p>
          ) : (
            <ul className="space-y-2 text-xs">
              {(allEvents ? d.events : d.events.slice(0, LIMIT)).map((e) => (
                <li key={e.id}>
                  <span className="text-ink-secondary">{formatDateTime(e.at)}</span> · {e.actor} · {EVENT_LABEL[e.kind] ?? e.kind}
                  {e.noticeReference && (
                    <>
                      {' '}
                      ·{' '}
                      <button type="button" className="font-mono text-brand hover:underline" onClick={() => setOpenId(e.noticeId)}>
                        {e.noticeReference}
                      </button>
                    </>
                  )}
                  {e.fromDriverId !== e.toDriverId && <span className="text-ink-secondary"> · {e.fromDriverName ?? 'no driver'} to {e.toDriverName ?? 'no driver'}</span>}
                  <span className="block text-ink-secondary">{e.reason}</span>
                </li>
              ))}
            </ul>
          )}
          {d.events.length > LIMIT && <ShowAll all={allEvents} total={d.events.length} onToggle={() => setAllEvents((x) => !x)} />}
        </CardBody>
      </Card>
      {openId && <FineNoticePanel key={openId} id={openId} onClose={() => setOpenId(null)} />}
    </div>
  );
}
