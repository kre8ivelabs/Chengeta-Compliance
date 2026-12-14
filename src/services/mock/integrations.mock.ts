/**
 * Demonstration integration registry. No external system is contacted:
 * there is no backend in demonstration mode, so nothing can become Connected.
 * Configuring an integration records the request and leaves it pending.
 */
import type { NotificationChannel } from '@/domain/alerts';
import type { Integration, IntegrationConfigInput, IntegrationStatus } from '@/types/integrations';
import { ApiError } from '@/services/api/errors';
import { mockDelay } from './delay';
import { currentActor, getDataset, newId, recordAudit, requirePermission } from './db';
import { assertModule } from './platformStore';

type Template = Omit<Integration, 'id' | 'organisationId' | 'status' | 'config' | 'secretConfigured' | 'lastSyncAt' | 'lastError' | 'syncHistory' | 'updatedAt' | 'updatedBy'> & {
  initialStatus: IntegrationStatus;
};

const TEMPLATES: Template[] = [
  {
    key: 'zinara_records',
    name: 'ZINARA licence and road user charge records',
    provider: 'ZINARA',
    category: 'government_records',
    description: 'Would read licence and road user charge status for the organisation’s own vehicles. Requires access authorised by ZINARA; none is in place.',
    capabilities: ['Look up licence expiry by registration', 'Import payment references'],
    authType: 'certificate',
    requiresAuthorisation: true,
    initialStatus: 'not_configured',
  },
  {
    key: 'vid_bookings',
    name: 'VID inspection bookings',
    provider: 'Vehicle Inspection Department',
    category: 'government_records',
    description: 'Would read booking confirmations and outcomes. Requires access authorised by VID; none is in place. Outcomes are captured manually.',
    capabilities: ['Booking confirmation lookup', 'Outcome lookup'],
    authType: 'certificate',
    requiresAuthorisation: true,
    initialStatus: 'not_configured',
  },
  {
    key: 'icecash',
    name: 'ICEcash toll and fleet account',
    provider: 'ICEcash',
    category: 'tolls_payments',
    description: 'Would import toll transactions for the organisation’s account. The transactions shown now are demonstration data. Balances are never shown unless supplied by a connected account.',
    capabilities: ['Import toll transactions', 'Read card list'],
    authType: 'api_key',
    requiresAuthorisation: true,
    initialStatus: 'demonstration',
  },
  {
    key: 'insurer_feed',
    name: 'Insurer policy and claims feed',
    provider: 'Insurer (to be selected)',
    category: 'insurance',
    description: 'Would receive policy renewals and claim status from a participating insurer.',
    capabilities: ['Policy renewal notices', 'Claim status updates'],
    authType: 'api_key',
    requiresAuthorisation: true,
    initialStatus: 'not_configured',
  },
  {
    key: 'broker_feed',
    name: 'Broker schedule import',
    provider: 'Broker (to be selected)',
    category: 'insurance',
    description: 'Would import the fleet schedule from the organisation’s broker.',
    capabilities: ['Fleet schedule import'],
    authType: 'api_key',
    requiresAuthorisation: true,
    initialStatus: 'not_configured',
  },
  {
    key: 'payment_gateway',
    name: 'Subscription payment gateway',
    provider: 'Payment provider (to be selected)',
    category: 'payments',
    description: 'Would let the organisation pay CHENGETA subscription invoices through a licensed provider. CHENGETA never holds customer funds.',
    capabilities: ['Hosted payment page', 'Payment confirmation callback'],
    authType: 'api_key',
    requiresAuthorisation: true,
    initialStatus: 'not_configured',
  },
  {
    key: 'email',
    name: 'Email notifications',
    provider: 'SMTP or email API',
    category: 'messaging',
    channel: 'email',
    description: 'Sends alert emails. Until configured, email notifications are logged as not sent.',
    capabilities: ['Alert emails', 'Daily digest'],
    authType: 'basic',
    requiresAuthorisation: false,
    initialStatus: 'not_configured',
  },
  {
    key: 'sms',
    name: 'SMS notifications',
    provider: 'SMS gateway',
    category: 'messaging',
    channel: 'sms',
    description: 'Sends critical alerts by SMS. Until configured, SMS notifications are logged as not sent.',
    capabilities: ['Critical alert SMS'],
    authType: 'api_key',
    requiresAuthorisation: false,
    initialStatus: 'not_configured',
  },
  {
    key: 'whatsapp',
    name: 'WhatsApp notifications',
    provider: 'WhatsApp Business Platform',
    category: 'messaging',
    channel: 'whatsapp',
    description: 'Sends alerts by WhatsApp using approved message templates. Until configured, WhatsApp notifications are logged as not sent.',
    capabilities: ['Template alert messages'],
    authType: 'oauth2',
    requiresAuthorisation: true,
    initialStatus: 'not_configured',
  },
];

