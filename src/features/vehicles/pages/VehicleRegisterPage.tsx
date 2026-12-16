import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import type { ColumnDef } from '@tanstack/react-table';
import { Download, Eye, MoreHorizontal, Pencil, Plus, ToggleRight, X } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { OperationalBadge } from '@/components/ui/OperationalBadge';
import { StatTile } from '@/components/ui/StatTile';
import { DemoDataBadge } from '@/components/ui/DemoDataBadge';
import { ErrorState } from '@/components/ui/ErrorState';
import { DropdownMenu } from '@/components/ui/DropdownMenu';
import { DataTable } from '@/components/tables/DataTable';
import { FilterBar } from '@/components/tables/FilterBar';
import { SearchInput } from '@/components/forms/SearchInput';
import { Select } from '@/components/forms/Select';
import { useVehicles } from '@/hooks/useFleetQueries';
import { usePermission } from '@/hooks/usePermission';
import { isDemonstrationMode } from '@/config/env';
import { ROUTES } from '@/constants/routes';
import { COMPLIANCE_STATUS_LABEL, OPERATIONAL_STATUS_LABEL } from '@/constants/labels';
import { VEHICLE_TYPES, type ComplianceStatus, type OperationalStatus } from '@/types/compliance';
import type { VehicleSummary } from '@/types/fleet';
import { downloadCsv } from '@/utils/csv';
import { STATUS_SEVERITY } from '@/utils/compliance';
import { emptyCounts } from '@/domain/compliance/evaluate';
import { distinctValues } from '@/utils/forms';
import { toIsoDate } from '@/utils/dates';
import { errorMessage } from '@/services/api/errors';
import { VehicleFormModal } from '../components/VehicleFormModal';
import { BulkStatusModal } from '../components/BulkStatusModal';
import { CsvImportModal } from '@/features/onboarding/CsvImport';


function exportVehicles(rows: VehicleSummary[], suffix: string) {
  downloadCsv(
    `vehicle-register-${suffix}-${toIsoDate(new Date())}.csv`,
    ['Fleet number', 'Registration', 'Make', 'Model', 'Year', 'Category', 'Fuel', 'Department', 'Branch', 'Driver', 'Operational status', 'Compliance status', 'Compliance score'],
    rows.map((v) => [
      v.fleetNumber,
      v.registration,
      v.make,
      v.model,
      v.year,
      v.type,
      v.fuelType,
      v.department,
      v.branch,
      v.driverName ?? '',
      OPERATIONAL_STATUS_LABEL[v.operationalStatus],
      COMPLIANCE_STATUS_LABEL[v.complianceStatus],
      v.complianceScore,
    ]),
  );
}

