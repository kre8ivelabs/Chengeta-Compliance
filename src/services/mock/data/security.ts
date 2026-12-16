/**
 * DEMONSTRATION security monitoring data. These events are samples for
 * reviewing the Security screen; they describe no real sign-in.
 */
import type { SecurityEventView, TechnicalStatus } from '@/types/security';

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

export const MOCK_SECURITY_EVENTS: SecurityEventView[] = [
  { id: 'sev-1', at: ago(4), type: 'login_succeeded', severity: 'info', summary: 'platform.admin@chengeta.example signed in (two-step verified). [Demonstration sample]', email: 'platform.admin@chengeta.example', ip: null, userAgent: null },
  { id: 'sev-2', at: ago(38), type: 'login_failed', severity: 'warning', summary: 'Failed sign-in for platform.finance@chengeta.example (wrong password, 1/5). [Demonstration sample]', email: 'platform.finance@chengeta.example', ip: null, userAgent: null },
  { id: 'sev-3', at: ago(95), type: 'platform_access_denied', severity: 'high', summary: 'Customer account fleet.user@example.com was refused GET /api/v1/platform/overview. [Demonstration sample]', email: 'fleet.user@example.com', ip: null, userAgent: null },
  { id: 'sev-4', at: ago(240), type: 'mfa_enrolled', severity: 'warning', summary: 'platform.support@chengeta.example set up an authenticator app. [Demonstration sample]', email: 'platform.support@chengeta.example', ip: null, userAgent: null },
];

export const MOCK_TECHNICAL_STATUS: TechnicalStatus = {
  environment: 'demonstration',
  nodeVersion: 'n/a (no server in demonstration mode)',
  uptimeSeconds: 0,
  migrations: [],
  configuration: [
    { label: 'Mode', value: 'Demonstration: no server, no database' },
    { label: 'Email delivery provider', value: 'Not integrated' },
    { label: 'WebAuthn / passkeys', value: 'Not implemented' },
  ],
};
