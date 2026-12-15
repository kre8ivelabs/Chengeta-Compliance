import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Download, Pencil, Plus } from 'lucide-react';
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
import { useBrokers, useClaims, useInsurers, useRecordRows } from '@/hooks/useOperationsQueries';
import { usePermission } from '@/hooks/usePermission';
import { useTabParam } from '@/hooks/useTabParam';
import { CLAIM_STATUS_LABEL, CLAIM_STATUS_TONE, CLAIM_TYPE_LABEL } from '@/constants/operationsLabels';
import { PAYMENT_STATUS_LABEL } from '@/constants/labels';
import { OPEN_CLAIM_STATUSES } from '@/domain/claims';
import { formatMoney, type Money } from '@/domain/money';
import type { RecordRow } from '@/services/operationsService';
import type { Broker, ClaimView, Insurer } from '@/types/operations';
import { errorMessage } from '@/services/api/errors';
import { downloadCsv } from '@/utils/csv';
import { formatDate } from '@/utils/format';
import { toIsoDate } from '@/utils/dates';
import { RecordRegister } from '../components/RecordRegister';
import { RegulatoryNotice } from '../components/RegulatoryNotice';
import { ClaimDetailModal, NewClaimModal } from '../components/ClaimModals';
import { DirectoryModal } from '../components/DirectoryModal';

const TABS = ['policies', 'claims', 'insurers', 'brokers'] as const;
const premiumOf = (r: RecordRow): Money | null => (r.details.premium != null ? { amount: r.details.premium, currency: r.details.currency ?? 'USD' } : null);

const POLICY_COLUMNS: ColumnDef<RecordRow>[] = [
  {
    id: 'insurer',
    header: 'Insurer and broker',
    accessorFn: (r) => r.details.insurer ?? '',
    meta: { className: 'hidden lg:table-cell' },
    cell: ({ row }) => (
      <div className="min-w-[10rem]">
        <p>{row.original.details.insurer ?? '—'}</p>
        <p className="text-2xs text-ink-secondary">{row.original.details.broker ?? 'No broker'}{row.original.details.coverType ? ` · ${row.original.details.coverType}` : ''}</p>
      </div>
    ),
  },
  {
    id: 'premium',
    header: 'Premium',
    accessorFn: (r) => r.details.premium ?? 0,
    meta: { align: 'right' },
    cell: ({ row }) => {
      const m = premiumOf(row.original);
      const ps = row.original.details.paymentStatus;
      return (
        <div className="whitespace-nowrap text-right">
          <p className="tabular-nums">{m ? formatMoney(m) : '—'}</p>
          {ps && <p className={ps === 'paid' ? 'text-2xs text-ink-secondary' : 'text-2xs font-medium text-warning-text'}>{PAYMENT_STATUS_LABEL[ps]}</p>}
        </div>
      );
    },
  },
];

function PolicySummary({ rows }: { rows: RecordRow[] }) {
  const byInsurer = useMemo(() => {
    const m = new Map<string, Money[]>();
    rows.forEach((r) => {
      const p = premiumOf(r);
      if (!p) return;
      const k = r.details.insurer ?? r.issuer;
      m.set(k, [...(m.get(k) ?? []), p]);
    });
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [rows]);
  const due90 = rows.filter((r) => r.daysRemaining >= 0 && r.daysRemaining <= 90).length;
  const unpaid = rows.filter((r) => r.details.paymentStatus && r.details.paymentStatus !== 'paid');
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card>
        <CardHeader title="Annual premiums on current policies" subtitle="Per currency; never combined." />
        <CardBody>
          <MoneyTotals items={rows.map(premiumOf).filter((m): m is Money => !!m)} size="lg" />
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Premiums by insurer" />
        <CardBody>
          <ul className="space-y-1.5 text-xs">
            {byInsurer.map(([name, items]) => (
              <li key={name} className="flex items-baseline justify-between gap-3">
                <span className="truncate text-ink">{name}</span>
                <MoneyTotals items={items} className="shrink-0 [&>span]:text-xs [&>span]:font-medium" />
              </li>
            ))}
          </ul>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Renewals and payments" />
        <CardBody className="grid grid-cols-2 gap-3">
          <div>
            <p className="text-2xl font-semibold tabular-nums text-brand-deep">{due90}</p>
            <p className="text-2xs text-ink-secondary">Policies renewing within 90 days</p>
          </div>
          <div>
            <p className="text-2xl font-semibold tabular-nums text-brand-deep">{unpaid.length}</p>
            <p className="text-2xs text-ink-secondary">Premiums not fully paid</p>
          </div>
        </CardBody>
      </Card>
    </div>
  );
}

