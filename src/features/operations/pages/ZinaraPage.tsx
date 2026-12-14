import { useMemo } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Tabs } from '@/components/ui/Tabs';
import { Badge } from '@/components/ui/Badge';
import { DemoDataBadge } from '@/components/ui/DemoDataBadge';
import { MoneyTotals } from '@/components/ui/MoneyTotals';
import { DataTable } from '@/components/tables/DataTable';
import { useRecordRows } from '@/hooks/useOperationsQueries';
import { useTabParam } from '@/hooks/useTabParam';
import { COMPLIANCE_CATEGORY_LABEL, PAYMENT_STATUS_LABEL } from '@/constants/labels';
import type { RecordRow } from '@/services/operationsService';
import { formatMoney, type Money } from '@/domain/money';
import { formatDate } from '@/utils/format';
import { RecordRegister } from '../components/RecordRegister';
import { RegulatoryNotice } from '../components/RegulatoryNotice';
import type { ComplianceCategory } from '@/types/compliance';

const TABS = ['licences', 'ruc', 'toll_cards', 'payments'] as const;
type Tab = (typeof TABS)[number];
const TAB_CATEGORY: Record<Exclude<Tab, 'payments'>, ComplianceCategory> = { licences: 'vehicle_licence', ruc: 'road_user_charge', toll_cards: 'toll_card' };
const ZINARA_CATEGORIES: ComplianceCategory[] = ['vehicle_licence', 'road_user_charge', 'toll_card'];

const amountOf = (r: RecordRow): Money | null => (r.details.amount != null ? { amount: r.details.amount, currency: r.details.currency ?? 'USD' } : null);

const PAYMENT_COLUMNS: ColumnDef<RecordRow>[] = [
  {
    id: 'amount',
    header: 'Amount',
    accessorFn: (r) => r.details.amount ?? 0,
    meta: { align: 'right' },
    cell: ({ row }) => {
      const m = amountOf(row.original);
      return <span className="whitespace-nowrap tabular-nums">{m ? formatMoney(m) : '—'}</span>;
    },
  },
  {
    id: 'payment',
    header: 'Payment',
    accessorFn: (r) => r.details.paymentStatus ?? '',
    meta: { className: 'hidden lg:table-cell' },
    cell: ({ row }) => {
      const d = row.original.details;
      return (
        <div className="min-w-[7rem]">
          {d.paymentStatus ? <Badge tone={d.paymentStatus === 'paid' ? 'success' : 'warning'}>{PAYMENT_STATUS_LABEL[d.paymentStatus]}</Badge> : <span className="text-ink-muted">Not recorded</span>}
          {d.paymentReference && <p className="mt-0.5 font-mono text-2xs text-ink-secondary">{d.paymentReference}</p>}
        </div>
      );
    },
  },
];

const PAYMENT_EXPORT = [
  { header: 'Amount', value: (r: RecordRow) => r.details.amount ?? '' },
  { header: 'Currency', value: (r: RecordRow) => (r.details.amount != null ? (r.details.currency ?? 'USD') : '') },
  { header: 'Payment status', value: (r: RecordRow) => (r.details.paymentStatus ? PAYMENT_STATUS_LABEL[r.details.paymentStatus] : '') },
  { header: 'Payment reference', value: (r: RecordRow) => r.details.paymentReference ?? '' },
];

const LEDGER_COLUMNS: ColumnDef<RecordRow>[] = [
  { accessorKey: 'subjectLabel', header: 'Vehicle' },
  { id: 'category', accessorFn: (r) => COMPLIANCE_CATEGORY_LABEL[r.category], header: 'Item' },
  { accessorKey: 'issueDate', header: 'Period start', cell: ({ getValue }) => formatDate(getValue<string>()) },
  { id: 'paymentReference', accessorFn: (r) => r.details.paymentReference ?? '', header: 'Payment reference', cell: ({ getValue }) => <span className="font-mono text-xs">{getValue<string>() || '—'}</span> },
  ...PAYMENT_COLUMNS,
  { id: 'current', accessorFn: (r) => (r.current ? 'Current' : 'Superseded'), header: 'Record', meta: { className: 'hidden md:table-cell' } },
];

