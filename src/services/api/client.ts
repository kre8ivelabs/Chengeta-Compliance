import { env } from '@/config/env';
import type { ApiErrorBody } from '@/types/api';
import { ApiError } from './errors';

type Query = Record<string, string | number | boolean | undefined>;

interface RequestOptions {
  query?: Query;
  body?: unknown;
  signal?: AbortSignal;
  headers?: Record<string, string>;
  /** Internal: set on the single retry after re-authentication. */
  retried?: boolean;
}

/**
 * Sensitive actions answer 403 "reauth_required" when the password (and
 * code) were not confirmed recently. A registered handler asks the person to
 * confirm, then the request is sent once more.
 */
let reauthHandler: (() => Promise<boolean>) | null = null;
export function setReauthHandler(handler: (() => Promise<boolean>) | null): void {
  reauthHandler = handler;
}

/** Listeners notified when the backend reports an expired session (HTTP 401). */
const unauthorisedListeners = new Set<() => void>();
export function onUnauthorised(listener: () => void): () => void {
  unauthorisedListeners.add(listener);
  return () => unauthorisedListeners.delete(listener);
}

let activeOrganisationId: string | null = null;
/**
 * The selected organisation is sent as a hint header. The backend MUST still
 * verify the user's membership — this header is never an authorisation boundary.
 */
export function setActiveOrganisation(id: string | null): void {
  activeOrganisationId = id;
}

/** The organisation the UI is working in (used by demonstration services). */
export function getActiveOrganisation(): string | null {
  return activeOrganisationId;
}

function buildUrl(path: string, query?: Query): string {
  const base = env.apiBaseUrl.replace(/\/$/, '');
  const url = new URL(`${base}${path}`, window.location.origin);
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined) url.searchParams.set(k, String(v));
    }
  }
  return url.toString();
}

/**
 * Headers sent on every API call. X-Requested-With lets the API reject
 * cross-site form posts (CSRF defence alongside SameSite cookies).
 */
export function baseHeaders(): Record<string, string> {
  const h: Record<string, string> = { Accept: 'application/json', 'X-Requested-With': 'chengeta-web' };
  if (activeOrganisationId) h['X-Organisation-Id'] = activeOrganisationId;
  return h;
}

export function apiUrl(path: string): string {
  return buildUrl(path);
}

async function request<T>(method: string, path: string, opts: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { ...baseHeaders(), ...opts.headers };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';

  const res = await fetch(buildUrl(path, opts.query), {
    method,
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    // Session is carried in an httpOnly, Secure, SameSite cookie set by the API.
    credentials: 'include',
    signal: opts.signal,
  });

  if (!res.ok) {
    let body: ApiErrorBody = { code: 'http_error', message: `Request failed (${res.status})` };
    try {
      body = (await res.json()) as ApiErrorBody;
    } catch {
      /* non-JSON error body */
    }
    if (res.status === 401 && !['mfa_required', 'mfa_locked', 'no_mfa_challenge', 'invalid_credentials'].includes(body.code)) unauthorisedListeners.forEach((l) => l());
    if (res.status === 403 && body.code === 'reauth_required' && reauthHandler && !opts.retried && (await reauthHandler())) {
      return request<T>(method, path, { ...opts, retried: true });
    }
    throw new ApiError(res.status, body);
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const apiClient = {
  get: <T>(path: string, opts?: Omit<RequestOptions, 'body'>) => request<T>('GET', path, opts),
  post: <T>(path: string, body?: unknown, opts?: RequestOptions) => request<T>('POST', path, { ...opts, body }),
  put: <T>(path: string, body?: unknown, opts?: RequestOptions) => request<T>('PUT', path, { ...opts, body }),
  patch: <T>(path: string, body?: unknown, opts?: RequestOptions) => request<T>('PATCH', path, { ...opts, body }),
  delete: <T>(path: string, opts?: RequestOptions) => request<T>('DELETE', path, opts),
};
