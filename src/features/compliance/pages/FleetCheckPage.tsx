import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import type { ColumnDef } from '@tanstack/react-table';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, Download, PlayCircle } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { StatTile } from '@/components/ui/StatTile';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Tabs } from '@/components/ui/Tabs';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { DemoDataBadge } from '@/components/ui/DemoDataBadge';
import { DataTable } from '@/components/tables/DataTable';
import { FilterBar } from '@/components/tables/FilterBar';
import { SearchInput } from '@/components/forms/SearchInput';
import { Select } from '@/components/forms/Select';
import { useToast } from '@/components/feedback/ToastProvider';
import { RegulatoryNotice } from '@/features/operations/components/RegulatoryNotice';
import { useOrgId } from '@/hooks/useFleetQueries';
import { usePermission } from '@/hooks/usePermission';
import { fleetCheckService } from '@/services/fleetCheckService';
import { errorMessage } from '@/services/api/errors';
import { COMPLIANCE_CATEGORY_LABEL } from '@/constants/labels';
import { RISK_LABEL } from '@/constants/statusStyles';
import { ROUTES } from '@/constants/routes';
import { FINDING_ISSUE_LABEL, FINDING_SOURCE_LABEL, type CategoryFinding, type FindingIssue, type FindingSource, type VehicleFinding } from '@/domain/fleetCheck';
import { DOCUMENT_LIFECYCLE_LABEL } from '@/domain/documentStatus';
import type { FleetCheckRun } from '@/types/fleetCheck';
import { formatDate, formatDateTime } from '@/utils/format';

const SOURCE_TONE: Record<FindingSource, BadgeTone> = {
  live_verified: 'success',
  manually_recorded: 'brand',
  imported: 'brand',
  pending_verification: 'warning',
  not_connected: 'neutral',
  stale: 'warning',
};
const RISK_TONE = { low: 'success', medium: 'warning', high: 'danger', critical: 'danger' } as const;

function SourceBadge({ source }: { source: FindingSource }) {
  return <Badge tone={SOURCE_TONE[source]}>{FINDING_SOURCE_LABEL[source]}</Badge>;
}

