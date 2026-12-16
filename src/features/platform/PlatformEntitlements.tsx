import { useMemo, useState } from 'react';
import { Check, Pencil, Plus } from 'lucide-react';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { ErrorState } from '@/components/ui/ErrorState';
import { Skeleton } from '@/components/ui/Skeleton';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import { FormField } from '@/components/forms/FormField';
import { Input } from '@/components/forms/Input';
import { Select } from '@/components/forms/Select';
import { Textarea } from '@/components/forms/Textarea';
import { Checkbox } from '@/components/forms/Checkbox';
import { useToast } from '@/components/feedback/ToastProvider';
import { useGrantEntitlement, useOrganisationEntitlements, usePlatformEntitlements, useRevokeEntitlement, useSaveAddon, useSetAccessPolicy, useSetPlanModules } from '@/hooks/useAccess';
import { usePlatformCan } from '@/hooks/useCommercialQueries';
import { ApiError, errorMessage } from '@/services/api/errors';
import { MODULES, MODULE_CATEGORY_LABEL, PLAN_MODULES, type ModuleCategory, type ModuleId } from '@/domain/modules';
import { ACCESS_MODE_LABEL, type AccessMode, type LifecyclePolicy, type ModuleState } from '@/domain/access';
import { SUBSCRIPTION_STATUS_LABEL } from '@/constants/commercialLabels';
import type { ModuleAddonView } from '@/types/access';
import type { SubscriptionStatus } from '@/types/commercial';
import { formatDate, formatDateTime } from '@/utils/format';

const REASON_HINT = 'At least 10 characters. Recorded with your name in the audit trail.';
const CATEGORIES: ModuleCategory[] = ['core', 'regulatory', 'management', 'integration'];
const byCategory = (c: ModuleCategory) => PLAN_MODULES.filter((m) => MODULES[m].category === c);
const MODES: AccessMode[] = ['full', 'read_only', 'restricted'];

function ReasonField({ value, onChange, error }: { value: string; onChange: (v: string) => void; error?: string }) {
  return (
    <FormField label="Reason" hint={REASON_HINT} error={error}>
      {(ids) => <Textarea id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} rows={2} value={value} maxLength={500} onChange={(e) => onChange(e.target.value)} />}
    </FormField>
  );
}

function ModuleChecklist({ selected, onChange }: { selected: ModuleId[]; onChange: (next: ModuleId[]) => void }) {
  const toggle = (m: ModuleId, on: boolean) => onChange(on ? [...selected, m] : selected.filter((x) => x !== m));
  return (
    <div className="max-h-[42vh] space-y-3 overflow-y-auto pr-1">
      {CATEGORIES.map((c) => (
        <fieldset key={c} className="rounded-md border border-line px-3 py-2.5">
          <legend className="px-1 text-xs font-medium text-ink">{MODULE_CATEGORY_LABEL[c]}</legend>
          <div className="grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
            {byCategory(c).map((m) => (
              <Checkbox key={m} checked={selected.includes(m)} onChange={(e) => toggle(m, e.target.checked)} label={MODULES[m].label} />
            ))}
          </div>
        </fieldset>
      ))}
    </div>
  );
}

function fieldErrors(e: unknown): Record<string, string> {
  return e instanceof ApiError && e.details ? Object.fromEntries(Object.entries(e.details).map(([k, v]) => [k, v[0] ?? 'Invalid'])) : {};
}

// ---------------------------------------------------------------- plans

type PlanRow = { code: string; name: string; modules: ModuleId[]; version: number; updatedAt: string; updatedBy: string; active: boolean };

