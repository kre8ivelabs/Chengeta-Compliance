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

import type { RegistrationInput } from '@/types/commercial';

const input = (tag: string): RegistrationInput => ({
  organisation: { legalName: `Trial Test Haulage ${tag}`, tradingName: '', registrationNumber: '', taxNumber: '', industry: 'Transport & logistics', address: '', city: '', country: 'Zimbabwe', phone: '+263 77 000 0000', email: `office@${tag}.co.zw`, fleetSize: 'medium', departments: [], branches: [] },
  administrator: { firstName: 'Rudo', lastName: 'Ncube', email: `rudo@${tag}.co.zw`, jobTitle: '', password: 'a-long-enough-password' },
  planCode: 'professional',
  acceptedTerms: true,
});

describe('demonstration registration and activation', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('creates no subscription until the email is confirmed, then starts a 14-day trial', async () => {
    const { mockRegistrationService, mockActivateRegistration } = await import('../commercial.mock');
    const { mockTrialService } = await import('../trial.mock');
    const r = await mockRegistrationService.register(input('alpha'));
    expect(r.activation).toEqual({ status: 'pending_verification', trialDays: 14 });
    expect((await mockTrialService.status(r.organisation.id)).status).toBe('none');

    const token = new URL(r.verification!.link!, 'http://x').searchParams.get('token')!;
    const a = mockActivateRegistration(token);
    const trial = a.organisation!.trial!;
    expect(new Date(trial.endsAt).getTime() - new Date(trial.startsAt).getTime()).toBe(14 * 86_400_000);

    const status = await mockTrialService.status(r.organisation.id);
    expect(status).toMatchObject({ status: 'trialing', daysRemaining: 14 });
    expect(status.modules.length).toBeGreaterThan(0);

    // The link works once.
    expect(() => mockActivateRegistration(token)).toThrow(/invalid, has been used or has expired/);
  });

  it('refuses a duplicate administrator email', async () => {
    const { mockRegistrationService } = await import('../commercial.mock');
    await mockRegistrationService.register(input('beta'));
    await expect(mockRegistrationService.register({ ...input('beta'), organisation: input('beta2').organisation })).rejects.toMatchObject({ status: 422 });
  });

  it('refuses an activation token that was never issued', async () => {
    const { mockActivateRegistration } = await import('../commercial.mock');
    expect(() => mockActivateRegistration('demo-activation-nope')).toThrow();
    expect(() => mockActivateRegistration('random')).toThrow();
  });
});
