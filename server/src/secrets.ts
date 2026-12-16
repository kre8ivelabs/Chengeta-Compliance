import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { Env } from './env.ts';
import { HttpError } from './errors.ts';

/**
 * Encryption for integration credentials kept in the database. AES-256-GCM
 * with a random 96-bit nonce; the key comes only from PROVIDER_SECRET_KEY.
 * Plaintext is never returned to clients or written to logs.
 */
const keyOf = (env: Env) => {
  if (!env.PROVIDER_SECRET_KEY) throw new HttpError(503, 'secret_store_not_configured', 'Provider credentials cannot be stored: PROVIDER_SECRET_KEY is not configured on the server.');
  return Buffer.from(env.PROVIDER_SECRET_KEY, 'base64');
};

export function encryptSecret(env: Env, plaintext: string, key: Buffer = keyOf(env)): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([c.update(plaintext, 'utf8'), c.final()]);
  return `v1.${iv.toString('base64')}.${c.getAuthTag().toString('base64')}.${body.toString('base64')}`;
}

export function decryptSecret(env: Env, stored: string, key?: Buffer): string {
  const [v, iv, tag, body] = stored.split('.');
  if (v !== 'v1' || !iv || !tag || !body) throw new Error('Unrecognised secret format.');
  const d = createDecipheriv('aes-256-gcm', key ?? keyOf(env), Buffer.from(iv, 'base64'));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(body, 'base64')), d.final()]).toString('utf8');
}

/** Last four characters only, for display. */
export const secretHint = (s: string) => (s.length <= 4 ? '••••' : `••••${s.slice(-4)}`);

/** Key for TOTP secrets: MFA_SECRET_KEY only, separate from provider credentials. */
export function mfaKey(env: Env): Buffer {
  if (!env.MFA_SECRET_KEY) throw new HttpError(503, 'mfa_not_configured', 'Two-step verification is not available: MFA_SECRET_KEY is not configured on the server. Platform accounts cannot sign in until it is.');
  return Buffer.from(env.MFA_SECRET_KEY, 'base64');
}
export const encryptMfaSecret = (env: Env, s: string) => encryptSecret(env, s, mfaKey(env));
export const decryptMfaSecret = (env: Env, s: string) => decryptSecret(env, s, mfaKey(env));
