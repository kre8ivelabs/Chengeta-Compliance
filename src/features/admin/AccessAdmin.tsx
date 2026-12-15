import { useMemo, useState } from 'react';
import { Check, Lock, Pencil, Plus, ShieldCheck, ShieldOff, X } from 'lucide-react';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { ErrorState } from '@/components/ui/ErrorState';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { FormField } from '@/components/forms/FormField';
import { Input } from '@/components/forms/Input';
import { Textarea } from '@/components/forms/Textarea';
import { Select } from '@/components/forms/Select';
import { Checkbox } from '@/components/forms/Checkbox';
import { useToast } from '@/components/feedback/ToastProvider';
import { useAccessAudit, useAssignRole, useCreateRole, useMemberAccess, usePermissionCatalogue, usePermissions, useRoles, useUpdateRole } from '@/hooks/useAccess';
import { ApiError, errorMessage } from '@/services/api/errors';
import { MODULES, MODULE_CATEGORY_LABEL, type ModuleId } from '@/domain/modules';
import { PERMISSIONS, type Permission } from '@/domain/permissions';
import type { ModuleState } from '@/domain/access';
import type { AccessAuditEntry, PermissionCatalogueEntry, RoleView } from '@/types/access';
import type { OrganisationRole } from '@/types/auth';
import type { OrganisationMember } from '@/types/users';
import { formatDateTime } from '@/utils/format';

const KIND_LABEL = { read: 'View', write: 'Change', sensitive: 'Sensitive' } as const;

/** Groups the permission catalogue by module, in catalogue order. */
function groupByModule(catalogue: readonly PermissionCatalogueEntry[]) {
  const groups = new Map<ModuleId, PermissionCatalogueEntry[]>();
  for (const p of catalogue) groups.set(p.module, [...(groups.get(p.module) ?? []), p]);
  return [...groups.entries()];
}

// ---------------------------------------------------------------- roles

