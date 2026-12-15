import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { ColumnDef } from '@tanstack/react-table';
import { Save } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { StatTile } from '@/components/ui/StatTile';
import { Tabs } from '@/components/ui/Tabs';
import { ErrorState } from '@/components/ui/ErrorState';
import { DemoDataBadge } from '@/components/ui/DemoDataBadge';
import { DataTable } from '@/components/tables/DataTable';
import { FilterBar } from '@/components/tables/FilterBar';
import { SearchInput } from '@/components/forms/SearchInput';
import { Select } from '@/components/forms/Select';
import { Checkbox } from '@/components/forms/Checkbox';
import { Input } from '@/components/forms/Input';
import { useToast } from '@/components/feedback/ToastProvider';
import { useAlerts, useAlertSummary, useMembers, useNotificationLog, useSettings, useUpdateAlertRules } from '@/hooks/useOperationsQueries';
import { usePermission } from '@/hooks/usePermission';
import { useTabParam } from '@/hooks/useTabParam';
import {
  ALERT_KIND_LABEL,
  ALERT_PRIORITY_LABEL,
  ALERT_PRIORITY_TONE,
  ALERT_STATUS_LABEL,
  ALERT_STATUS_TONE,
  CHANNEL_LABEL,
  DELIVERY_LABEL,
  DELIVERY_TONE,
} from '@/constants/operationsLabels';
import { ROLE_LABEL } from '@/constants/labels';
import { ROUTES } from '@/constants/routes';
import { reminderStageLabel } from '@/domain/compliance/status';
import { ALERT_KINDS, type AlertKind, type AlertPriority, type AlertStatus, type AutomationRule, type NotificationChannel } from '@/domain/alerts';
import type { AlertView, NotificationLogEntry } from '@/types/operations';
import type { OrganisationRole } from '@/types/auth';
import { errorMessage } from '@/services/api/errors';
import { formatDate, formatDateTime, formatRelative } from '@/utils/format';
import { cn } from '@/utils/cn';
import { AlertDetailModal } from '../components/AlertDetailModal';
import { RegulatoryNotice } from '../components/RegulatoryNotice';

const TABS = ['queue', 'log', 'rules'] as const;
const CHANNELS: NotificationChannel[] = ['in_app', 'email', 'sms', 'whatsapp'];
const ROLES: OrganisationRole[] = ['organisation_admin', 'compliance_manager', 'fleet_manager', 'finance_officer', 'operations_manager'];