export function integrationsOf(orgId: string): Integration[] {
  const ds = getDataset(orgId);
  let list = ds.integrations;
  if (!list) {
    const at = new Date().toISOString();
    list = TEMPLATES.map(({ initialStatus, ...t }) => ({
      ...t,
      id: `int-${orgId.slice(-4)}-${t.key}`,
      organisationId: orgId,
      status: initialStatus,
      config: {},
      secretConfigured: false,
      lastSyncAt: null,
      lastError: null,
      syncHistory: [],
      updatedAt: at,
      updatedBy: 'System',
    }));
    ds.integrations = list;
  }
  return list;
}

export function channelProviderStatus(orgId: string, channel: NotificationChannel): IntegrationStatus | 'built_in' {
  if (channel === 'in_app') return 'built_in';
  return integrationsOf(orgId).find((i) => i.channel === channel)?.status ?? 'not_configured';
}

function find(orgId: string, id: string): Integration {
  const i = integrationsOf(orgId).find((x) => x.id === id);
  if (!i) throw new ApiError(404, { code: 'not_found', message: 'Integration was not found.' });
  return i;
}

const clone = (i: Integration): Integration => ({ ...i, config: { ...i.config }, syncHistory: i.syncHistory.map((h) => ({ ...h })), capabilities: [...i.capabilities] });

export const mockIntegrationService = {
  async list(orgId: string): Promise<Integration[]> {
    return mockDelay(integrationsOf(orgId).map(clone), 200);
  },
  async configure(orgId: string, id: string, input: IntegrationConfigInput): Promise<Integration> {
    assertModule(orgId, 'integrations');
    requirePermission('integrations:manage');
    const i = find(orgId, id);
    for (const [k, v] of Object.entries(input.config)) {
      if (v.length > 300) throw new ApiError(422, { code: 'validation_error', message: `${k} is too long.` });
      if (/(secret|password|token|key)/i.test(k)) throw new ApiError(422, { code: 'validation_error', message: 'Secrets go in the secret field, which is stored server-side only.' });
    }
    i.config = { ...input.config };
    if (input.secret) i.secretConfigured = true; // The value itself is discarded: the browser never keeps secrets.
    if (i.status !== 'disabled') i.status = 'pending_authorisation';
    i.lastError = null;
    i.updatedAt = new Date().toISOString();
    i.updatedBy = currentActor().name;
    i.syncHistory.unshift({ id: newId('syn'), at: i.updatedAt, actor: i.updatedBy, outcome: 'skipped', message: 'Configuration saved. Verification with the provider runs on the backend; demonstration mode has no backend, so the connection stays pending.' });
    recordAudit(orgId, { entity: 'integration', entityId: i.id, vehicleId: null, driverId: null, action: 'integration_updated', summary: `updated the configuration of ${i.name}.` });
    return mockDelay(clone(i), 300);
  },
  async sync(orgId: string, id: string): Promise<Integration> {
    assertModule(orgId, 'integrations');
    requirePermission('integrations:manage');
    const i = find(orgId, id);
    const at = new Date().toISOString();
    const actor = currentActor().name;
    if (i.status === 'disabled') throw new ApiError(409, { code: 'conflict', message: 'Enable the integration before synchronising.' });
    if (i.status === 'not_configured') throw new ApiError(409, { code: 'conflict', message: 'Configure the integration before synchronising.' });
    if (i.status === 'demonstration') {
      i.syncHistory.unshift({ id: newId('syn'), at, actor, outcome: 'skipped', message: 'Demonstration mode: no provider was contacted. Existing demonstration data is unchanged.' });
    } else {
      i.status = 'sync_error';
      i.lastError = 'No backend is available in demonstration mode, so the provider could not be reached.';
      i.syncHistory.unshift({ id: newId('syn'), at, actor, outcome: 'failed', message: i.lastError });
    }
    i.lastSyncAt = at;
    i.updatedAt = at;
    recordAudit(orgId, { entity: 'integration', entityId: i.id, vehicleId: null, driverId: null, action: 'integration_synced', summary: `requested a synchronisation of ${i.name}.` });
    return mockDelay(clone(i), 400);
  },
  async setEnabled(orgId: string, id: string, enabled: boolean): Promise<Integration> {
    assertModule(orgId, 'integrations');
    requirePermission('integrations:manage');
    const i = find(orgId, id);
    const at = new Date().toISOString();
    if (!enabled) i.status = 'disabled';
    else i.status = i.key === 'icecash' && !i.secretConfigured ? 'demonstration' : i.secretConfigured || Object.keys(i.config).length ? 'pending_authorisation' : 'not_configured';
    i.updatedAt = at;
    i.updatedBy = currentActor().name;
    i.syncHistory.unshift({ id: newId('syn'), at, actor: i.updatedBy, outcome: 'skipped', message: enabled ? 'Integration enabled.' : 'Integration disabled. No data is exchanged.' });
    recordAudit(orgId, { entity: 'integration', entityId: i.id, vehicleId: null, driverId: null, action: 'integration_updated', summary: `${enabled ? 'enabled' : 'disabled'} ${i.name}.` });
    return mockDelay(clone(i), 250);
  },
};
