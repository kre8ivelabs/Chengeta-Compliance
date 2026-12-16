/** Demonstration website enquiries follow the API's rules: validation, spam trap, idempotency and staff-only handling. */
import { beforeAll, describe, expect, it, vi } from 'vitest';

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

let enq: typeof import('../enquiries.mock');
let auth: typeof import('../auth.mock');
async function signIn(email: string) {
  const r = await auth.mockAuthService.login({ email, password: 'demo-password', rememberMe: false });
  if (r.kind === 'mfa') await auth.mockAuthService.verifyMfa({ code: '123456' });
}
beforeAll(async () => {
  enq = await import('../enquiries.mock');
  auth = await import('../auth.mock');
});

const input = (over = {}) => ({ type: 'demonstration' as const, fullName: 'Rudo Chikwanha', organisation: 'Demo Haulage', email: 'rudo@example.co.zw', phone: '+263 77 111 2222', message: 'Please show us the driver fines workflow.', ...over });

describe('website enquiries (demonstration)', () => {
  it('stores an enquiry, never claims an email was sent, and repeats nothing on retry', async () => {
    const a = await enq.mockPublicEnquiryService.submit(input(), 'key-12345678');
    expect(a).toEqual({ reference: expect.stringMatching(/^ENQ-\d{4}-00001$/), notification: 'not_configured' });
    expect(await enq.mockPublicEnquiryService.submit(input(), 'key-12345678')).toEqual(a);
  });
  it('validates and rejects the spam trap', async () => {
    await expect(enq.mockPublicEnquiryService.submit(input({ email: 'nope' }))).rejects.toMatchObject({ status: 422 });
    await expect(enq.mockPublicEnquiryService.submit(input({ website: 'x' }))).rejects.toMatchObject({ status: 400 });
  });
  it('only support staff update an enquiry, with a note; customers cannot list them', async () => {
    await signIn('admin@example.com');
    await expect(enq.mockPlatformEnquiryService.list()).rejects.toMatchObject({ status: 403 });
    await signIn('platform.auditor@example.com');
    const rows = await enq.mockPlatformEnquiryService.list();
    expect(rows).toHaveLength(1);
    await expect(enq.mockPlatformEnquiryService.update(rows[0]!.id, 'closed', 'Done')).rejects.toMatchObject({ status: 403 });
    await signIn('platform.support@example.com');
    await expect(enq.mockPlatformEnquiryService.update(rows[0]!.id, 'closed', '')).rejects.toMatchObject({ status: 422 });
    const done = await enq.mockPlatformEnquiryService.update(rows[0]!.id, 'in_progress', 'Demo booked for Tuesday.');
    expect(done).toMatchObject({ status: 'in_progress', notes: [expect.objectContaining({ text: 'Demo booked for Tuesday.' })] });
    expect(await enq.mockPlatformEnquiryService.list('new')).toHaveLength(0);
  });
});
