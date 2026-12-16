import type { Env } from './env.ts';
import type { Tx } from './payments/engine.ts';

/**
 * Outgoing email. No delivery provider is integrated yet, so every message is
 * recorded in OutboundEmail with status "not_sent" and the API never claims
 * that an email was delivered. In development and test (EMAIL_LINKS_IN_RESPONSE)
 * the link is returned so flows can be completed; staging and production refuse
 * that setting, so there a link reaches only its owner once a provider is added.
 */
export async function queueEmail(tx: Tx, env: Env, m: { to: string; template: 'verify_email' | 'invitation' | 'security_notice' | 'owner_bootstrap'; subject: string; organisationId?: string | null; link: string }) {
  await tx.outboundEmail.create({ data: { to: m.to, template: m.template, subject: m.subject, organisationId: m.organisationId ?? null } });
  return { emailSent: false as const, link: env.EMAIL_LINKS_IN_RESPONSE ? m.link : null };
}

/**
 * Delivery providers per notification channel. In-app needs none. Email,
 * SMS and WhatsApp stay false until a provider is configured (see WS17), so
 * those attempts are logged as "not sent" rather than as delivered.
 */
export function channelProviders(_env: Env): Record<'in_app' | 'email' | 'sms' | 'whatsapp', boolean> {
  return { in_app: true, email: false, sms: false, whatsapp: false };
}

/**
 * Security notice to the account owner (MFA changes, new device, recovery code
 * use). Holds no link, code or secret. Recorded as "not_sent" until an email
 * provider is integrated; the event is also in the security trail.
 */
export async function queueSecurityNotice(tx: Tx, env: Env, to: string, subject: string) {
  await queueEmail(tx, env, { to, template: 'security_notice', subject, link: '' });
}
