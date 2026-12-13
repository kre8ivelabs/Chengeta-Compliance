import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { createColumnHelper } from '@tanstack/react-table';
import { CarFront, ClipboardCheck, Download, MoreHorizontal, RotateCcw } from 'lucide-react';
import type { RenewalItem } from '@/types/dashboard';
import type { ComplianceCategory } from '@/types/compliance';
import { COMPLIANCE_CATEGORY_LABEL, COMPLIANCE_STATUS_LABEL } from '@/constants/labels';
import { ROUTES } from '@/constants/routes';
import { Card, CardHeader } from '@/components/ui/Card';
import { DataTable } from '@/components/tables/DataTable';
import { SearchInput } from '@/components/forms/SearchInput';
import { Select } from '@/components/forms/Select';
import { Tabs } from '@/components/ui/Tabs';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Button } from '@/components/ui/Button';
import { DropdownMenu } from '@/components/ui/DropdownMenu';
import { useToast } from '@/components/feedback/ToastProvider';
import { downloadCsv } from '@/utils/csv';
import { formatDate, formatDaysRemaining } from '@/utils/format';
import { toIsoDate } from '@/utils/dates';
import { cn } from '@/utils/cn';
import { CATEGORY_ICON } from './categoryIcons';

type Window = 'all' | 'overdue' | '30' | '90';
const col = createColumnHelper<RenewalItem>();

const RENEWAL_PATH: Partial<Record<ComplianceCategory, string>> = {
  vehicle_licence: ROUTES.zinara,
  road_user_charge: ROUTES.zinara,
  insurance: ROUTES.insurance,
  roadworthiness: ROUTES.inspections,
  permit: ROUTES.permits,
};

function RowActions({ row }: { row: RenewalItem }) {
  const navigate = useNavigate();
  return (
    <DropdownMenu
      label={`Actions for ${row.fleetNumber}`}
      items={[
        {
          id: 'renew',
          label: 'Record renewal',
          icon: <RotateCcw className="h-3.5 w-3.5" />,
          onSelect: () => navigate(`${RENEWAL_PATH[row.category] ?? ROUTES.renewals}?vehicle=${row.vehicleId}`),
        },
        { id: 'vehicle', label: 'View vehicle', icon: <CarFront className="h-3.5 w-3.5" />, onSelect: () => navigate(`${ROUTES.vehicles}?vehicle=${row.vehicleId}`) },
        {
          id: 'profile',
          label: 'View compliance profile',
          icon: <ClipboardCheck className="h-3.5 w-3.5" />,
          onSelect: () => navigate(`${ROUTES.complianceProfiles}?vehicle=${row.vehicleId}`),
        },
      ]}
      trigger={({ toggle, ariaProps }) => (
        <Button variant="ghost" size="icon-sm" onClick={toggle} {...ariaProps} aria-label={`Actions for ${row.fleetNumber}`}>
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      )}
    />
  );
}

