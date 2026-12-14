import { useState } from 'react';
import { Link } from 'react-router';
import { History, Power, RefreshCw, Settings2 } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { StatTile } from '@/components/ui/StatTile';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Skeleton } from '@/components/ui/Skeleton';
import { FormField } from '@/components/forms/FormField';
import { Input } from '@/components/forms/Input';
import { useToast } from '@/components/feedback/ToastProvider';
import { useConfigureIntegration, useIntegrations, useSetIntegrationEnabled, useSyncIntegration } from '@/hooks/useOperationsQueries';
import { usePermission } from '@/hooks/usePermission';
import { INTEGRATION_CATEGORY_LABEL, INTEGRATION_STATUS_LABEL, INTEGRATION_STATUS_TONE } from '@/constants/operationsLabels';
import { ROUTES } from '@/constants/routes';
import { errorMessage } from '@/services/api/errors';
import { isDemonstrationMode } from '@/config/env';
import { formatDateTime } from '@/utils/format';
import type { Integration, IntegrationAuthType, IntegrationCategory, IntegrationStatus } from '@/types/integrations';
import { RegulatoryNotice } from '@/features/operations/components/RegulatoryNotice';

const CATEGORY_ORDER: IntegrationCategory[] = ['government_records', 'tolls_payments', 'insurance', 'messaging', 'payments'];

const AUTH_LABEL: Record<IntegrationAuthType, string> = {
  api_key: 'API key',
  oauth2: 'OAuth 2.0',
  basic: 'Username and password',
  certificate: 'Client certificate issued by the provider',
  none: 'None',
};

const SECRET_LABEL: Record<IntegrationAuthType, string> = {
  api_key: 'API key',
  oauth2: 'Client secret',
  basic: 'Password',
  certificate: 'Certificate passphrase',
  none: 'Secret',
};

/** Where the same work is done by hand while the integration is not connected. */
const MANUAL_FALLBACK: Record<string, { label: string; to: string }> = {
  zinara_records: { label: 'Record licences and road user charges manually', to: ROUTES.zinara },
  vid_bookings: { label: 'Record bookings and outcomes manually', to: ROUTES.inspections },
  icecash: { label: 'Import a transaction statement (CSV)', to: `${ROUTES.tolls}?tab=import` },
  insurer_feed: { label: 'Record policies and claims manually', to: ROUTES.insurance },
  broker_feed: { label: 'Record policies manually', to: ROUTES.insurance },
  email: { label: 'In-app notifications and the notification log', to: `${ROUTES.renewals}?tab=log` },
  sms: { label: 'In-app notifications and the notification log', to: `${ROUTES.renewals}?tab=log` },
  whatsapp: { label: 'In-app notifications and the notification log', to: `${ROUTES.renewals}?tab=log` },
};

const CONFIG_FIELDS: { key: string; label: string; hint: string; messaging?: boolean }[] = [
  { key: 'endpoint', label: 'Service address', hint: 'The HTTPS address supplied by the provider.' },
  { key: 'accountId', label: 'Account or client identifier', hint: 'Not secret. Issued by the provider.' },
  { key: 'sender', label: 'Sender name or number', hint: 'The approved sender shown to recipients.', messaging: true },
];