function Queue({ openAlert }: { openAlert: (id: string) => void }) {
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const status = (params.get('status') ?? 'active') as AlertStatus | 'active' | 'all';
  const kind = (params.get('kind') ?? '') as AlertKind | '';
  const priority = (params.get('priority') ?? '') as AlertPriority | '';
  const assignee = params.get('assignee') ?? '';
  const stage = params.get('stage') ?? '';
  const setParam = (k: string, v: string) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        if (v) n.set(k, v);
        else n.delete(k);
        return n;
      },
      { replace: true },
    );
  const alerts = useAlerts({ status: status === 'all' ? undefined : status, kind: kind || undefined, priority: priority || undefined, assigneeId: assignee || undefined });
  const members = useMembers();

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (alerts.data ?? []).filter((a) => (!stage || String(a.stage) === stage) && (!q || [a.title, a.detail, a.subjectLabel ?? '', a.assigneeName ?? ''].some((s) => s.toLowerCase().includes(q))));
  }, [alerts.data, search, stage]);

  const columns = useMemo<ColumnDef<AlertView>[]>(
    () => [
      { accessorKey: 'priority', header: 'Priority', sortingFn: (a, b) => ['critical', 'high', 'medium', 'low'].indexOf(a.original.priority) - ['critical', 'high', 'medium', 'low'].indexOf(b.original.priority), cell: ({ row }) => <Badge tone={ALERT_PRIORITY_TONE[row.original.priority]}>{ALERT_PRIORITY_LABEL[row.original.priority]}</Badge> },
      {
        accessorKey: 'title',
        header: 'Alert',
        cell: ({ row }) => (
          <button type="button" className="min-w-[14rem] text-left" onClick={() => openAlert(row.original.id)}>
            <span className="font-medium text-brand hover:underline">{row.original.title}</span>
            <span className="block text-2xs text-ink-secondary">
              {ALERT_KIND_LABEL[row.original.kind]}
              {row.original.stage !== null ? ` · ${reminderStageLabel(row.original.stage)}` : ''}
              {row.original.escalationLevel > 0 ? ` · escalated (level ${row.original.escalationLevel})` : ''}
            </span>
          </button>
        ),
      },
      { accessorKey: 'dueDate', header: 'Due', cell: ({ getValue }) => <span className="whitespace-nowrap">{formatDate(getValue<string>())}</span> },
      { id: 'assignee', accessorFn: (a) => a.assigneeName ?? '', header: 'Assigned to', meta: { className: 'hidden lg:table-cell' }, cell: ({ row }) => row.original.assigneeName ?? <span className="text-ink-muted">Unassigned</span> },
      { accessorKey: 'status', header: 'Status', cell: ({ row }) => <Badge tone={ALERT_STATUS_TONE[row.original.status]}>{ALERT_STATUS_LABEL[row.original.status]}</Badge> },
      { accessorKey: 'updatedAt', header: 'Updated', meta: { className: 'hidden xl:table-cell' }, cell: ({ getValue }) => <span className="whitespace-nowrap text-ink-secondary">{formatRelative(getValue<string>())}</span> },
      {
        id: 'open',
        header: '',
        enableSorting: false,
        meta: { align: 'right' },
        cell: ({ row }) => (
          <Button size="sm" variant="secondary" onClick={() => openAlert(row.original.id)} aria-label={`Open ${row.original.title}`}>
            Open
          </Button>
        ),
      },
    ],
    [openAlert],
  );

  if (alerts.error) return <ErrorState message={errorMessage(alerts.error)} onRetry={() => alerts.refetch()} />;
  const filtersOn = status !== 'active' || !!kind || !!priority || !!assignee || !!stage || !!search;
  return (
    <Card>
      <FilterBar
        canClear={filtersOn}
        onClear={() => {
          setSearch('');
          setParams(new URLSearchParams(params.get('tab') ? { tab: params.get('tab')! } : {}), { replace: true });
        }}
        resultLabel={`${rows.length} alert${rows.length === 1 ? '' : 's'}`}
      >
        <SearchInput value={search} onChange={setSearch} label="Search alerts" placeholder="Vehicle, driver, reference…" className="w-full sm:w-64" />
        <Select size="sm" aria-label="Filter by status" value={status} onChange={(e) => setParam('status', e.target.value === 'active' ? '' : e.target.value)} options={[{ value: 'active', label: 'Active (not resolved)' }, ...Object.entries(ALERT_STATUS_LABEL).map(([value, label]) => ({ value, label })), { value: 'all', label: 'All statuses' }]} className="w-full sm:w-auto" />
        <Select size="sm" aria-label="Filter by type" value={kind} onChange={(e) => setParam('kind', e.target.value)} placeholder="All types" options={ALERT_KINDS.map((k) => ({ value: k, label: ALERT_KIND_LABEL[k] }))} className="w-full sm:w-auto" />
        <Select size="sm" aria-label="Filter by priority" value={priority} onChange={(e) => setParam('priority', e.target.value)} placeholder="Any priority" options={Object.entries(ALERT_PRIORITY_LABEL).map(([value, label]) => ({ value, label }))} className="w-full sm:w-auto" />
        <Select size="sm" aria-label="Filter by assignee" value={assignee} onChange={(e) => setParam('assignee', e.target.value)} placeholder="Anyone" options={[{ value: 'unassigned', label: 'Unassigned' }, ...(members.data ?? []).filter((m) => m.role !== 'auditor').map((m) => ({ value: m.id, label: m.name }))]} className="w-full sm:w-auto" />
      </FilterBar>
      <DataTable data={rows} columns={columns} loading={alerts.isLoading} caption="Alert queue" getRowId={(a) => a.id} onRowClick={(a) => openAlert(a.id)} rowLabel={(a) => a.title} emptyTitle="No alerts match these filters" emptyDescription="Alerts are created automatically from expiry dates, missing records, verification and inspection results." />
    </Card>
  );
}

