import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ArrowRight, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Tabs } from '@/components/ui/Tabs';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import { FormField } from '@/components/forms/FormField';
import { Input } from '@/components/forms/Input';
import { Select } from '@/components/forms/Select';
import { Checkbox } from '@/components/forms/Checkbox';
import { useToast } from '@/components/feedback/ToastProvider';
import { useAuth } from '@/app/contexts/AuthContext';
import { useSettings, useUpdateSettings } from '@/hooks/useOperationsQueries';
import { useDecideSupportAccess, useRevokeSupportAccess, useSupportAccess } from '@/hooks/useCommercialQueries';
import { usePermission } from '@/hooks/usePermission';
import { useTabParam } from '@/hooks/useTabParam';
import { errorMessage } from '@/services/api/errors';
import { ROUTES } from '@/constants/routes';
import { COMPLIANCE_CATEGORY_LABEL, DOCUMENT_CATEGORY_LABEL } from '@/constants/labels';
import { CURRENCIES, DRIVER_CATEGORIES, VEHICLE_CATEGORIES, VEHICLE_TYPES, type ComplianceCategory, type Currency, type RequirementLevel, type VehicleType } from '@/types/compliance';
import { INDUSTRIES, type BusinessDetails, type OrganisationSettings } from '@/types/settings';
import type { DocumentCategory } from '@/types/records';
import type { NotificationChannel } from '@/domain/alerts';
import type { SupportAccessRequest, SupportAccessScope } from '@/types/commercial';
import { formatDateTime } from '@/utils/format';

const TABS = ['business', 'structure', 'compliance', 'documents', 'preferences', 'support-access'] as const;
type Tab = (typeof TABS)[number];
type Patch = Partial<Omit<OrganisationSettings, 'updatedAt' | 'updatedBy'>>;

const LEVEL_OPTIONS: { value: RequirementLevel; label: string }[] = [
  { value: 'required', label: 'Required' },
  { value: 'optional', label: 'Optional' },
  { value: 'not_applicable', label: 'Not applicable' },
];

const CHANNEL_LABEL: Record<NotificationChannel, string> = { in_app: 'In-app notifications', email: 'Email', sms: 'SMS', whatsapp: 'WhatsApp' };

/** Saves a settings patch and reports the outcome. */
function useSave() {
  const update = useUpdateSettings();
  const { notify } = useToast();
  const save = async (patch: Patch, summary: string, title = 'Settings saved') => {
    try {
      await update.mutateAsync({ patch, summary });
      notify({ tone: 'success', title });
      return true;
    } catch (e) {
      notify({ tone: 'error', title: 'Could not save settings', description: errorMessage(e) });
      return false;
    }
  };
  return { save, saving: update.isPending };
}

