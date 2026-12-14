import { describe, expect, it } from 'vitest';
import { DEFAULT_POLICY } from '../compliance/policy';
import { evaluate } from '../compliance/evaluate';
import { monthEnds, recordsInEffect, verificationAsOf, type HistoricRecord } from '../history';
import { categoryImpact, groupScores, itemComplianceRate, riskRanking, type ScoredSubject } from '../intelligence';
import { convert, summariseSpend, type SpendEntry } from '../finance';
import { cancelWorkflow, completeStep, DEFAULT_WORKFLOW_TEMPLATES, startWorkflow, templatesFor, WorkflowError } from '../workflows';

const TODAY = new Date('2026-06-01T10:00:00Z');

describe('history', () => {
  const old: HistoricRecord = { id: 'a', issueDate: '2025-01-01', createdAt: '2025-01-01T00:00:00Z', current: false, supersededById: 'b', verification: 'verified', verifiedAt: '2025-01-05T00:00:00Z' };
  const renewed: HistoricRecord = { id: 'b', issueDate: '2026-01-01', createdAt: '2026-01-02T00:00:00Z', current: true, verification: 'verified', verifiedAt: '2026-02-01T00:00:00Z' };
  it('picks the record in effect on each date', () => {
    expect(recordsInEffect([old, renewed], '2024-12-31')).toEqual([]);
    expect(recordsInEffect([old, renewed], '2025-06-01').map((r) => r.id)).toEqual(['a']);
    // The successor is issued on 1 Jan but captured on 2 Jan.
    expect(recordsInEffect([old, renewed], '2026-01-01').map((r) => r.id)).toEqual(['a']);
    expect(recordsInEffect([old, renewed], '2026-01-02').map((r) => r.id)).toEqual(['b']);
  });
  it('treats a record as pending until the date it was verified', () => {
    expect(verificationAsOf(renewed, '2026-01-15')).toBe('pending');
    expect(verificationAsOf(renewed, '2026-02-01')).toBe('verified');
  });
  it('builds month-end points ending today', () => {
    expect(monthEnds('2026-03-14', 4)).toEqual(['2025-12-31', '2026-01-31', '2026-02-28', '2026-03-14']);
  });
});

const levels = { vehicle_licence: 'required', insurance: 'required' } as const;
const subject = (id: string, dept: string, licenceDays: number | null, insuranceDays: number): ScoredSubject => {
  const recs = [
    ...(licenceDays == null ? [] : [{ id: `${id}-l`, category: 'vehicle_licence' as const, expiryDate: new Date(TODAY.getTime() + licenceDays * 86_400_000).toISOString().slice(0, 10), verification: 'verified' as const, documentCount: 1 }]),
    { id: `${id}-i`, category: 'insurance' as const, expiryDate: new Date(TODAY.getTime() + insuranceDays * 86_400_000).toISOString().slice(0, 10), verification: 'verified' as const, documentCount: 1 },
  ];
  return { id, kind: 'vehicle', label: id, department: dept, group: 'Truck', evaluation: evaluate(recs, levels, DEFAULT_POLICY, TODAY) };
};

describe('intelligence', () => {
  const subjects = [subject('v1', 'North', 200, 200), subject('v2', 'North', null, 200), subject('v3', 'South', 200, 10)];
  it('category impacts add up to the points lost from the average score', () => {
    const impacts = categoryImpact(subjects);
    const mean = subjects.reduce((s, x) => s + x.evaluation.score, 0) / subjects.length;
    const lost = impacts.reduce((s, i) => s + i.pointsLost, 0);
    expect(Math.abs(lost - (100 - mean))).toBeLessThan(0.5); // Subject scores are rounded to whole points.
    expect(impacts[0]!.category).toBe('vehicle_licence');
  });
  it('groups by department, lowest score first', () => {
    const g = groupScores(subjects, (s) => s.department);
    // North: (100 + 55) / 2 = 77.5; South: 73.
    expect(g.map((x) => [x.key, x.score])).toEqual([['South', 73], ['North', 77.5]]);
    expect(g[1]!.fullyCompliant).toBe(1);
    expect(g[1]!.risk.critical).toBe(1);
  });
  it('ranks critical risks first and omits low risk', () => {
    expect(riskRanking(subjects).map((s) => s.id)).toEqual(['v2', 'v3']);
  });
  it('counts missing required items in the item rate', () => {
    expect(itemComplianceRate(subjects.map((s) => s.evaluation))).toEqual({ rate: 66.7, compliant: 4, total: 6 });
  });
});

