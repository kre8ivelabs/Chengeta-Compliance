import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Check, Copy, MailWarning, MoreHorizontal, Plus, ShieldCheck, Trash2, UserCog, UserMinus, UserPlus } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { Tabs } from '@/components/ui/Tabs';
import { DropdownMenu } from '@/components/ui/DropdownMenu';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { ErrorState } from '@/components/ui/ErrorState';
import { DataTable } from '@/components/tables/DataTable';
import { FormField } from '@/components/forms/FormField';
import { Input } from '@/components/forms/Input';
import { Select } from '@/components/forms/Select';
import { SearchInput } from '@/components/forms/SearchInput';
import { useToast } from '@/components/feedback/ToastProvider';
import { useAuth } from '@/app/contexts/AuthContext';
import { useMembers, useSettings } from '@/hooks/useOperationsQueries';
import { useBilling, useChangeRole, useInviteUsers, useRenewInvitation, useSetMemberStatus } from '@/hooks/useCommercialQueries';
import { usePermission } from '@/hooks/usePermission';
import { useTabParam } from '@/hooks/useTabParam';
import { ApiError, errorMessage } from '@/services/api/errors';
import { ROLE_LABEL } from '@/constants/labels';
import { ALL_PERMISSIONS, ROLE_PERMISSIONS, type Permission } from '@/constants/permissions';
import type { OrganisationRole } from '@/types/auth';
import type { OrganisationMember } from '@/types/users';
import type { Invitation } from '@/types/commercial';
import { formatDate, formatRelative } from '@/utils/format';
import { effectiveTerms } from '@/domain/entitlements';

const TABS = ['members', 'roles'] as const;
const ROLES = Object.keys(ROLE_LABEL) as OrganisationRole[];
const ROLE_OPTIONS = ROLES.map((r) => ({ value: r, label: ROLE_LABEL[r] }));
const STATUS: Record<OrganisationMember['status'], { label: string; tone: BadgeTone }> = {
  active: { label: 'Active', tone: 'success' },
  invited: { label: 'Invitation pending', tone: 'warning' },
  deactivated: { label: 'Deactivated', tone: 'neutral' },
};

export const PERMISSION_LABEL: Record<Permission, string> = {
  'vehicles:write': 'Add and edit vehicles',
  'drivers:write': 'Add and edit drivers',
  'drivers:assign': 'Assign drivers to vehicles',
  'compliance:update': 'Capture and renew compliance records',
  'compliance:check': 'Run the fleet compliance check',
  'fines:write': 'Record traffic notices and disputes',
  'fines:verify': 'Verify traffic notices and official receipts',
  'fines:pay': 'Start official-portal payment of traffic notices',
  'compliance:verify': 'Verify or reject records and documents',
  'documents:upload': 'Upload documents',
  'documents:delete': 'Delete documents',
  'alerts:manage': 'Manage alerts and reminders',
  'insurance:write': 'Manage insurance and claims',
  'inspections:write': 'Schedule and record inspections',
  'tolls:write': 'Manage toll accounts and transactions',
  'finance:write': 'Record budgets, costs and exchange rates',
  'reports:export': 'Run and export reports',
  'audit:read': 'View the audit log',
  'settings:manage': 'Change organisation settings',
  'users:manage': 'Invite users and change roles',
  'integrations:manage': 'Configure integrations',
  'billing:manage': 'Manage subscription and billing',
  'support:write': 'Raise support tickets',
  'payments:manage': 'Record obligations, quotations and payment requests',
  'payments:approve': 'Approve payments and refunds',
};

type Row = Invitation & { key: number };