export default function ZinaraPage() {
  const [tab, setTab] = useTabParam(TABS, 'licences');
  const current = useRecordRows(ZINARA_CATEGORIES);
  const ledger = useRecordRows(ZINARA_CATEGORIES, true);

  const rowsFor = (c: ComplianceCategory) => current.data?.filter((r) => r.category === c);
  const counts = useMemo(() => {
    const c = { licences: 0, ruc: 0, toll_cards: 0, payments: 0 };
    current.data?.forEach((r) => {
      if (r.category === 'vehicle_licence') c.licences++;
      if (r.category === 'road_user_charge') c.ruc++;
      if (r.category === 'toll_card') c.toll_cards++;
    });
    return c;
  }, [current.data]);
  const paid = useMemo(() => (ledger.data ?? []).filter((r) => r.details.paymentStatus === 'paid').map(amountOf).filter((m): m is Money => !!m), [ledger.data]);
  const outstanding = useMemo(() => (ledger.data ?? []).filter((r) => r.current && r.details.paymentStatus && r.details.paymentStatus !== 'paid'), [ledger.data]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="ZINARA Management"
        eyebrow={<DemoDataBadge />}
        description="Vehicle licences, road user charges and toll cards held by your fleet, with payment references and renewal history."
      />
      <RegulatoryNotice>
        CHENGETA keeps your organisation’s records of ZINARA licences and payments. It does not issue licences, take payments or connect to ZINARA systems. Renew with ZINARA, then record the new licence here.
      </RegulatoryNotice>
      <Tabs
        label="ZINARA records"
        value={tab}
        onChange={setTab}
        items={[
          { value: 'licences', label: 'Vehicle licences', count: counts.licences },
          { value: 'ruc', label: 'Road user charges', count: counts.ruc },
          { value: 'toll_cards', label: 'Toll cards', count: counts.toll_cards },
          { value: 'payments', label: 'Payments and history' },
        ]}
      />
      <div id={`${tab}-panel`} role="tabpanel">
        {tab !== 'payments' ? (
          <RecordRegister
            key={tab}
            rows={rowsFor(TAB_CATEGORY[tab])}
            loading={current.isLoading}
            error={current.error}
            onRetry={() => current.refetch()}
            caption={COMPLIANCE_CATEGORY_LABEL[TAB_CATEGORY[tab]]}
            noun={tab === 'licences' ? 'licences' : tab === 'ruc' ? 'road user charges' : 'toll cards'}
            exportName={`zinara-${tab}`}
            extraColumns={PAYMENT_COLUMNS}
            exportExtra={PAYMENT_EXPORT}
          />
        ) : (
          <div className="space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
              <Card>
                <CardHeader title="Recorded as paid" subtitle="All periods on record, per currency. Currencies are not combined." />
                <CardBody>
                  <MoneyTotals items={paid} size="lg" />
                </CardBody>
              </Card>
              <Card>
                <CardHeader title="Payments outstanding" subtitle="Current records not marked as paid" />
                <CardBody>
                  <p className="text-2xl font-semibold tabular-nums text-brand-deep">{outstanding.length}</p>
                  <MoneyTotals items={outstanding.map(amountOf).filter((m): m is Money => !!m)} className="mt-1 text-ink-secondary" />
                </CardBody>
              </Card>
            </div>
            <Card>
              <CardHeader title="Payment and renewal ledger" subtitle="Every licence period on record, including superseded ones." />
              <DataTable data={ledger.data ?? []} columns={LEDGER_COLUMNS} loading={ledger.isLoading} caption="ZINARA payment ledger" getRowId={(r) => r.id} initialSorting={[{ id: 'issueDate', desc: true }]} />
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}
