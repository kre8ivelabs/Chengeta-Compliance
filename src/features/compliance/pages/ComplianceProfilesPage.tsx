import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { ColumnDef } from '@tanstack/react-table';
import { Download } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { StatTile } from '@/components/ui/StatTile';
import { ProgressBar } from '@/components/ui/ProgressBar';
import { DemoDataBadge } from '@/components/ui/DemoDataBadge';
import { ErrorState } from '@/components/ui/ErrorState';
import { DataTable } from '@/components/tables/DataTable';
import { FilterBar } from '@/components/tables/FilterBar';
import { SearchInput } from '@/components/forms/SearchInput';
import { Select } from '@/components/forms/Select';
import { useComplianceProfiles } from '@/hooks/useFleetQueries';
import { isDemonstrationMode } from '@/config/env';
import { ROUTES } from '@/constants/routes';
import { COMPLIANCE_CATEGORY_LABEL, COMPLIANCE_STATUS_LABEL } from '@/constants/labels';
import type { ComplianceStatus } from '@/types/compliance';
import type { ComplianceProfileSummary } from '@/types/fleet';
import { scoreTone } from '@/utils/compliance';
import { downloadCsv } from '@/utils/csv';
import { distinctValues } from '@/utils/forms';
import { toIsoDate } from '@/utils/dates';
import { formatDate, formatDaysRemaining } from '@/utils/format';
import { errorMessage } from '@/services/api/errors';

type QuickFilter = '' | 'compliant' | 'overdue' | 'pending' | 'missing';

