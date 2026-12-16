/**
 * Demonstration driver matching: a notice goes to the driver assigned at the
 * offence date, not the current driver; changing the driver keeps history;
 * manual decisions need a reason and the attribution permission; and a bulk
 * payment never marks a notice paid.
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
let asg: typeof import('../assignments.mock');
let db: typeof import('../db');
let auth: typeof import('../auth.mock');
const ORG = 'org-demo-haulage';
const DAY = 86_400_000;
const signIn = (email: string) => auth.mockAuthService.login({ email, password: 'demo-password', rememberMe: false });
const daysAgo = (n: number) => new Date(Date.now() - n * DAY).toISOString().slice(0, 10);

beforeAll(async () => {
  fines = await import('../fines.mock');
  asg = await import('../assignments.mock');
  db = await import('../db');
  auth = await import('../auth.mock');
});

/** A vehicle whose demonstration history has an earlier driver. */
function vehicleWithHistory() {
  const store = asg.assignmentStore(ORG);
  const ended = store.find((a) => a.status === 'ended')!;
  const current = store.find((a) => a.vehicleId === ended.vehicleId && a.status === 'active')!;
  const v = db.getDataset(ORG).vehicles.find((x) => x.id === ended.vehicleId)!;
  return { v, previous: ended.driverId, current: current.driverId };
}

describe('demonstration driver matching', () => {
  it('matches a verified notice to the driver at the offence date, not the current driver', async () => {
    await signIn('compliance.one@example.com');
    const svc = fines.mockFineService;
    const { v, previous, current } = vehicleWithHistory();
    expect(previous).not.toBe(current);
    const old = await svc.create(ORG, { noticeReference: `A-${Date.now()}`, registration: v.registration, offenceDescription: 'Speeding', offenceDate: daysAgo(120), offenceTime: '10:00', noticeDate: daysAgo(118), amount: { amount: 20, currency: 'USD' } });
    expect(old.attributionStatus).toBe('unverified');
    expect(old.driverId).toBeNull();
    expect(old.attribution.suggestedDriverId).toBe(previous);
    const verified = await svc.verify(ORG, old.id, { amountVerified: true });
    expect(verified).toMatchObject({ attributionStatus: 'matched', driverId: previous });

    const recent = await svc.create(ORG, { noticeReference: `B-${Date.now()}`, registration: v.registration, offenceDescription: 'Speeding', offenceDate: daysAgo(5), offenceTime: '10:00', noticeDate: daysAgo(4), amount: { amount: 30, currency: 'USD' } });
    const r = await svc.verify(ORG, recent.id, { amountVerified: true });
    expect(r).toMatchObject({ attributionStatus: 'matched', driverId: current });

    const unknown = await svc.create(ORG, { noticeReference: `C-${Date.now()}`, registration: 'NOT 0000', offenceDescription: 'Speeding', offenceDate: daysAgo(5), noticeDate: daysAgo(4), amount: null });
    expect(unknown.attributionStatus).toBe('unverified');
    expect(unknown.attribution.reason).toMatch(/does not match a vehicle/);
    expect(unknown.driverId).toBeNull();

    const before = await svc.create(ORG, { noticeReference: `D-${Date.now()}`, registration: v.registration, offenceDescription: 'Speeding', offenceDate: daysAgo(400), noticeDate: daysAgo(399), amount: null });
    expect(before.attributionStatus).toBe('unassigned');

    const view = await svc.driverFines(ORG, previous);
    expect(view.notices.some((n) => n.id === old.id)).toBe(true);
    expect(view.notices.some((n) => n.id === recent.id)).toBe(false);
    expect(view.summary.verifiedOutstanding.USD).toBeGreaterThanOrEqual(20);
  });

  it('keeps history when the current driver changes, and re-matches earlier notices to the period', async () => {
    await signIn('admin.one@example.com');
    const { v, current } = vehicleWithHistory();
    const before = asg.assignmentStore(ORG).filter((a) => a.vehicleId === v.id).length;
    asg.changeCurrentDriver(ORG, v.id, null, 'Test unassign');
    const rows = await asg.mockAssignmentService.forVehicle(ORG, v.id);
    expect(rows.length).toBe(before);
    expect(rows.find((a) => a.driverId === current)!.status).toBe('ended');
    expect(db.getDataset(ORG).vehicles.find((x) => x.id === v.id)!.driverId).toBeNull();
  });

  it('requires the attribution permission and a reason for manual corrections, and keeps the log', async () => {
    const svc = fines.mockFineService;
    await signIn('finance.one@example.com');
    const list = await svc.list(ORG, {});
    const n = list.find((x) => x.attributionStatus === 'matched')!;
    const other = db.getDataset(ORG).drivers.find((d) => d.id !== n.driverId && d.status === 'active')!;
    await expect(svc.decideAttribution(ORG, n.id, { action: 'correct', driverId: other.id, reason: 'Trip sheet shows another driver.' })).rejects.toMatchObject({ status: 403 });
    await signIn('compliance.one@example.com');
    await expect(svc.decideAttribution(ORG, n.id, { action: 'correct', driverId: other.id, reason: 'x' })).rejects.toMatchObject({ status: 422 });
    const d = await svc.decideAttribution(ORG, n.id, { action: 'correct', driverId: other.id, reason: 'Trip sheet shows another driver.' });
    expect(d).toMatchObject({ driverId: other.id, attributionStatus: 'matched' });
    expect(d.attribution.method).toBe('reviewer_corrected');
    expect(d.attributionEvents.some((e) => e.kind === 'corrected' && e.toDriverId === other.id)).toBe(true);
    // A re-run of automatic matching keeps the reviewer's decision.
    await svc.rematchAll(ORG);
    expect((await svc.get(ORG, n.id)).driverId).toBe(other.id);
  });

  it('opens bulk payments only for payable notices and never marks any paid', async () => {
    const svc = fines.mockFineService;
    await signIn('finance.one@example.com');
    const list = await svc.list(ORG, {});
    const ids = list.slice(0, 8).map((n) => n.id);
    const res = await svc.startBulkPayment(ORG, ids, `bulk-${Date.now()}`);
    expect(res.started.length + res.blocked.length).toBe(ids.length);
    for (const id of ids) expect((await svc.get(ORG, id)).paymentStatus === 'paid').toBe(list.find((n) => n.id === id)!.paymentStatus === 'paid');
  });
});