function ConfigureModal({ integration, onClose }: { integration: Integration; onClose: () => void }) {
  const configure = useConfigureIntegration();
  const { notify } = useToast();
  const fields = CONFIG_FIELDS.filter((f) => !f.messaging || integration.category === 'messaging');
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(fields.map((f) => [f.key, integration.config[f.key] ?? ''])));
  const [secret, setSecret] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const submit = async () => {
    const next: Record<string, string> = {};
    const endpoint = values.endpoint?.trim() ?? '';
    if (!endpoint) next.endpoint = 'Enter the service address.';
    else if (!/^https:\/\/[^\s/$.?#].[^\s]*$/i.test(endpoint)) next.endpoint = 'Use an address that starts with https://.';
    if (!values.accountId?.trim()) next.accountId = 'Enter the account or client identifier.';
    if (integration.authType !== 'none' && !integration.secretConfigured && !secret) next.secret = `Enter the ${SECRET_LABEL[integration.authType].toLowerCase()}.`;
    setErrors(next);
    if (Object.keys(next).length) return;
    const config = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v));
    try {
      await configure.mutateAsync({ id: integration.id, input: { config, secret: secret || undefined } });
      setSecret('');
      notify({ tone: 'success', title: 'Configuration saved', description: 'The connection is pending authorisation until the provider verifies it.' });
      onClose();
    } catch (e) {
      setFormError(errorMessage(e));
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={`Configure ${integration.name}`}
      description="Settings are checked with the provider on the server. Nothing is shown as connected until that check succeeds."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={configure.isPending} onClick={() => void submit()}>
            Save configuration
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {integration.requiresAuthorisation && (
          <RegulatoryNotice>
            {integration.provider} must grant your organisation authorised access first. Enter only credentials the provider issued to your organisation.
          </RegulatoryNotice>
        )}
        {formError && <p className="rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-xs text-danger">{formError}</p>}
        {fields.map((f) => (
          <FormField key={f.key} label={f.label} hint={f.hint} required={f.key !== 'sender'} error={errors[f.key]}>
            {(ids) => (
              <Input
                id={ids.id}
                aria-describedby={ids.describedBy}
                invalid={ids.invalid}
                value={values[f.key] ?? ''}
                onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                maxLength={300}
                placeholder={f.key === 'endpoint' ? 'https://' : undefined}
              />
            )}
          </FormField>
        ))}
        {integration.authType !== 'none' && (
          <FormField
            label={SECRET_LABEL[integration.authType]}
            required={!integration.secretConfigured}
            hint={integration.secretConfigured ? 'A secret is already stored. Leave blank to keep it.' : 'Sent once to the server and stored encrypted. It is never shown again.'}
            error={errors.secret}
          >
            {(ids) => (
              <Input
                id={ids.id}
                aria-describedby={ids.describedBy}
                invalid={ids.invalid}
                type="password"
                autoComplete="new-password"
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
                maxLength={500}
              />
            )}
          </FormField>
        )}
      </div>
    </Modal>
  );
}

function HistoryModal({ integration, onClose }: { integration: Integration; onClose: () => void }) {
  return (
    <Modal open onClose={onClose} title={`${integration.name}: activity`} description="Configuration changes and synchronisation attempts." footer={<Button variant="secondary" onClick={onClose}>Close</Button>}>
      {integration.syncHistory.length === 0 ? (
        <p className="text-sm text-ink-secondary">No activity yet.</p>
      ) : (
        <ol className="divide-y divide-line">
          {integration.syncHistory.map((h) => (
            <li key={h.id} className="py-2.5 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={h.outcome === 'success' ? 'success' : h.outcome === 'failed' ? 'danger' : 'neutral'}>{h.outcome === 'success' ? 'Succeeded' : h.outcome === 'failed' ? 'Failed' : 'No data exchanged'}</Badge>
                <span className="text-2xs text-ink-secondary">
                  {formatDateTime(h.at)} · {h.actor}
                </span>
              </div>
              <p className="mt-1 text-xs text-ink">{h.message}</p>
            </li>
          ))}
        </ol>
      )}
    </Modal>
  );
}