export function InviteModal({ open, onClose, onInvited }: { open: boolean; onClose: () => void; onInvited: (links: { email: string; url: string }[]) => void }) {
  const invite = useInviteUsers();
  const settings = useSettings();
  const departments = settings.data?.departments ?? [];
  const [rows, setRows] = useState<Row[]>([{ key: 0, name: '', email: '', role: 'fleet_manager', department: '' }]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const update = (key: number, patch: Partial<Invitation>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const close = () => {
    setRows([{ key: 0, name: '', email: '', role: 'fleet_manager', department: '' }]);
    setErrors({});
    setFormError(null);
    onClose();
  };
  const submit = async () => {
    setErrors({});
    setFormError(null);
    try {
      const res = await invite.mutateAsync(rows.map(({ key: _k, ...inv }) => inv));
      close();
      onInvited(res.links);
    } catch (e) {
      if (e instanceof ApiError && e.details) {
        setErrors(Object.fromEntries(Object.entries(e.details).map(([k, v]) => [k, v[0] ?? 'Invalid'])));
      }
      setFormError(errorMessage(e));
    }
  };

  return (
    <Modal
      open={open}
      onClose={close}
      size="lg"
      title="Invite users"
      description="Each person receives the role you choose. They set their own password when they accept."
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button loading={invite.isPending} onClick={() => void submit()}>
            Create {rows.length === 1 ? 'invitation' : `${rows.length} invitations`}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {rows.map((r, i) => (
          <div key={r.key} className="grid items-start gap-2 rounded-md border border-line p-3 sm:grid-cols-[1fr_1.2fr_1fr_1fr_auto]">
            <FormField label="Full name" error={errors[`${i}.name`]}>
              {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} value={r.name} maxLength={120} onChange={(e) => update(r.key, { name: e.target.value })} />}
            </FormField>
            <FormField label="Email" error={errors[`${i}.email`]}>
              {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} type="email" value={r.email} maxLength={160} onChange={(e) => update(r.key, { email: e.target.value })} />}
            </FormField>
            <FormField label="Role" error={errors[`${i}.role`]}>
              {(ids) => <Select id={ids.id} value={r.role} onChange={(e) => update(r.key, { role: e.target.value as OrganisationRole })} options={ROLE_OPTIONS} />}
            </FormField>
            <FormField label="Department">
              {(ids) => <Select id={ids.id} value={r.department ?? ''} onChange={(e) => update(r.key, { department: e.target.value })} placeholder="None" options={departments.map((d) => ({ value: d, label: d }))} />}
            </FormField>
            <Button className="mt-6" variant="ghost" size="icon-sm" aria-label={`Remove row ${i + 1}`} disabled={rows.length === 1} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}>
              <Trash2 className="h-4 w-4" aria-hidden />
            </Button>
          </div>
        ))}
        <Button variant="secondary" size="sm" disabled={rows.length >= 20} onClick={() => setRows((rs) => [...rs, { key: Math.max(...rs.map((x) => x.key)) + 1, name: '', email: '', role: 'fleet_manager', department: '' }])}>
          <Plus className="h-4 w-4" aria-hidden /> Add another person
        </Button>
        {formError && (
          <p role="alert" className="text-sm font-medium text-danger-text">
            {formError}
          </p>
        )}
      </div>
    </Modal>
  );
}

