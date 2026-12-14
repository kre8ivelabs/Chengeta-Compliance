import type { Currency } from '../../types/compliance';
import type { ApprovalPolicy, ApprovalRecord } from '../../types/payments';

/** Initial policy: approvals above US$500 / ZWG 15 000 by a second person; two approvers above US$5 000. */
export function defaultApprovalPolicy(now: string): ApprovalPolicy {
  return {
    makerChecker: true,
    thresholds: { USD: 50_000, ZWG: 1_500_000 },
    secondApprovalThresholds: { USD: 500_000, ZWG: null },
    approverRoles: ['organisation_admin', 'finance_officer'],
    refundApproverRoles: ['organisation_admin'],
    updatedAt: now,
    updatedBy: 'System',
  };
}

/** Number of approvals a payment of this amount needs, other than the requester's own action. */
export function approvalsRequired(policy: ApprovalPolicy, amountMinor: number, currency: Currency): number {
  if (!policy.makerChecker) return 1;
  const second = policy.secondApprovalThresholds[currency];
  if (second != null && amountMinor > second) return 2;
  return 1;
}

/** Whether the requester may also be the approver for this amount. */
export function requesterMayApprove(policy: ApprovalPolicy, amountMinor: number, currency: Currency): boolean {
  return !policy.makerChecker || amountMinor <= policy.thresholds[currency];
}

export interface Approver {
  email: string;
  role: string;
}

/**
 * Why this person may not approve, or null when they may. Enforces
 * separation of duties: above the threshold the requester cannot approve,
 * and nobody may approve twice.
 */
export function approvalBlocker(
  policy: ApprovalPolicy,
  request: { amountMinor: number; currency: Currency; requestedByEmail: string; approvals: ApprovalRecord[] },
  approver: Approver,
): string | null {
  if (!policy.approverRoles.includes(approver.role)) return 'Your role cannot approve payments under your organisation’s approval policy.';
  if (request.approvals.some((a) => a.byEmail === approver.email && a.decision === 'approved')) return 'You have already approved this payment. Another approver is needed.';
  if (approver.email === request.requestedByEmail && !requesterMayApprove(policy, request.amountMinor, request.currency)) {
    return 'Separation of duties: you raised this payment, and its amount is above the limit for approving your own payments. Another approver is needed.';
  }
  return null;
}

export function approvalsGiven(approvals: ApprovalRecord[]): number {
  return approvals.filter((a) => a.decision === 'approved').length;
}

export function validatePolicy(p: Pick<ApprovalPolicy, 'thresholds' | 'secondApprovalThresholds' | 'approverRoles' | 'refundApproverRoles'>): string[] {
  const errors: string[] = [];
  for (const c of ['USD', 'ZWG'] as Currency[]) {
    if (!Number.isInteger(p.thresholds[c]) || p.thresholds[c] < 0) errors.push(`The ${c} self-approval limit must be zero or more.`);
    const s = p.secondApprovalThresholds[c];
    if (s != null && (!Number.isInteger(s) || s < p.thresholds[c])) errors.push(`The ${c} second-approval threshold must be at least the self-approval limit.`);
  }
  if (p.approverRoles.length === 0) errors.push('Choose at least one role that can approve payments.');
  if (p.refundApproverRoles.length === 0) errors.push('Choose at least one role that can approve refunds.');
  return errors;
}
