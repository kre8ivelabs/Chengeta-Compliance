import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import type { ColumnDef } from '@tanstack/react-table';
import { Download, Eye, MoreHorizontal, Pencil, Plus } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { StatTile } from '@/components/ui/StatTile';
import { DemoDataBadge } from '@/components/ui/DemoDataBadge';
import { ErrorState } from '@/components/ui/ErrorState';
import { DropdownMenu } from '@/components/ui/DropdownMenu';
import { DataTable } from '@/components/tables/DataTable';
import { FilterBar } from '@/components/tables/FilterBar';
import { SearchInput } from '@/components/forms/SearchInput';
import { Select } from '@/components/forms/Select';
import { useDrivers } from '@/hooks/useFleetQueries';
import { usePermission } from '@/hooks/usePermission';
import { isDemonstrationMode } from '@/config/env';
import { ROUTES } from '@/constants/routes';
import { COMPLIANCE_STATUS_LABEL, DRIVER_STATUS_LABEL } from '@/constants/labels';
import type { ComplianceStatus } from '@/types/compliance';
import type { DriverStatus, DriverSummary } from '@/types/fleet';
import { downloadCsv } from '@/utils/csv';
import { STATUS_SEVERITY } from '@/utils/compliance';
import { distinctValues } from '@/utils/forms';
import { toIsoDate } from '@/utils/dates';
import { errorMessage } from '@/services/api/errors';
import { DriverFormModal } from '../components/DriverFormModal';
import { ExpiryCell } from '../components/DriverCells';
import { DRIVER_STATUS_TONE } from '../constants';
import { CsvImportModal } from '@/features/onboarding/CsvImport';


