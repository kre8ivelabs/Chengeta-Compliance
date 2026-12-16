import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../delay', () => ({ mockDelay: <T,>(v: T) => Promise.resolve(v) }));

class MemoryStorage {
  private m = new Map<string, string>();
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v));
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  clear() {
    this.m.clear();
  }
}
const g = globalThis as unknown as { window: unknown; localStorage: MemoryStorage; sessionStorage: MemoryStorage; addEventListener: () => void; removeEventListener: () => void };
g.addEventListener = () => undefined;
g.removeEventListener = () => undefined;
g.localStorage = new MemoryStorage();
g.sessionStorage = new MemoryStorage();
g.window = g;

describe('demonstration sign-in', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
  });

  it('derives the account type and workspace the way the API does', async () => {
    const { mockAuthService } = await import('../auth.mock');
    const admin = await mockAuthService.login({ email: 'admin.user@example.com', password: 'demo-password', rememberMe: false });
    expect(admin.kind).toBe('session');
    if (admin.kind === 'session') expect(admin.session.user).toMatchObject({ accountType: 'customer_admin', workspace: 'customer', mfa: { required: false } });
    const fleet = await mockAuthService.login({ email: 'fleet.user@example.com', password: 'demo-password', rememberMe: false });
    if (fleet.kind === 'session') expect(fleet.session.user.accountType).toBe('customer_employee');
  });

  it('asks platform staff for a second step before any session exists', async () => {
    const { mockAuthService } = await import('../auth.mock');
    const r = await mockAuthService.login({ email: 'platform.finance@example.com', password: 'demo-password', rememberMe: false });
    expect(r.kind).toBe('mfa');
    expect(await mockAuthService.getSession()).toBeNull();
    await expect(mockAuthService.verifyMfa({ code: 'abc' })).rejects.toMatchObject({ code: 'invalid_code' });
    const session = await mockAuthService.verifyMfa({ code: '123456' });
    expect(session.user).toMatchObject({ accountType: 'platform_finance', workspace: 'platform', platformRole: 'finance_admin' });
    expect(await mockAuthService.getSession()).not.toBeNull();
  });
});

describe('workspace routing', () => {
  it('sends each account to its own workspace and never keeps a cross-workspace return path', async () => {
    const { destinationFor, homeFor } = await import('@/app/workspace');
    expect(homeFor({ workspace: 'platform' })).toBe('/control-centre');
    expect(homeFor({ workspace: 'customer' })).toBe('/dashboard');
    expect(destinationFor({ workspace: 'customer' }, '/control-centre?tab=users')).toBe('/dashboard');
    expect(destinationFor({ workspace: 'customer' }, '/fleet/vehicles')).toBe('/fleet/vehicles');
    expect(destinationFor({ workspace: 'platform' }, '/dashboard')).toBe('/control-centre');
    expect(destinationFor({ workspace: 'platform' }, '/control-centre?tab=security')).toBe('/control-centre?tab=security');
    // Links from before the Control Centre moved.
    expect(destinationFor({ workspace: 'platform' }, '/platform?tab=security')).toBe('/control-centre?tab=security');
    expect(destinationFor({ workspace: 'platform' }, undefined)).toBe('/control-centre');
  });
});