export function UpcomingRenewalsTable({ renewals, loading }: { renewals?: RenewalItem[]; loading: boolean }) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<'' | ComplianceCategory>('');
  const [range, setRange] = useState<Window>('30');
  const { notify } = useToast();

  const inWindow = (r: RenewalItem, w: Window) =>
    w === 'all' ? true : w === 'overdue' ? r.daysRemaining < 0 : r.daysRemaining >= 0 && r.daysRemaining <= Number(w);

  const data = useMemo(
    () => (renewals ?? []).filter((r) => inWindow(r, range) && (!category || r.category === category)),
    [renewals, range, category],
  );

  const columns = useMemo(
    () => [
      col.accessor((r) => `${r.fleetNumber} ${r.registration} ${r.vehicleLabel}`, {
        id: 'vehicle',
        header: 'Vehicle',
        sortingFn: (a, b) => a.original.fleetNumber.localeCompare(b.original.fleetNumber),
        cell: ({ row: { original: r } }) => (
          <div className="min-w-0">
            <p className="font-medium text-ink">{r.fleetNumber}</p>
            <p className="max-w-[12rem] truncate text-2xs text-ink-secondary">
              <span className="2xl:hidden">{r.registration} · </span>
              {r.vehicleLabel}
            </p>
          </div>
        ),
      }),
      col.accessor('registration', {
        header: 'Reg. number',
        meta: { className: 'hidden 2xl:table-cell' },
        cell: (c) => <span className="font-mono text-[0.6875rem] tracking-wide">{c.getValue()}</span>,
      }),
      col.accessor((r) => COMPLIANCE_CATEGORY_LABEL[r.category], {
        id: 'category',
        header: 'Category',
        cell: ({ row: { original: r } }) => {
          const Icon = CATEGORY_ICON[r.category];
          return (
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <Icon className="h-3.5 w-3.5 text-brand" aria-hidden />
              {COMPLIANCE_CATEGORY_LABEL[r.category]}
            </span>
          );
        },
      }),
      col.accessor('expiryDate', { header: 'Expiry date', cell: (c) => <span className="whitespace-nowrap">{formatDate(c.getValue())}</span> }),
      col.accessor('daysRemaining', {
        header: 'Days left',
        meta: { align: 'right' },
        cell: (c) => {
          const d = c.getValue();
          return (
            <span className={cn('whitespace-nowrap tabular-nums', d < 0 ? 'font-medium text-danger-text' : d <= 30 ? 'text-warning-text' : 'text-ink')}>
              {formatDaysRemaining(d)}
            </span>
          );
        },
      }),
      col.accessor('status', { header: 'Status', cell: (c) => <StatusBadge status={c.getValue()} /> }),
      col.accessor('assignedOfficer', { header: 'Assigned officer', meta: { className: 'hidden lg:table-cell xl:hidden 2xl:table-cell' } }),
      col.display({ id: 'actions', header: () => <span className="sr-only">Actions</span>, meta: { align: 'right' }, cell: ({ row }) => <RowActions row={row.original} /> }),
    ],
    [],
  );

  const exportCsv = () => {
    const q = search.trim().toLowerCase();
    const rows = data.filter((r) => !q || `${r.fleetNumber} ${r.registration} ${r.vehicleLabel} ${r.assignedOfficer} ${COMPLIANCE_CATEGORY_LABEL[r.category]}`.toLowerCase().includes(q));
    downloadCsv(
      `chengeta-upcoming-renewals-${toIsoDate(new Date())}.csv`,
      ['Fleet number', 'Registration', 'Vehicle', 'Department', 'Category', 'Expiry date', 'Days remaining', 'Status', 'Assigned officer'],
      rows.map((r) => [r.fleetNumber, r.registration, r.vehicleLabel, r.department, COMPLIANCE_CATEGORY_LABEL[r.category], r.expiryDate, r.daysRemaining, COMPLIANCE_STATUS_LABEL[r.status], r.assignedOfficer]),
    );
    notify({ tone: 'success', title: 'Export ready', description: `${rows.length} renewal records exported to CSV.` });
  };

  const counts = (w: Window) => (renewals ?? []).filter((r) => inWindow(r, w)).length;

  return (
    <Card aria-labelledby="renewals-title" className="min-w-0 pb-4">
      <CardHeader
        id="renewals-title"
        title="Upcoming renewals"
        subtitle="Compliance items expiring within 90 days, and those already overdue"
        actions={
          <Button variant="secondary" size="sm" leadingIcon={<Download className="h-3.5 w-3.5" />} onClick={exportCsv} disabled={!renewals?.length}>
            Export CSV
          </Button>
        }
      />
      <div className="flex flex-wrap items-center gap-2 px-5 pb-3 pt-3">
        <Tabs
          label="Renewal window"
          value={range}
          onChange={setRange}
          items={[
            { value: 'overdue', label: 'Overdue', count: renewals ? counts('overdue') : undefined },
            { value: '30', label: 'Next 30 days', count: renewals ? counts('30') : undefined },
            { value: '90', label: 'Next 90 days', count: renewals ? counts('90') : undefined },
            { value: 'all', label: 'All', count: renewals ? counts('all') : undefined },
          ]}
        />
        <div className="ml-auto flex w-full flex-wrap gap-2 sm:w-auto">
          <Select
            size="sm"
            aria-label="Filter by compliance category"
            className="w-full sm:w-44"
            value={category}
            onChange={(e) => setCategory(e.target.value as '' | ComplianceCategory)}
            placeholder="All categories"
            options={(['vehicle_licence', 'road_user_charge', 'insurance', 'roadworthiness', 'permit'] as ComplianceCategory[]).map((c) => ({
              value: c,
              label: COMPLIANCE_CATEGORY_LABEL[c],
            }))}
          />
          <SearchInput value={search} onChange={setSearch} label="Search renewals" placeholder="Fleet no., reg., officer…" className="w-full sm:w-52" />
        </div>
      </div>
      <DataTable
        caption="Upcoming renewals"
        data={data}
        columns={columns}
        globalFilter={search}
        loading={loading}
        pageSize={8}
        initialSorting={[{ id: 'daysRemaining', desc: false }]}
        getRowId={(r) => r.id}
        emptyTitle="No renewals in this window"
        emptyDescription="Try a wider window or clear the filters."
        rowClassName={(r) => (r.daysRemaining < 0 ? 'bg-danger-soft/40' : undefined)}
      />
    </Card>
  );
}