function IntegrationCard({ integration: i, canManage, onConfigure, onHistory, onToggle }: { integration: Integration; canManage: boolean; onConfigure: () => void; onHistory: () => void; onToggle: () => void }) {
  const sync = useSyncIntegration();
  const { notify } = useToast();
  const fallback = MANUAL_FALLBACK[i.key];
  const canSync = i.status !== 'not_configured' && i.status !== 'disabled';

  const runSync = async () => {
    try {
      const r = await sync.mutateAsync(i.id);
      const last = r.syncHistory[0];
      notify({ tone: r.status === 'sync_error' ? 'error' : 'info', title: r.status === 'sync_error' ? 'Synchronisation failed' : 'No data exchanged', description: last?.message });
    } catch (e) {
      notify({ tone: 'error', title: 'Could not synchronise', description: errorMessage(e) });
    }
  };

  return (
    <li className="flex flex-col rounded-card border border-line bg-white p-4 shadow-card" aria-label={i.name}>
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-ink">{i.name}</h3>
          <p className="text-2xs text-ink-secondary">{i.provider}</p>
        </div>
        <Badge tone={INTEGRATION_STATUS_TONE[i.status]} dot>
          {INTEGRATION_STATUS_LABEL[i.status]}
        </Badge>
      </div>
      <p className="mt-2 text-xs text-ink-secondary">{i.description}</p>
      <dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-1.5 text-2xs sm:grid-cols-2">
        <div>
          <dt className="text-ink-tertiary">Authentication</dt>
          <dd className="text-ink">{AUTH_LABEL[i.authType]}</dd>
        </div>
        <div>
          <dt className="text-ink-tertiary">Credentials</dt>
          <dd className="text-ink">{i.secretConfigured ? 'Stored on the server' : 'None stored'}</dd>
        </div>
        <div>
          <dt className="text-ink-tertiary">Provider authorisation</dt>
          <dd className="text-ink">{i.requiresAuthorisation ? 'Required' : 'Not required'}</dd>
        </div>
        <div>
          <dt className="text-ink-tertiary">Last synchronisation</dt>
          <dd className="text-ink">{i.lastSyncAt ? formatDateTime(i.lastSyncAt) : 'Never'}</dd>
        </div>
      </dl>
      {i.capabilities.length > 0 && (
        <p className="mt-2 text-2xs text-ink-secondary">
          <span className="text-ink-tertiary">When connected: </span>
          {i.capabilities.join(' · ')}
        </p>
      )}
      {i.lastError && <p className="mt-2 rounded-md border border-danger/30 bg-danger-soft px-2.5 py-1.5 text-2xs text-danger">{i.lastError}</p>}
      {fallback && i.status !== 'connected' && (
        <p className="mt-2 text-2xs text-ink-secondary">
          Until connected:{' '}
          <Link to={fallback.to} className="font-medium text-brand hover:underline">
            {fallback.label}
          </Link>
        </p>
      )}
      <div className="mt-auto flex flex-wrap gap-2 pt-3">
        {canManage && (
          <>
            <Button size="sm" variant="secondary" leadingIcon={<Settings2 className="h-3.5 w-3.5" />} onClick={onConfigure} disabled={i.status === 'disabled'} aria-label={`Configure ${i.name}`}>
              Configure
            </Button>
            <Button size="sm" variant="secondary" leadingIcon={<RefreshCw className="h-3.5 w-3.5" />} onClick={() => void runSync()} loading={sync.isPending} disabled={!canSync} aria-label={`Synchronise ${i.name}`}>
              Sync now
            </Button>
            <Button size="sm" variant="ghost" leadingIcon={<Power className="h-3.5 w-3.5" />} onClick={onToggle} aria-label={`${i.status === 'disabled' ? 'Enable' : 'Disable'} ${i.name}`}>
              {i.status === 'disabled' ? 'Enable' : 'Disable'}
            </Button>
          </>
        )}
        <Button size="sm" variant="ghost" leadingIcon={<History className="h-3.5 w-3.5" />} onClick={onHistory} aria-label={`Activity for ${i.name}`}>
          Activity
        </Button>
      </div>
    </li>
  );
}

const SUMMARY: { status: IntegrationStatus; tone: 'brand' | 'warning' | 'danger' | 'success' | 'neutral' }[] = [
  { status: 'connected', tone: 'success' },
  { status: 'demonstration', tone: 'warning' },
  { status: 'pending_authorisation', tone: 'brand' },
  { status: 'sync_error', tone: 'danger' },
  { status: 'not_configured', tone: 'neutral' },
];

