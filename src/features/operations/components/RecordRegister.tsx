import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { ColumnDef } from '@tanstack/react-table';
import { Download, FileWarning, RefreshCw, ShieldCheck } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { StatTile } from '@/components/ui/StatTile';
import { ErrorState } from '@/components/ui/ErrorState';
import { DataTable } from '@/components/tables/DataTable';
import { FilterBar } from '@/components/tables/FilterBar';
import { SearchInput } from '@/components/forms/SearchInput';
import { Select, type SelectOption } from '@/components/forms/Select';
import { UpdateRecordModal, type RecordTarget } from '@/features/compliance/components/UpdateRecordModal';
import { VerifyRecordModal } from '@/features/compliance/components/VerifyRecordModal';
import { usePermission } from '@/hooks/usePermission';
import { COMPLIANCE_CATEGORY_LABEL, COMPLIANCE_STATUS_LABEL } from '@/constants/labels';
import { ROUTES } from '@/constants/routes';
import { STATUS_SEVERITY } from '@/utils/compliance';
import { emptyCounts } from '@/domain/compliance/evaluate';
import type { ComplianceStatus } from '@/types/compliance';
import type { RecordRow } from '@/services/operationsService';
import { errorMessage } from '@/services/api/errors';
import { downloadCsv } from '@/utils/csv';
import { formatDate, formatDaysRemaining } from '@/utils/format';
import { toIsoDate } from '@/utils/dates';

interface RecordRegisterProps {
  rows: RecordRow[] | undefined;
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  caption: string;
  noun: string;
  exportName: string;
  extraColumns?: ColumnDef<RecordRow>[];
  /** Extra CSV columns appended after the standard ones. */
  exportExtra?: { header: string; value: (r: RecordRow) => string | number }[];
  /** Optional extra filter, e.g. permit category. */
  extraFilter?: { label: string; options: SelectOption[]; value: string; onChange: (v: string) => void; test: (r: RecordRow, v: string) => boolean };
  headerSlot?: ReactNode;
}

