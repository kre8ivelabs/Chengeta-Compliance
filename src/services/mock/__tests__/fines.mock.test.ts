/**
 * Demonstration traffic fines: payment happens only on the official portal,
 * a notice is Paid only after a second person verifies the official receipt,
 * and the same Idempotency-Key never opens two payments.
 */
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

let fines: typeof import('../fines.mock');
let auth: typeof import('../auth.mock');
const ORG = 'org-demo-haulage';
const signIn = (email: string) => auth.mockAuthService.login({ email, password: 'demo-password', rememberMe: false });
const key = () => `test-${Math.random().toString(36).slice(2)}-${Date.now()}`;

beforeAll(async () => {
  fines = await import('../fines.mock');
  auth = await import('../auth.mock');
});

describe('demonstration traffic fines', () => {
  it('shows PayMyFines as not connected and refuses to keep credentials in the browser', async () => {
    await signIn('admin.one@example.com');
    const [p] = await fines.mockFineService.providers(ORG);
    expect(p).toMatchObject({ code: 'paymyfines', status: 'not_connected', apiAvailable: false, credentialConfigured: false });
    await expect(fines.mockFineService.updateConnection(ORG, 'paymyfines', { credential: 'abcdefghijkl' })).rejects.toMatchObject({ status: 503 });
    const h = await fines.mockFineService.checkHealth(ORG, 'paymyfines');
    expect(h.lastHealthStatus).toBe('unavailable');
  });

  it('runs the official-portal handoff and marks Paid only after a second person verifies the receipt', async () => {
    const svc = fines.mockFineService;
    await signIn('compliance.one@example.com');
    const n = await svc.create(ORG, { noticeReference: `T-${Date.now()}`, registration: 'XYZ 999', offenceDescription: 'Speeding', offenceDate: '2026-11-01', noticeDate: '2026-11-02', amount: { amount: 20, currency: 'USD' } });
    expect(n.verification).toBe('unverified');
    await signIn('finance.one@example.com');
    await expect(svc.startPayment(ORG, n.id, key())).rejects.toMatchObject({ status: 409 });
    await signIn('compliance.one@example.com');
    await svc.verify(ORG, n.id, { amountVerified: true });

    await signIn('finance.one@example.com');
    const k = key();
    const h1 = await svc.startPayment(ORG, n.id, k);
    const h2 = await svc.startPayment(ORG, n.id, k);
    expect(h2).toMatchObject({ attemptId: h1.attemptId, replayed: true });
    await expect(svc.startPayment(ORG, n.id, key())).rejects.toMatchObject({ status: 409 });
    expect(h1.officialUrl).toBe('https://www.paymyfines.gov.zw/');
    const waiting = await svc.setAttemptStatus(ORG, h1.attemptId, 'awaiting_receipt');
    expect(waiting.paymentStatus).toBe('payment_processing');

    const r = await svc.recordReceipt(ORG, n.id, { receiptNumber: `R-${Date.now()}`, amount: { amount: 20, currency: 'USD' }, paidAt: '2026-11-05', attemptId: h1.attemptId });
    await expect(svc.reviewReceipt(ORG, r.id, 'verified')).rejects.toMatchObject({ status: 403 });
    await signIn('finance.two@example.com');
    const paid = await svc.reviewReceipt(ORG, r.id, 'verified');
    expect(paid.paymentStatus).toBe('paid');
    const d = await svc.get(ORG, n.id);
    expect(d.attempts[0]!.status).toBe('confirmed');
  });

  it('blocks payment while a dispute is open', async () => {
    const svc = fines.mockFineService;
    await signIn('compliance.one@example.com');
    const n = await svc.create(ORG, { noticeReference: `D-${Date.now()}`, registration: 'XYZ 998', offenceDescription: 'No triangle', offenceDate: '2026-11-01', noticeDate: '2026-11-02', amount: { amount: 5, currency: 'USD' } });
    await svc.verify(ORG, n.id, { amountVerified: true });
    await svc.openDispute(ORG, n.id, 'The vehicle was parked at the depot.');
    await signIn('finance.one@example.com');
    await expect(svc.startPayment(ORG, n.id, key())).rejects.toMatchObject({ status: 409 });
  });

  it('auditors cannot record or pay notices', async () => {
    await signIn('auditor.one@example.com');
    await expect(fines.mockFineService.create(ORG, { noticeReference: 'A-1', registration: 'X 1', offenceDescription: 'Speeding', offenceDate: '2026-11-01', noticeDate: '2026-11-02', amount: null })).rejects.toMatchObject({ status: 403 });
  });
});
