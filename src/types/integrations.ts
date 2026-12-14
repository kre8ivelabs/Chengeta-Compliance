/**
 * External integrations. A connection is shown as Connected only when the
 * backend has verified it with the provider. Demonstration data is labelled
 * as such and is never presented as live.
 */
import type { NotificationChannel } from '../domain/alerts';

export type IntegrationStatus = 'not_configured' | 'demonstration' | 'pending_authorisation' | 'connected' | 'sync_error' | 'disabled';

export type IntegrationCategory = 'government_records' | 'tolls_payments' | 'insurance' | 'payments' | 'messaging';

export type IntegrationAuthType = 'api_key' | 'oauth2' | 'basic' | 'certificate' | 'none';

export interface SyncHistoryEntry {
  id: string;
  at: string;
  actor: string;
  outcome: 'success' | 'failed' | 'skipped';
  message: string;
  recordsProcessed?: number;
}

export interface Integration {
  id: string;
  organisationId: string;
  key: string;
  name: string;
  provider: string;
  category: IntegrationCategory;
  description: string;
  /** What the integration would do once authorised. */
  capabilities: string[];
  /** Messaging integrations deliver one notification channel. */
  channel?: NotificationChannel;
  status: IntegrationStatus;
  authType: IntegrationAuthType;
  /** True when the provider must grant authorised access before any connection (e.g. government systems). */
  requiresAuthorisation: boolean;
  /** Non-secret settings only. Secrets are stored server-side and never returned. */
  config: Record<string, string>;
  /** Whether a secret has been stored on the server. The value is never sent to the browser. */
  secretConfigured: boolean;
  lastSyncAt: string | null;
  lastError: string | null;
  syncHistory: SyncHistoryEntry[];
  updatedAt: string;
  updatedBy: string;
}

export interface IntegrationConfigInput {
  config: Record<string, string>;
  /** Sent once over TLS to the backend, which stores it encrypted. Omit to keep the existing secret. */
  secret?: string;
}