/** Organisation-wide register of current compliance records of some categories, with renew and verify actions. */
export function RecordRegister({ rows, loading, error, onRetry, caption, noun, exportName, extraColumns = [], exportExtra = [], extraFilter, headerSlot }: RecordRegisterProps) {
  const canUpdate = usePermission('compliance.update');
  const canVerify = usePermission('compliance.verify');
  const canExport = usePermission('reports.export');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<ComplianceStatus | ''>('');
  const [target, setTarget] = useState<{ t: RecordTarget; label: string } | null>(null);
  const [review, setReview] = useState<RecordRow | null>(null);

  const all = rows ?? [];
  const counts = useMemo(() => {
    const c = emptyCounts();
    all.forEach((r) => c[r.status]++);
    return c;
  }, [all]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return all
      .filter((r) => !status || r.status === status)
      .filter((r) => !extraFilter?.value || extraFilter.test(r, extraFilter.value))
      .filter((r) => !q || [r.subjectLabel, r.reference, r.issuer, r.department ?? '', r.details.paymentReference ?? ''].some((s) => s.toLowerCase().includes(q)));
  }, [all, search, status, extraFilter]);

  const columns = useMemo<ColumnDef<RecordRow>[]>(
    () => [
      {
        accessorKey: 'subjectLabel',
        header: 'Vehicle or driver',
        cell: ({ row }) => {
          const r = row.original;
          const href = r.vehicleId ? `${ROUTES.complianceProfiles}/${r.vehicleId}` : r.driverId ? `${ROUTES.drivers}/${r.driverId}?tab=licences` : null;
          return (
            <div className="min-w-[9rem]">
              {href ? (
                <Link to={href} className="font-medium text-brand hover:underline">
                  {r.subjectLabel}
                </Link>
              ) : (
                r.subjectLabel
              )}
              <p className="text-2xs text-ink-secondary">{COMPLIANCE_CATEGORY_LABEL[r.category]}{r.department ? ` · ${r.department}` : ''}</p>
            </div>
          );
        },
      },
      { accessorKey: 'reference', header: 'Reference', cell: ({ getValue }) => <span className="whitespace-nowrap font-mono text-xs">{getValue<string>()}</span> },
      { accessorKey: 'issuer', header: 'Issued by', meta: { className: 'hidden xl:table-cell' } },
      ...extraColumns,
      {
        accessorKey: 'expiryDate',
        header: 'Expiry',
        cell: ({ row }) => (
          <div className="whitespace-nowrap">
            <p>{formatDate(row.original.expiryDate)}</p>
            <p className="text-2xs text-ink-secondary">{formatDaysRemaining(row.original.daysRemaining)}</p>
          </div>
        ),
      },
      {
        accessorKey: 'status',
        header: 'Status',
        sortingFn: (a, b) => STATUS_SEVERITY[a.original.status] - STATUS_SEVERITY[b.original.status],
        cell: ({ row }) => (
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusBadge status={row.original.status} />
            {row.original.documentCount === 0 && (
              <Badge tone="outline" icon={<FileWarning className="h-3 w-3" />}>
                No document
              </Badge>
            )}
          </div>
        ),
      },
      {
        id: 'actions',
        header: '',
        enableSorting: false,
        meta: { align: 'right' },
        cell: ({ row }) => (
          <div className="flex justify-end gap-1.5">
            {canVerify && row.original.verification === 'pending' && (
              <Button size="sm" variant="secondary" leadingIcon={<ShieldCheck className="h-3.5 w-3.5" />} onClick={() => setReview(row.original)} aria-label={`Review ${row.original.reference}`}>
                Review
              </Button>
            )}
            {canUpdate && (
              <Button size="sm" variant="secondary" leadingIcon={<RefreshCw className="h-3.5 w-3.5" />} onClick={() => setTarget({ t: { record: row.original }, label: row.original.subjectLabel })} aria-label={`Renew or correct ${row.original.reference}`}>
                Update
              </Button>
            )}
          </div>
        ),
      },
    ],
    [extraColumns, canUpdate, canVerify],
  );

  const exportRows = () =>
    downloadCsv(
      `${exportName}-${toIsoDate(new Date())}.csv`,
      ['Vehicle or driver', 'Requirement', 'Reference', 'Issued by', 'Issue date', 'Expiry date', 'Days remaining', 'Status', 'Documents', ...exportExtra.map((e) => e.header)],
      filtered.map((r) => [r.subjectLabel, COMPLIANCE_CATEGORY_LABEL[r.category], r.reference, r.issuer, r.issueDate, r.expiryDate, r.daysRemaining, COMPLIANCE_STATUS_LABEL[r.status], r.documentCount, ...exportExtra.map((e) => e.value(r))]),
    );

  if (error) return <ErrorState message={errorMessage(error)} onRetry={onRetry} />;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatTile label={`All ${noun}`} value={all.length} caption="Current records" onClick={() => setStatus('')} active={!status} />
        {(['compliant', 'expiring', 'overdue', 'pending', 'rejected'] as const).map((s) => (
          <StatTile
            key={s}
            label={COMPLIANCE_STATUS_LABEL[s]}
            value={counts[s]}
            tone={s === 'compliant' ? 'success' : s === 'expiring' ? 'warning' : s === 'pending' ? 'neutral' : 'danger'}
            onClick={() => setStatus(status === s ? '' : s)}
            active={status === s}
          />
        ))}
      </div>
      {headerSlot}
      <Card>
        <FilterBar
          onClear={() => {
            setSearch('');
            setStatus('');
            extraFilter?.onChange('');
          }}
          canClear={!!(search || status || extraFilter?.value)}
          resultLabel={`${filtered.length} of ${all.length} ${noun}`}
        >
          <SearchInput value={search} onChange={setSearch} label={`Search ${noun}`} placeholder="Vehicle, reference, issuer…" className="w-full sm:w-72" />
          {extraFilter && (
            <Select size="sm" aria-label={extraFilter.label} value={extraFilter.value} onChange={(e) => extraFilter.onChange(e.target.value)} placeholder={`All ${extraFilter.label.toLowerCase()}`} options={extraFilter.options} className="w-full sm:w-auto" />
          )}
          <Select size="sm" aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value as ComplianceStatus | '')} placeholder="Any status" options={(['compliant', 'expiring', 'overdue', 'pending', 'rejected'] as const).map((s) => ({ value: s, label: COMPLIANCE_STATUS_LABEL[s] }))} className="w-full sm:w-auto" />
          {canExport && (
            <Button size="sm" variant="secondary" leadingIcon={<Download className="h-3.5 w-3.5" />} onClick={exportRows} disabled={filtered.length === 0}>
              Export CSV
            </Button>
          )}
        </FilterBar>
        <DataTable data={filtered} columns={columns} loading={loading} caption={caption} getRowId={(r) => r.id} initialSorting={[{ id: 'expiryDate', desc: false }]} emptyTitle={`No ${noun} match these filters`} />
      </Card>
      <UpdateRecordModal target={target?.t ?? null} subjectLabel={target?.label ?? ''} onClose={() => setTarget(null)} />
      <VerifyRecordModal record={review} onClose={() => setReview(null)} />
    </div>
  );
}
