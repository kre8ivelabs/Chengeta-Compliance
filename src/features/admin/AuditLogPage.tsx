import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Download, Lock } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { ErrorState } from '@/components/ui/ErrorState';
import { EmptyState } from '@/components/ui/EmptyState';
import { DataTable } from '@/components/tables/DataTable';
import { Input } from '@/components/forms/Input';
import { Select } from '@/components/forms/Select';
import { SearchInput } from '@/components/forms/SearchInput';
import { useAuditLog } from '@/hooks/useCommercialQueries';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { usePermission } from '@/hooks/usePermission';
import { errorMessage } from '@/services/api/errors';
import type { AuditQuery } from '@/services/commercialService';
import type { AuditAction, AuditEntity, AuditEvent } from '@/types/records';
import { downloadCsv } from '@/utils/csv';
import { formatDateTime } from '@/utils/format';

type Row = AuditEvent & { target: string };

const ENTITY_LABEL: Record<AuditEntity, string> = {
  vehicle: 'Vehicle',
  driver: 'Driver',
  record: 'Compliance record',
  document: 'Document',
  alert: 'Alert',
  claim: 'Insurance claim',
  transaction: 'Toll transaction',
  toll_account: 'Toll account',
  inspection: 'Inspection',
  settings: 'Settings',
  user: 'User',
  integration: 'Integration',
  subscription: 'Subscription',
  invoice: 'Invoice',
  ticket: 'Support ticket',
  report: 'Report',
  workflow: 'Workflow',
  exchange_rate: 'Exchange rate',
  organisation: 'Organisation',
  obligation: 'Obligation',
  quotation: 'Quotation',
  payment: 'Payment',
  refund: 'Refund',
  fine: 'Traffic notice',
};

const ACTION_LABEL: Record<AuditAction, string> = {
  created: 'Created',
  updated: 'Updated',
  renewed: 'Renewed',
  verified: 'Verified',
  document_uploaded: 'Document uploaded',
  assigned: 'Assigned',
  unassigned: 'Unassigned',
  status_changed: 'Status changed',
  rejected: 'Rejected',
  document_downloaded: 'Document downloaded',
  document_deleted: 'Document deleted',
  exported: 'Exported',
  acknowledged: 'Acknowledged',
  resolved: 'Resolved',
  escalated: 'Escalated',
  commented: 'Commented',
  imported: 'Imported',
  settings_changed: 'Settings changed',
  user_invited: 'User invited',
  role_changed: 'Role changed',
  user_deactivated: 'User deactivated',
  integration_synced: 'Integration synchronised',
  integration_updated: 'Integration updated',
  subscription_changed: 'Subscription changed',
  payment_recorded: 'Payment recorded',
  payment_not_matched: 'Reported payment not matched',
  invitation_accepted: 'Invitation accepted',
  invitation_revoked: 'Invitation withdrawn',
  organisation_registered: 'Organisation registered',
  closed: 'Closed',
  reopened: 'Reopened',
  compliance_check_run: 'Fleet check run',
  support_access_requested: 'Support access requested',
  support_access_granted: 'Support access granted',
  support_access_revoked: 'Support access revoked',
  support_access_used: 'Support access used',
  approved: 'Approved',
  payment_initiated: 'Payment started',
  payment_confirmed: 'Payment confirmed',
  refund_requested: 'Refund requested',
  cancelled: 'Cancelled',
  receipt_recorded: 'Receipt recorded',
  disputed: 'Disputed',
};

const SUPPORT_ACTIONS = new Set<AuditAction>(['support_access_granted', 'support_access_requested', 'support_access_revoked', 'support_access_used']);

