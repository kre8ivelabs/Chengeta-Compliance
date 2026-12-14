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
import { usePlatformAccess, usePlatformAudit, usePlatformOverview, usePlatformTickets, useReplyTicket, useRequestAccess, useSetAccountStatus, useUpdateTicket } from '@/hooks/useCommercialQueries';
import { useTabParam } from '@/hooks/useTabParam';
import { errorMessage } from '@/services/api/errors';
import { ACCOUNT_STATUS_LABEL, SUBSCRIPTION_STATUS_LABEL, SUBSCRIPTION_STATUS_TONE, TICKET_CATEGORY_LABEL, TICKET_PRIORITY_LABEL, TICKET_PRIORITY_TONE, TICKET_STATUS_LABEL } from '@/constants/commercialLabels';
import { MODULE_LABEL } from '@/domain/entitlements';
import type { PlatformOrganisationRow, SupportTicket, TicketStatus } from '@/types/commercial';
import { formatDate, formatDateTime } from '@/utils/format';
import { SimpleTable } from '@/features/payments/parts';
import { PricingAdmin } from './PricingAdmin';
import { PlatformInvoices, PlatformPayments } from './PlatformBilling';

const TABS = ['organisations', 'pricing', 'invoices', 'payments', 'support', 'access', 'health', 'audit'] as const;
const HEALTH_TONE = { ok: 'success', degraded: 'warning', not_configured: 'neutral', demonstration: 'warning' } as const;

function Organisations() {
  const o = usePlatformOverview();
  const [acting, setActing] = useState<{ org: PlatformOrganisationRow; kind: 'status' | 'access' } | null>(null);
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
  const { notify } = useToast();
  const [text, setText] = useState('');
  const [wait, setWait] = useState(true);
  const [status, setStatus] = useState<TicketStatus>(t.status);
  const [resolution, setResolution] = useState(t.resolution ?? '');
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
  return (
    <Modal open onClose={onClose} size="lg" title={`${t.number} — ${t.subject}`} description={`${t.organisationName} · ${TICKET_CATEGORY_LABEL[t.category]} · raised by ${t.createdBy} on ${formatDateTime(t.createdAt)}`}>
      <div className="space-y-4 text-sm">
        <ol className="max-h-64 space-y-2 overflow-y-auto">
          {t.comments.map((c) => (
            <li key={c.id} className={`rounded-md border px-3 py-2 ${c.side === 'support' ? 'border-brand-200 bg-brand-light' : 'border-line'}`}>
              <p className="text-xs text-ink-muted">
                {c.author} · {formatDateTime(c.at)}
              </p>
              <p className="whitespace-pre-line text-ink">{c.text}</p>
              {c.attachments.length > 0 && <p className="mt-1 text-xs text-ink-secondary">{c.attachments.length} attachment(s): {c.attachments.map((a) => a.name).join(', ')}</p>}
            </li>
          ))}
        </ol>
        {t.status !== 'closed' && (
          <div className="space-y-2">
            <FormField label="Reply to the customer">{(ids) => <Textarea id={ids.id} rows={3} value={text} onChange={(e) => setText(e.target.value)} />}</FormField>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Checkbox label="Wait for the customer’s reply" checked={wait} onChange={(e) => setWait(e.target.checked)} />
              <Button size="sm" loading={reply.isPending} onClick={() => void run(async () => { await reply.mutateAsync({ ticketId: t.id, text, awaitCustomer: wait }); setText(''); }, 'Reply sent')}>
                Send reply
              </Button>
            </div>
          </div>
        )}
        <div className="grid gap-3 border-t border-line pt-3 sm:grid-cols-3">
          <FormField label="Status">{(ids) => <Select id={ids.id} value={status} onChange={(e) => setStatus(e.target.value as TicketStatus)} options={Object.entries(TICKET_STATUS_LABEL).map(([value, label]) => ({ value, label }))} />}</FormField>
          <FormField label="Resolution" className="sm:col-span-2">{(ids) => <Textarea id={ids.id} rows={2} value={resolution} onChange={(e) => setResolution(e.target.value)} />}</FormField>
          <div className="flex gap-2 sm:col-span-3">
            <Button size="sm" variant="secondary" loading={update.isPending} onClick={() => void run(() => update.mutateAsync({ ticketId: t.id, patch: { status, resolution } }), 'Ticket updated')}>
              Update status
            </Button>
            <Button size="sm" variant="ghost" onClick={() => void run(() => update.mutateAsync({ ticketId: t.id, patch: { assignee: 'Me' } }), 'Assigned')}>
              Assign to me
            </Button>
          </div>
        </div>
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

export default function PlatformPage() {
  const [tab, setTab] = useTabParam(TABS, 'organisations');
  return (
    <div className="space-y-6">
      <PageHeader title="Platform administration" description="CHENGETA staff only: customers, pricing, CHENGETA billing, payment providers, support and platform audit." />
      <Tabs
        label="Platform sections"
        value={tab}
        onChange={setTab}
        items={[
          { value: 'organisations', label: 'Organisations' },
          { value: 'pricing', label: 'Plans & pricing' },
          { value: 'invoices', label: 'Invoices' },
          { value: 'payments', label: 'Payments & settlements' },
          { value: 'support', label: 'Support queue' },
          { value: 'access', label: 'Support access' },
          { value: 'health', label: 'Health' },
          { value: 'audit', label: 'Audit' },
        ]}
      />
      <div id={`${tab}-panel`} role="tabpanel">
        {tab === 'organisations' && <Organisations />}
        {tab === 'pricing' && <PricingAdmin />}
        {tab === 'invoices' && <PlatformInvoices />}
        {tab === 'payments' && <PlatformPayments />}
        {tab === 'support' && <SupportQueue />}
        {tab === 'access' && <SupportAccess />}
        {tab === 'health' && <Health />}
        {tab === 'audit' && <Audit />}
      </div>
    </div>
  );
}
