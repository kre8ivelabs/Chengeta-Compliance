import { z } from 'zod';

/**
 * Configuration comes only from the environment. Nothing secret is committed;
 * see .env.example for each variable. Staging and production refuse to start
 * with development values.
 */
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1),
  /** Origin of the web app, for CORS. */
  WEB_ORIGIN: z.string().url().default('http://localhost:5173'),
  /** Public base URL of this API, used to build document download links. */
  PUBLIC_API_URL: z.string().url().default('http://localhost:4000/api/v1'),
  SESSION_TTL_HOURS: z.coerce.number().positive().max(24 * 30).default(12),
  /** HMAC key for expiring document links. At least 32 characters. */
  DOWNLOAD_SIGNING_SECRET: z.string().min(32),
  DOWNLOAD_LINK_TTL_SECONDS: z.coerce.number().int().min(30).max(3600).default(120),
  /** Private directory for uploaded files. Never served statically. */
  STORAGE_DIR: z.string().min(1).default('./storage'),
  MAX_UPLOAD_MB: z.coerce.number().positive().max(50).default(15),
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  LOGIN_MAX_ATTEMPTS: z.coerce.number().int().min(3).default(5),
  LOGIN_LOCK_MINUTES: z.coerce.number().int().min(1).default(15),
  /** Requests per minute per client across the API. */
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(10).default(300),
  /** Sign-in attempts per minute per client address. */
  LOGIN_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(10),
});

export type Env = z.infer<typeof schema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid configuration: ${issues}`);
  }
  const env = parsed.data;
  if (isSecureEnv(env)) {
    if (/change-me|development|example|secret-store|[<>]/i.test(env.DOWNLOAD_SIGNING_SECRET)) throw new Error('DOWNLOAD_SIGNING_SECRET still has a placeholder or development value.');
    if (!env.WEB_ORIGIN.startsWith('https://') || !env.PUBLIC_API_URL.startsWith('https://')) throw new Error('WEB_ORIGIN and PUBLIC_API_URL must use https in staging and production.');
    if (/[<>]/.test(env.DATABASE_URL)) throw new Error('DATABASE_URL still has a placeholder value.');
  }
  return env;
}

export function isSecureEnv(env: Pick<Env, 'NODE_ENV'>): boolean {
  return env.NODE_ENV === 'production' || env.NODE_ENV === 'staging';
}