export default function VehicleRegisterPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { data, isLoading, error, refetch } = useVehicles();
  const canWrite = usePermission('vehicles.update');
  const canCreate = usePermission('vehicles.create');
  const [importing, setImporting] = useState(false);

  const [search, setSearch] = useState(params.get('q') ?? '');
  const [type, setType] = useState('');
  const [department, setDepartment] = useState('');
  const [operational, setOperational] = useState('');
  const [compliance, setCompliance] = useState<ComplianceStatus | ''>((params.get('status') as ComplianceStatus) ?? '');
  const [selected, setSelected] = useState<string[]>([]);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<VehicleSummary | undefined>();
  const [bulkOpen, setBulkOpen] = useState(false);

  const vehicles = useMemo(() => data ?? [], [data]);
  const departments = useMemo(() => distinctValues(vehicles.map((v) => v.department)), [vehicles]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return vehicles.filter(
      (v) =>
        (!type || v.type === type) &&
        (!department || v.department === department) &&
        (!operational || v.operationalStatus === operational) &&
        (!compliance || v.complianceStatus === compliance) &&
        (!q ||
          [v.fleetNumber, v.registration, v.make, v.model, v.driverName ?? '', v.chassisNumber, v.branch].some((s) => s.toLowerCase().includes(q))),
    );
  }, [vehicles, search, type, department, operational, compliance]);

  const counts = useMemo(() => {
    const c = emptyCounts();
    vehicles.forEach((v) => c[v.complianceStatus]++);
    return c;
  }, [vehicles]);

  const hasFilters = !!(search || type || department || operational || compliance);
  const clearFilters = () => {
    setSearch('');
    setType('');
    setDepartment('');
    setOperational('');
    setCompliance('');
  };

  const openAdd = () => {
    setEditing(undefined);
    setFormOpen(true);
  };
  const openEdit = (v: VehicleSummary) => {
    setEditing(v);
    setFormOpen(true);
  };

  const columns = useMemo<ColumnDef<VehicleSummary>[]>(
    () => [
      {
        accessorKey: 'fleetNumber',
        header: 'Fleet no.',
        cell: ({ row }) => (
          <Link to={`${ROUTES.vehicles}/${row.original.id}`} className="font-semibold text-brand hover:underline">
            {row.original.fleetNumber}
          </Link>
        ),
      },
      {
        accessorKey: 'registration',
        header: 'Registration',
        cell: ({ getValue }) => <span className="whitespace-nowrap font-mono text-xs">{getValue<string>()}</span>,
      },
      {
        id: 'vehicle',
        accessorFn: (v) => `${v.make} ${v.model}`,
        header: 'Make & model',
        cell: ({ row }) => (
          <div className="min-w-[9rem]">
            <p className="font-medium text-ink">{row.original.make}</p>
            <p className="text-2xs text-ink-secondary">{row.original.model}</p>
          </div>
        ),
      },
      { accessorKey: 'year', header: 'Year', meta: { className: 'hidden md:table-cell' } },
      { accessorKey: 'type', header: 'Category', meta: { className: 'hidden 2xl:table-cell' } },
      { accessorKey: 'department', header: 'Department', meta: { className: 'hidden lg:table-cell' } },
      {
        accessorKey: 'driverName',
        header: 'Driver',
        meta: { className: 'hidden xl:table-cell' },
        cell: ({ row }) =>
          row.original.driverId ? (
            <Link to={`${ROUTES.drivers}/${row.original.driverId}`} className="whitespace-nowrap hover:text-brand hover:underline">
              {row.original.driverName}
            </Link>
          ) : (
            <span className="text-ink-muted">Unassigned</span>
          ),
      },
      {
        accessorKey: 'operationalStatus',
        header: 'Operational',
        meta: { className: 'hidden sm:table-cell' },
        cell: ({ getValue }) => <OperationalBadge status={getValue<OperationalStatus>()} />,
      },
      {
        accessorKey: 'complianceStatus',
        header: 'Compliance',
        sortingFn: (a, b) => STATUS_SEVERITY[a.original.complianceStatus] - STATUS_SEVERITY[b.original.complianceStatus],
        cell: ({ row }) => (
          <div className="flex items-center gap-2 whitespace-nowrap">
            <StatusBadge status={row.original.complianceStatus} />
            <span className="text-2xs tabular-nums text-ink-secondary">{row.original.complianceScore}%</span>
          </div>
        ),
      },
      {
        id: 'actions',
        header: '',
        enableSorting: false,
        meta: { align: 'right' },
        cell: ({ row }) => (
          <DropdownMenu
            label={`Actions for ${row.original.fleetNumber}`}
            align="right"
            items={[
              { id: 'view', label: 'View profile', icon: <Eye className="h-4 w-4" />, onSelect: () => navigate(`${ROUTES.vehicles}/${row.original.id}`) },
              {
                id: 'compliance',
                label: 'Compliance profile',
                icon: <ToggleRight className="h-4 w-4" />,
                onSelect: () => navigate(`${ROUTES.complianceProfiles}/${row.original.id}`),
              },
              ...(canWrite ? [{ id: 'edit', label: 'Edit vehicle', icon: <Pencil className="h-4 w-4" />, onSelect: () => openEdit(row.original) }] : []),
            ]}
            trigger={({ toggle, ariaProps }) => (
              <Button size="icon-sm" variant="ghost" onClick={toggle} {...ariaProps} aria-label={`Actions for ${row.original.fleetNumber}`}>
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            )}
          />
        ),
      },
    ],
    [navigate, canWrite],
  );

  const selectedRows = vehicles.filter((v) => selected.includes(v.id));

  return (
    <div className="space-y-5">
      <PageHeader
        title="Vehicle Register"
        eyebrow={isDemonstrationMode ? <DemoDataBadge /> : undefined}
        description="Your organisation's internal register of fleet assets. Registration with authorities is handled outside CHENGETA."
        actions={
          <>
            <Button variant="secondary" leadingIcon={<Download className="h-4 w-4" />} onClick={() => exportVehicles(filtered, 'all')} disabled={!filtered.length}>
              Export CSV
            </Button>
            {canCreate && (
              <Button variant="secondary" onClick={() => setImporting(true)}>
                Import CSV
              </Button>
            )}
            {canCreate && (
              <Button leadingIcon={<Plus className="h-4 w-4" />} onClick={openAdd}>
                Add vehicle
              </Button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatTile label="Vehicles" value={vehicles.length} caption="In the register" onClick={() => setCompliance('')} active={!compliance} />
        {(['compliant', 'expiring', 'overdue', 'pending'] as const).map((s) => (
          <StatTile
            key={s}
            label={COMPLIANCE_STATUS_LABEL[s]}
            value={counts[s]}
            caption={vehicles.length ? `${Math.round((counts[s] / vehicles.length) * 100)}% of fleet` : undefined}
            tone={s === 'compliant' ? 'success' : s === 'expiring' ? 'warning' : s === 'overdue' ? 'danger' : 'neutral'}
            onClick={() => setCompliance(compliance === s ? '' : s)}
            active={compliance === s}
          />
        ))}
      </div>

      <Card>
        <FilterBar onClear={clearFilters} canClear={hasFilters} resultLabel={`${filtered.length} of ${vehicles.length} vehicles`}>
          <SearchInput value={search} onChange={setSearch} label="Search vehicles" placeholder="Fleet no., registration, make, driver…" className="w-full sm:w-72" />
          <Select size="sm" aria-label="Filter by category" value={type} onChange={(e) => setType(e.target.value)} placeholder="All categories" options={VEHICLE_TYPES.map((t) => ({ value: t, label: t }))} className="w-full sm:w-auto" />
          <Select size="sm" aria-label="Filter by department" value={department} onChange={(e) => setDepartment(e.target.value)} placeholder="All departments" options={departments.map((d) => ({ value: d, label: d }))} className="w-full sm:w-auto" />
          <Select size="sm" aria-label="Filter by operational status" value={operational} onChange={(e) => setOperational(e.target.value)} placeholder="Any operational status" options={Object.entries(OPERATIONAL_STATUS_LABEL).map(([value, label]) => ({ value, label }))} className="w-full sm:w-auto" />
          <Select size="sm" aria-label="Filter by compliance status" value={compliance} onChange={(e) => setCompliance(e.target.value as ComplianceStatus | '')} placeholder="Any compliance status" options={Object.entries(COMPLIANCE_STATUS_LABEL).map(([value, label]) => ({ value, label }))} className="w-full sm:w-auto" />
        </FilterBar>

        {selected.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b border-line bg-brand-light/50 px-5 py-2.5" role="region" aria-label="Bulk actions">
            <span className="mr-2 text-xs font-medium text-ink">{selected.length} selected</span>
            {canWrite && (
              <Button size="sm" variant="secondary" leadingIcon={<ToggleRight className="h-3.5 w-3.5" />} onClick={() => setBulkOpen(true)}>
                Change operational status
              </Button>
            )}
            <Button size="sm" variant="secondary" leadingIcon={<Download className="h-3.5 w-3.5" />} onClick={() => exportVehicles(selectedRows, 'selected')}>
              Export selected
            </Button>
            <Button size="sm" variant="ghost" leadingIcon={<X className="h-3.5 w-3.5" />} onClick={() => setSelected([])}>
              Clear selection
            </Button>
          </div>
        )}

        {error ? (
          <ErrorState message={errorMessage(error)} onRetry={() => refetch()} className="m-5" />
        ) : (
          <DataTable
            data={filtered}
            columns={columns}
            caption="Vehicle register"
            loading={isLoading}
            pageSize={12}
            getRowId={(v) => v.id}
            rowLabel={(v) => v.fleetNumber}
            selectedIds={selected}
            onSelectedIdsChange={setSelected}
            onRowClick={(v) => navigate(`${ROUTES.vehicles}/${v.id}`)}
            initialSorting={[{ id: 'fleetNumber', desc: false }]}
            emptyTitle={hasFilters ? 'No vehicles match these filters' : 'No vehicles in the register yet'}
            emptyDescription={hasFilters ? 'Try a different search or clear the filters.' : 'Add your first vehicle to start tracking compliance.'}
            emptyAction={
              hasFilters ? (
                <Button size="sm" variant="secondary" onClick={clearFilters}>
                  Clear filters
                </Button>
              ) : canCreate ? (
                <Button size="sm" onClick={openAdd}>
                  Add vehicle
                </Button>
              ) : undefined
            }
          />
        )}
      </Card>

      <VehicleFormModal open={formOpen} onClose={() => setFormOpen(false)} vehicle={editing} onSaved={(v) => !editing && navigate(`${ROUTES.vehicles}/${v.id}`)} />
      <BulkStatusModal ids={selected} open={bulkOpen} onClose={() => setBulkOpen(false)} onDone={() => setSelected([])} />
      <CsvImportModal kind="vehicles" open={importing} onClose={() => setImporting(false)} />
    </div>
  );
}