function ClaimsTab() {
  const claims = useClaims();
  const canWrite = usePermission('insurance.manage');
  const canExport = usePermission('reports.export');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const all = claims.data ?? [];
  const rows = all.filter((c) => (!status || (status === 'open' ? OPEN_CLAIM_STATUSES.includes(c.status) : c.status === status)) && (!search || [c.claimNumber, c.vehicleLabel, c.insurer, c.insurerReference ?? ''].some((s) => s.toLowerCase().includes(search.toLowerCase()))));
  const open = all.filter((c) => OPEN_CLAIM_STATUSES.includes(c.status));
  const settled = all.filter((c) => c.amountSettled).map((c) => c.amountSettled!);
  const columns: ColumnDef<ClaimView>[] = [
    {
      accessorKey: 'claimNumber',
      header: 'Claim',
      cell: ({ row }) => (
        <button type="button" className="text-left" onClick={() => setOpenId(row.original.id)}>
          <span className="font-mono text-xs font-medium text-brand hover:underline">{row.original.claimNumber}</span>
          <span className="block text-2xs text-ink-secondary">{CLAIM_TYPE_LABEL[row.original.type]}</span>
        </button>
      ),
    },
    { accessorKey: 'vehicleLabel', header: 'Vehicle' },
    { accessorKey: 'insurer', header: 'Insurer', meta: { className: 'hidden lg:table-cell' } },
    { accessorKey: 'incidentDate', header: 'Incident', cell: ({ getValue }) => <span className="whitespace-nowrap">{formatDate(getValue<string>())}</span> },
    { id: 'amount', header: 'Claimed', accessorFn: (c) => c.amountClaimed.amount, meta: { align: 'right' }, cell: ({ row }) => <span className="whitespace-nowrap tabular-nums">{formatMoney(row.original.amountClaimed)}</span> },
    { id: 'settled', header: 'Settled', accessorFn: (c) => c.amountSettled?.amount ?? -1, meta: { align: 'right', className: 'hidden xl:table-cell' }, cell: ({ row }) => <span className="whitespace-nowrap tabular-nums">{row.original.amountSettled ? formatMoney(row.original.amountSettled) : '—'}</span> },
    { accessorKey: 'status', header: 'Status', cell: ({ row }) => <Badge tone={CLAIM_STATUS_TONE[row.original.status]}>{CLAIM_STATUS_LABEL[row.original.status]}</Badge> },
  ];
  if (claims.error) return <ErrorState message={errorMessage(claims.error)} onRetry={() => claims.refetch()} />;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Claims on record" value={all.length} onClick={() => setStatus('')} active={!status} />
        <StatTile label="Open claims" value={open.length} tone="warning" onClick={() => setStatus('open')} active={status === 'open'} />
        <StatTile label="Rejected by insurer" value={all.filter((c) => c.status === 'rejected').length} tone="danger" onClick={() => setStatus('rejected')} active={status === 'rejected'} />
        <StatTile label="Settled to date" value={<MoneyTotals items={settled} className="[&>span]:text-xl" />} tone="success" />
      </div>
      <Card>
        <FilterBar canClear={!!(search || status)} onClear={() => { setSearch(''); setStatus(''); }} resultLabel={`${rows.length} of ${all.length} claims`}>
          <SearchInput value={search} onChange={setSearch} label="Search claims" placeholder="Claim number, vehicle, insurer…" className="w-full sm:w-72" />
          <Select size="sm" aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)} placeholder="Any status" options={[{ value: 'open', label: 'Open (any stage)' }, ...Object.entries(CLAIM_STATUS_LABEL).map(([value, label]) => ({ value, label }))]} />
          {canExport && (
            <Button
              size="sm"
              variant="secondary"
              leadingIcon={<Download className="h-3.5 w-3.5" />}
              disabled={rows.length === 0}
              onClick={() =>
                downloadCsv(
                  `insurance-claims-${toIsoDate(new Date())}.csv`,
                  ['Claim', 'Type', 'Vehicle', 'Insurer', 'Policy', 'Insurer reference', 'Incident date', 'Amount claimed', 'Currency', 'Amount settled', 'Status'],
                  rows.map((c) => [c.claimNumber, CLAIM_TYPE_LABEL[c.type], c.vehicleLabel, c.insurer, c.policyNumber, c.insurerReference ?? '', c.incidentDate, c.amountClaimed.amount, c.amountClaimed.currency, c.amountSettled?.amount ?? '', CLAIM_STATUS_LABEL[c.status]]),
                )
              }
            >
              Export CSV
            </Button>
          )}
          {canWrite && (
            <Button size="sm" leadingIcon={<Plus className="h-3.5 w-3.5" />} onClick={() => setCreating(true)}>
              Record claim
            </Button>
          )}
        </FilterBar>
        <DataTable data={rows} columns={columns} loading={claims.isLoading} caption="Claims register" getRowId={(c) => c.id} onRowClick={(c) => setOpenId(c.id)} rowLabel={(c) => c.claimNumber} initialSorting={[{ id: 'incidentDate', desc: true }]} emptyTitle="No claims match these filters" />
      </Card>
      <NewClaimModal open={creating} onClose={() => setCreating(false)} />
      <ClaimDetailModal claim={all.find((c) => c.id === openId) ?? null} onClose={() => setOpenId(null)} />
    </div>
  );
}