function SaveBar({ dirty, saving, onSave, onReset, canManage }: { dirty: boolean; saving: boolean; onSave: () => void; onReset: () => void; canManage: boolean }) {
  if (!canManage) return <p className="text-xs text-ink-muted">You can view these settings. Only an organisation administrator can change them.</p>;
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {dirty && <span className="mr-auto text-xs text-ink-muted">You have unsaved changes.</span>}
      <Button variant="secondary" disabled={!dirty || saving} onClick={onReset}>
        Discard
      </Button>
      <Button loading={saving} disabled={!dirty} onClick={onSave}>
        Save changes
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------------
// Business details
// ---------------------------------------------------------------------

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function BusinessTab({ settings, canManage }: { settings: OrganisationSettings; canManage: boolean }) {
  const [form, setForm] = useState<BusinessDetails>(settings.business);
  const [errors, setErrors] = useState<Partial<Record<keyof BusinessDetails, string>>>({});
  const { save, saving } = useSave();
  useEffect(() => setForm(settings.business), [settings.business]);
  const dirty = JSON.stringify(form) !== JSON.stringify(settings.business);
  const set = (k: keyof BusinessDetails) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = () => {
    const next: typeof errors = {};
    if (form.legalName.trim().length < 2) next.legalName = 'Enter the registered company name.';
    if (form.email.trim() && !EMAIL.test(form.email.trim())) next.email = 'Enter a valid email address.';
    if (form.phone.trim() && !/^[+\d][\d\s()-]{6,}$/.test(form.phone.trim())) next.phone = 'Enter a valid phone number.';
    setErrors(next);
    if (Object.keys(next).length) return;
    const trimmed = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v])) as unknown as BusinessDetails;
    void save({ business: trimmed }, 'updated the business details', 'Business details saved');
  };

  const field = (k: keyof BusinessDetails, label: string, opts: { required?: boolean; type?: string; hint?: string } = {}) => (
    <FormField label={label} required={opts.required} error={errors[k]} hint={opts.hint}>
      {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} type={opts.type} value={form[k]} onChange={set(k)} disabled={!canManage} maxLength={160} />}
    </FormField>
  );

  return (
    <Card>
      <CardHeader title="Business details" subtitle="Shown on reports and exports, and used by CHENGETA for billing correspondence." />
      <CardBody className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          {field('legalName', 'Registered company name', { required: true })}
          {field('tradingName', 'Trading name')}
          {field('registrationNumber', 'Company registration number')}
          {field('taxNumber', 'Tax number (BP / TIN)')}
          <FormField label="Industry">
            {(ids) => (
              <Select id={ids.id} value={form.industry} onChange={(e) => setForm((f) => ({ ...f, industry: e.target.value as BusinessDetails['industry'] }))} disabled={!canManage} options={INDUSTRIES.map((i) => ({ value: i, label: i }))} />
            )}
          </FormField>
          {field('email', 'Business email', { type: 'email' })}
          {field('phone', 'Business phone', { type: 'tel' })}
          {field('address', 'Physical address')}
          {field('city', 'City')}
          {field('country', 'Country')}
        </div>
        <SaveBar dirty={dirty} saving={saving} canManage={canManage} onSave={submit} onReset={() => { setForm(settings.business); setErrors({}); }} />
      </CardBody>
    </Card>
  );
}

// ---------------------------------------------------------------------
// Departments and branches
// ---------------------------------------------------------------------

