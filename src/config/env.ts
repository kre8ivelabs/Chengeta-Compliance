import type { DataSource } from '@/types/api';

/**
 * Public runtime configuration. Everything read here is compiled into the
 * browser bundle — never read secrets from import.meta.env.
 */
function readDataSource(): DataSource {
  const raw = import.meta.env.VITE_DATA_SOURCE;
  return raw === 'api' ? 'api' : 'mock';
}

export const env = {
  apiBaseUrl: (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api/v1',
  dataSource: readDataSource(),
  appName: 'CHENGETA Compliance',
  companyName: 'CHENGETA TECHNOLOGIES',
  tagline: 'PROTECT. MANAGE. COMPLY.',
} as const;

export const isDemonstrationMode = env.dataSource === 'mock';