function NotificationLog() {
  const log = useNotificationLog();
  const [channel, setChannel] = useState('');
  const rows = (log.data ?? []).filter((e) => !channel || e.channel === channel);
  const columns: ColumnDef<NotificationLogEntry>[] = [
    { accessorKey: 'at', header: 'When', cell: ({ getValue }) => <span className="whitespace-nowrap">{formatDateTime(getValue<string>())}</span> },
    { accessorKey: 'channel', header: 'Channel', cell: ({ row }) => CHANNEL_LABEL[row.original.channel] },
    { accessorKey: 'alertTitle', header: 'Alert', cell: ({ getValue }) => <span className="min-w-[12rem]">{getValue<string>()}</span> },
    { accessorKey: 'recipient', header: 'Recipient', meta: { className: 'hidden lg:table-cell' } },
    { accessorKey: 'status', header: 'Delivery', cell: ({ row }) => <Badge tone={DELIVERY_TONE[row.original.status]}>{DELIVERY_LABEL[row.original.status]}</Badge> },
    { accessorKey: 'reason', header: 'Detail', meta: { className: 'hidden xl:table-cell' }, cell: ({ getValue }) => <span className="text-ink-secondary">{getValue<string>()}</span> },
  ];
  if (log.error) return <ErrorState message={errorMessage(log.error)} onRetry={() => log.refetch()} />;
  return (
    <div className="space-y-4">
      <RegulatoryNotice>
        Email, SMS and WhatsApp messages are only sent through a connected provider. None is connected, so those attempts are recorded here as <strong>not sent</strong>. Connect providers under{' '}
        <Link to={ROUTES.integrations} className="font-medium text-brand hover:underline">
          Integrations
        </Link>
        .
      </RegulatoryNotice>
      <Card>
        <FilterBar canClear={!!channel} onClear={() => setChannel('')} resultLabel={`${rows.length} entries`}>
          <Select size="sm" aria-label="Filter by channel" value={channel} onChange={(e) => setChannel(e.target.value)} placeholder="All channels" options={CHANNELS.map((c) => ({ value: c, label: CHANNEL_LABEL[c] }))} />
        </FilterBar>
        <DataTable data={rows} columns={columns} loading={log.isLoading} caption="Notification delivery log" getRowId={(e) => e.id} emptyTitle="No notifications yet" />
      </Card>
    </div>
  );
}

