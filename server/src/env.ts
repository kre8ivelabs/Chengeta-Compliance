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
  /** Registrations per hour per client address. */
  REGISTRATION_RATE_LIMIT_PER_HOUR: z.coerce.number().int().min(1).default(10),
  /** How often the server runs the subscription cycle (minutes). 0 turns it off (run POST /platform/jobs/subscription-cycle instead). */
  SUBSCRIPTION_CYCLE_MINUTES: z.coerce.number().int().min(0).max(1440).default(60),
  INVITATION_TTL_DAYS: z.coerce.number().int().min(1).max(30).default(7),
  VERIFICATION_TTL_HOURS: z.coerce.number().int().min(1).max(168).default(48),

  // ---- Email. No delivery provider is integrated yet: messages are stored in OutboundEmail as "not_sent". ----
  /**
   * Development and test only: return activation and verification links in API
   * responses so the flow can be completed without email. Refused in staging and production.
   */
  /** Where website enquiries are notified. Optional; recorded as an outbound email (not sent until a provider exists). */
  ENQUIRY_NOTIFY_EMAIL: z.preprocess((v) => (v === '' ? undefined : v), z.email().optional()),
  ENQUIRY_RATE_LIMIT_PER_HOUR: z.coerce.number().int().min(1).max(10_000).default(20),
  EMAIL_LINKS_IN_RESPONSE: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** Show plan prices on the public website. Off until CHENGETA approves the prices: the site then says "Pricing to be confirmed". */
  PUBLIC_PRICES_PUBLISHED: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),

  /**
   * Key (base64, 32 bytes) that encrypts integration credentials stored in the
   * database (AES-256-GCM). Without it, no provider credential can be saved.
   */
  PROVIDER_SECRET_KEY: z.string().optional(),

  // ---- Multi-factor authentication and session security (WS13.1). ----
  /**
   * Key (base64, 32 bytes) that encrypts TOTP secrets (AES-256-GCM). Required
   * in staging and production; without it no one can enrol a second factor,
   * so platform staff cannot sign in.
   */
  MFA_SECRET_KEY: z.string().optional(),
  /** Minutes a password-accepted session may wait for its second factor. */
  MFA_CHALLENGE_MINUTES: z.coerce.number().int().min(2).max(30).default(10),
  /** Wrong codes allowed on one challenge before the session is ended. */
  MFA_MAX_ATTEMPTS: z.coerce.number().int().min(3).max(10).default(5),
  /** Code checks per minute per client address. */
  MFA_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(10),
  /** Minutes after a password (and code) confirmation during which sensitive actions are allowed. */
  REAUTH_WINDOW_MINUTES: z.coerce.number().int().min(1).max(60).default(10),
  /** Maximum session length for CHENGETA staff ("remember me" does not apply). */
  STAFF_SESSION_TTL_HOURS: z.coerce.number().positive().max(24).default(8),
  /** Staff sessions end after this many idle minutes. */
  STAFF_IDLE_MINUTES: z.coerce.number().int().min(5).max(24 * 60).default(60),

  // ---- Payments. Merchant credentials exist only here, never in the database or the web app. ----
  /** Enables the built-in payment simulator. Refused in production. */
  PAYMENT_SIMULATOR_ENABLED: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** HMAC key the simulator signs its notifications with. At least 32 characters when the simulator is on. */
  PAYMENT_SIMULATOR_WEBHOOK_SECRET: z.string().optional(),
  /** Seconds a signed notification stays valid (replay window). */
  PAYMENT_WEBHOOK_TOLERANCE_SECONDS: z.coerce.number().int().min(30).max(900).default(300),
  PAYNOW_INTEGRATION_ID: z.string().optional(),
  PAYNOW_INTEGRATION_KEY: z.string().optional(),
  PAYONIFY_API_KEY: z.string().optional(),
  PAYONIFY_WEBHOOK_SECRET: z.string().optional(),
  PESEPAY_INTEGRATION_KEY: z.string().optional(),
  PESEPAY_ENCRYPTION_KEY: z.string().optional(),
  ECOCASH_API_KEY: z.string().optional(),
  ECOCASH_MERCHANT_CODE: z.string().optional(),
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
  if (isSecureEnv(env) && env.EMAIL_LINKS_IN_RESPONSE) throw new Error('EMAIL_LINKS_IN_RESPONSE must be false in staging and production: links must reach only the account owner.');
  if (env.NODE_ENV === 'production' && env.PAYMENT_SIMULATOR_ENABLED) throw new Error('PAYMENT_SIMULATOR_ENABLED must be false in production: the simulator moves no money.');
  if (env.PAYMENT_SIMULATOR_ENABLED && (env.PAYMENT_SIMULATOR_WEBHOOK_SECRET ?? '').length < 32) throw new Error('PAYMENT_SIMULATOR_WEBHOOK_SECRET must be at least 32 characters when the simulator is enabled.');
  if (env.MFA_SECRET_KEY && Buffer.from(env.MFA_SECRET_KEY, 'base64').length !== 32) throw new Error('MFA_SECRET_KEY must be 32 bytes, base64-encoded.');
  if (isSecureEnv(env) && !env.MFA_SECRET_KEY) throw new Error('MFA_SECRET_KEY is required in staging and production: platform staff must use a second factor.');
  if (env.MFA_SECRET_KEY && env.MFA_SECRET_KEY === env.PROVIDER_SECRET_KEY) throw new Error('MFA_SECRET_KEY must differ from PROVIDER_SECRET_KEY.');
  if (env.PROVIDER_SECRET_KEY && Buffer.from(env.PROVIDER_SECRET_KEY, 'base64').length !== 32) throw new Error('PROVIDER_SECRET_KEY must be 32 bytes, base64-encoded.');
  return env;
}

export function isSecureEnv(env: Pick<Env, 'NODE_ENV'>): boolean {
  return env.NODE_ENV === 'production' || env.NODE_ENV === 'staging';
}