function PlanModulesModal({ plan, onClose }: { plan: PlanRow; onClose: () => void }) {
  const save = useSetPlanModules();
  const { notify } = useToast();
  const [modules, setModules] = useState<ModuleId[]>(plan.modules.filter((m) => PLAN_MODULES.includes(m)));
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const added = modules.filter((m) => !plan.modules.includes(m));
  const removed = plan.modules.filter((m) => PLAN_MODULES.includes(m) && !modules.includes(m));
  const submit = async () => {
    setError(null);
    setErrors({});
    try {
      await save.mutateAsync({ code: plan.code, modules, version: plan.version, reason });
      notify({ tone: 'success', title: 'Plan modules saved', description: `${plan.name}. Prices and existing invoices are unchanged.` });
      onClose();
    } catch (e) {
      setErrors(fieldErrors(e));
      setError(errorMessage(e));
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={`Modules in the ${plan.name} plan`}
      description="Changes apply to every organisation on this plan from their next request. Prices, limits and existing invoices are not changed here."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={save.isPending} disabled={!added.length && !removed.length} onClick={() => void submit()}>
            Save modules
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <ModuleChecklist selected={modules} onChange={setModules} />
        {(added.length > 0 || removed.length > 0) && (
          <p className="text-xs text-ink-secondary">
            {added.length > 0 && <span className="block">Adds: {added.map((m) => MODULES[m].label).join(', ')}</span>}
            {removed.length > 0 && <span className="block text-warning-text">Removes: {removed.map((m) => MODULES[m].label).join(', ')}. Organisations keep their data; the module becomes unavailable to them.</span>}
          </p>
        )}
        <ReasonField value={reason} onChange={setReason} error={errors.reason} />
        {error && (
          <p role="alert" className="text-sm font-medium text-danger-text">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- add-ons

function AddonModal({ addon, onClose }: { addon: ModuleAddonView | 'new'; onClose: () => void }) {
  const save = useSaveAddon();
  const { notify } = useToast();
  const cur = addon === 'new' ? null : addon;
  const [code, setCode] = useState(cur?.code ?? '');
  const [name, setName] = useState(cur?.name ?? '');
  const [description, setDescription] = useState(cur?.description ?? '');
  const [modules, setModules] = useState<ModuleId[]>(cur?.modules ?? []);
  const [active, setActive] = useState(cur?.active ?? true);
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setError(null);
    setErrors({});
    try {
      await save.mutateAsync({ code: code.trim(), input: { name, description, modules, active, reason } });
      notify({ tone: 'success', title: cur ? 'Add-on saved' : 'Add-on created', description: name });
      onClose();
    } catch (e) {
      setErrors(fieldErrors(e));
      setError(errorMessage(e));
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={cur ? `Edit add-on: ${cur.name}` : 'Create an add-on'}
      description="An add-on is a set of modules CHENGETA can enable for an organisation on top of its plan. Pricing is agreed and invoiced separately; nothing here charges the customer."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={save.isPending} disabled={!modules.length} onClick={() => void submit()}>
            Save add-on
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="Code" hint="Lower-case letters, digits and underscores. Cannot be changed later." error={errors.code}>
            {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} value={code} disabled={!!cur} maxLength={40} onChange={(e) => setCode(e.target.value)} />}
          </FormField>
          <FormField label="Name" error={errors.name}>
            {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />}
          </FormField>
        </div>
        <FormField label="Description" error={errors.description}>
          {(ids) => <Textarea id={ids.id} aria-describedby={ids.describedBy} rows={2} value={description} maxLength={300} onChange={(e) => setDescription(e.target.value)} />}
        </FormField>
        <ModuleChecklist selected={modules} onChange={setModules} />
        <Checkbox checked={active} onChange={(e) => setActive(e.target.checked)} label="Available to enable for organisations" />
        <ReasonField value={reason} onChange={setReason} error={errors.reason} />
        {error && (
          <p role="alert" className="text-sm font-medium text-danger-text">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- lifecycle policy

const STATUSES: SubscriptionStatus[] = ['trialing', 'active', 'past_due', 'suspended', 'cancelled', 'expired'];
const MODE_HELP: Record<AccessMode, string> = {
  full: 'Everything in the plan',
  read_only: 'View and export only',
  restricted: 'Only the retained modules, view only',
};

function PolicyModal({ policy, onClose }: { policy: LifecyclePolicy; onClose: () => void }) {
  const save = useSetAccessPolicy();
  const { notify } = useToast();
  const [draft, setDraft] = useState<LifecyclePolicy>(policy);
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const modeOptions = MODES.map((m) => ({ value: m, label: `${ACCESS_MODE_LABEL[m]} — ${MODE_HELP[m]}` }));
  const submit = async () => {
    setError(null);
    setErrors({});
    try {
      await save.mutateAsync({ policy: draft, reason });
      notify({ tone: 'success', title: 'Access policy saved', description: 'It applies to every organisation from its next request. No data is deleted.' });
      onClose();
    } catch (e) {
      setErrors(fieldErrors(e));
      setError(errorMessage(e));
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Subscription access policy"
      description="What an organisation can still use in each subscription state. Billing, support and settings always stay available, and no data is ever deleted."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={save.isPending} onClick={() => void submit()}>
            Save policy
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          {STATUSES.map((s) => (
            <FormField key={s} label={SUBSCRIPTION_STATUS_LABEL[s]} hint={s === 'active' || s === 'trialing' ? 'Always full access.' : undefined}>
              {(ids) => <Select id={ids.id} aria-describedby={ids.describedBy} value={draft.modes[s]} disabled={s === 'active' || s === 'trialing'} onChange={(e) => setDraft((d) => ({ ...d, modes: { ...d.modes, [s]: e.target.value as AccessMode } }))} options={modeOptions} />}
            </FormField>
          ))}
          <FormField label="Account suspended by CHENGETA">
            {(ids) => <Select id={ids.id} value={draft.accountSuspended} onChange={(e) => setDraft((d) => ({ ...d, accountSuspended: e.target.value as AccessMode }))} options={modeOptions} />}
          </FormField>
        </div>
        <div>
          <p className="text-xs font-medium text-ink">Retained modules when restricted</p>
          <p className="mb-2 text-xs text-ink-secondary">Customers can still view these, so they can see their records while they restore the subscription.</p>
          <ModuleChecklist selected={draft.retainedModules} onChange={(retainedModules) => setDraft((d) => ({ ...d, retainedModules }))} />
        </div>
        <Checkbox checked={draft.exportsWhenRestricted} onChange={(e) => setDraft((d) => ({ ...d, exportsWhenRestricted: e.target.checked }))} label="Allow exports of retained modules while restricted" />
        <ReasonField value={reason} onChange={setReason} error={errors.reason} />
        {error && (
          <p role="alert" className="text-sm font-medium text-danger-text">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- overview tab

/** Plans × modules, add-ons and the subscription access policy. Prices are managed under Plans & pricing and never change here. */
export function PlatformEntitlements() {
  const o = usePlatformEntitlements();
  const can = usePlatformCan();
  const canPlans = can('platform:pricing:manage');
  const canPolicy = can('platform:config:manage');
  const [editingPlan, setEditingPlan] = useState<PlanRow | null>(null);
  const [editingAddon, setEditingAddon] = useState<ModuleAddonView | 'new' | null>(null);
  const [editingPolicy, setEditingPolicy] = useState(false);
  if (o.isError) return <ErrorState message={errorMessage(o.error)} onRetry={() => void o.refetch()} />;
  if (!o.data) return <PageSkeleton />;
  const d = o.data;
  const plans = d.plans as PlanRow[];

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Modules by plan" subtitle="Which modules each plan includes. Dashboard, notifications, organisation settings, users, billing and support are always available." />
        <CardBody className="overflow-x-auto p-0">
          <table className="w-full min-w-[720px] text-sm">
            <caption className="sr-only">Modules included in each plan</caption>
            <thead>
              <tr className="border-b border-line bg-workspace text-left text-xs text-ink-secondary">
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Module
                </th>
                {plans.map((p) => (
                  <th key={p.code} scope="col" className="px-2 py-2.5 text-center font-medium">
                    <span className="block text-ink">{p.name}</span>
                    {canPlans && (
                      <Button size="sm" variant="ghost" className="mt-1" onClick={() => setEditingPlan(p)} aria-label={`Edit modules in ${p.name}`}>
                        <Pencil className="h-3.5 w-3.5" aria-hidden /> Edit
                      </Button>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            {CATEGORIES.map((c) => (
              <tbody key={c} className="divide-y divide-line">
                <tr className="bg-workspace/60">
                  <th scope="rowgroup" colSpan={plans.length + 1} className="px-4 py-1.5 text-left text-xs font-medium text-ink-secondary">
                    {MODULE_CATEGORY_LABEL[c]}
                  </th>
                </tr>
                {byCategory(c).map((m) => (
                  <tr key={m}>
                    <th scope="row" className="px-4 py-2 text-left font-normal text-ink">
                      {MODULES[m].label}
                    </th>
                    {plans.map((p) => (
                      <td key={p.code} className="px-2 py-2 text-center">
                        {p.modules.includes(m) ? <Check className="mx-auto h-4 w-4 text-success" aria-label="Included" /> : <span className="text-ink-muted" aria-label="Not included">—</span>}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Add-ons"
          subtitle="Module bundles CHENGETA can enable for one organisation on top of its plan, under Organisations."
          actions={
            canPlans && (
              <Button size="sm" onClick={() => setEditingAddon('new')}>
                <Plus className="h-4 w-4" aria-hidden /> Create add-on
              </Button>
            )
          }
        />
        <ul className="divide-y divide-line">
          {d.addons.map((a) => (
            <li key={a.code} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 text-sm font-medium text-ink">
                  {a.name} {a.active ? <Badge tone="success">Available</Badge> : <Badge tone="neutral">Withdrawn</Badge>}
                </p>
                <p className="mt-0.5 text-xs text-ink-secondary">{a.description}</p>
                <p className="mt-1 text-xs text-ink-muted">
                  {a.modules.map((m) => MODULES[m].label).join(', ')} · updated {formatDate(a.updatedAt)} by {a.updatedBy}
                </p>
              </div>
              {canPlans && (
                <Button size="sm" variant="secondary" onClick={() => setEditingAddon(a)}>
                  <Pencil className="h-3.5 w-3.5" aria-hidden /> Edit
                </Button>
              )}
            </li>
          ))}
        </ul>
      </Card>

      <Card>
        <CardHeader
          title="Subscription access policy"
          subtitle={`Payment-overdue subscriptions keep their state for ${d.pastDueGraceDays} days before they are suspended.`}
          actions={
            canPolicy && (
              <Button size="sm" variant="secondary" onClick={() => setEditingPolicy(true)}>
                <Pencil className="h-3.5 w-3.5" aria-hidden /> Edit policy
              </Button>
            )
          }
        />
        <CardBody>
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
            {STATUSES.map((s) => (
              <div key={s} className="flex justify-between gap-2">
                <dt className="text-ink-secondary">{SUBSCRIPTION_STATUS_LABEL[s]}</dt>
                <dd className="text-ink">{ACCESS_MODE_LABEL[d.policy.modes[s]]}</dd>
              </div>
            ))}
            <div className="flex justify-between gap-2">
              <dt className="text-ink-secondary">Account suspended</dt>
              <dd className="text-ink">{ACCESS_MODE_LABEL[d.policy.accountSuspended]}</dd>
            </div>
          </dl>
          <p className="mt-3 text-xs text-ink-secondary">
            Retained when restricted: {d.policy.retainedModules.map((m) => MODULES[m].label).join(', ') || 'none'}. Exports while restricted: {d.policy.exportsWhenRestricted ? 'allowed' : 'not allowed'}.
          </p>
        </CardBody>
      </Card>

      {editingPlan && <PlanModulesModal plan={editingPlan} onClose={() => setEditingPlan(null)} />}
      {editingAddon && <AddonModal addon={editingAddon} onClose={() => setEditingAddon(null)} />}
      {editingPolicy && <PolicyModal policy={d.policy} onClose={() => setEditingPolicy(false)} />}
    </div>
  );
}

// ---------------------------------------------------------------- one organisation

const STATE: Record<ModuleState, { label: string; tone: BadgeTone }> = {
  available: { label: 'Available', tone: 'success' },
  read_only: { label: 'Read-only', tone: 'warning' },
  restricted: { label: 'Restricted', tone: 'danger' },
  not_entitled: { label: 'Not entitled', tone: 'neutral' },
};
const SOURCE_LABEL = { always: 'Always available', plan: 'Plan', addon: 'Add-on', override: 'CHENGETA override' } as const;

/** One organisation's modules, with add-ons and overrides that CHENGETA staff can grant and end. */
export function OrganisationEntitlementsModal({ orgId, orgName, onClose }: { orgId: string; orgName: string; onClose: () => void }) {
  const e = useOrganisationEntitlements(orgId);
  const overview = usePlatformEntitlements();
  const can = usePlatformCan();
  const canManage = can('platform:subscriptions:manage');
  const grant = useGrantEntitlement();
  const revoke = useRevokeEntitlement();
  const { notify } = useToast();
  const [kind, setKind] = useState<'override_grant' | 'override_revoke' | 'addon'>('override_grant');
  const [moduleId, setModuleId] = useState<ModuleId>('traffic_fines');
  const [addonCode, setAddonCode] = useState('');
  const [expiresOn, setExpiresOn] = useState('');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [ending, setEnding] = useState<{ id: string; label: string } | null>(null);
  const [endReason, setEndReason] = useState('');
  const addons = useMemo(() => (overview.data?.addons ?? []).filter((a) => a.active), [overview.data]);

  const submit = async () => {
    setErrors({});
    try {
      const body =
        kind === 'addon'
          ? { source: 'addon' as const, addonCode, expiresOn: expiresOn || undefined, reason }
          : { source: 'override' as const, moduleId, effect: kind === 'override_grant' ? ('grant' as const) : ('revoke' as const), expiresOn: expiresOn || undefined, reason };
      await grant.mutateAsync({ orgId, body });
      notify({ tone: 'success', title: 'Entitlement recorded', description: `${orgName}. It applies from their next request.` });
      setReason('');
      setExpiresOn('');
    } catch (err) {
      setErrors({ ...fieldErrors(err), form: errorMessage(err) });
    }
  };
  const end = async () => {
    if (!ending) return;
    try {
      await revoke.mutateAsync({ orgId, id: ending.id, reason: endReason });
      notify({ tone: 'success', title: 'Entitlement ended', description: ending.label });
      setEnding(null);
      setEndReason('');
    } catch (err) {
      notify({ tone: 'error', title: 'Could not end the entitlement', description: errorMessage(err) });
    }
  };

  const d = e.data;
  const live = (d?.rows ?? []).filter((r) => !r.revokedAt && (!r.expiresAt || new Date(r.expiresAt) > new Date()));
  const ended = (d?.rows ?? []).filter((r) => !live.includes(r));
  const rowLabel = (r: (typeof live)[number]) => (r.addonCode ? `Add-on ${addons.find((a) => a.code === r.addonCode)?.name ?? r.addonCode}: ${MODULES[r.moduleId as ModuleId]?.label ?? r.moduleId}` : `${r.effect === 'grant' ? 'Grant' : 'Withdraw'} ${MODULES[r.moduleId as ModuleId]?.label ?? r.moduleId}`);

  return (
    <Modal open onClose={onClose} size="lg" title={`Modules: ${orgName}`} description={d ? `${d.plan?.name ?? 'No'} plan · ${d.subscriptionStatus ? SUBSCRIPTION_STATUS_LABEL[d.subscriptionStatus] : 'no subscription'} · ${ACCESS_MODE_LABEL[d.mode]}. Customers cannot change these.` : undefined} footer={<Button onClick={onClose}>Close</Button>}>
      {e.isError ? (
        <ErrorState message={errorMessage(e.error)} onRetry={() => void e.refetch()} />
      ) : !d ? (
        <Skeleton className="h-72" />
      ) : (
        <div className="space-y-5">
          {d.restrictions.length > 0 && <p className="rounded-md bg-warning-soft/60 px-3 py-2 text-xs text-warning-text">{d.restrictions.join(' ')}</p>}
          <section aria-labelledby="oe-modules">
            <h3 id="oe-modules" className="text-xs font-medium uppercase tracking-wide text-ink-muted">
              Modules now
            </h3>
            <ul className="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
              {PLAN_MODULES.map((m) => (
                <li key={m} className="flex items-center justify-between gap-2">
                  <span className={d.states[m] === 'not_entitled' ? 'text-ink-muted' : 'text-ink'}>
                    {MODULES[m].label}
                    {d.sources[m] && d.sources[m] !== 'plan' && <span className="ml-1 text-xs text-ink-muted">({SOURCE_LABEL[d.sources[m]!]})</span>}
                  </span>
                  <Badge tone={STATE[d.states[m]].tone}>{STATE[d.states[m]].label}</Badge>
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="oe-live">
            <h3 id="oe-live" className="text-xs font-medium uppercase tracking-wide text-ink-muted">
              Add-ons and overrides in force
            </h3>
            {live.length === 0 ? (
              <p className="mt-2 text-sm text-ink-secondary">None. The organisation has exactly its plan’s modules.</p>
            ) : (
              <ul className="mt-2 divide-y divide-line rounded-md border border-line">
                {live.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-start justify-between gap-2 px-3 py-2 text-sm">
                    <div>
                      <p className="text-ink">{rowLabel(r)}</p>
                      <p className="text-xs text-ink-muted">
                        {r.grantedBy} · {formatDateTime(r.createdAt)}
                        {r.expiresAt ? ` · ends ${formatDate(r.expiresAt)}` : ''} · {r.reason}
                      </p>
                    </div>
                    {canManage && (
                      <Button size="sm" variant="ghost" onClick={() => setEnding({ id: r.id, label: rowLabel(r) })}>
                        End
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {canManage && (
            <section aria-labelledby="oe-grant" className="rounded-md border border-line p-3">
              <h3 id="oe-grant" className="text-sm font-medium text-ink">
                Record a change
              </h3>
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                <FormField label="Change">
                  {(ids) => (
                    <Select
                      id={ids.id}
                      value={kind}
                      onChange={(ev) => setKind(ev.target.value as typeof kind)}
                      options={[
                        { value: 'override_grant', label: 'Grant a module' },
                        { value: 'override_revoke', label: 'Withdraw a plan module' },
                        { value: 'addon', label: 'Enable an add-on' },
                      ]}
                    />
                  )}
                </FormField>
                {kind === 'addon' ? (
                  <FormField label="Add-on" error={errors.addonCode}>
                    {(ids) => <Select id={ids.id} aria-describedby={ids.describedBy} value={addonCode} onChange={(ev) => setAddonCode(ev.target.value)} placeholder="Choose" options={addons.map((a) => ({ value: a.code, label: a.name }))} />}
                  </FormField>
                ) : (
                  <FormField label="Module" error={errors.moduleId}>
                    {(ids) => <Select id={ids.id} aria-describedby={ids.describedBy} value={moduleId} onChange={(ev) => setModuleId(ev.target.value as ModuleId)} options={PLAN_MODULES.map((m) => ({ value: m, label: MODULES[m].label }))} />}
                  </FormField>
                )}
                <FormField label="Ends on (optional)" error={errors.expiresOn}>
                  {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} type="date" value={expiresOn} onChange={(ev) => setExpiresOn(ev.target.value)} />}
                </FormField>
              </div>
              <div className="mt-3">
                <ReasonField value={reason} onChange={setReason} error={errors.reason} />
              </div>
              {errors.form && (
                <p role="alert" className="mt-2 text-sm font-medium text-danger-text">
                  {errors.form}
                </p>
              )}
              <div className="mt-3 flex justify-end">
                <Button size="sm" loading={grant.isPending} disabled={kind === 'addon' && !addonCode} onClick={() => void submit()}>
                  Record change
                </Button>
              </div>
            </section>
          )}

          <section aria-labelledby="oe-history">
            <h3 id="oe-history" className="text-xs font-medium uppercase tracking-wide text-ink-muted">
              History
            </h3>
            {ended.length === 0 && d.history.length === 0 ? (
              <p className="mt-2 text-sm text-ink-secondary">No changes by CHENGETA staff.</p>
            ) : (
              <ul className="mt-2 space-y-1.5 text-xs text-ink-secondary">
                {d.history.map((h) => (
                  <li key={h.id}>
                    <span className="text-ink">{formatDateTime(h.at)}</span> · {h.actor} · {h.action.replace(/_/g, ' ')}
                    {h.reason && ` · ${h.reason}`}
                  </li>
                ))}
                {ended.map((r) => (
                  <li key={r.id} className="text-ink-muted">
                    Ended: {rowLabel(r)} {r.revokedAt ? `on ${formatDate(r.revokedAt)} by ${r.revokedBy ?? 'CHENGETA'}${r.revokeReason ? ` (${r.revokeReason})` : ''}` : `expired ${r.expiresAt ? formatDate(r.expiresAt) : ''}`}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
      {ending && (
        <Modal
          open
          onClose={() => setEnding(null)}
          size="sm"
          title="End this entitlement?"
          description={`${ending.label}. The organisation keeps its data. An add-on ends for all its modules.`}
          footer={
            <>
              <Button variant="secondary" onClick={() => setEnding(null)}>
                Cancel
              </Button>
              <Button variant="danger" loading={revoke.isPending} onClick={() => void end()}>
                End entitlement
              </Button>
            </>
          }
        >
          <ReasonField value={endReason} onChange={setEndReason} />
        </Modal>
      )}
    </Modal>
  );
}
