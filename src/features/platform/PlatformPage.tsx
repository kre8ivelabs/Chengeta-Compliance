import { useState } from 'react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { Tabs } from '@/components/ui/Tabs';
import { StatTile } from '@/components/ui/StatTile';
import { ErrorState } from '@/components/ui/ErrorState';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import { FormField } from '@/components/forms/FormField';
import { Select } from '@/components/forms/Select';
import { Textarea } from '@/components/forms/Textarea';
import { Checkbox } from '@/components/forms/Checkbox';
import { useToast } from '@/components/feedback/ToastProvider';
import { useCreateStaff, usePlatformAccess, usePlatformAudit, usePlatformCan, usePlatformMe, usePlatformOverview, usePlatformStaff, usePlatformTickets, usePlatformUsers, useUpdateStaff, useReplyTicket, useRequestAccess, useSetAccountStatus, useUpdateTicket } from '@/hooks/useCommercialQueries';
import type { StaffAccount, TicketPatch } from '@/services/commercialService';
import { PLATFORM_ROLES, PLATFORM_ROLE_LABEL, type PlatformPermission, type PlatformStaffRole } from '@/domain/platformPermissions';
import { Input } from '@/components/forms/Input';
import { useTabParam } from '@/hooks/useTabParam';
import { errorMessage } from '@/services/api/errors';
import { ACCOUNT_STATUS_LABEL, SUBSCRIPTION_STATUS_LABEL, SUBSCRIPTION_STATUS_TONE, TICKET_CATEGORY_LABEL, TICKET_PRIORITY_LABEL, TICKET_PRIORITY_TONE, TICKET_STATUS_LABEL } from '@/constants/commercialLabels';
import { MODULE_LABEL } from '@/domain/entitlements';
import type { PlatformOrganisationRow, SupportTicket, TicketPriority, TicketStatus } from '@/types/commercial';
import { formatDate, formatDateTime } from '@/utils/format';
import { SimpleTable } from '@/features/payments/parts';
import { PricingAdmin } from './PricingAdmin';
import { Elevations, SecurityEvents, StaffSecurity, TechnicalStatusPanel } from './PlatformSecurity';
import { useAuth } from '@/app/contexts/AuthContext';
import { OrganisationEntitlementsModal, PlatformEntitlements } from './PlatformEntitlements';
import { PlatformInvoices, PlatformPayments } from './PlatformBilling';
import { PlatformTrials } from './PlatformTrials';
import { PlatformEnquiries } from './PlatformEnquiries';

export const TABS = ['organisations', 'trials', 'entitlements', 'pricing', 'invoices', 'payments', 'support', 'enquiries', 'access', 'users', 'security', 'health', 'technical', 'audit'] as const;
type Tab = (typeof TABS)[number];
/** Which platform permission shows each tab. Display only: the API enforces the same permissions. */
const TAB_PERMISSION: Record<Tab, PlatformPermission | PlatformPermission[]> = {
  organisations: 'platform:organisations:read',
  trials: 'platform:organisations:read',
  entitlements: 'platform:organisations:read',
  pricing: 'platform:pricing:manage',
  invoices: 'platform:billing:read',
  payments: 'platform:integrations:manage',
  support: 'platform:support:read',
  enquiries: 'platform:support:read',
  access: 'platform:support_access:request',
  users: 'platform:users:manage',
  // Security monitoring, or (Platform Developers) their own elevation requests.
  security: ['platform:security:read', 'platform:elevation:request'],
  health: 'platform:health:read',
  technical: 'platform:technical:read',
  audit: 'platform:audit:read',
};
const HEALTH_TONE = { ok: 'success', degraded: 'warning', not_configured: 'neutral', demonstration: 'warning' } as const;