export default function AuditLogPage() {
  const canRead = usePermission('audit.read');
  const canExport = usePermission('reports.export');
  const [search, setSearch] = useState('');
  const [entity, setEntity] = useState('');
  const [action, setAction] = useState('');
  const [actor, setActor] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const q = useDebouncedValue(search, 250);
  const query: AuditQuery = { q: q || undefined, entity: entity || undefined, action: action || undefined, actor: actor || undefined, from: from || undefined, to: to || undefined };
  const log = useAuditLog(query, canRead);
  // Actor choices come from an unfiltered read so the list does not shrink as filters apply.
  const all = useAuditLog({}, canRead);
  const actors = useMemo(() => [...new Set((all.data ?? []).map((e) => e.actor))].sort(), [all.data]);

  const columns = useMemo<ColumnDef<Row>[]>(
    () => [
      { accessorKey: 'at', header: 'When', cell: ({ row }) => <span className="whitespace-nowrap tabular-nums">{formatDateTime(row.original.at)}</span> },
      {
        accessorKey: 'actor',
        header: 'Who',
        cell: ({ row }) => (
          <div>
            <p className="font-medium text-ink">{row.original.actor}</p>
            <p className="text-xs text-ink-muted">{row.original.actorRole}</p>
          </div>
        ),
      },
      {
        accessorKey: 'action',
        header: 'Action',
        cell: ({ row }) => <Badge tone={SUPPORT_ACTIONS.has(row.original.action) ? 'warning' : 'outline'}>{ACTION_LABEL[row.original.action] ?? row.original.action}</Badge>,
      },
      {
        accessorKey: 'target',
        header: 'Record',
        cell: ({ row }) => (
          <div>
            <p className="text-ink">{row.original.target}</p>
            <p className="text-xs text-ink-muted">{ENTITY_LABEL[row.original.entity] ?? row.original.entity}</p>
          </div>
        ),
      },
      {
        accessorKey: 'summary',
        header: 'Detail',
        enableSorting: false,
        cell: ({ row }) => (
          <div className="max-w-md">
            <p className="text-ink-secondary">
              {row.original.actor} {row.original.summary}
            </p>
            {row.original.changes && row.original.changes.length > 0 && (
              <ul className="mt-1 space-y-0.5 text-xs text-ink-muted">
                {row.original.changes.slice(0, 4).map((c) => (
                  <li key={c.field}>
                    {c.field}: {c.from || '—'} → {c.to || '—'}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ),
      },
    ],
    [],
  );

  if (!canRead) {
    return (
      <div className="space-y-6">
        <PageHeader title="Audit Log" />
        <EmptyState icon={<Lock className="h-5 w-5" />} title="You do not have access to the audit log" description="Organisation administrators, compliance managers and auditors can view it." />
      </div>
    );
  }

  const rows = log.data ?? [];
  const exportCsv = () =>
    downloadCsv(
      `audit-log-${new Date().toISOString().slice(0, 10)}.csv`,
      ['When (UTC)', 'Who', 'Role', 'Action', 'Record type', 'Record', 'Detail', 'Changes'],
      rows.map((e) => [e.at, e.actor, e.actorRole, ACTION_LABEL[e.action] ?? e.action, ENTITY_LABEL[e.entity] ?? e.entity, e.target, `${e.actor} ${e.summary}`, (e.changes ?? []).map((c) => `${c.field}: ${c.from} -> ${c.to}`).join('; ')]),
    );
  const filtered = !!(search || entity || action || actor || from || to);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Audit Log"
        description="Every change, verification, download, export and support-access event in your organisation. Entries cannot be edited or deleted by anyone."
        actions={
          canExport && (
            <Button variant="secondary" disabled={rows.length === 0} onClick={exportCsv}>
              <Download className="h-4 w-4" aria-hidden /> Export {rows.length} entries
            </Button>
          )
        }
      />
      {log.isError ? (
        <ErrorState message={errorMessage(log.error)} onRetry={() => void log.refetch()} />
      ) : (
        <Card>
          <CardBody className="flex flex-wrap items-end gap-2 border-b border-line">
            <SearchInput value={search} onChange={setSearch} label="Search the audit log" placeholder="Search who, what or which record" className="w-full sm:w-72" />
            <Select size="sm" aria-label="Filter by record type" value={entity} onChange={(e) => setEntity(e.target.value)} placeholder="All record types" options={Object.entries(ENTITY_LABEL).map(([value, label]) => ({ value, label }))} className="w-44" />
            <Select size="sm" aria-label="Filter by action" value={action} onChange={(e) => setAction(e.target.value)} placeholder="All actions" options={Object.entries(ACTION_LABEL).map(([value, label]) => ({ value, label }))} className="w-48" />
            <Select size="sm" aria-label="Filter by person" value={actor} onChange={(e) => setActor(e.target.value)} placeholder="Everyone" options={actors.map((a) => ({ value: a, label: a }))} className="w-44" />
            <label className="flex items-center gap-1.5 text-xs text-ink-secondary">
              From
              <Input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className="h-8 w-36 text-xs" />
            </label>
            <label className="flex items-center gap-1.5 text-xs text-ink-secondary">
              To
              <Input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className="h-8 w-36 text-xs" />
            </label>
            {filtered && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setSearch('');
                  setEntity('');
                  setAction('');
                  setActor('');
                  setFrom('');
                  setTo('');
                }}
              >
                Clear filters
              </Button>
            )}
          </CardBody>
          <DataTable data={rows} columns={columns} loading={log.isLoading} caption="Audit log entries" getRowId={(e) => e.id} pageSize={15} initialSorting={[{ id: 'at', desc: true }]} emptyTitle={filtered ? 'No entries match these filters' : 'No audit entries yet'} />
        </Card>
      )}
    </div>
  );
}