function ListEditor({ title, subtitle, items, noun, canManage, onSave }: { title: string; subtitle: string; items: string[]; noun: string; canManage: boolean; onSave: (next: string[], summary: string) => Promise<boolean> }) {
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const add = async () => {
    const name = value.trim();
    if (name.length < 2) return setError(`Enter a ${noun} name.`);
    if (items.some((i) => i.toLowerCase() === name.toLowerCase())) return setError(`“${name}” already exists.`);
    setBusy(true);
    const ok = await onSave([...items, name], `added the ${noun} “${name}”`);
    setBusy(false);
    if (ok) {
      setValue('');
      setError(null);
    }
  };

  return (
    <Card>
      <CardHeader title={title} subtitle={subtitle} />
      <CardBody className="space-y-4">
        {items.length === 0 ? (
          <p className="text-sm text-ink-muted">No {noun}s yet.</p>
        ) : (
          <ul className="divide-y divide-line rounded-md border border-line">
            {items.map((item) => (
              <li key={item} className="flex items-center justify-between gap-3 px-3 py-2 text-sm text-ink">
                {item}
                {canManage && (
                  <Button variant="ghost" size="icon-sm" aria-label={`Remove ${item}`} onClick={() => setRemoving(item)}>
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        {canManage && (
          <div className="flex items-start gap-2">
            <FormField label={`New ${noun}`} hideLabel error={error ?? undefined} className="flex-1">
              {(ids) => (
                <Input
                  id={ids.id}
                  aria-describedby={ids.describedBy}
                  invalid={ids.invalid}
                  placeholder={`Add a ${noun}`}
                  value={value}
                  maxLength={80}
                  onChange={(e) => setValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void add();
                  }}
                />
              )}
            </FormField>
            <Button variant="secondary" loading={busy} onClick={() => void add()}>
              <Plus className="h-4 w-4" aria-hidden /> Add
            </Button>
          </div>
        )}
      </CardBody>
      <ConfirmDialog
        open={!!removing}
        title={`Remove ${noun}?`}
        message={`“${removing ?? ''}” will no longer be offered on new records. Vehicles and drivers already assigned to it keep their current value.`}
        confirmLabel="Remove"
        tone="danger"
        loading={busy}
        onCancel={() => setRemoving(null)}
        onConfirm={async () => {
          if (!removing) return;
          setBusy(true);
          await onSave(items.filter((i) => i !== removing), `removed the ${noun} “${removing}”`);
          setBusy(false);
          setRemoving(null);
        }}
      />
    </Card>
  );
}

function StructureTab({ settings, canManage }: { settings: OrganisationSettings; canManage: boolean }) {
  const { save } = useSave();
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <ListEditor title="Departments" subtitle="Used to group vehicles and drivers on registers, dashboards and reports." noun="department" items={settings.departments} canManage={canManage} onSave={(departments, summary) => save({ departments }, summary)} />
      <ListEditor title="Branches and depots" subtitle="Operating locations your fleet is based at." noun="branch" items={settings.branches} canManage={canManage} onSave={(branches, summary) => save({ branches }, summary)} />
    </div>
  );
}

// ---------------------------------------------------------------------
// Compliance configuration
// ---------------------------------------------------------------------

function ComplianceTab({ settings, canManage }: { settings: OrganisationSettings; canManage: boolean }) {
  const { save, saving } = useSave();
  const [types, setTypes] = useState<VehicleType[]>(settings.enabledVehicleTypes);
  const [policy, setPolicy] = useState(settings.policy);
  const [reminders, setReminders] = useState(settings.policy.reminderDays.join(', '));
  const [error, setError] = useState<string | null>(null);
  const reset = () => {
    setTypes(settings.enabledVehicleTypes);
    setPolicy(settings.policy);
    setReminders(settings.policy.reminderDays.join(', '));
    setError(null);
  };
  useEffect(reset, [settings]); // eslint-disable-line react-hooks/exhaustive-deps

  const parsedReminders = reminders
    .split(/[,\s]+/)
    .filter(Boolean)
    .map(Number);
  const dirty =
    JSON.stringify(types) !== JSON.stringify(settings.enabledVehicleTypes) ||
    JSON.stringify(policy) !== JSON.stringify(settings.policy) ||
    reminders.trim() !== settings.policy.reminderDays.join(', ');

  const setVehicleLevel = (type: VehicleType, c: ComplianceCategory, level: RequirementLevel) =>
    setPolicy((p) => ({ ...p, vehicleRequirements: { ...p.vehicleRequirements, [type]: { ...p.vehicleRequirements[type], [c]: level } } }));
  const setDriverLevel = (c: ComplianceCategory, level: RequirementLevel) => setPolicy((p) => ({ ...p, driverRequirements: { ...p.driverRequirements, [c]: level } }));

  const submit = () => {
    if (types.length === 0) return setError('Keep at least one vehicle category.');
    if (!Number.isInteger(policy.expiringWindowDays) || policy.expiringWindowDays < 1 || policy.expiringWindowDays > 180) return setError('The expiring window must be between 1 and 180 days.');
    if (parsedReminders.length === 0 || parsedReminders.some((d) => !Number.isInteger(d) || d < 0 || d > 365)) return setError('Reminder stages must be whole numbers of days between 0 and 365, separated by commas.');
    setError(null);
    const reminderDays = [...new Set(parsedReminders)].sort((a, b) => b - a);
    const ordered = VEHICLE_TYPES.filter((t) => types.includes(t));
    void save({ enabledVehicleTypes: ordered, policy: { ...policy, reminderDays } }, 'updated the compliance requirements and reminder rules', 'Compliance configuration saved');
  };

  const levelOf = (levels: Partial<Record<ComplianceCategory, RequirementLevel>>, c: ComplianceCategory): RequirementLevel => levels[c] ?? 'not_applicable';

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Vehicle categories" subtitle="Categories offered when adding or importing vehicles. Existing vehicles keep their category." />
        <CardBody className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {VEHICLE_TYPES.map((t) => (
            <Checkbox key={t} label={t} checked={types.includes(t)} disabled={!canManage} onChange={(e) => setTypes((cur) => (e.target.checked ? [...cur, t] : cur.filter((x) => x !== t)))} />
          ))}
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Compliance requirements"
          subtitle="The default requirement for each category of vehicle. Individual vehicles can override these on their compliance profile. Changes re-score every affected vehicle."
        />
        <CardBody className="overflow-x-auto p-0">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="border-b border-line bg-workspace text-left text-xs text-ink-secondary">
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Vehicle category
                </th>
                {VEHICLE_CATEGORIES.map((c) => (
                  <th key={c} scope="col" className="px-2 py-2.5 font-medium">
                    {COMPLIANCE_CATEGORY_LABEL[c]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {VEHICLE_TYPES.filter((t) => types.includes(t)).map((t) => (
                <tr key={t}>
                  <th scope="row" className="px-4 py-2 text-left font-medium text-ink">
                    {t}
                  </th>
                  {VEHICLE_CATEGORIES.map((c) => (
                    <td key={c} className="px-2 py-2">
                      <Select size="sm" aria-label={`${t}: ${COMPLIANCE_CATEGORY_LABEL[c]}`} value={levelOf(policy.vehicleRequirements[t], c)} disabled={!canManage} onChange={(e) => setVehicleLevel(t, c, e.target.value as RequirementLevel)} options={LEVEL_OPTIONS} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </CardBody>
        <CardBody className="border-t border-line">
          <h3 className="mb-3 text-sm font-semibold text-ink">Driver requirements</h3>
          <div className="grid gap-4 sm:grid-cols-3">
            {DRIVER_CATEGORIES.map((c) => (
              <FormField key={c} label={COMPLIANCE_CATEGORY_LABEL[c]}>
                {(ids) => <Select id={ids.id} size="sm" value={levelOf(policy.driverRequirements, c)} disabled={!canManage} onChange={(e) => setDriverLevel(c, e.target.value as RequirementLevel)} options={LEVEL_OPTIONS} />}
              </FormField>
            ))}
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Reminder rules" subtitle="When records count as expiring and when renewal reminders are raised." />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Expiring window (days)" hint="A valid record inside this window shows as Expiring.">
              {(ids) => (
                <Input id={ids.id} aria-describedby={ids.describedBy} type="number" min={1} max={180} value={policy.expiringWindowDays} disabled={!canManage} onChange={(e) => setPolicy((p) => ({ ...p, expiringWindowDays: Number(e.target.value) }))} />
              )}
            </FormField>
            <FormField label="Reminder stages (days before expiry)" hint="Comma-separated, e.g. 60, 30, 14, 7, 0. 0 is the expiry date.">
              {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} value={reminders} disabled={!canManage} onChange={(e) => setReminders(e.target.value)} />}
            </FormField>
          </div>
          <p className="text-xs text-ink-muted">
            Escalation and assignment rules are managed in{' '}
            <Link to={`${ROUTES.renewals}?tab=rules`} className="font-medium text-brand-secondary hover:underline">
              Renewals &amp; Alerts → Rules
            </Link>
            .
          </p>
        </CardBody>
      </Card>

      {error && (
        <p role="alert" className="text-sm font-medium text-danger-text">
          {error}
        </p>
      )}
      <SaveBar dirty={dirty} saving={saving} canManage={canManage} onSave={submit} onReset={reset} />
    </div>
  );
}

// ---------------------------------------------------------------------
// Document categories and retention
// ---------------------------------------------------------------------

const DOCUMENT_CATEGORIES = Object.keys(DOCUMENT_CATEGORY_LABEL) as DocumentCategory[];

function DocumentsTab({ settings, canManage }: { settings: OrganisationSettings; canManage: boolean }) {
  const { save, saving } = useSave();
  const [disabled, setDisabled] = useState<DocumentCategory[]>(settings.disabledDocumentCategories);
  const [retention, setRetention] = useState(settings.retention);
  const [error, setError] = useState<string | null>(null);
  const reset = () => {
    setDisabled(settings.disabledDocumentCategories);
    setRetention(settings.retention);
    setError(null);
  };
  useEffect(reset, [settings]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = JSON.stringify([...disabled].sort()) !== JSON.stringify([...settings.disabledDocumentCategories].sort()) || JSON.stringify(retention) !== JSON.stringify(settings.retention);

  const submit = () => {
    if (![retention.documentYears, retention.auditYears].every((y) => Number.isInteger(y) && y >= 1 && y <= 30)) return setError('Retention periods must be between 1 and 30 years.');
    setError(null);
    void save({ disabledDocumentCategories: disabled, retention }, 'updated the document categories and retention periods', 'Document settings saved');
  };

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Document categories" subtitle="Types offered when uploading documents. Switching one off does not remove documents already filed under it. “Other” is always available." />
        <CardBody className="grid gap-2 sm:grid-cols-2">
          {DOCUMENT_CATEGORIES.map((c) => (
            <Checkbox
              key={c}
              label={DOCUMENT_CATEGORY_LABEL[c]}
              checked={!disabled.includes(c)}
              disabled={!canManage || c === 'other'}
              onChange={(e) => setDisabled((cur) => (e.target.checked ? cur.filter((x) => x !== c) : [...cur, c]))}
            />
          ))}
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Retention" subtitle="How long CHENGETA keeps documents and audit history. Deleted documents are retained for this period before permanent removal." />
        <CardBody className="grid gap-4 sm:grid-cols-2">
          <FormField label="Documents (years)">
            {(ids) => <Input id={ids.id} type="number" min={1} max={30} value={retention.documentYears} disabled={!canManage} onChange={(e) => setRetention((r) => ({ ...r, documentYears: Number(e.target.value) }))} />}
          </FormField>
          <FormField label="Audit history (years)">
            {(ids) => <Input id={ids.id} type="number" min={1} max={30} value={retention.auditYears} disabled={!canManage} onChange={(e) => setRetention((r) => ({ ...r, auditYears: Number(e.target.value) }))} />}
          </FormField>
        </CardBody>
      </Card>
      {error && (
        <p role="alert" className="text-sm font-medium text-danger-text">
          {error}
        </p>
      )}
      <SaveBar dirty={dirty} saving={saving} canManage={canManage} onSave={submit} onReset={reset} />
    </div>
  );
}

// ---------------------------------------------------------------------
// Currency and notifications
// ---------------------------------------------------------------------

function PreferencesTab({ settings, canManage }: { settings: OrganisationSettings; canManage: boolean }) {
  const { save, saving } = useSave();
  const [currency, setCurrency] = useState(settings.currency);
  const [notifications, setNotifications] = useState(settings.notifications);
  const [error, setError] = useState<string | null>(null);
  const reset = () => {
    setCurrency(settings.currency);
    setNotifications(settings.notifications);
    setError(null);
  };
  useEffect(reset, [settings]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = JSON.stringify(currency) !== JSON.stringify(settings.currency) || JSON.stringify(notifications) !== JSON.stringify(settings.notifications);

  const toggleCurrency = (c: Currency, on: boolean) => setCurrency((cur) => ({ ...cur, enabled: on ? CURRENCIES.filter((x) => x === c || cur.enabled.includes(x)) : cur.enabled.filter((x) => x !== c) }));
  const submit = () => {
    if (currency.enabled.length === 0) return setError('Enable at least one currency.');
    if (!currency.enabled.includes(currency.default)) return setError('The default currency must be one of the enabled currencies.');
    if (!notifications.channels.in_app) return setError('In-app notifications cannot be switched off: they are the record of every alert.');
    setError(null);
    void save({ currency, notifications }, 'updated the currency and notification preferences', 'Preferences saved');
  };

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Currencies" subtitle="Currencies used on compliance costs, tolls and finance records. USD and ZWG amounts are always reported separately and never added together without a recorded exchange rate." />
        <CardBody className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <p className="text-xs font-medium text-ink">Enabled currencies</p>
            {CURRENCIES.map((c) => (
              <Checkbox key={c} label={c === 'USD' ? 'USD — United States dollar' : 'ZWG — Zimbabwe Gold'} checked={currency.enabled.includes(c)} disabled={!canManage} onChange={(e) => toggleCurrency(c, e.target.checked)} />
            ))}
          </div>
          <FormField label="Default currency for new records">
            {(ids) => <Select id={ids.id} value={currency.default} disabled={!canManage} onChange={(e) => setCurrency((cur) => ({ ...cur, default: e.target.value as Currency }))} options={CURRENCIES.map((c) => ({ value: c, label: c }))} />}
          </FormField>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Notification preferences" subtitle="Channels used for renewal reminders and escalations." />
        <CardBody className="space-y-3">
          {(Object.keys(CHANNEL_LABEL) as NotificationChannel[]).map((ch) => (
            <div key={ch} className="flex flex-wrap items-center justify-between gap-2">
              <Checkbox label={CHANNEL_LABEL[ch]} checked={notifications.channels[ch]} disabled={!canManage || ch === 'in_app'} onChange={(e) => setNotifications((n) => ({ ...n, channels: { ...n.channels, [ch]: e.target.checked } }))} />
              {ch !== 'in_app' && <Badge tone="outline">No provider connected — messages are logged, not sent</Badge>}
            </div>
          ))}
          <Checkbox label="Send each user a daily digest of their open alerts" checked={notifications.dailyDigest} disabled={!canManage} onChange={(e) => setNotifications((n) => ({ ...n, dailyDigest: e.target.checked }))} />
          <p className="text-xs text-ink-muted">
            Email, SMS and WhatsApp delivery starts once a provider is connected in{' '}
            <Link to={ROUTES.integrations} className="font-medium text-brand-secondary hover:underline">
              Integrations
            </Link>
            . Until then, CHENGETA records what would have been sent in the notification log and never reports a message as delivered.
          </p>
        </CardBody>
      </Card>
      {error && (
        <p role="alert" className="text-sm font-medium text-danger-text">
          {error}
        </p>
      )}
      <SaveBar dirty={dirty} saving={saving} canManage={canManage} onSave={submit} onReset={reset} />
    </div>
  );
}

// ---------------------------------------------------------------------
// Support access
// ---------------------------------------------------------------------

function DecideRequest({ request }: { request: SupportAccessRequest }) {
  const decide = useDecideSupportAccess();
  const { notify } = useToast();
  const [hours, setHours] = useState('4');
  const [scope, setScope] = useState<SupportAccessScope>('metadata');
  const run = async (decision: 'grant' | 'decline') => {
    try {
      await decide.mutateAsync({ requestId: request.id, decision, hours: Number(hours), scope });
      notify({ tone: 'success', title: decision === 'grant' ? 'Access granted' : 'Request declined', description: decision === 'grant' ? `${request.requestedBy} has read-only access for ${hours} hour${hours === '1' ? '' : 's'}.` : undefined });
    } catch (e) {
      notify({ tone: 'error', title: 'Could not record the decision', description: errorMessage(e) });
    }
  };
  return (
    <li className="space-y-3 rounded-md border border-warning/40 bg-warning-soft/50 p-4">
      <div>
        <p className="text-sm font-semibold text-ink">{request.requestedBy} · CHENGETA support</p>
        <p className="text-xs text-ink-muted">Requested {formatDateTime(request.at)}</p>
        <p className="mt-2 text-sm text-ink-secondary">“{request.reason}”</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-[140px_1fr_auto]">
        <FormField label="Duration">
          {(ids) => <Select id={ids.id} size="sm" value={hours} onChange={(e) => setHours(e.target.value)} options={['1', '4', '8', '24', '72'].map((h) => ({ value: h, label: `${h} hour${h === '1' ? '' : 's'}` }))} />}
        </FormField>
        <FormField label="What they may see">
          {(ids) => (
            <Select
              id={ids.id}
              size="sm"
              value={scope}
              onChange={(e) => setScope(e.target.value as SupportAccessScope)}
              options={[
                { value: 'metadata', label: 'Records only — no document files' },
                { value: 'metadata_and_documents', label: 'Records and document files' },
              ]}
            />
          )}
        </FormField>
        <div className="flex items-end gap-2">
          <Button size="sm" variant="secondary" disabled={decide.isPending} onClick={() => void run('decline')}>
            Decline
          </Button>
          <Button size="sm" loading={decide.isPending} onClick={() => void run('grant')}>
            Grant
          </Button>
        </div>
      </div>
    </li>
  );
}

function SupportAccessTab({ settings }: { settings: OrganisationSettings }) {
  const access = useSupportAccess(true);
  const revoke = useRevokeSupportAccess();
  const { save, saving } = useSave();
  const { notify } = useToast();
  const [revoking, setRevoking] = useState<string | null>(null);
  if (access.isLoading) return <PageSkeleton />;
  if (access.isError) return <ErrorState message={errorMessage(access.error)} onRetry={() => void access.refetch()} />;
  const data = access.data!;
  const now = Date.now();
  const pending = data.requests.filter((r) => r.status === 'pending');
  const active = data.grants.filter((g) => !g.revokedAt && new Date(g.expiresAt).getTime() > now);
  const past = data.grants.filter((g) => !active.includes(g));

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="CHENGETA support access" subtitle="CHENGETA staff cannot see your vehicles, drivers or documents unless an administrator here grants time-limited, read-only access. Every grant and every use is recorded in your audit log." />
        <CardBody className="space-y-3">
          <Checkbox
            label="Allow CHENGETA support to request access"
            checked={settings.allowSupportAccessRequests}
            disabled={saving}
            onChange={(e) => void save({ allowSupportAccessRequests: e.target.checked }, e.target.checked ? 'allowed CHENGETA support access requests' : 'stopped CHENGETA support access requests', 'Support access preference saved')}
          />
          <p className="text-xs text-ink-muted">Turning this off stops new requests. It does not end access already granted; revoke that below.</p>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Pending requests" />
        <CardBody>
          {pending.length === 0 ? <p className="text-sm text-ink-muted">No pending requests.</p> : <ul className="space-y-3">{pending.map((r) => <DecideRequest key={r.id} request={r} />)}</ul>}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Active access" />
        <CardBody>
          {active.length === 0 ? (
            <p className="text-sm text-ink-muted">Nobody from CHENGETA has access to your organisation.</p>
          ) : (
            <ul className="divide-y divide-line">
              {active.map((g) => (
                <li key={g.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div>
                    <p className="text-sm font-medium text-ink">
                      {g.platformUser} <Badge tone="warning">{g.scope === 'metadata' ? 'Records only' : 'Records and documents'}</Badge>
                    </p>
                    <p className="text-xs text-ink-muted">
                      Granted by {g.grantedBy} · expires {formatDateTime(g.expiresAt)}
                    </p>
                  </div>
                  <Button size="sm" variant="danger" onClick={() => setRevoking(g.id)}>
                    Revoke now
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      {(past.length > 0 || data.requests.some((r) => r.status === 'declined')) && (
        <Card>
          <CardHeader title="History" />
          <CardBody>
            <ul className="space-y-2 text-sm">
              {past.map((g) => (
                <li key={g.id} className="text-ink-secondary">
                  {g.platformUser} · {g.scope === 'metadata' ? 'records only' : 'records and documents'} · granted {formatDateTime(g.createdAt)} by {g.grantedBy} · {g.revokedAt ? `revoked ${formatDateTime(g.revokedAt)}` : `expired ${formatDateTime(g.expiresAt)}`}
                </li>
              ))}
              {data.requests
                .filter((r) => r.status === 'declined')
                .map((r) => (
                  <li key={r.id} className="text-ink-secondary">
                    {r.requestedBy} · request declined {r.decidedAt ? formatDateTime(r.decidedAt) : ''} by {r.decidedBy}
                  </li>
                ))}
            </ul>
          </CardBody>
        </Card>
      )}

      <ConfirmDialog
        open={!!revoking}
        title="Revoke support access?"
        message="CHENGETA support loses access immediately."
        confirmLabel="Revoke access"
        tone="danger"
        loading={revoke.isPending}
        onCancel={() => setRevoking(null)}
        onConfirm={async () => {
          try {
            await revoke.mutateAsync(revoking!);
            notify({ tone: 'success', title: 'Access revoked' });
          } catch (e) {
            notify({ tone: 'error', title: 'Could not revoke access', description: errorMessage(e) });
          }
          setRevoking(null);
        }}
      />
    </div>
  );
}

// ---------------------------------------------------------------------

export default function OrganisationSettingsPage() {
  const settings = useSettings();
  const canManage = usePermission('settings:manage');
  const { user } = useAuth();
  const isOrgAdmin = user?.role === 'organisation_admin';
  const tabs = TABS.filter((t) => t !== 'support-access' || isOrgAdmin);
  const [tab, setTab] = useTabParam<Tab>(tabs, 'business');

  let body: ReactNode;
  if (settings.isLoading) body = <PageSkeleton />;
  else if (settings.isError) body = <ErrorState message={errorMessage(settings.error)} onRetry={() => void settings.refetch()} />;
  else if (!settings.data) body = <EmptyState title="No settings" />;
  else {
    const s = settings.data;
    body = (
      <div id={`${tab}-panel`} role="tabpanel">
        {tab === 'business' && <BusinessTab settings={s} canManage={canManage} />}
        {tab === 'structure' && <StructureTab settings={s} canManage={canManage} />}
        {tab === 'compliance' && <ComplianceTab settings={s} canManage={canManage} />}
        {tab === 'documents' && <DocumentsTab settings={s} canManage={canManage} />}
        {tab === 'preferences' && <PreferencesTab settings={s} canManage={canManage} />}
        {tab === 'support-access' && isOrgAdmin && <SupportAccessTab settings={s} />}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Organisation Settings"
        description={settings.data ? `Last changed ${formatDateTime(settings.data.updatedAt)} by ${settings.data.updatedBy}.` : 'Business details, structure, compliance rules and preferences.'}
        actions={
          canManage && (
            <Link to={ROUTES.onboarding} className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-secondary hover:underline">
              <ShieldCheck className="h-4 w-4" aria-hidden /> Onboarding checklist <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          )
        }
      />
      <Tabs
        label="Settings sections"
        value={tab}
        onChange={setTab}
        items={tabs.map((t) => ({
          value: t,
          label: { business: 'Business details', structure: 'Departments & branches', compliance: 'Compliance & reminders', documents: 'Documents', preferences: 'Currency & notifications', 'support-access': 'Support access' }[t],
        }))}
      />
      {body}
    </div>
  );
}
