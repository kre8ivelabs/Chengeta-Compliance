import { describe, expect, it } from 'vitest';
import { DEFAULT_AUTOMATION_RULES, reconcileAlerts, type AlertCandidate } from '../alerts';

let n = 0;
const ctx = (now: string) => ({ organisationId: 'org-1', now: new Date(now), newId: () => `a${++n}`, assigneeFor: () => null });
const candidate = (stage: AlertCandidate['stage'], sourceId = 'rec-1'): AlertCandidate => ({
  kind: 'renewal_due',
  sourceId,
  title: 'Insurance renewal due',
  detail: 'Policy expires soon',
  category: 'insurance',
  vehicleId: 'v1',
  driverId: null,
  stage,
  dueDate: '2026-07-01',
});

describe('reconcileAlerts', () => {
  it('creates one alert per source and is idempotent', () => {
    const first = reconcileAlerts([], [candidate(30)], DEFAULT_AUTOMATION_RULES, ctx('2026-06-01T00:00:00Z'));
    expect(first.alerts).toHaveLength(1);
    expect(first.notifications).toHaveLength(1);
    const again = reconcileAlerts(first.alerts, [candidate(30)], DEFAULT_AUTOMATION_RULES, ctx('2026-06-01T00:00:00Z'));
    expect(again.alerts).toHaveLength(1);
    expect(again.notifications).toHaveLength(0);
    expect(again.alerts[0]?.history).toHaveLength(1);
  });

  it('updates the same alert when a later reminder stage is reached', () => {
    const a = reconcileAlerts([], [candidate(30)], DEFAULT_AUTOMATION_RULES, ctx('2026-06-01T00:00:00Z')).alerts;
    const b = reconcileAlerts(a, [candidate(7)], DEFAULT_AUTOMATION_RULES, ctx('2026-06-24T00:00:00Z'));
    expect(b.alerts).toHaveLength(1);
    expect(b.alerts[0]?.stage).toBe(7);
    expect(b.alerts[0]?.history.map((h) => h.action)).toContain('stage_changed');
  });

  it('keeps a manually resolved alert resolved until a later stage', () => {
    const [a] = reconcileAlerts([], [candidate(30)], DEFAULT_AUTOMATION_RULES, ctx('2026-06-01T00:00:00Z')).alerts;
    const resolved = { ...a!, status: 'resolved' as const };
    const same = reconcileAlerts([resolved], [candidate(30)], DEFAULT_AUTOMATION_RULES, ctx('2026-06-02T00:00:00Z'));
    expect(same.alerts[0]?.status).toBe('resolved');
    const later = reconcileAlerts([resolved], [candidate('after_expiry')], DEFAULT_AUTOMATION_RULES, ctx('2026-07-02T00:00:00Z'));
    expect(later.alerts[0]?.status).toBe('open');
  });

  it('auto-resolves when the condition clears', () => {
    const a = reconcileAlerts([], [candidate(30)], DEFAULT_AUTOMATION_RULES, ctx('2026-06-01T00:00:00Z')).alerts;
    const b = reconcileAlerts(a, [], DEFAULT_AUTOMATION_RULES, ctx('2026-06-05T00:00:00Z'));
    expect(b.alerts[0]?.status).toBe('resolved');
    expect(b.alerts[0]?.history.at(-1)?.action).toBe('auto_resolved');
  });

  it('skips disabled rules', () => {
    const rules = DEFAULT_AUTOMATION_RULES.map((r) => (r.kind === 'renewal_due' ? { ...r, enabled: false } : r));
    expect(reconcileAlerts([], [candidate(30)], rules, ctx('2026-06-01T00:00:00Z')).alerts).toHaveLength(0);
  });
});