export default function IntegrationsPage() {
  const q = useIntegrations();
  const canManage = usePermission('integrations:manage');
  const setEnabled = useSetIntegrationEnabled();
  const { notify } = useToast();
  const [configuring, setConfiguring] = useState<Integration | null>(null);
  const [history, setHistory] = useState<Integration | null>(null);
  const [toggling, setToggling] = useState<Integration | null>(null);
  const [filter, setFilter] = useState<IntegrationStatus | null>(null);

  const list = q.data ?? [];
  const shown = filter ? list.filter((i) => i.status === filter) : list;
  // Keep modals in step with refreshed data.
  const current = (i: Integration | null) => (i ? (list.find((x) => x.id === i.id) ?? i) : null);
  const historyItem = current(history);

  const toggle = async () => {
    if (!toggling) return;
    const enable = toggling.status === 'disabled';
    try {
      await setEnabled.mutateAsync({ id: toggling.id, enabled: enable });
      notify({ tone: 'success', title: enable ? 'Integration enabled' : 'Integration disabled', description: toggling.name });
    } catch (e) {
      notify({ tone: 'error', title: 'Could not change the integration', description: errorMessage(e) });
    }
    setToggling(null);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Integrations"
        description="Connections to providers your organisation is authorised to use, and the manual workflows that stand in until each one is connected."
      />
      <RegulatoryNotice>
        A connection shows as Connected only after the provider has verified it on the server. CHENGETA has no direct link to government systems unless the authority grants your organisation access.
        {isDemonstrationMode && ' This is a demonstration environment: no provider is contacted, so nothing here can become Connected.'}
      </RegulatoryNotice>

      {q.isLoading ? (
        <Skeleton className="h-64 w-full" />
      ) : q.error ? (
        <ErrorState title="Integrations could not be loaded" message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {SUMMARY.map((s) => (
              <StatTile
                key={s.status}
                label={INTEGRATION_STATUS_LABEL[s.status]}
                value={list.filter((i) => i.status === s.status).length}
                tone={s.tone}
                active={filter === s.status}
                onClick={() => setFilter((f) => (f === s.status ? null : s.status))}
              />
            ))}
          </div>
          {filter && (
            <p className="text-xs text-ink-secondary">
              Showing {INTEGRATION_STATUS_LABEL[filter].toLowerCase()} integrations.{' '}
              <button type="button" className="font-medium text-brand hover:underline" onClick={() => setFilter(null)}>
                Show all
              </button>
            </p>
          )}
          {shown.length === 0 ? (
            <Card>
              <CardBody>
                <EmptyState title="No integrations with this status" description="Choose another status or show all integrations." />
              </CardBody>
            </Card>
          ) : (
            CATEGORY_ORDER.filter((c) => shown.some((i) => i.category === c)).map((c) => (
              <Card key={c}>
                <CardHeader title={INTEGRATION_CATEGORY_LABEL[c]} />
                <CardBody>
                  <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                    {shown
                      .filter((i) => i.category === c)
                      .map((i) => (
                        <IntegrationCard key={i.id} integration={i} canManage={canManage} onConfigure={() => setConfiguring(i)} onHistory={() => setHistory(i)} onToggle={() => setToggling(i)} />
                      ))}
                  </ul>
                </CardBody>
              </Card>
            ))
          )}
        </>
      )}

      {configuring && <ConfigureModal key={configuring.id} integration={current(configuring) ?? configuring} onClose={() => setConfiguring(null)} />}
      {historyItem && <HistoryModal integration={historyItem} onClose={() => setHistory(null)} />}
      <ConfirmDialog
        open={!!toggling}
        title={toggling?.status === 'disabled' ? 'Enable integration' : 'Disable integration'}
        message={
          toggling?.status === 'disabled'
            ? `${toggling.name} will return to its previous configuration state.`
            : `No data will be exchanged with ${toggling?.provider ?? 'the provider'} while disabled, and its notifications will be logged as disabled.`
        }
        confirmLabel={toggling?.status === 'disabled' ? 'Enable' : 'Disable'}
        tone={toggling?.status === 'disabled' ? 'primary' : 'danger'}
        loading={setEnabled.isPending}
        onConfirm={() => void toggle()}
        onCancel={() => setToggling(null)}
      />
    </div>
  );
}
