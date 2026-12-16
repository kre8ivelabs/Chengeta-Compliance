import { describe, expect, it } from 'vitest';
import { loadEnv } from '../src/env.ts';

const base = { DATABASE_URL: 'postgresql://u@db/x', DOWNLOAD_SIGNING_SECRET: 'q'.repeat(40) };
const secure = { ...base, NODE_ENV: 'production', WEB_ORIGIN: 'https://app.test', PUBLIC_API_URL: 'https://api.test/api/v1', MFA_SECRET_KEY: Buffer.alloc(32, 1).toString('base64') };

describe('environment configuration', () => {
  it('accepts a complete development configuration with defaults', () => {
    const env = loadEnv({ ...base });
    expect(env.NODE_ENV).toBe('development');
    expect(env.PORT).toBe(4000);
  });

  it('requires a database URL and a long signing secret', () => {
    expect(() => loadEnv({ DOWNLOAD_SIGNING_SECRET: 'q'.repeat(40) })).toThrow(/DATABASE_URL/);
    expect(() => loadEnv({ ...base, DOWNLOAD_SIGNING_SECRET: 'short' })).toThrow(/DOWNLOAD_SIGNING_SECRET/);
  });

  it('refuses placeholder secrets and plain http in production and staging', () => {
    expect(() => loadEnv({ ...secure })).not.toThrow();
    expect(() => loadEnv({ ...secure, DOWNLOAD_SIGNING_SECRET: '<from-secret-store, 32+ random characters>' })).toThrow(/placeholder/);
    expect(() => loadEnv({ ...secure, NODE_ENV: 'staging', DOWNLOAD_SIGNING_SECRET: 'development-secret-development-secret' })).toThrow(/placeholder/);
    expect(() => loadEnv({ ...secure, WEB_ORIGIN: 'http://app.test' })).toThrow(/https/);
  });

  it('requires a separate 32-byte MFA key in staging and production', () => {
    const { MFA_SECRET_KEY: _omit, ...noKey } = secure;
    expect(() => loadEnv(noKey)).toThrow(/MFA_SECRET_KEY is required/);
    expect(() => loadEnv({ ...noKey, NODE_ENV: 'staging' })).toThrow(/MFA_SECRET_KEY is required/);
    expect(() => loadEnv({ ...base })).not.toThrow();
    expect(() => loadEnv({ ...secure, MFA_SECRET_KEY: 'c2hvcnQ=' })).toThrow(/32 bytes/);
    expect(() => loadEnv({ ...secure, PROVIDER_SECRET_KEY: secure.MFA_SECRET_KEY })).toThrow(/must differ/);
  });
});
