/**
 * Webhook signature helpers. They use Web Crypto, available in browsers and
 * Node 20+, so the demonstration services and the API verify the same way.
 * Signing secrets live only on the server in production.
 */

const enc = new TextEncoder();

function hex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Constant-time comparison of two hex strings. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function hmacSha256(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(message)));
}

/** Signature header for the demonstration simulator: `t=<unix seconds>,v1=<hmac-sha256 of "t.body">`. */
export async function signWebhook(secret: string, body: string, timestamp: number): Promise<string> {
  return `t=${timestamp},v1=${await hmacSha256(secret, `${timestamp}.${body}`)}`;
}

export type SignatureResult = { valid: true } | { valid: false; reason: string };

/** Verifies a simulator signature and rejects stale timestamps (replay protection). */
export async function verifyWebhookSignature(secret: string, body: string, header: string | null | undefined, nowSeconds: number, toleranceSeconds = 300): Promise<SignatureResult> {
  if (!header) return { valid: false, reason: 'Missing signature header.' };
  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=', 2) as [string, string]));
  const t = Number(parts.t);
  if (!Number.isFinite(t) || !parts.v1) return { valid: false, reason: 'Malformed signature header.' };
  if (Math.abs(nowSeconds - t) > toleranceSeconds) return { valid: false, reason: 'Signature timestamp outside the allowed window.' };
  const expected = await hmacSha256(secret, `${t}.${body}`);
  return safeEqual(expected, parts.v1) ? { valid: true } : { valid: false, reason: 'Signature does not match.' };
}

/**
 * Paynow result-notification hash, as described in Paynow's developer
 * documentation: concatenate the values (in order, excluding "hash"), append
 * the integration key, SHA-512, uppercase hex.
 */
export async function paynowHash(fields: [string, string][], integrationKey: string): Promise<string> {
  const joined = fields.filter(([k]) => k.toLowerCase() !== 'hash').map(([, v]) => v).join('') + integrationKey;
  return hex(await crypto.subtle.digest('SHA-512', enc.encode(joined))).toUpperCase();
}

export async function verifyPaynowHash(fields: [string, string][], integrationKey: string): Promise<boolean> {
  const sent = fields.find(([k]) => k.toLowerCase() === 'hash')?.[1];
  if (!sent) return false;
  return safeEqual(await paynowHash(fields, integrationKey), sent.toUpperCase());
}