function DirectoryTab({ kind }: { kind: 'insurer' | 'broker' }) {
  const insurers = useInsurers();
  const brokers = useBrokers();
  const policies = useRecordRows(['insurance']);
  const canWrite = usePermission('insurance.manage');
  const [editing, setEditing] = useState<{ kind: 'insurer'; value: Insurer | null } | { kind: 'broker'; value: Broker | null } | null>(null);
  const q = kind === 'insurer' ? insurers : brokers;
  const rows = (q.data ?? []) as (Insurer | Broker)[];
  const countFor = (name: string) => (policies.data ?? []).filter((p) => (kind === 'insurer' ? p.details.insurer : p.details.broker) === name).length;
  const columns: ColumnDef<Insurer | Broker>[] = [
    { accessorKey: 'name', header: 'Name', cell: ({ row }) => <span className="font-medium text-ink">{row.original.name}</span> },
    { accessorKey: 'contactName', header: 'Contact', meta: { className: 'hidden md:table-cell' } },
    { accessorKey: 'phone', header: 'Phone' },
    { accessorKey: 'email', header: 'Email', meta: { className: 'hidden lg:table-cell' } },
    { id: 'policies', header: 'Current policies', accessorFn: (r) => countFor(r.name), meta: { align: 'right' } },
    { id: 'active', header: 'Status', accessorFn: (r) => (r.active ? 'Active' : 'Inactive'), cell: ({ row }) => <Badge tone={row.original.active ? 'success' : 'outline'}>{row.original.active ? 'Active' : 'Inactive'}</Badge> },
    {
      id: 'edit',
      header: '',
      enableSorting: false,
      meta: { align: 'right' },
      cell: ({ row }) =>
        canWrite && (
          <Button size="sm" variant="ghost" leadingIcon={<Pencil className="h-3.5 w-3.5" />} aria-label={`Edit ${row.original.name}`} onClick={() => setEditing(kind === 'insurer' ? { kind, value: row.original as Insurer } : { kind, value: row.original as Broker })}>
            Edit
          </Button>
        ),
    },
  ];
  return (
    <Card>
      <CardHeader
        title={kind === 'insurer' ? 'Insurer directory' : 'Broker directory'}
        subtitle="Your organisation’s contacts. Policy records reference these names."
        actions={
          canWrite && (
            <Button size="sm" leadingIcon={<Plus className="h-3.5 w-3.5" />} onClick={() => setEditing(kind === 'insurer' ? { kind, value: null } : { kind, value: null })}>
              Add {kind}
            </Button>
          )
        }
      />
      <DataTable data={rows} columns={columns} loading={q.isLoading} caption={`${kind} directory`} getRowId={(r) => r.id} />
      <DirectoryModal key={editing ? `${editing.kind}-${editing.value?.id ?? 'new'}` : 'none'} entry={editing} onClose={() => setEditing(null)} />
    </Card>
  );
}