export default function ComplianceProfilesPage() {
  const navigate = useNavigate();
  const { data, isLoading, error, refetch } = useComplianceProfiles();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<ComplianceStatus | ''>('');
  const [department, setDepartment] = useState('');
  const [band, setBand] = useState('');
  const [quick, setQuick] = useState<QuickFilter>('');

  const profiles = useMemo(() => data ?? [], [data]);
  const departments = useMemo(() => distinctValues(profiles.map((p) => p.department)), [profiles]);

  const stats = useMemo(() => {
    const n = profiles.length || 1;
    return {
      average: Math.round(profiles.reduce((s, p) => s + p.score, 0) / n),
      compliant: profiles.filter((p) => p.status === 'compliant' && p.missingDocuments === 0).length,
      overdue: profiles.filter((p) => p.counts.overdue > 0).length,
      pending: profiles.filter((p) => p.counts.pending > 0).length,
      missing: profiles.filter((p) => p.missingDocuments > 0).length,
    };
  }, [profiles]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return profiles.filter((p) => {
      if (q && ![p.fleetNumber, p.registration, p.vehicleLabel].some((s) => s.toLowerCase().includes(q))) return false;
      if (status && p.status !== status) return false;
      if (department && p.department !== department) return false;
      if (band === 'high' && p.score < 80) return false;
      if (band === 'mid' && (p.score < 60 || p.score >= 80)) return false;
      if (band === 'low' && p.score >= 60) return false;
      if (quick === 'compliant' && !(p.status === 'compliant' && p.missingDocuments === 0)) return false;
      if (quick === 'overdue' && p.counts.overdue === 0) return false;
      if (quick === 'pending' && p.counts.pending === 0) return false;
      if (quick === 'missing' && p.missingDocuments === 0) return false;
      return true;
    });
  }, [profiles, search, status, department, band, quick]);

  const hasFilters = !!(search || status || department || band || quick);
  const clear = () => {
    setSearch('');
    setStatus('');
    setDepartment('');
    setBand('');
    setQuick('');
  };
  const toggle = (q: QuickFilter) => setQuick(quick === q ? '' : q);

  const columns = useMemo<ColumnDef<ComplianceProfileSummary>[]>(
    () => [
      {
        accessorKey: 'fleetNumber',
        header: 'Vehicle',
        cell: ({ row }) => (
          <div className="min-w-[9rem]">
            <Link to={`${ROUTES.complianceProfiles}/${row.original.vehicleId}`} className="font-semibold text-brand hover:underline">
              {row.original.fleetNumber}
            </Link>
            <p className="text-2xs text-ink-secondary">
              <span className="font-mono">{row.original.registration}</span> · {row.original.vehicleLabel}
            </p>
          </div>
        ),
      },
      { accessorKey: 'department', header: 'Department', meta: { className: 'hidden xl:table-cell' } },
      {
        accessorKey: 'score',
        header: 'Score',
        cell: ({ row }) => (
          <div className="flex w-32 items-center gap-2">
            <ProgressBar value={row.original.score} label={`Score for ${row.original.fleetNumber}`} tone={scoreTone(row.original.score)} size="sm" className="flex-1" />
            <span className="w-8 text-right text-xs font-semibold tabular-nums text-ink">{row.original.score}</span>
          </div>
        ),
      },
      { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status} /> },
      {
        id: 'counts',
        header: 'Valid · Expiring · Expired · Pending',
        enableSorting: false,
        meta: { className: 'hidden md:table-cell' },
        cell: ({ row }) => {
          const c = row.original.counts;
          return (
            <span className="whitespace-nowrap text-xs tabular-nums">
              <span className="text-success-text">{c.compliant}</span>
              <span className="text-ink-muted"> · </span>
              <span className={c.expiring ? 'font-semibold text-warning-text' : 'text-ink-secondary'}>{c.expiring}</span>
              <span className="text-ink-muted"> · </span>
              <span className={c.overdue ? 'font-semibold text-danger-text' : 'text-ink-secondary'}>{c.overdue}</span>
              <span className="text-ink-muted"> · </span>
              <span className={c.pending ? 'font-semibold text-neutral-text' : 'text-ink-secondary'}>{c.pending}</span>
            </span>
          );
        },
      },
      {
        accessorKey: 'missingDocuments',
        header: 'Missing docs',
        meta: { align: 'right', className: 'hidden lg:table-cell' },
        cell: ({ getValue }) => <span className={getValue<number>() ? 'font-semibold text-warning-text' : 'text-ink-muted'}>{getValue<number>()}</span>,
      },
      {
        id: 'nextExpiry',
        accessorFn: (p) => p.nextExpiry?.daysRemaining ?? Number.MAX_SAFE_INTEGER,
        header: 'Next expiry',
        cell: ({ row }) => {
          const n = row.original.nextExpiry;
          if (!n) return <span className="text-ink-muted">—</span>;
          return (
            <div className="whitespace-nowrap">
              <p className="text-xs text-ink">{COMPLIANCE_CATEGORY_LABEL[n.category]}</p>
              <p className="text-2xs text-ink-secondary">
                {formatDate(n.date)} · {formatDaysRemaining(n.daysRemaining)}
              </p>
            </div>
          );
        },
      },
    ],
    [],
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Compliance Profiles"
        eyebrow={isDemonstrationMode ? <DemoDataBadge /> : undefined}
        description="Compliance score and status for each vehicle, based on the records your team has captured."
        actions={
          <Button
            variant="secondary"
            leadingIcon={<Download className="h-4 w-4" />}
            disabled={!filtered.length}
            onClick={() =>
              downloadCsv(
                `compliance-profiles-${toIsoDate(new Date())}.csv`,
                ['Fleet number', 'Registration', 'Vehicle', 'Department', 'Score', 'Status', 'Valid', 'Expiring', 'Expired', 'Pending', 'Missing documents', 'Next expiry', 'Next expiry date'],
                filtered.map((p) => [
                  p.fleetNumber,
                  p.registration,
                  p.vehicleLabel,
                  p.department,
                  p.score,
                  COMPLIANCE_STATUS_LABEL[p.status],
                  p.counts.compliant,
                  p.counts.expiring,
                  p.counts.overdue,
                  p.counts.pending,
                  p.missingDocuments,
                  p.nextExpiry ? COMPLIANCE_CATEGORY_LABEL[p.nextExpiry.category] : '',
                  p.nextExpiry?.date ?? '',
                ]),
              )
            }
          >
            Export CSV
          </Button>
        }
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatTile label="Average score" value={`${stats.average}`} caption={`Across ${profiles.length} vehicles`} tone={scoreTone(stats.average)} />
        <StatTile label="Fully compliant" value={stats.compliant} caption="Valid, verified, documented" tone="success" onClick={() => toggle('compliant')} active={quick === 'compliant'} />
        <StatTile label="With expired items" value={stats.overdue} caption="At least one expired" tone="danger" onClick={() => toggle('overdue')} active={quick === 'overdue'} />
        <StatTile label="Pending verification" value={stats.pending} caption="Records to check" tone="neutral" onClick={() => toggle('pending')} active={quick === 'pending'} />
        <StatTile label="Missing documents" value={stats.missing} caption="Records without a file" tone="warning" onClick={() => toggle('missing')} active={quick === 'missing'} />
      </div>
      <Card>
        <FilterBar onClear={clear} canClear={hasFilters} resultLabel={`${filtered.length} of ${profiles.length} vehicles`}>
          <SearchInput value={search} onChange={setSearch} label="Search profiles" placeholder="Fleet no., registration, vehicle…" className="w-full sm:w-64" />
          <Select size="sm" aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value as ComplianceStatus | '')} placeholder="Any status" options={Object.entries(COMPLIANCE_STATUS_LABEL).map(([value, label]) => ({ value, label }))} className="w-full sm:w-auto" />
          <Select size="sm" aria-label="Filter by department" value={department} onChange={(e) => setDepartment(e.target.value)} placeholder="All departments" options={departments.map((d) => ({ value: d, label: d }))} className="w-full sm:w-auto" />
          <Select
            size="sm"
            aria-label="Filter by score"
            value={band}
            onChange={(e) => setBand(e.target.value)}
            placeholder="Any score"
            options={[
              { value: 'high', label: 'Score 80 and above' },
              { value: 'mid', label: 'Score 60 to 79' },
              { value: 'low', label: 'Score below 60' },
            ]}
            className="w-full sm:w-auto"
          />
        </FilterBar>
        {error ? (
          <ErrorState message={errorMessage(error)} onRetry={() => refetch()} className="m-5" />
        ) : (
          <DataTable
            data={filtered}
            columns={columns}
            caption="Compliance profiles"
            loading={isLoading}
            pageSize={12}
            getRowId={(p) => p.vehicleId}
            onRowClick={(p) => navigate(`${ROUTES.complianceProfiles}/${p.vehicleId}`)}
            initialSorting={[{ id: 'score', desc: false }]}
            emptyTitle={hasFilters ? 'No profiles match these filters' : 'No vehicles yet'}
            emptyAction={
              hasFilters ? (
                <Button size="sm" variant="secondary" onClick={clear}>
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        )}
        <p className="border-t border-line px-5 py-3 text-2xs text-ink-secondary">
          Score: valid 100, pending verification 75, expiring 50, expired 0, less 10 for a record without a document, averaged across the vehicle's records.
        </p>
      </Card>
    </div>
  );
}