function RoleEditor({ role, onClose }: { role: RoleView | 'new' | null; onClose: () => void }) {
  const catalogue = usePermissionCatalogue();
  const held = usePermissions();
  const create = useCreateRole();
  const update = useUpdateRole();
  const { notify } = useToast();
  const existing = role && role !== 'new' ? role : null;
  const [name, setName] = useState(existing?.name ?? '');
  const [description, setDescription] = useState(existing?.description ?? '');
  const [selected, setSelected] = useState<Set<Permission>>(new Set(existing?.permissions ?? []));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const groups = useMemo(() => groupByModule(catalogue.data ?? []), [catalogue.data]);
  if (!role) return null;

  const toggle = (p: Permission, on: boolean) =>
    setSelected((s) => {
      const next = new Set(s);
      if (on) next.add(p);
      else next.delete(p);
      return next;
    });
  const submit = async () => {
    setErrors({});
    setFormError(null);
    const input = { name: name.trim(), description: description.trim(), permissions: [...selected] };
    try {
      if (existing) await update.mutateAsync({ id: existing.id, input: { ...input, version: existing.version ?? 1 } });
      else await create.mutateAsync(input);
      notify({ tone: 'success', title: existing ? 'Role updated' : 'Role created', description: existing ? 'Members with this role have the new permissions from their next action.' : input.name });
      onClose();
    } catch (e) {
      if (e instanceof ApiError && e.details) setErrors(Object.fromEntries(Object.entries(e.details).map(([k, v]) => [k, v[0] ?? 'Invalid'])));
      setFormError(errorMessage(e));
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={existing ? `Edit ${existing.name}` : 'Create a custom role'}
      description="Choose exactly what members with this role can do. You can only give permissions you hold yourself. Platform permissions are never available to organisation roles."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={create.isPending || update.isPending} disabled={!name.trim() || selected.size === 0} onClick={() => void submit()}>
            {existing ? 'Save role' : 'Create role'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="Role name" error={errors.name}>
            {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="For example, Regional fleet supervisor" />}
          </FormField>
          <FormField label="Description" error={errors.description}>
            {(ids) => <Textarea id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} rows={1} value={description} maxLength={300} onChange={(e) => setDescription(e.target.value)} placeholder="What this role is for" />}
          </FormField>
        </div>
        <p className="text-xs text-ink-secondary">
          {selected.size} permission{selected.size === 1 ? '' : 's'} selected. Members still only reach modules included in your plan.
        </p>
        {catalogue.isLoading ? (
          <Skeleton className="h-48" />
        ) : (
          <div className="max-h-[46vh] space-y-3 overflow-y-auto pr-1">
            {groups.map(([module, perms]) => (
              <fieldset key={module} className="rounded-md border border-line px-3 py-2.5">
                <legend className="px-1 text-xs font-medium text-ink">
                  {MODULES[module].label} <span className="font-normal text-ink-muted">· {MODULE_CATEGORY_LABEL[MODULES[module].category]}</span>
                </legend>
                <div className="grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
                  {perms.map((p) => {
                    const canGive = held.includes(p.id);
                    return (
                      <Checkbox
                        key={p.id}
                        checked={selected.has(p.id)}
                        disabled={!canGive && !selected.has(p.id)}
                        onChange={(e) => toggle(p.id, e.target.checked)}
                        label={
                          <span className={canGive ? undefined : 'text-ink-muted'}>
                            {p.label}
                            {p.kind !== 'read' && <span className="ml-1 text-ink-muted">({KIND_LABEL[p.kind]})</span>}
                            {!canGive && <span className="ml-1 text-ink-muted">· you do not hold this</span>}
                          </span>
                        }
                      />
                    );
                  })}
                </div>
              </fieldset>
            ))}
          </div>
        )}
        {(formError || errors.permissions) && (
          <p role="alert" className="text-sm font-medium text-danger-text">
            {errors.permissions ?? formError}
          </p>
        )}
      </div>
    </Modal>
  );
}

/** Default and custom roles, with create, edit and retire for administrators. */
export function RolesSection() {
  const roles = useRoles();
  const held = usePermissions();
  const update = useUpdateRole();
  const { notify } = useToast();
  const [editing, setEditing] = useState<RoleView | 'new' | null>(null);
  const [retiring, setRetiring] = useState<RoleView | null>(null);
  const [viewing, setViewing] = useState<RoleView | null>(null);
  const canCreate = held.includes('roles.create');
  const canEdit = held.includes('roles.update');
  const canRetire = held.includes('roles.delete');

  if (roles.isError) return <ErrorState message={errorMessage(roles.error)} onRetry={() => void roles.refetch()} />;
  const list = roles.data ?? [];
  const system = list.filter((r) => r.kind === 'system');
  const custom = list.filter((r) => r.kind === 'custom');

  const row = (r: RoleView) => (
    <li key={r.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-ink">
          {r.name}
          {r.kind === 'system' ? <Badge tone="outline">Default</Badge> : r.status === 'retired' ? <Badge tone="neutral">Retired</Badge> : <Badge tone="brand">Custom</Badge>}
        </p>
        <p className="mt-0.5 text-xs text-ink-secondary">{r.description || 'No description.'}</p>
        <p className="mt-1 text-xs text-ink-muted">
          {r.permissions.length} permissions · {r.members} member{r.members === 1 ? '' : 's'}
          {r.kind === 'custom' && r.updatedAt && ` · Updated ${formatDateTime(r.updatedAt)}${r.updatedBy ? ` by ${r.updatedBy}` : ''}`}
        </p>
      </div>
      <div className="flex shrink-0 gap-1.5">
        <Button size="sm" variant="ghost" onClick={() => setViewing(r)}>
          View permissions
        </Button>
        {r.kind === 'custom' && r.status === 'active' && canEdit && (
          <Button size="sm" variant="secondary" onClick={() => setEditing(r)}>
            <Pencil className="h-3.5 w-3.5" aria-hidden /> Edit
          </Button>
        )}
        {r.kind === 'custom' && r.status === 'active' && canRetire && (
          <Button size="sm" variant="ghost" onClick={() => setRetiring(r)}>
            Retire
          </Button>
        )}
        {r.kind === 'custom' && r.status === 'retired' && canEdit && (
          <Button
            size="sm"
            variant="ghost"
            loading={update.isPending}
            onClick={() =>
              void update
                .mutateAsync({ id: r.id, input: { status: 'active', version: r.version ?? 1 } })
                .then(() => notify({ tone: 'success', title: 'Role restored', description: r.name }))
                .catch((e: unknown) => notify({ tone: 'error', title: 'Could not restore the role', description: errorMessage(e) }))
            }
          >
            Restore
          </Button>
        )}
      </div>
    </li>
  );

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title="Custom roles"
          subtitle="Roles you define for your organisation. A member with a custom role gets exactly its permissions."
          actions={
            canCreate && (
              <Button size="sm" onClick={() => setEditing('new')}>
                <Plus className="h-4 w-4" aria-hidden /> Create role
              </Button>
            )
          }
        />
        {roles.isLoading ? (
          <CardBody>
            <Skeleton className="h-20" />
          </CardBody>
        ) : custom.length === 0 ? (
          <CardBody>
            <EmptyState title="No custom roles yet" description={canCreate ? 'Create one when a default role gives too much or too little.' : 'Your administrator has not created any custom roles.'} />
          </CardBody>
        ) : (
          <ul className="divide-y divide-line">{custom.map(row)}</ul>
        )}
      </Card>
      <Card>
        <CardHeader title="Default roles" subtitle="Provided by CHENGETA. They cannot be edited; create a custom role instead." />
        {roles.isLoading ? (
          <CardBody>
            <Skeleton className="h-32" />
          </CardBody>
        ) : (
          <ul className="divide-y divide-line">{system.map(row)}</ul>
        )}
      </Card>

      <RoleEditor key={editing === 'new' ? 'new' : (editing?.id ?? 'none')} role={editing} onClose={() => setEditing(null)} />
      <Modal open={!!viewing} onClose={() => setViewing(null)} size="md" title={viewing?.name ?? ''} description={viewing?.description} footer={<Button onClick={() => setViewing(null)}>Close</Button>}>
        {viewing && <PermissionList granted={viewing.permissions} />}
      </Modal>
      <ConfirmDialog
        open={!!retiring}
        title={`Retire ${retiring?.name ?? ''}?`}
        message={retiring && retiring.members > 0 ? `${retiring.members} member${retiring.members === 1 ? ' holds' : 's hold'} this role. Move them to another role first.` : 'It can no longer be assigned. You can restore it later. The audit history is kept.'}
        confirmLabel="Retire role"
        tone="danger"
        loading={update.isPending}
        onCancel={() => setRetiring(null)}
        onConfirm={async () => {
          if (!retiring) return;
          try {
            await update.mutateAsync({ id: retiring.id, input: { status: 'retired', version: retiring.version ?? 1 } });
            notify({ tone: 'success', title: 'Role retired', description: retiring.name });
          } catch (e) {
            notify({ tone: 'error', title: 'Could not retire the role', description: errorMessage(e) });
          }
          setRetiring(null);
        }}
      />
    </div>
  );
}

function PermissionList({ granted }: { granted: readonly Permission[] }) {
  const byModule = new Map<ModuleId, Permission[]>();
  for (const p of granted) byModule.set(PERMISSIONS[p].module, [...(byModule.get(PERMISSIONS[p].module) ?? []), p]);
  if (granted.length === 0) return <p className="text-sm text-ink-secondary">No permissions.</p>;
  return (
    <div className="max-h-[55vh] space-y-3 overflow-y-auto">
      {[...byModule.entries()].map(([m, perms]) => (
        <div key={m}>
          <p className="text-xs font-medium text-ink">{MODULES[m].label}</p>
          <ul className="mt-1 space-y-0.5 text-xs text-ink-secondary">
            {perms.map((p) => (
              <li key={p} className="flex items-center gap-1.5">
                <Check className="h-3.5 w-3.5 text-success" aria-hidden /> {PERMISSIONS[p].label}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- assignment

/** Changes a member's role to a default or an active custom role. */
export function AssignRoleModal({ member, onClose }: { member: OrganisationMember | null; onClose: () => void }) {
  const roles = useRoles();
  const held = usePermissions();
  const assign = useAssignRole();
  const { notify } = useToast();
  const current = member ? (member.customRole?.id ?? member.role) : '';
  const [choice, setChoice] = useState(current);
  const [error, setError] = useState<string | null>(null);
  if (!member) return null;
  const options = (roles.data ?? []).filter((r) => r.status === 'active');
  const chosen = options.find((r) => r.id === choice);
  const notHeld = chosen ? chosen.permissions.filter((p) => !held.includes(p)) : [];

  const submit = async () => {
    if (!chosen) return;
    setError(null);
    try {
      await assign.mutateAsync(chosen.kind === 'system' ? { memberId: member.id, role: chosen.id as OrganisationRole, customRoleId: null } : { memberId: member.id, customRoleId: chosen.id });
      notify({ tone: 'success', title: 'Role changed', description: `${member.name} is now ${chosen.name}.` });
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
      title={`Change role for ${member.name}`}
      description="The new permissions apply from their next action. The change is recorded in the access history."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={assign.isPending} disabled={!chosen || choice === current || notHeld.length > 0} onClick={() => void submit()}>
            Change role
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <FormField label="Role" error={error ?? undefined}>
          {(ids) => (
            <Select
              id={ids.id}
              aria-describedby={ids.describedBy}
              value={choice}
              onChange={(e) => setChoice(e.target.value)}
              options={[
                ...options.filter((r) => r.kind === 'system').map((r) => ({ value: r.id, label: r.name })),
                ...options.filter((r) => r.kind === 'custom').map((r) => ({ value: r.id, label: `${r.name} (custom)` })),
              ]}
            />
          )}
        </FormField>
        {notHeld.length > 0 && (
          <p className="rounded-md bg-warning-soft/60 px-3 py-2 text-xs text-warning-text">You cannot assign this role because it includes permissions you do not hold.</p>
        )}
        {chosen && <PermissionList granted={chosen.permissions} />}
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- effective access

const STATE: Record<ModuleState, { label: string; tone: BadgeTone }> = {
  available: { label: 'Available', tone: 'success' },
  read_only: { label: 'Read-only', tone: 'warning' },
  restricted: { label: 'Unavailable until restored', tone: 'danger' },
  not_entitled: { label: 'Not in plan', tone: 'neutral' },
};

/** What a member can reach: the organisation's modules and the member's permissions, as the server resolves them. */
export function MemberAccessModal({ memberId, onClose }: { memberId: string | null; onClose: () => void }) {
  const access = useMemberAccess(memberId);
  const [show, setShow] = useState<'granted' | 'denied'>('granted');
  const a = access.data;
  const modules = a ? (Object.entries(a.modules) as [ModuleId, ModuleState][]) : [];
  return (
    <Modal open={!!memberId} onClose={onClose} size="lg" title={a ? `Effective access: ${a.name}` : 'Effective access'} description={a ? `Role: ${a.roleLabel}. Access needs both a module in the plan and a permission from the role.` : undefined} footer={<Button onClick={onClose}>Close</Button>}>
      {access.isError ? (
        <ErrorState message={errorMessage(access.error)} onRetry={() => void access.refetch()} />
      ) : !a ? (
        <Skeleton className="h-64" />
      ) : (
        <div className="grid gap-5 md:grid-cols-2">
          <section aria-labelledby="ea-modules">
            <h3 id="ea-modules" className="text-xs font-medium uppercase tracking-wide text-ink-muted">
              Modules
            </h3>
            <ul className="mt-2 max-h-[50vh] space-y-1 overflow-y-auto pr-1">
              {modules.map(([m, s]) => (
                <li key={m} className="flex items-center justify-between gap-2 text-sm">
                  <span className={s === 'not_entitled' ? 'text-ink-muted' : 'text-ink'}>{MODULES[m].label}</span>
                  <Badge tone={STATE[s].tone}>{STATE[s].label}</Badge>
                </li>
              ))}
            </ul>
          </section>
          <section aria-labelledby="ea-perms">
            <div className="flex items-center justify-between">
              <h3 id="ea-perms" className="text-xs font-medium uppercase tracking-wide text-ink-muted">
                Permissions
              </h3>
              <div className="flex gap-1" role="group" aria-label="Show permissions">
                <Button size="sm" variant={show === 'granted' ? 'secondary' : 'ghost'} aria-pressed={show === 'granted'} onClick={() => setShow('granted')}>
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden /> Permitted ({a.granted.length})
                </Button>
                <Button size="sm" variant={show === 'denied' ? 'secondary' : 'ghost'} aria-pressed={show === 'denied'} onClick={() => setShow('denied')}>
                  <ShieldOff className="h-3.5 w-3.5" aria-hidden /> Denied ({a.denied.length})
                </Button>
              </div>
            </div>
            <ul className="mt-2 max-h-[50vh] space-y-0.5 overflow-y-auto pr-1 text-xs text-ink-secondary">
              {(show === 'granted' ? a.granted : a.denied).map((p) => (
                <li key={p} className="flex items-center gap-1.5">
                  {show === 'granted' ? <Check className="h-3.5 w-3.5 text-success" aria-hidden /> : <X className="h-3.5 w-3.5 text-ink-muted" aria-hidden />}
                  {PERMISSIONS[p].label} <span className="text-ink-muted">· {MODULES[PERMISSIONS[p].module].label}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------- history

const ACTION_LABEL: Record<string, string> = {
  role_created: 'Role created',
  role_updated: 'Role updated',
  role_permissions_changed: 'Role permissions changed',
  role_retired: 'Role retired',
  member_role_changed: 'Role changed',
  user_invited: 'User invited',
  invitation_revoked: 'Invitation withdrawn',
  member_deactivated: 'User deactivated',
  member_reactivated: 'User reactivated',
  authorisation_denied: 'Request refused: no permission',
  subscription_access_denied: 'Request refused: plan or subscription',
  sensitive_export: 'Data exported',
  support_access_used: 'CHENGETA support access used',
  addon_granted: 'Add-on enabled by CHENGETA',
  addon_revoked: 'Add-on ended by CHENGETA',
  entitlement_override_granted: 'Module granted by CHENGETA',
  entitlement_override_revoked_module: 'Module withdrawn by CHENGETA',
  entitlement_override_ended: 'Module override ended',
  entitlement_overrides_set: 'Module overrides changed',
  subscription_access_changed: 'Subscription access changed',
  account_suspended: 'Account suspended',
  account_reactivated: 'Account reactivated',
};

const actionLabel = (a: AccessAuditEntry) => ACTION_LABEL[a.action] ?? a.action.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

function summary(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value !== 'object') return String(value);
  if (Array.isArray(value)) return `${value.length} item${value.length === 1 ? '' : 's'}`;
  return Object.entries(value as Record<string, unknown>)
    .filter(([k]) => k !== 'permissions')
    .map(([k, v]) => `${k}: ${Array.isArray(v) ? `${v.length} items` : v === null ? '—' : typeof v === 'object' ? '…' : String(v)}`)
    .join(' · ') || '—';
}

/** Append-only history of role, permission and access changes and refusals. Read-only for everyone. */
export function AccessHistory() {
  const [outcome, setOutcome] = useState<'' | 'success' | 'denied'>('');
  const audit = useAccessAudit(outcome || undefined);
  return (
    <Card>
      <CardHeader
        title="Access history"
        subtitle="Role and permission changes, user changes, refused requests, exports and CHENGETA support access. Entries cannot be edited or deleted."
        actions={
          <Select
            size="sm"
            aria-label="Filter by outcome"
            value={outcome}
            onChange={(e) => setOutcome(e.target.value as typeof outcome)}
            placeholder="All entries"
            options={[
              { value: 'success', label: 'Changes and access' },
              { value: 'denied', label: 'Refused requests' },
            ]}
            className="w-48"
          />
        }
      />
      {audit.isError ? (
        <CardBody>
          <ErrorState message={errorMessage(audit.error)} onRetry={() => void audit.refetch()} />
        </CardBody>
      ) : audit.isLoading ? (
        <CardBody>
          <Skeleton className="h-40" />
        </CardBody>
      ) : (audit.data ?? []).length === 0 ? (
        <CardBody>
          <EmptyState title="No entries yet" description="Changes to roles and access appear here as they happen." />
        </CardBody>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <caption className="sr-only">Access history</caption>
            <thead>
              <tr className="border-b border-line bg-workspace text-left text-xs text-ink-secondary">
                <th scope="col" className="px-4 py-2.5 font-medium">When</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Who</th>
                <th scope="col" className="px-3 py-2.5 font-medium">What</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Change</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {(audit.data ?? []).map((a) => (
                <tr key={a.id} className="align-top">
                  <td className="whitespace-nowrap px-4 py-2.5 text-xs text-ink-secondary">{formatDateTime(a.at)}</td>
                  <td className="px-3 py-2.5 text-xs">
                    <span className="text-ink">{a.actor}</span>
                    {a.actorType !== 'user' && <span className="block text-ink-muted">{a.actorType === 'platform_staff' || a.actorType === 'support' ? 'CHENGETA staff' : 'System'}</span>}
                  </td>
                  <td className="px-3 py-2.5">
                    <span className="flex items-center gap-1.5 text-ink">
                      {a.outcome === 'denied' && <Lock className="h-3.5 w-3.5 text-danger-text" aria-label="Refused" />}
                      {actionLabel(a)}
                    </span>
                    {a.reason && <span className="block text-xs text-ink-muted">{a.reason}</span>}
                  </td>
                  <td className="px-3 py-2.5 text-xs text-ink-secondary">
                    {a.before !== null && a.before !== undefined && <span className="block">Before: {summary(a.before)}</span>}
                    {a.after !== null && a.after !== undefined && <span className="block">After: {summary(a.after)}</span>}
                    {a.before == null && a.after == null && '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