export default function InsurancePage() {
  const [tab, setTab] = useTabParam(TABS, 'policies');
  const policies = useRecordRows(['insurance']);
  const claims = useClaims();
  const insurer = useState('');
  const openClaims = (claims.data ?? []).filter((c) => OPEN_CLAIM_STATUSES.includes(c.status)).length;
  const insurerNames = useMemo(() => [...new Set((policies.data ?? []).map((p) => p.details.insurer ?? p.issuer))].sort(), [policies.data]);

  return (
    <div className="space-y-5">
      <PageHeader title="Insurance Management" eyebrow={<DemoDataBadge />} description="Policies, premiums, renewals and claims for the fleet, with insurer and broker contacts." />
      <RegulatoryNotice>CHENGETA keeps your organisation’s insurance records. Cover is provided by your insurer, and claims are decided by the insurer.</RegulatoryNotice>
      <Tabs
        label="Insurance"
        value={tab}
        onChange={setTab}
        items={[
          { value: 'policies', label: 'Policies', count: policies.data?.length },
          { value: 'claims', label: 'Claims', count: openClaims || undefined },
          { value: 'insurers', label: 'Insurers' },
          { value: 'brokers', label: 'Brokers' },
        ]}
      />
      <div id={`${tab}-panel`} role="tabpanel">
        {tab === 'policies' && (
          <RecordRegister
            rows={policies.data}
            loading={policies.isLoading}
            error={policies.error}
            onRetry={() => policies.refetch()}
            caption="Insurance policy register"
            noun="policies"
            exportName="insurance-policies"
            extraColumns={POLICY_COLUMNS}
            exportExtra={[
              { header: 'Insurer', value: (r) => r.details.insurer ?? '' },
              { header: 'Broker', value: (r) => r.details.broker ?? '' },
              { header: 'Cover type', value: (r) => r.details.coverType ?? '' },
              { header: 'Premium', value: (r) => r.details.premium ?? '' },
              { header: 'Currency', value: (r) => (r.details.premium != null ? (r.details.currency ?? 'USD') : '') },
              { header: 'Payment status', value: (r) => (r.details.paymentStatus ? PAYMENT_STATUS_LABEL[r.details.paymentStatus] : '') },
            ]}
            extraFilter={{ label: 'Insurers', options: insurerNames.map((n) => ({ value: n, label: n })), value: insurer[0], onChange: insurer[1], test: (r, v) => (r.details.insurer ?? r.issuer) === v }}
            headerSlot={policies.data ? <PolicySummary rows={policies.data} /> : undefined}
          />
        )}
        {tab === 'claims' && <ClaimsTab />}
        {tab === 'insurers' && <DirectoryTab kind="insurer" />}
        {tab === 'brokers' && <DirectoryTab kind="broker" />}
      </div>
    </div>
  );
}