function Organisations() {
  const o = usePlatformOverview();
  const [acting, setActing] = useState<{ org: PlatformOrganisationRow; kind: 'status' | 'access' } | null>(null);
  const [modulesFor, setModulesFor] = useState<PlatformOrganisationRow | null>(null);
  if (o.isError) return <ErrorState message={errorMessage(o.error)} onRetry={() => void o.refetch()} />;
  if (!o.data) return <PageSkeleton />;
  const d = o.data;
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Organisations" value={d.organisations.length} caption={`${d.organisations.filter((x) => x.subscriptionStatus === 'trialing').length} on trial`} />
        <StatTile label="Open tickets" value={d.supportActivity.open} caption={`${d.supportActivity.urgent} urgent`} tone={d.supportActivity.urgent ? 'danger' : 'neutral'} />
        <StatTile label="Awaiting customer" value={d.supportActivity.awaitingCustomer} tone="neutral" />
        <StatTile label="Resolved, 30 days" value={d.supportActivity.resolvedLast30Days} tone="success" />
      </div>
      <Card>
        <CardHeader title="Customer organisations" subtitle="Counts and statuses only. Customer documents and records are not visible without a customer-approved support grant." />
        <CardBody className="p-0">
          <SimpleTable caption="Organisations" minWidth={1100} headers={['Organisation', 'Plan', 'Subscription', 'Vehicles', 'Users', 'Modules in use', 'Open invoices', 'Tickets', 'Account', { label: 'Actions', srOnly: true }]}>
            {d.organisations.map((r) => (
              <tr key={r.id}>
                <td className="px-3 py-2.5">
                  <span className="font-medium text-ink">{r.name}</span>
                  <p className="text-xs text-ink-muted">
                    {r.industry} · {r.city} · since {formatDate(r.createdAt)}
                  </p>
                </td>
                <td className="px-3 py-2.5 text-ink-secondary">{r.planName}</td>
                <td className="px-3 py-2.5">
                  <Badge tone={SUBSCRIPTION_STATUS_TONE[r.subscriptionStatus]}>{SUBSCRIPTION_STATUS_LABEL[r.subscriptionStatus]}</Badge>
                  {r.trialEndsAt && <p className="mt-1 text-xs text-ink-muted">Trial ends {formatDate(r.trialEndsAt)}</p>}
                </td>
                <td className="px-3 py-2.5 tabular-nums">
                  {r.vehicles}
                  {r.maxVehicles != null && <span className="text-ink-muted"> / {r.maxVehicles}</span>}
                </td>
                <td className="px-3 py-2.5 tabular-nums">
                  {r.users}
                  {r.maxUsers != null && <span className="text-ink-muted"> / {r.maxUsers}</span>}
                </td>
                <td className="px-3 py-2.5 text-xs text-ink-secondary">{r.modulesUsed.map((m) => MODULE_LABEL[m]).join(', ') || '—'}</td>
                <td className="px-3 py-2.5 tabular-nums">{r.outstandingInvoices}</td>
                <td className="px-3 py-2.5 tabular-nums">{r.openTickets}</td>
                <td className="px-3 py-2.5">
                  <Badge tone={r.accountStatus === 'active' ? 'success' : 'danger'}>{ACCOUNT_STATUS_LABEL[r.accountStatus]}</Badge>
                </td>
                <td className="px-3 py-2.5 text-right">
                  <div className="flex justify-end gap-1">
                    <Button size="sm" variant="ghost" onClick={() => setModulesFor(r)}>
                      Modules
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setActing({ org: r, kind: 'access' })}>
                      Request access
                    </Button>
                    <Button size="sm" variant={r.accountStatus === 'active' ? 'ghost' : 'secondary'} onClick={() => setActing({ org: r, kind: 'status' })}>
                      {r.accountStatus === 'active' ? 'Suspend' : 'Reactivate'}
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </SimpleTable>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Module adoption" />
        <CardBody>
          <ul className="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
            {d.moduleAdoption.map((m) => (
              <li key={m.module} className="flex justify-between rounded-md border border-line px-3 py-2">
                <span className="text-ink-secondary">{MODULE_LABEL[m.module]}</span>
                <span className="tabular-nums text-ink">{m.organisations}</span>
              </li>
            ))}
          </ul>
        </CardBody>
      </Card>
      {acting && <OrgAction {...acting} onClose={() => setActing(null)} />}
      {modulesFor && <OrganisationEntitlementsModal orgId={modulesFor.id} orgName={modulesFor.name} onClose={() => setModulesFor(null)} />}
    </div>
  );
}

function OrgAction({ org, kind, onClose }: { org: PlatformOrganisationRow; kind: 'status' | 'access'; onClose: () => void }) {
  const setStatus = useSetAccountStatus();
  const request = useRequestAccess();
  const { notify } = useToast();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const suspend = org.accountStatus === 'active';
  const run = async () => {
    setError(null);
    try {
      if (kind === 'status') await setStatus.mutateAsync({ orgId: org.id, status: suspend ? 'suspended' : 'active', reason });
      else await request.mutateAsync({ orgId: org.id, reason });
      notify({ tone: 'success', title: kind === 'access' ? 'Access requested' : suspend ? 'Account suspended' : 'Account reactivated', description: kind === 'access' ? 'Nothing is visible until the customer’s administrator approves.' : undefined });
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={kind === 'access' ? `Request support access to ${org.name}` : `${suspend ? 'Suspend' : 'Reactivate'} ${org.name}`}
      description={kind === 'access' ? 'The customer’s administrator decides whether to grant time-limited access. Every access is logged in their audit trail.' : suspend ? 'Records become read-only for the customer until reactivated.' : undefined}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant={kind === 'status' && suspend ? 'danger' : 'primary'} loading={setStatus.isPending || request.isPending} onClick={() => void run()}>
            {kind === 'access' ? 'Send request' : suspend ? 'Suspend' : 'Reactivate'}
          </Button>
        </>
      }
    >
      <FormField label="Reason" required error={error ?? undefined}>
        {(ids) => <Textarea id={ids.id} invalid={ids.invalid} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />}
      </FormField>
    </Modal>
  );
}

function SupportQueue() {
  const tickets = usePlatformTickets();
  const [open, setOpen] = useState<string | null>(null);
  const [status, setStatus] = useState('active');
  if (tickets.isError) return <ErrorState message={errorMessage(tickets.error)} onRetry={() => void tickets.refetch()} />;
  if (!tickets.data) return <PageSkeleton />;
  const list = tickets.data.filter((t) => status === 'all' || (status === 'active' ? !['resolved', 'closed'].includes(t.status) : t.status === status));
  const selected = open ? tickets.data.find((t) => t.id === open) : null;
  return (
    <Card>
      <CardHeader
        title="Support queue"
        actions={<Select aria-label="Show" size="sm" className="w-44" value={status} onChange={(e) => setStatus(e.target.value)} options={[{ value: 'active', label: 'Active' }, ...Object.entries(TICKET_STATUS_LABEL).map(([value, label]) => ({ value, label })), { value: 'all', label: 'All' }]} />}
      />
      <CardBody className="p-0">
        <SimpleTable caption="Tickets" headers={['Ticket', 'Customer', 'Category', 'Priority', 'Status', 'Assignee', 'Updated']} empty={list.length === 0 && <p className="px-5 py-6 text-sm text-ink-secondary">No tickets.</p>}>
          {list.map((t) => (
            <tr key={t.id}>
              <td className="px-3 py-2.5">
                <button type="button" className="text-left font-medium text-brand-secondary hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-secondary" onClick={() => setOpen(t.id)}>
                  {t.number}
                </button>
                <p className="text-xs text-ink-muted">{t.subject}</p>
              </td>
              <td className="px-3 py-2.5 text-ink-secondary">{t.organisationName}</td>
              <td className="px-3 py-2.5 text-xs text-ink-secondary">{TICKET_CATEGORY_LABEL[t.category]}</td>
              <td className="px-3 py-2.5">
                <Badge tone={TICKET_PRIORITY_TONE[t.priority]}>{TICKET_PRIORITY_LABEL[t.priority]}</Badge>
              </td>
              <td className="px-3 py-2.5 text-xs">{TICKET_STATUS_LABEL[t.status]}</td>
              <td className="px-3 py-2.5 text-xs text-ink-secondary">{t.assignee ?? '—'}</td>
              <td className="px-3 py-2.5 text-xs text-ink-secondary">{formatDateTime(t.updatedAt)}</td>
            </tr>
          ))}
        </SimpleTable>
      </CardBody>
      {selected && <TicketModal t={selected} onClose={() => setOpen(null)} />}
    </Card>
  );
}

function TicketModal({ t, onClose }: { t: SupportTicket; onClose: () => void }) {
  const update = useUpdateTicket();
  const reply = useReplyTicket();
  const can = usePlatformCan();
  const manage = can('platform:support:manage');
  const staff = usePlatformStaff(manage);
  const { notify } = useToast();
  const [text, setText] = useState('');
  const [internal, setInternal] = useState(false);
  const [wait, setWait] = useState(true);
  // null = not changed here; the ticket's live value is shown. Replies change the
  // status on the server, so only fields the staff member edits are sent.
  const [statusEdit, setStatus] = useState<TicketStatus | null>(null);
  const [priorityEdit, setPriority] = useState<TicketPriority | null>(null);
  const [assigneeEdit, setAssigneeId] = useState<string | null>(null);
  const status = statusEdit ?? t.status;
  const priority = priorityEdit ?? t.priority;
  const assigneeId = assigneeEdit ?? t.assigneeId ?? '';
  const [resolution, setResolution] = useState(t.resolution ?? '');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>, title: string) => {
    setError(null);
    try {
      await fn();
      notify({ tone: 'success', title });
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const save = () => {
    const patch: TicketPatch = {};
    if (statusEdit && statusEdit !== t.status) patch.status = statusEdit;
    if (priorityEdit && priorityEdit !== t.priority) patch.priority = priorityEdit;
    if (assigneeEdit !== null && (assigneeEdit || null) !== (t.assigneeId ?? null)) patch.assigneeId = assigneeEdit || null;
    if (patch.status === 'resolved') patch.resolution = resolution;
    if (patch.status === 'escalated') patch.note = note;
    if (!Object.keys(patch).length) return Promise.reject(new Error('Nothing has changed.'));
    return update.mutateAsync({ ticketId: t.id, patch }).then((r) => {
      setStatus(null);
      setPriority(null);
      setAssigneeId(null);
      return r;
    });
  };
  const supportStaff = (staff.data ?? []).filter((x) => x.role === 'super_admin' || x.role === 'support_officer');
  return (
    <Modal open onClose={onClose} size="lg" title={`${t.number} — ${t.subject}`} description={`${t.organisationName} · ${TICKET_CATEGORY_LABEL[t.category]} · raised by ${t.createdBy} on ${formatDateTime(t.createdAt)}`}>
      <div className="space-y-4 text-sm">
        <dl className="grid gap-2 text-xs text-ink-secondary sm:grid-cols-3">
          <div>
            <dt className="text-ink-muted">First response</dt>
            <dd>{t.firstResponseAt ? formatDateTime(t.firstResponseAt) : 'Not yet'}</dd>
          </div>
          <div>
            <dt className="text-ink-muted">Escalated</dt>
            <dd>{t.escalatedAt ? formatDateTime(t.escalatedAt) : '—'}</dd>
          </div>
          <div>
            <dt className="text-ink-muted">Resolved</dt>
            <dd>{t.resolvedAt ? formatDateTime(t.resolvedAt) : '—'}</dd>
          </div>
        </dl>
        <ol className="max-h-64 space-y-2 overflow-y-auto" aria-label="Conversation">
          {t.comments.map((c) => (
            <li key={c.id} className={`rounded-md border px-3 py-2 ${c.internal ? 'border-warning bg-warning-soft' : c.side === 'support' ? 'border-brand-200 bg-brand-light' : 'border-line'}`}>
              <p className="text-xs text-ink-muted">
                {c.author} · {formatDateTime(c.at)} {c.internal && <Badge tone="warning">Internal note — not visible to the customer</Badge>}
              </p>
              <p className="whitespace-pre-line text-ink">{c.text}</p>
              {c.attachments.length > 0 && <p className="mt-1 text-xs text-ink-secondary">{c.attachments.length} attachment(s): {c.attachments.map((a) => a.name).join(', ')}</p>}
            </li>
          ))}
        </ol>
        {manage && t.status !== 'closed' && (
          <div className="space-y-2">
            <FormField label={internal ? 'Internal note (CHENGETA staff only)' : 'Reply to the customer'}>{(ids) => <Textarea id={ids.id} rows={3} value={text} onChange={(e) => setText(e.target.value)} />}</FormField>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-4">
                <Checkbox label="Internal note" checked={internal} onChange={(e) => setInternal(e.target.checked)} />
                {!internal && <Checkbox label="Wait for the customer’s reply" checked={wait} onChange={(e) => setWait(e.target.checked)} />}
              </div>
              <Button size="sm" loading={reply.isPending} onClick={() => void run(async () => { await reply.mutateAsync({ ticketId: t.id, text, awaitCustomer: !internal && wait, internal }); setText(''); }, internal ? 'Internal note added' : 'Reply sent')}>
                {internal ? 'Add note' : 'Send reply'}
              </Button>
            </div>
          </div>
        )}
        {manage && (
          <div className="grid gap-3 border-t border-line pt-3 sm:grid-cols-3">
            <FormField label="Status">{(ids) => <Select id={ids.id} value={status} onChange={(e) => setStatus(e.target.value as TicketStatus)} options={Object.entries(TICKET_STATUS_LABEL).map(([value, label]) => ({ value, label }))} />}</FormField>
            <FormField label="Priority">{(ids) => <Select id={ids.id} value={priority} onChange={(e) => setPriority(e.target.value as TicketPriority)} options={Object.entries(TICKET_PRIORITY_LABEL).map(([value, label]) => ({ value, label }))} />}</FormField>
            <FormField label="Assigned to">
              {(ids) => <Select id={ids.id} value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)} options={[{ value: '', label: 'Unassigned' }, ...supportStaff.map((x) => ({ value: x.id, label: x.name }))]} />}
            </FormField>
            {status === 'resolved' && (
              <FormField label="Resolution (shown to the customer)" required className="sm:col-span-3">
                {(ids) => <Textarea id={ids.id} rows={2} value={resolution} onChange={(e) => setResolution(e.target.value)} />}
              </FormField>
            )}
            {status === 'escalated' && status !== t.status && (
              <FormField label="Why it is escalated (internal)" required className="sm:col-span-3">
                {(ids) => <Textarea id={ids.id} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />}
              </FormField>
            )}
            <div className="sm:col-span-3">
              <Button size="sm" variant="secondary" loading={update.isPending} onClick={() => void run(save, 'Ticket updated')}>
                Save changes
              </Button>
            </div>
          </div>
        )}
        <details className="border-t border-line pt-3">
          <summary className="cursor-pointer text-xs font-medium text-ink-secondary">History ({t.history.length})</summary>
          <ul className="mt-2 space-y-1 text-xs text-ink-secondary">
            {t.history.map((h) => (
              <li key={h.id}>
                {formatDateTime(h.at)} · {h.actor} · {h.summary}
              </li>
            ))}
          </ul>
        </details>
        {error && (
          <p role="alert" className="font-medium text-danger-text">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}

function SupportAccess() {
  const a = usePlatformAccess();
  if (!a.data) return <PageSkeleton />;
  const now = Date.now();
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card>
        <CardHeader title="Access requests" subtitle="Customers decide. Nothing is granted automatically." />
        <CardBody>
          {a.data.requests.length === 0 ? (
            <p className="text-sm text-ink-secondary">No requests.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {a.data.requests.map((r) => (
                <li key={r.id} className="rounded-md border border-line px-3 py-2">
                  <span className="font-medium text-ink">{r.organisationName}</span> <Badge tone={r.status === 'granted' ? 'success' : r.status === 'declined' ? 'neutral' : 'warning'}>{r.status}</Badge>
                  <p className="text-xs text-ink-secondary">{r.reason}</p>
                  <p className="text-xs text-ink-muted">
                    {r.requestedBy} · {formatDateTime(r.at)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Grants" subtitle="Time-limited, scoped, revocable by the customer at any time." />
        <CardBody>
          {a.data.grants.length === 0 ? (
            <p className="text-sm text-ink-secondary">No grants.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {a.data.grants.map((g) => {
                const active = !g.revokedAt && new Date(g.expiresAt).getTime() > now;
                return (
                  <li key={g.id} className="rounded-md border border-line px-3 py-2">
                    <span className="font-medium text-ink">{g.organisationName}</span> <Badge tone={active ? 'success' : 'neutral'}>{active ? 'Active' : g.revokedAt ? 'Revoked' : 'Expired'}</Badge>
                    <p className="text-xs text-ink-secondary">
                      {g.platformUser} · {g.scope === 'metadata_and_documents' ? 'Records and documents' : 'Records only'} · until {formatDateTime(g.expiresAt)}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </CardBody>
      </Card>
    </div>
  );
}

function Health() {
  const o = usePlatformOverview();
  if (!o.data) return <PageSkeleton />;
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card>
        <CardHeader title="System health" subtitle="Demonstration mode reports configuration, not live monitoring." />
        <CardBody>
          <ul className="space-y-2 text-sm">
            {o.data.health.map((h) => (
              <li key={h.id} className="flex flex-wrap items-start justify-between gap-2">
                <span>
                  <span className="font-medium text-ink">{h.name}</span>
                  <span className="block text-xs text-ink-secondary">{h.detail}</span>
                </span>
                <Badge tone={HEALTH_TONE[h.status]}>{h.status.replace('_', ' ')}</Badge>
              </li>
            ))}
          </ul>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Integration status across customers" />
        <CardBody>
          <ul className="space-y-2 text-sm">
            {o.data.integrationStatus.map((i) => (
              <li key={i.key} className="flex flex-wrap justify-between gap-2">
                <span className="text-ink">{i.name}</span>
                <span className="text-xs text-ink-secondary">
                  {Object.entries(i.counts)
                    .map(([k, n]) => `${k.replace(/_/g, ' ')}: ${n}`)
                    .join(' · ')}
                </span>
              </li>
            ))}
          </ul>
        </CardBody>
      </Card>
    </div>
  );
}

function Audit() {
  const a = usePlatformAudit();
  if (!a.data) return <PageSkeleton />;
  return (
    <Card>
      <CardHeader title="Platform audit log" subtitle="Actions by CHENGETA staff. Read-only; entries cannot be edited or deleted." />
      <CardBody className="p-0">
        <SimpleTable caption="Platform audit log" headers={['When', 'Who', 'Action', 'Summary']} empty={a.data.length === 0 && <p className="px-5 py-6 text-sm text-ink-secondary">No entries.</p>}>
          {a.data.slice(0, 300).map((e) => (
            <tr key={e.id}>
              <td className="px-3 py-2 text-xs text-ink-secondary">{formatDateTime(e.at)}</td>
              <td className="px-3 py-2 text-xs text-ink">{e.actor}</td>
              <td className="px-3 py-2 text-xs text-ink-secondary">{e.action.replace(/_/g, ' ')}</td>
              <td className="px-3 py-2 text-xs text-ink-secondary">{e.summary}</td>
            </tr>
          ))}
        </SimpleTable>
      </CardBody>
    </Card>
  );
}

function StaffAccounts() {
  const users = usePlatformUsers();
  const [editing, setEditing] = useState<StaffAccount | 'new' | null>(null);
  if (users.isError) return <ErrorState message={errorMessage(users.error)} onRetry={() => void users.refetch()} />;
  if (!users.data) return <PageSkeleton />;
  return (
    <Card>
      <CardHeader
        title="CHENGETA staff accounts"
        subtitle="Platform roles never open a customer workspace. Customer records need a customer-approved, time-limited support grant."
        actions={
          <Button size="sm" onClick={() => setEditing('new')}>
            Add staff member
          </Button>
        }
      />
      <CardBody className="p-0">
        <SimpleTable caption="Staff accounts" headers={['Name', 'Email', 'Role', 'Status', { label: 'Actions', srOnly: true }]}>
          {users.data.map((u) => (
            <tr key={u.id}>
              <td className="px-3 py-2.5 font-medium text-ink">{u.name}</td>
              <td className="px-3 py-2.5 text-ink-secondary">{u.email}</td>
              <td className="px-3 py-2.5 text-ink-secondary">{u.roleLabel}</td>
              <td className="px-3 py-2.5">
                <Badge tone={u.status === 'active' ? 'success' : u.status === 'invited' ? 'warning' : 'neutral'}>{u.status === 'invited' ? 'Password not set' : u.status === 'active' ? 'Active' : 'Deactivated'}</Badge>
              </td>
              <td className="px-3 py-2.5 text-right">
                <Button size="sm" variant="ghost" onClick={() => setEditing(u)}>
                  Change
                </Button>
              </td>
            </tr>
          ))}
        </SimpleTable>
      </CardBody>
      {editing && <StaffModal user={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </Card>
  );
}

function StaffModal({ user, onClose }: { user: StaffAccount | null; onClose: () => void }) {
  const create = useCreateStaff();
  const update = useUpdateStaff();
  const { notify } = useToast();
  const [f, setF] = useState({ email: '', firstName: '', lastName: '' });
  const [role, setRole] = useState<PlatformStaffRole>(user?.role ?? 'support_officer');
  const [status, setStatus] = useState<'active' | 'deactivated'>(user?.status === 'deactivated' ? 'deactivated' : 'active');
  const [reason, setReason] = useState('');
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setError(null);
    try {
      if (!user) {
        const out = await create.mutateAsync({ ...f, role, reason });
        notify({ tone: 'success', title: 'Staff account created', description: 'No email was sent. Give the person the one-time link to set their password.' });
        if (out.setPasswordUrl) return setLink(out.setPasswordUrl);
      } else {
        const patch: { role?: PlatformStaffRole; status?: 'active' | 'deactivated' } = {};
        if (role !== user.role) patch.role = role;
        if (user.status !== 'invited' && status !== user.status) patch.status = status;
        await update.mutateAsync({ id: user.id, patch, reason });
        notify({ tone: 'success', title: 'Staff account updated' });
      }
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      size="md"
      title={user ? `Change ${user.name}` : 'Add a CHENGETA staff member'}
      footer={
        link ? (
          <Button onClick={onClose}>Done</Button>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button loading={create.isPending || update.isPending} onClick={() => void save()}>
              {user ? 'Save' : 'Create account'}
            </Button>
          </>
        )
      }
    >
      {link ? (
        <div className="space-y-2 text-sm">
          <p>Send this one-time link to the person over a trusted channel. It expires in 3 days.</p>
          <code className="block break-all rounded-md border border-line bg-brand-light p-2 text-xs">{link}</code>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {!user && (
            <>
              <FormField label="First name" required>{(ids) => <Input id={ids.id} value={f.firstName} onChange={(e) => setF({ ...f, firstName: e.target.value })} />}</FormField>
              <FormField label="Last name" required>{(ids) => <Input id={ids.id} value={f.lastName} onChange={(e) => setF({ ...f, lastName: e.target.value })} />}</FormField>
              <FormField label="Work email" required className="sm:col-span-2">{(ids) => <Input id={ids.id} type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />}</FormField>
            </>
          )}
          <FormField label="Platform role" required>
            {(ids) => <Select id={ids.id} value={role} onChange={(e) => setRole(e.target.value as PlatformStaffRole)} options={PLATFORM_ROLES.map((r) => ({ value: r, label: PLATFORM_ROLE_LABEL[r] }))} />}
          </FormField>
          {user && user.status !== 'invited' && (
            <FormField label="Status">
              {(ids) => <Select id={ids.id} value={status} onChange={(e) => setStatus(e.target.value as 'active' | 'deactivated')} options={[{ value: 'active', label: 'Active' }, { value: 'deactivated', label: 'Deactivated (signs out everywhere)' }]} />}
            </FormField>
          )}
          <FormField label="Reason" required hint="Kept in the platform audit log." className="sm:col-span-2" error={error ?? undefined}>
            {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} value={reason} onChange={(e) => setReason(e.target.value)} />}
          </FormField>
        </div>
      )}
    </Modal>
  );
}

export default function PlatformPage() {
  const me = usePlatformMe();
  const { user } = useAuth();
  const [tab, setTab] = useTabParam(TABS, 'organisations');
  const items = (
    [
      { value: 'organisations', label: 'Organisations' },
      { value: 'trials', label: 'Free trials' },
      { value: 'entitlements', label: 'Modules & access' },
      { value: 'pricing', label: 'Plans & pricing' },
      { value: 'invoices', label: 'Invoices' },
      { value: 'payments', label: 'Payments & settlements' },
      { value: 'support', label: 'Support queue' },
      { value: 'enquiries', label: 'Website enquiries' },
      { value: 'access', label: 'Support access' },
      { value: 'users', label: 'Staff' },
      { value: 'security', label: 'Security' },
      { value: 'health', label: 'Health' },
      { value: 'technical', label: 'Technical' },
      { value: 'audit', label: 'Audit' },
    ] as { value: Tab; label: string }[]
  ).filter((t) => [TAB_PERMISSION[t.value]].flat().some((p) => me.data?.permissions.includes(p)));
  const has = (p: PlatformPermission) => !!me.data?.permissions.includes(p);
  if (me.isError) return <ErrorState message={errorMessage(me.error)} onRetry={() => void me.refetch()} />;
  if (!me.data) return <PageSkeleton />;
  const current = items.some((i) => i.value === tab) ? tab : (items[0]?.value ?? 'organisations');
  return (
    <div className="space-y-6">
      <PageHeader title="Platform control centre" description={`CHENGETA staff only. Signed in as ${me.data.label}.${user?.elevatedPermissions?.length ? ' Elevated access is active and every request is recorded.' : ''}`} />
      <Tabs label="Platform sections" value={current} onChange={setTab} items={items} />
      <div id={`${current}-panel`} role="tabpanel">
        {current === 'organisations' && <Organisations />}
        {current === 'trials' && <PlatformTrials canManage={has('platform:subscriptions:manage')} canBill={has('platform:billing:manage')} />}
        {current === 'entitlements' && <PlatformEntitlements />}
        {current === 'pricing' && <PricingAdmin />}
        {current === 'invoices' && <PlatformInvoices />}
        {current === 'payments' && <PlatformPayments />}
        {current === 'support' && <SupportQueue />}
        {current === 'enquiries' && <PlatformEnquiries canManage={has('platform:support:manage')} />}
        {current === 'access' && <SupportAccess />}
        {current === 'users' && <StaffAccounts />}
        {current === 'security' && (
          <div className="space-y-5">
            {has('platform:security:read') && <SecurityEvents />}
            {has('platform:security:read') && <StaffSecurity canManage={has('platform:security:manage')} />}
            <Elevations canRequest={has('platform:elevation:request')} canDecide={has('platform:security:manage')} myId={user?.id} />
          </div>
        )}
        {current === 'health' && <Health />}
        {current === 'technical' && <TechnicalStatusPanel />}
        {current === 'audit' && <Audit />}
      </div>
    </div>
  );
}