function VehicleFindings({ v }: { v: VehicleFinding }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <caption className="sr-only">Findings for {v.fleetNumber}</caption>
        <thead className="text-2xs uppercase tracking-wide text-ink-secondary">
          <tr>
            <th className="py-2 pr-3 font-medium">Requirement</th>
            <th className="py-2 pr-3 font-medium">Status</th>
            <th className="py-2 pr-3 font-medium">Findings</th>
            <th className="py-2 pr-3 font-medium">Record</th>
            <th className="py-2 pr-3 font-medium">Source</th>
            <th className="py-2 pr-3 font-medium">Last checked</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {v.categories.map((c: CategoryFinding, i) => (
            <tr key={`${c.category}-${c.recordId ?? i}`} className="align-top">
              <td className="py-2 pr-3">
                <span className="font-medium text-ink">{COMPLIANCE_CATEGORY_LABEL[c.category]}</span>
                <span className="block text-2xs text-ink-secondary">{c.level === 'required' ? 'Required' : c.level === 'optional' ? 'Optional' : 'Not applicable'}</span>
              </td>
              <td className="py-2 pr-3"><StatusBadge status={c.status} /></td>
              <td className="py-2 pr-3">
                {c.issues.length ? (
                  <div className="flex flex-wrap gap-1">{c.issues.map((x) => <Badge key={x} tone={x === 'expiring' || x === 'stale' ? 'warning' : x === 'missing_document' || x === 'unverified' ? 'neutral' : 'danger'}>{FINDING_ISSUE_LABEL[x]}</Badge>)}</div>
                ) : (
                  <span className="text-ink-secondary">None</span>
                )}
              </td>
              <td className="py-2 pr-3 text-ink-secondary">
                {c.reference ? (
                  <>
                    <span className="text-ink">{c.reference}</span>
                    <span className="block text-2xs">Expires {formatDate(c.expiryDate!)} · document {c.documentStatus === 'none' ? 'not uploaded' : DOCUMENT_LIFECYCLE_LABEL[c.documentStatus].toLowerCase()}</span>
                  </>
                ) : (
                  'Nothing on file'
                )}
              </td>
              <td className="max-w-xs py-2 pr-3">
                <SourceBadge source={c.source} />
                <span className="mt-1 block text-2xs text-ink-secondary">{c.sourceDetail}</span>
                <span className="block text-2xs text-ink-secondary">{c.externalSource.note}</span>
              </td>
              <td className="whitespace-nowrap py-2 pr-3 text-ink-secondary">
                {c.lastCheckedAt ? formatDateTime(c.lastCheckedAt) : c.recordedAt ? 'Never verified' : '—'}
                {c.recordedAt && <span className="block text-2xs">Recorded {formatDateTime(c.recordedAt)}</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CheckResult({ run }: { run: FleetCheckRun }) {
  const [search, setSearch] = useState('');
  const [issue, setIssue] = useState<FindingIssue | ''>('');
  const [open, setOpen] = useState<string | null>(null);
  const s = run.summary;
  const rows = run.vehicles.filter(
    (v) => (!search || `${v.fleetNumber} ${v.registration} ${v.department}`.toLowerCase().includes(search.toLowerCase())) && (!issue || v.categories.some((c) => c.scored && c.issues.includes(issue))),
  );
  const columns: ColumnDef<VehicleFinding>[] = [
    {
      id: 'expand',
      header: '',
      enableSorting: false,
      cell: ({ row }) => (
        <Button size="icon-sm" variant="ghost" aria-expanded={open === row.original.vehicleId} aria-label={`${open === row.original.vehicleId ? 'Hide' : 'Show'} findings for ${row.original.fleetNumber}`} onClick={() => setOpen(open === row.original.vehicleId ? null : row.original.vehicleId)}>
          {open === row.original.vehicleId ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        </Button>
      ),
    },
    {
      accessorKey: 'fleetNumber',
      header: 'Vehicle',
      cell: ({ row }) => (
        <Link to={`${ROUTES.complianceProfiles}/${row.original.vehicleId}`} className="font-medium text-brand hover:underline">
          {row.original.fleetNumber} · {row.original.registration}
        </Link>
      ),
    },
    { accessorKey: 'department', header: 'Department', meta: { className: 'hidden md:table-cell' } },
    { accessorKey: 'score', header: 'Score', meta: { align: 'right' } },
    { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status} /> },
    { accessorKey: 'risk', header: 'Risk', meta: { className: 'hidden lg:table-cell' }, cell: ({ row }) => <Badge tone={RISK_TONE[row.original.risk]}>{RISK_LABEL[row.original.risk]}</Badge> },
    { accessorKey: 'issues', header: 'Findings', meta: { align: 'right' } },
  ];
  const issueTiles: FindingIssue[] = ['missing', 'expired', 'expiring', 'rejected', 'unverified'];

  return (
    <div className="space-y-5">
      <RegulatoryNotice>{run.disclaimer}</RegulatoryNotice>
      <p className="text-sm text-ink-secondary">
        Checked {formatDateTime(run.startedAt)} by {run.ranBy}. {s.vehiclesAssessed} vehicle{s.vehiclesAssessed === 1 ? '' : 's'} assessed{s.vehiclesExcluded ? `; ${s.vehiclesExcluded} excluded (${s.excludedReason.replace(/\.$/, '').toLowerCase()})` : ''}.
      </p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-7">
        <StatTile label="Fleet score" value={s.fleetScore} caption="Average of vehicle scores" />
        <StatTile label="No findings" value={s.vehiclesFullyCompliant} tone="success" />
        {issueTiles.map((x) => (
          <StatTile key={x} label={FINDING_ISSUE_LABEL[x]} value={s.byIssue[x]} tone={x === 'expiring' ? 'warning' : x === 'unverified' ? 'neutral' : 'danger'} onClick={() => setIssue(issue === x ? '' : x)} active={issue === x} />
        ))}
      </div>
      <Card>
        <CardHeader title="Data sources" subtitle="Where each requirement's result came from in this check." />
        <CardBody className="overflow-x-auto pt-0">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Data sources used by this check</caption>
            <thead className="text-2xs uppercase tracking-wide text-ink-secondary">
              <tr>
                <th className="py-2 pr-3 font-medium">Requirement</th>
                <th className="py-2 pr-3 font-medium">Official source</th>
                <th className="py-2 pr-3 font-medium">Connection</th>
                <th className="py-2 font-medium">What this means</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {s.sources.map((x) => (
                <tr key={x.category}>
                  <td className="py-2 pr-3 text-ink">{COMPLIANCE_CATEGORY_LABEL[x.category]}</td>
                  <td className="py-2 pr-3 text-ink-secondary">{x.authority ?? '—'}</td>
                  <td className="py-2 pr-3">{x.live ? <Badge tone="success">Live</Badge> : <Badge tone="neutral">Not connected</Badge>}</td>
                  <td className="py-2 text-ink-secondary">{x.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-3 flex flex-wrap gap-2 text-2xs text-ink-secondary">
            {(Object.keys(FINDING_SOURCE_LABEL) as FindingSource[]).map((k) => (
              <span key={k} className="inline-flex items-center gap-1">
                <SourceBadge source={k} /> {s.bySource[k]}
              </span>
            ))}
          </div>
        </CardBody>
      </Card>
      <Card>
        <FilterBar canClear={!!(search || issue)} onClear={() => { setSearch(''); setIssue(''); }} resultLabel={`${rows.length} of ${run.vehicles.length} vehicles`}>
          <SearchInput value={search} onChange={setSearch} label="Search vehicles" placeholder="Fleet number, registration, department…" className="w-full sm:w-72" />
          <Select size="sm" aria-label="Filter by finding" value={issue} onChange={(e) => setIssue(e.target.value as FindingIssue | '')} placeholder="Any finding" options={(Object.keys(FINDING_ISSUE_LABEL) as FindingIssue[]).map((x) => ({ value: x, label: FINDING_ISSUE_LABEL[x] }))} />
        </FilterBar>
        <DataTable data={rows} columns={columns} caption="Vehicle-level findings" getRowId={(r) => r.vehicleId} initialSorting={[{ id: 'score', desc: false }]} emptyTitle="No vehicles match these filters" />
        {open && rows.find((v) => v.vehicleId === open) && (
          <CardBody className="border-t border-line">
            <VehicleFindings v={rows.find((v) => v.vehicleId === open)!} />
          </CardBody>
        )}
      </Card>
    </div>
  );
}

export default function FleetCheckPage() {
  const org = useOrgId();
  const qc = useQueryClient();
  const { notify } = useToast();
  const canRun = usePermission('compliance.check');
  const canExport = usePermission('compliance.export');
  const [tab, setTab] = useState<'result' | 'history'>('result');
  const [selected, setSelected] = useState<string | null>(null);
  const history = useQuery({ queryKey: ['fleet-checks', org], queryFn: () => fleetCheckService.list(org), enabled: !!org });
  const activeId = selected ?? history.data?.[0]?.id ?? null;
  const detail = useQuery({ queryKey: ['fleet-check', org, activeId], queryFn: () => fleetCheckService.get(org, activeId!), enabled: !!org && !!activeId });
  const run = useMutation({
    mutationFn: () => fleetCheckService.run(org),
    onSuccess: (r) => {
      qc.setQueryData(['fleet-check', org, r.id], r);
      void qc.invalidateQueries({ queryKey: ['fleet-checks', org] });
      void qc.invalidateQueries({ queryKey: ['audit'] });
      setSelected(r.id);
      setTab('result');
      notify({ tone: 'success', title: 'Fleet compliance check complete', description: `${r.summary.vehiclesAssessed} vehicles assessed. Fleet score ${r.summary.fleetScore}.` });
    },
    onError: (e) => notify({ tone: 'error', title: 'The check did not run', description: errorMessage(e) }),
  });
  const exportCsv = async () => {
    if (!activeId) return;
    try {
      const csv = await fleetCheckService.exportCsv(org, activeId);
      const url = URL.createObjectURL(new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `fleet-compliance-check-${(detail.data?.startedAt ?? '').slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      notify({ tone: 'error', title: 'Export failed', description: errorMessage(e) });
    }
  };
  const historyColumns = useMemo<ColumnDef<NonNullable<typeof history.data>[number]>[]>(
    () => [
      { accessorKey: 'startedAt', header: 'Checked', cell: ({ row }) => formatDateTime(row.original.startedAt) },
      { accessorKey: 'ranBy', header: 'By' },
      { id: 'vehicles', accessorFn: (r) => r.summary.vehiclesAssessed, header: 'Vehicles', meta: { align: 'right' } },
      { id: 'score', accessorFn: (r) => r.summary.fleetScore, header: 'Fleet score', meta: { align: 'right' } },
      { id: 'findings', accessorFn: (r) => r.summary.vehiclesAssessed - r.summary.vehiclesFullyCompliant, header: 'Vehicles with findings', meta: { align: 'right' } },
      {
        id: 'open',
        header: '',
        enableSorting: false,
        meta: { align: 'right' },
        cell: ({ row }) => (
          <Button size="sm" variant="secondary" onClick={() => { setSelected(row.original.id); setTab('result'); }}>
            View
          </Button>
        ),
      },
    ],
    [],
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Fleet Compliance Check"
        eyebrow={<DemoDataBadge />}
        description="Assess every eligible vehicle against your compliance requirements in one step, with the source of each result."
        actions={
          <div className="flex flex-wrap gap-2">
            {canExport && activeId && (
              <Button variant="secondary" leadingIcon={<Download className="h-4 w-4" />} onClick={() => void exportCsv()}>
                Export findings
              </Button>
            )}
            {canRun && (
              <Button leadingIcon={<PlayCircle className="h-4 w-4" />} onClick={() => run.mutate()} loading={run.isPending}>
                Run fleet compliance check
              </Button>
            )}
          </div>
        }
      />
      <Tabs label="Fleet check views" value={tab} onChange={setTab} items={[{ value: 'result', label: 'Result' }, { value: 'history', label: 'History', count: history.data?.length }]} />
      {history.error ? (
        <ErrorState message={errorMessage(history.error)} onRetry={() => history.refetch()} />
      ) : tab === 'history' ? (
        <Card id="history-panel">
          <DataTable data={history.data ?? []} columns={historyColumns} loading={history.isLoading} caption="Fleet compliance check history" getRowId={(r) => r.id} initialSorting={[{ id: 'startedAt', desc: true }]} emptyTitle="No checks have been run yet" />
        </Card>
      ) : detail.data ? (
        <div id="result-panel">
          <CheckResult key={detail.data.id} run={detail.data} />
        </div>
      ) : (
        <Card id="result-panel">
          <CardBody>
            <EmptyState
              title={history.isLoading || detail.isLoading ? 'Loading…' : 'No check has been run yet'}
              description={canRun ? 'Run a fleet compliance check to see every vehicle’s missing, expired, expiring, rejected and unverified records in one report.' : 'Someone with permission to run checks has not run one yet.'}
            />
          </CardBody>
        </Card>
      )}
    </div>
  );
}