describe('finance', () => {
  const e = (id: string, amount: number, currency: 'USD' | 'ZWG', extra: Partial<SpendEntry> = {}): SpendEntry => ({
    id, date: '2026-05-10', source: 'compliance_record', category: 'insurance', categoryLabel: 'Insurance', vehicleId: null, driverId: null, subjectLabel: '', department: 'North', reference: id, description: '', amount: { amount, currency }, paymentStatus: 'paid', hasReceipt: true, ...extra,
  });
  it('never adds currencies together', () => {
    const s = summariseSpend([e('a', 100, 'USD'), e('b', 50.5, 'USD', { paymentStatus: 'outstanding', hasReceipt: false }), e('c', 9000, 'ZWG')]);
    expect(s.map((x) => [x.currency, x.total, x.outstanding, x.withoutReceipt])).toEqual([['USD', 150.5, 50.5, 1], ['ZWG', 9000, 0, 0]]);
  });
  it('leaves disputed and excluded transactions out of spend', () => {
    const s = summariseSpend([e('a', 10, 'USD', { reconciliation: 'disputed' }), e('b', 5, 'USD', { reconciliation: 'matched' })]);
    expect(s[0]!.total).toBe(5);
  });
  it('converts only with a recorded rate', () => {
    expect(convert(100, 'USD', 'ZWG', null)).toBeNull();
    const rate = { from: 'USD' as const, to: 'ZWG' as const, rate: 26.5, source: 'RBZ interbank', asOf: '2026-05-01' };
    expect(convert(100, 'USD', 'ZWG', rate)).toBe(2650);
    expect(convert(2650, 'ZWG', 'USD', rate)).toBe(100);
  });
});

describe('workflows', () => {
  const tpl = DEFAULT_WORKFLOW_TEMPLATES.find((t) => t.id === 'wf-insurance-renewal')!;
  const base = { id: 'w1', organisationId: 'o', vehicleId: 'v', driverId: null, recordId: 'r', alertId: 'a', subjectLabel: 'ABC', startedBy: 'X' };
  it('offers templates by alert kind and category', () => {
    expect(templatesFor(DEFAULT_WORKFLOW_TEMPLATES, 'renewal_due', 'insurance').map((t) => t.id)).toEqual(['wf-insurance-renewal']);
    expect(templatesFor(DEFAULT_WORKFLOW_TEMPLATES, 'failed_inspection', null).map((t) => t.id)).toEqual(['wf-inspection-followup']);
  });
  it('completes steps in order, by role, with required notes', () => {
    let w = startWorkflow(tpl, base, TODAY);
    expect(w.dueDate).toBe('2026-06-22');
    const cm = { name: 'C', role: 'compliance_manager' as const };
    const fo = { name: 'F', role: 'finance_officer' as const };
    expect(() => completeStep(w, tpl, 'approve', fo, 'ok', TODAY)).toThrow(WorkflowError);
    expect(() => completeStep(w, tpl, 'quote', fo, undefined, TODAY)).toThrow(/another role/);
    w = completeStep(w, tpl, 'quote', cm, undefined, TODAY);
    expect(() => completeStep(w, tpl, 'approve', fo, ' ', TODAY)).toThrow(/note/);
    w = completeStep(w, tpl, 'approve', fo, 'Approved at US$840', TODAY);
    w = completeStep(w, tpl, 'record', { name: 'A', role: 'organisation_admin' }, undefined, TODAY);
    w = completeStep(w, tpl, 'verify', cm, undefined, TODAY);
    expect(w.status).toBe('completed');
    expect(() => cancelWorkflow(w, 'x')).toThrow(WorkflowError);
  });
});

describe('workflow coverage', () => {
  it('offers a workflow for every renewable requirement', () => {
    const cats = ['vehicle_licence', 'road_user_charge', 'toll_card', 'insurance', 'roadworthiness', 'permit', 'driver_licence', 'defensive_driving', 'medical_certificate'] as const;
    for (const c of cats) expect(templatesFor(DEFAULT_WORKFLOW_TEMPLATES, 'renewal_due', c).length, c).toBe(1);
  });
});