export default function DriversPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { data, isLoading, error, refetch } = useDrivers();
  const canWrite = usePermission('drivers.update');
  const canCreate = usePermission('drivers.create');
  const [importing, setImporting] = useState(false);
  const [search, setSearch] = useState(params.get('q') ?? '');
  const [status, setStatus] = useState<DriverStatus | ''>('');
  const [department, setDepartment] = useState('');
  const [compliance, setCompliance] = useState<ComplianceStatus | ''>('');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<DriverSummary | undefined>();

  const drivers = useMemo(() => data ?? [], [data]);
  const departments = useMemo(() => distinctValues(drivers.map((d) => d.department)), [drivers]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return drivers.filter(
      (d) =>
        (!status || d.status === status) &&
        (!department || d.department === department) &&
        (!compliance || d.complianceStatus === compliance) &&
        (!q || [d.fullName, d.employeeNumber, d.licenceNumber, d.phone, ...d.assignedVehicles.map((v) => v.fleetNumber)].some((s) => s.toLowerCase().includes(q))),
    );
  }, [drivers, search, status, department, compliance]);

  const stats = useMemo(
    () => ({
      active: drivers.filter((d) => d.status === 'active').length,
      expired: drivers.filter((d) => d.complianceStatus === 'overdue').length,
      expiring: drivers.filter((d) => d.complianceStatus === 'expiring').length,
      unassigned: drivers.filter((d) => d.status === 'active' && d.assignedVehicles.length === 0).length,
    }),
    [drivers],
  );

  const hasFilters = !!(search || status || department || compliance);
  const clear = () => {
    setSearch('');
    setStatus('');
    setDepartment('');
    setCompliance('');
  };
  const openAdd = () => {
    setEditing(undefined);
    setFormOpen(true);
  };

  const columns = useMemo<ColumnDef<DriverSummary>[]>(
    () => [
      {
        id: 'name',
        accessorFn: (d) => `${d.lastName} ${d.firstName}`,
        header: 'Driver',
        cell: ({ row }) => (
          <div className="min-w-[10rem]">
            <Link to={`${ROUTES.drivers}/${row.original.id}`} className="font-semibold text-brand hover:underline">
              {row.original.fullName}
            </Link>
            <p className="text-2xs text-ink-secondary">{row.original.employeeNumber}</p>
          </div>
        ),
      },
      {
        accessorKey: 'phone',
        header: 'Contact',
        enableSorting: false,
        meta: { className: 'hidden 2xl:table-cell' },
        cell: ({ row }) => (
          <div className="text-xs">
            <p className="whitespace-nowrap">{row.original.phone || '—'}</p>
            <p className="max-w-[12rem] truncate text-2xs text-ink-secondary">{row.original.email}</p>
          </div>
        ),
      },
      {
        accessorKey: 'licenceNumber',
        header: 'Licence',
        cell: ({ row }) => (
          <div className="text-xs">
            <p className="whitespace-nowrap font-mono">{row.original.licenceNumber}</p>
            <p className="text-2xs text-ink-secondary">Class {row.original.licenceClasses.join(', ')}</p>
          </div>
        ),
      },
      {
        accessorKey: 'licenceExpiry',
        header: 'Licence expiry',
        cell: ({ row }) => <ExpiryCell date={row.original.licenceExpiry} />,
      },
      {
        id: 'certificates',
        header: 'Professional documents',
        enableSorting: false,
        meta: { className: 'hidden xl:table-cell' },
        cell: ({ row }) => (
          <div className="text-2xs">
            <ExpiryCell date={row.original.defensiveDrivingExpiry} label="Defensive" />
            <ExpiryCell date={row.original.medicalCertificateExpiry} label="Medical" />
          </div>
        ),
      },
      {
        id: 'vehicles',
        accessorFn: (d) => d.assignedVehicles.map((v) => v.fleetNumber).join(', '),
        header: 'Vehicle',
        meta: { className: 'hidden md:table-cell' },
        cell: ({ row }) =>
          row.original.assignedVehicles.length ? (
            <div className="flex flex-wrap gap-1">
              {row.original.assignedVehicles.map((v) => (
                <Link key={v.id} to={`${ROUTES.vehicles}/${v.id}`} className="whitespace-nowrap text-xs hover:text-brand hover:underline">
                  {v.fleetNumber}
                </Link>
              ))}
            </div>
          ) : (
            <span className="text-xs text-ink-muted">Unassigned</span>
          ),
      },
      { accessorKey: 'department', header: 'Department', meta: { className: 'hidden lg:table-cell' } },
      {
        accessorKey: 'status',
        header: 'Status',
        meta: { className: 'hidden sm:table-cell' },
        cell: ({ getValue }) => (
          <Badge tone={DRIVER_STATUS_TONE[getValue<DriverStatus>()]} dot>
            {DRIVER_STATUS_LABEL[getValue<DriverStatus>()]}
          </Badge>
        ),
      },
      {
        accessorKey: 'complianceStatus',
        header: 'Compliance',
        sortingFn: (a, b) => STATUS_SEVERITY[a.original.complianceStatus] - STATUS_SEVERITY[b.original.complianceStatus],
        cell: ({ getValue }) => <StatusBadge status={getValue<ComplianceStatus>()} />,
      },
      {
        id: 'actions',
        header: '',
        enableSorting: false,
        meta: { align: 'right' },
        cell: ({ row }) => (
          <DropdownMenu
            label={`Actions for ${row.original.fullName}`}
            align="right"
            items={[
              { id: 'view', label: 'View profile', icon: <Eye className="h-4 w-4" />, onSelect: () => navigate(`${ROUTES.drivers}/${row.original.id}`) },
              ...(canWrite
                ? [
                    {
                      id: 'edit',
                      label: 'Edit driver',
                      icon: <Pencil className="h-4 w-4" />,
                      onSelect: () => {
                        setEditing(row.original);
                        setFormOpen(true);
                      },
                    },
                  ]
                : []),
            ]}
            trigger={({ toggle, ariaProps }) => (
              <Button size="icon-sm" variant="ghost" onClick={toggle} {...ariaProps} aria-label={`Actions for ${row.original.fullName}`}>
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            )}
          />
        ),
      },
    ],
    [navigate, canWrite],
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Drivers"
        eyebrow={isDemonstrationMode ? <DemoDataBadge /> : undefined}
        description="Driver directory with licences, professional certificates and vehicle assignments."
        actions={
          <>
            <Button
              variant="secondary"
              leadingIcon={<Download className="h-4 w-4" />}
              disabled={!filtered.length}
              onClick={() =>
                downloadCsv(
                  `drivers-${toIsoDate(new Date())}.csv`,
                  ['Name', 'Employee number', 'Phone', 'Email', 'Licence number', 'Classes', 'Licence expiry', 'Defensive driving expiry', 'Medical certificate expiry', 'Vehicles', 'Department', 'Status', 'Compliance'],
                  filtered.map((d) => [
                    d.fullName,
                    d.employeeNumber,
                    d.phone,
                    d.email,
                    d.licenceNumber,
                    d.licenceClasses.join(' '),
                    d.licenceExpiry ?? '',
                    d.defensiveDrivingExpiry ?? '',
                    d.medicalCertificateExpiry ?? '',
                    d.assignedVehicles.map((v) => v.fleetNumber).join(' '),
                    d.department,
                    DRIVER_STATUS_LABEL[d.status],
                    COMPLIANCE_STATUS_LABEL[d.complianceStatus],
                  ]),
                )
              }
            >
              Export CSV
            </Button>
            {canCreate && (
              <Button variant="secondary" onClick={() => setImporting(true)}>
                Import CSV
              </Button>
            )}
            {canCreate && (
              <Button leadingIcon={<Plus className="h-4 w-4" />} onClick={openAdd}>
                Add driver
              </Button>
            )}
          </>
        }
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Active drivers" value={stats.active} caption={`${drivers.length} in the directory`} onClick={() => setStatus(status === 'active' ? '' : 'active')} active={status === 'active'} />
        <StatTile label="Expired documents" value={stats.expired} caption="Licence or certificate" tone="danger" onClick={() => setCompliance(compliance === 'overdue' ? '' : 'overdue')} active={compliance === 'overdue'} />
        <StatTile label="Expiring soon" value={stats.expiring} caption="Within 30 days" tone="warning" onClick={() => setCompliance(compliance === 'expiring' ? '' : 'expiring')} active={compliance === 'expiring'} />
        <StatTile label="Active, no vehicle" value={stats.unassigned} caption="Available to assign" tone="neutral" />
      </div>
      <Card>
        <FilterBar onClear={clear} canClear={hasFilters} resultLabel={`${filtered.length} of ${drivers.length} drivers`}>
          <SearchInput value={search} onChange={setSearch} label="Search drivers" placeholder="Name, employee no., licence, vehicle…" className="w-full sm:w-72" />
          <Select size="sm" aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value as DriverStatus | '')} placeholder="Any status" options={Object.entries(DRIVER_STATUS_LABEL).map(([value, label]) => ({ value, label }))} className="w-full sm:w-auto" />
          <Select size="sm" aria-label="Filter by department" value={department} onChange={(e) => setDepartment(e.target.value)} placeholder="All departments" options={departments.map((d) => ({ value: d, label: d }))} className="w-full sm:w-auto" />
          <Select size="sm" aria-label="Filter by compliance" value={compliance} onChange={(e) => setCompliance(e.target.value as ComplianceStatus | '')} placeholder="Any compliance status" options={Object.entries(COMPLIANCE_STATUS_LABEL).map(([value, label]) => ({ value, label }))} className="w-full sm:w-auto" />
        </FilterBar>
        {error ? (
          <ErrorState message={errorMessage(error)} onRetry={() => refetch()} className="m-5" />
        ) : (
          <DataTable
            data={filtered}
            columns={columns}
            caption="Driver directory"
            loading={isLoading}
            pageSize={12}
            getRowId={(d) => d.id}
            onRowClick={(d) => navigate(`${ROUTES.drivers}/${d.id}`)}
            initialSorting={[{ id: 'name', desc: false }]}
            emptyTitle={hasFilters ? 'No drivers match these filters' : 'No drivers yet'}
            emptyAction={
              hasFilters ? (
                <Button size="sm" variant="secondary" onClick={clear}>
                  Clear filters
                </Button>
              ) : canCreate ? (
                <Button size="sm" onClick={openAdd}>
                  Add driver
                </Button>
              ) : undefined
            }
          />
        )}
      </Card>
      <DriverFormModal open={formOpen} onClose={() => setFormOpen(false)} driver={editing} onSaved={(d) => !editing && navigate(`${ROUTES.drivers}/${d.id}`)} />
      <CsvImportModal kind="drivers" open={importing} onClose={() => setImporting(false)} />
    </div>
  );
}