function Rules() {
  const settings = useSettings();
  const save = useUpdateAlertRules();
  const canManage = usePermission('organisation.settings.manage');
  const { notify } = useToast();
  const [rules, setRules] = useState<AutomationRule[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (settings.data) setRules(structuredClone(settings.data.automationRules));
  }, [settings.data]);
  const set = (kind: AlertKind, patch: Partial<AutomationRule>) => setRules((rs) => rs.map((r) => (r.kind === kind ? { ...r, ...patch } : r)));
  const dirty = settings.data && JSON.stringify(settings.data.automationRules) !== JSON.stringify(rules);
  const reminderDays = settings.data?.policy.reminderDays ?? [];

  return (
    <Card>
      <CardHeader
        title="Automation rules"
        subtitle={`Reminder stages: ${[...reminderDays].sort((a, b) => b - a).map((d) => (d === 0 ? 'expiry date' : `${d} days`)).join(', ')} and after expiry. Each record keeps one alert that moves through the stages, so reminders are never duplicated.`}
        actions={
          canManage && (
            <Button
              size="sm"
              leadingIcon={<Save className="h-3.5 w-3.5" />}
              disabled={!dirty}
              loading={save.isPending}
              onClick={async () => {
                setError(null);
                try {
                  await save.mutateAsync(rules);
                  notify({ tone: 'success', title: 'Automation rules saved' });
                } catch (e) {
                  setError(errorMessage(e));
                }
              }}
            >
              Save rules
            </Button>
          )
        }
      />
      <CardBody className="relative overflow-x-auto">
        {error && (
          <p role="alert" className="mb-3 text-xs text-danger-text">
            {error}
          </p>
        )}
        <table className="w-full min-w-[760px] text-left text-xs">
          <caption className="sr-only">Alert automation rules</caption>
          <thead className="border-b border-line text-2xs uppercase tracking-[0.05em] text-ink-secondary">
            <tr>
              <th scope="col" className="py-2 pr-3 font-medium">Alert type</th>
              <th scope="col" className="py-2 pr-3 font-medium">Priority</th>
              <th scope="col" className="py-2 pr-3 font-medium">Assign new alerts to</th>
              <th scope="col" className="py-2 pr-3 font-medium">Escalate after</th>
              <th scope="col" className="py-2 font-medium">Notify by</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rules.map((r) => (
              <tr key={r.kind} className={cn(!r.enabled && 'opacity-60')}>
                <th scope="row" className="py-2.5 pr-3 font-medium text-ink">
                  <Checkbox label={ALERT_KIND_LABEL[r.kind]} checked={r.enabled} disabled={!canManage} onChange={(e) => set(r.kind, { enabled: e.target.checked })} />
                </th>
                <td className="py-2.5 pr-3">
                  <Select size="sm" aria-label={`Priority for ${ALERT_KIND_LABEL[r.kind]}`} disabled={!canManage} value={r.priority ?? ''} placeholder="Automatic" onChange={(e) => set(r.kind, { priority: (e.target.value || null) as AlertPriority | null })} options={Object.entries(ALERT_PRIORITY_LABEL).map(([value, label]) => ({ value, label }))} />
                </td>
                <td className="py-2.5 pr-3">
                  <Select size="sm" aria-label={`Assignee role for ${ALERT_KIND_LABEL[r.kind]}`} disabled={!canManage} value={r.assigneeRole ?? ''} placeholder="Leave unassigned" onChange={(e) => set(r.kind, { assigneeRole: (e.target.value || null) as OrganisationRole | null })} options={ROLES.map((role) => ({ value: role, label: ROLE_LABEL[role] }))} />
                </td>
                <td className="py-2.5 pr-3">
                  <div className="flex items-center gap-1.5">
                    <Input
                      type="number"
                      min={1}
                      max={90}
                      aria-label={`Escalation days for ${ALERT_KIND_LABEL[r.kind]}`}
                      disabled={!canManage}
                      className="h-8 w-20"
                      value={r.escalateAfterDays ?? ''}
                      placeholder="Off"
                      onChange={(e) => set(r.kind, { escalateAfterDays: e.target.value ? Number(e.target.value) : null })}
                    />
                    <span className="text-ink-secondary">days</span>
                  </div>
                </td>
                <td className="py-2.5">
                  <div className="flex flex-wrap gap-x-3 gap-y-1">
                    {CHANNELS.map((c) => (
                      <Checkbox
                        key={c}
                        label={CHANNEL_LABEL[c]}
                        disabled={!canManage || c === 'in_app'}
                        checked={r.channels.includes(c)}
                        onChange={(e) => set(r.kind, { channels: e.target.checked ? [...r.channels, c] : r.channels.filter((x) => x !== c) })}
                      />
                    ))}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-3 text-2xs text-ink-secondary">In-app alerts are always created. Other channels are attempted only through a connected provider.</p>
      </CardBody>
    </Card>
  );
}

export default function RenewalsPage() {
  const [tab, setTab] = useTabParam(TABS, 'queue');
  const [params, setParams] = useSearchParams();
  const summary = useAlertSummary();
  const openId = params.get('alert');
  const openAlert = (id: string | null) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        if (id) n.set('alert', id);
        else n.delete('alert');
        return n;
      },
      { replace: true },
    );
  const s = summary.data;
  const filterBy = (k: string, v: string) => {
    setParams(new URLSearchParams(v ? { [k]: v } : {}), { replace: true });
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Renewals & Alerts"
        eyebrow={<DemoDataBadge />}
        description={s ? `Reconciled ${formatRelative(s.lastReconciledAt)} from current records, inspections and toll transactions.` : 'Alerts are created automatically and kept up to date.'}
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Active alerts" value={s?.active ?? '—'} caption="Open, acknowledged or in progress" onClick={() => filterBy('status', '')} />
        <StatTile label="Critical" value={s?.critical ?? '—'} tone="danger" caption="Expired or missing requirements" onClick={() => filterBy('priority', 'critical')} />
        <StatTile label="Unassigned" value={s?.unassigned ?? '—'} tone="warning" caption="Need an owner" onClick={() => filterBy('assignee', 'unassigned')} />
        <StatTile label="Escalated" value={s?.escalated ?? '—'} tone="neutral" caption="Open past the escalation period" />
      </div>
      <Card>
        <CardHeader title="Renewal pipeline" subtitle="Active renewal alerts by reminder stage. Select a stage to filter the queue." />
        <CardBody>
          <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
            {(s?.byStage ?? []).map((st) => (
              <li key={st.stage}>
                <button
                  type="button"
                  onClick={() => setParams(new URLSearchParams({ kind: 'renewal_due', stage: st.stage }), { replace: true })}
                  className={cn(
                    'w-full rounded-lg border border-line px-3 py-2.5 text-left hover:border-brand-300',
                    params.get('stage') === st.stage && 'border-brand bg-brand-light',
                    st.stage === 'after_expiry' && st.count > 0 && 'border-danger/40',
                  )}
                >
                  <span className="block text-xl font-semibold tabular-nums text-brand-deep">{st.count}</span>
                  <span className="block text-2xs text-ink-secondary">{st.label}</span>
                </button>
              </li>
            ))}
          </ol>
        </CardBody>
      </Card>
      <Tabs label="Alerts" value={tab} onChange={setTab} items={[{ value: 'queue', label: 'Alert queue', count: s?.active }, { value: 'log', label: 'Notification log' }, { value: 'rules', label: 'Automation rules' }]} />
      <div id={`${tab}-panel`} role="tabpanel">
        {tab === 'queue' && <Queue openAlert={openAlert} />}
        {tab === 'log' && <NotificationLog />}
        {tab === 'rules' && <Rules />}
      </div>
      <AlertDetailModal alertId={openId} onClose={() => openAlert(null)} />
    </div>
  );
}