export function InvitationLinks({ links, onClose }: { links: { email: string; url: string }[] | null; onClose: () => void }) {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = async (url: string) => {
    await navigator.clipboard.writeText(url);
    setCopied(url);
  };
  return (
    <Modal open={!!links} onClose={onClose} title="Invitations created" size="md" footer={<Button onClick={onClose}>Done</Button>}>
      <div className="space-y-4">
        <div className="flex gap-3 rounded-md border border-warning/40 bg-warning-soft/60 p-3 text-sm text-warning-text">
          <MailWarning className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <p>No email was sent: no email provider is connected. Share each invitation link with the person directly. Links expire after 7 days.</p>
        </div>
        <ul className="space-y-2">
          {(links ?? []).map((l) => (
            <li key={l.email} className="rounded-md border border-line p-3">
              <p className="text-sm font-medium text-ink">{l.email}</p>
              <div className="mt-1.5 flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded bg-workspace px-2 py-1 text-xs text-ink-secondary">{l.url}</code>
                <Button size="sm" variant="secondary" onClick={() => void copy(l.url)}>
                  {copied === l.url ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
                  {copied === l.url ? 'Copied' : 'Copy link'}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}

function RoleModal({ member, onClose }: { member: OrganisationMember | null; onClose: () => void }) {
  const change = useChangeRole();
  const { notify } = useToast();
  const [role, setRole] = useState<OrganisationRole>(member?.role ?? 'fleet_manager');
  const [error, setError] = useState<string | null>(null);
  if (!member) return null;
  const submit = async () => {
    try {
      await change.mutateAsync({ memberId: member.id, role });
      notify({ tone: 'success', title: 'Role changed', description: `${member.name} is now ${ROLE_LABEL[role]}.` });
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
      title={`Change role for ${member.name}`}
      description="The new permissions apply from their next action."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={change.isPending} disabled={role === member.role} onClick={() => void submit()}>
            Change role
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <FormField label="Role" error={error ?? undefined}>
          {(ids) => <Select id={ids.id} aria-describedby={ids.describedBy} value={role} onChange={(e) => setRole(e.target.value as OrganisationRole)} options={ROLE_OPTIONS} />}
        </FormField>
        <ul className="space-y-1 text-xs text-ink-secondary">
          {ROLE_PERMISSIONS[role].map((p) => (
            <li key={p} className="flex items-center gap-1.5">
              <Check className="h-3.5 w-3.5 text-success" aria-hidden /> {PERMISSION_LABEL[p]}
            </li>
          ))}
          {ROLE_PERMISSIONS[role].length === 0 && <li>Read-only access.</li>}
        </ul>
      </div>
    </Modal>
  );
}

function RoleMatrix() {
  return (
    <Card>
      <CardHeader title="Roles and permissions" subtitle="Every member can view their organisation’s records. These permissions govern changes and sensitive information. CHENGETA enforces them on the server for every request." />
      <CardBody className="overflow-x-auto p-0">
        <table className="w-full min-w-[860px] text-sm">
          <caption className="sr-only">Permissions by role</caption>
          <thead>
            <tr className="border-b border-line bg-workspace text-left text-xs text-ink-secondary">
              <th scope="col" className="px-4 py-2.5 font-medium">
                Permission
              </th>
              {ROLES.map((r) => (
                <th key={r} scope="col" className="px-2 py-2.5 text-center font-medium">
                  {ROLE_LABEL[r]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {ALL_PERMISSIONS.map((p) => (
              <tr key={p}>
                <th scope="row" className="px-4 py-2 text-left font-normal text-ink">
                  {PERMISSION_LABEL[p]}
                </th>
                {ROLES.map((r) => (
                  <td key={r} className="px-2 py-2 text-center">
                    {ROLE_PERMISSIONS[r].includes(p) ? <Check className="mx-auto h-4 w-4 text-success" aria-label="Allowed" /> : <span className="text-ink-muted" aria-label="Not allowed">—</span>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </CardBody>
    </Card>
  );
}

export default function UsersPage() {
  const members = useMembers();
  const billing = useBilling();
  const canManage = usePermission('users:manage');
  const { user } = useAuth();
  const { notify } = useToast();
  const setStatus = useSetMemberStatus();
  const [tab, setTab] = useTabParam(TABS, 'members');
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('');
  const [status, setStatusFilter] = useState('');
  const [inviting, setInviting] = useState(false);
  const [links, setLinks] = useState<{ email: string; url: string }[] | null>(null);
  const renew = useRenewInvitation();
  const [roleFor, setRoleFor] = useState<OrganisationMember | null>(null);
  const [confirm, setConfirm] = useState<{ member: OrganisationMember; to: 'active' | 'deactivated' } | null>(null);

  const rows = useMemo(() => (members.data ?? []).filter((m) => (!role || m.role === role) && (!status || m.status === status)), [members.data, role, status]);
  const seats = (members.data ?? []).filter((m) => m.status !== 'deactivated').length;
  const maxUsers = billing.data ? effectiveTerms(billing.data.plan, billing.data.subscription.customTerms).includedUsers : null;

  const columns = useMemo<ColumnDef<OrganisationMember>[]>(
    () => [
      {
        id: 'name',
        accessorFn: (m) => `${m.name} ${m.email}`,
        header: 'Name',
        cell: ({ row }) => (
          <div>
            <p className="font-medium text-ink">
              {row.original.name} {row.original.email === user?.email && <span className="text-xs font-normal text-ink-muted">(you)</span>}
            </p>
            <p className="text-xs text-ink-muted">{row.original.email}</p>
          </div>
        ),
      },
      { accessorKey: 'role', header: 'Role', cell: ({ row }) => ROLE_LABEL[row.original.role] },
      { accessorKey: 'department', header: 'Department', cell: ({ row }) => row.original.department ?? '—' },
      { accessorKey: 'status', header: 'Status', cell: ({ row }) => <Badge tone={STATUS[row.original.status].tone}>{STATUS[row.original.status].label}</Badge> },
      {
        accessorKey: 'lastActiveAt',
        header: 'Last active',
        cell: ({ row }) => (row.original.lastActiveAt ? formatRelative(row.original.lastActiveAt) : row.original.status === 'invited' ? `Invited ${formatDate(row.original.invitedAt)}` : 'Never'),
      },
      {
        id: 'actions',
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => {
          const m = row.original;
          if (!canManage || m.email === user?.email) return null;
          return (
            <DropdownMenu
              label={`Actions for ${m.name}`}
              items={[
                ...(m.status !== 'deactivated' ? [{ id: 'role', label: 'Change role', icon: <UserCog className="h-4 w-4" />, onSelect: () => setRoleFor(m) }] : []),
                ...(m.status === 'invited'
                  ? [
                      {
                        id: 'renew',
                        label: 'New invitation link',
                        icon: <UserPlus className="h-4 w-4" />,
                        onSelect: () =>
                          void renew
                            .mutateAsync(m.id)
                            .then((l) => setLinks([l]))
                            .catch((e: unknown) => notify({ tone: 'error', title: 'No new link', description: errorMessage(e) })),
                      },
                    ]
                  : []),
                m.status === 'deactivated'
                  ? { id: 'reactivate', label: 'Reactivate', icon: <UserPlus className="h-4 w-4" />, onSelect: () => setConfirm({ member: m, to: 'active' }) }
                  : { id: 'deactivate', label: m.status === 'invited' ? 'Withdraw invitation' : 'Deactivate', tone: 'danger' as const, icon: <UserMinus className="h-4 w-4" />, onSelect: () => setConfirm({ member: m, to: 'deactivated' }) },
              ]}
              trigger={({ toggle, ariaProps }) => (
                <Button size="icon-sm" variant="ghost" onClick={toggle} {...ariaProps} aria-label={`Actions for ${m.name}`}>
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              )}
            />
          );
        },
      },
    ],
    [canManage, user?.email, renew, notify],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Users & Roles"
        description={maxUsers === null ? `${seats} active or invited users.` : `${seats} of ${maxUsers} users on your ${billing.data?.plan.name ?? ''} plan.`}
        actions={
          canManage && (
            <Button onClick={() => setInviting(true)}>
              <UserPlus className="h-4 w-4" aria-hidden /> Invite users
            </Button>
          )
        }
      />
      <Tabs label="Users sections" value={tab} onChange={setTab} items={[{ value: 'members', label: 'Members', count: members.data?.length }, { value: 'roles', label: 'Roles & permissions' }]} />
      {tab === 'members' && (
        <div id="members-panel" role="tabpanel">
          {members.isError ? (
            <ErrorState message={errorMessage(members.error)} onRetry={() => void members.refetch()} />
          ) : (
            <Card>
              <CardBody className="flex flex-wrap items-center gap-2 border-b border-line">
                <SearchInput value={search} onChange={setSearch} label="Search users" placeholder="Search name or email" className="w-full sm:w-64" />
                <Select size="sm" aria-label="Filter by role" value={role} onChange={(e) => setRole(e.target.value)} placeholder="All roles" options={ROLE_OPTIONS} className="w-48" />
                <Select size="sm" aria-label="Filter by status" value={status} onChange={(e) => setStatusFilter(e.target.value)} placeholder="All statuses" options={Object.entries(STATUS).map(([v, s]) => ({ value: v, label: s.label }))} className="w-44" />
              </CardBody>
              <DataTable data={rows} columns={columns} globalFilter={search} loading={members.isLoading} caption="Organisation users" getRowId={(m) => m.id} pageSize={12} emptyTitle="No users match these filters" />
            </Card>
          )}
          {!canManage && (
            <p className="mt-3 flex items-center gap-1.5 text-xs text-ink-muted">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden /> Only an organisation administrator can invite users or change roles.
            </p>
          )}
        </div>
      )}
      {tab === 'roles' && (
        <div id="roles-panel" role="tabpanel">
          <RoleMatrix />
        </div>
      )}

      <InviteModal open={inviting} onClose={() => setInviting(false)} onInvited={setLinks} />
      <InvitationLinks links={links} onClose={() => setLinks(null)} />
      <RoleModal key={roleFor?.id ?? 'none'} member={roleFor} onClose={() => setRoleFor(null)} />
      <ConfirmDialog
        open={!!confirm}
        title={confirm?.to === 'active' ? `Reactivate ${confirm.member.name}?` : confirm?.member.status === 'invited' ? 'Withdraw invitation?' : `Deactivate ${confirm?.member.name ?? ''}?`}
        message={
          confirm?.to === 'active'
            ? 'They regain access with their previous role. This uses one user place on your plan.'
            : 'They lose access immediately. Their past actions stay in the audit log. You can reactivate them later.'
        }
        confirmLabel={confirm?.to === 'active' ? 'Reactivate' : confirm?.member.status === 'invited' ? 'Withdraw' : 'Deactivate'}
        tone={confirm?.to === 'active' ? 'primary' : 'danger'}
        loading={setStatus.isPending}
        onCancel={() => setConfirm(null)}
        onConfirm={async () => {
          if (!confirm) return;
          try {
            await setStatus.mutateAsync({ memberId: confirm.member.id, status: confirm.to });
            notify({ tone: 'success', title: confirm.to === 'active' ? 'User reactivated' : 'Access removed', description: confirm.member.name });
          } catch (e) {
            notify({ tone: 'error', title: 'Could not update the user', description: errorMessage(e) });
          }
          setConfirm(null);
        }}
      />
    </div>
  );
}
