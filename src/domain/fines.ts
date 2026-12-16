/**
 * Traffic fines and enforcement: monitoring, official-link payment handoff
 * and receipt verification. Pure and shared by the API and the
 * demonstration build.
 *
 * CHENGETA records notices and evidence. It never collects, holds or
 * forwards fine money and is not a ZRP agent. A notice is Paid only after an
 * official receipt is verified by a second person, or an authorised provider
 * confirms payment through a Live integration.
 */
import type { Currency } from '../types/compliance';
import { toCsv } from './csv';
import { ATTRIBUTION_STATUS_LABEL, REPEAT_OFFENDER_MONTHS, REPEAT_OFFENDER_THRESHOLD, type AttributionStatus } from './fineAttribution';

export type FinePaymentStatus = 'outstanding' | 'pending_payment' | 'payment_processing' | 'paid' | 'failed' | 'cancelled';
export type FineVerification = 'unverified' | 'verified';
export type FineDisputeStatus = 'none' | 'open' | 'under_review' | 'upheld' | 'rejected' | 'withdrawn';
export type FineSource = 'manual' | 'import' | 'provider';

export const FINE_PAYMENT_LABEL: Record<FinePaymentStatus, string> = {
  outstanding: 'Outstanding',
  pending_payment: 'Pending payment',
  payment_processing: 'Payment processing',
  paid: 'Paid',
  failed: 'Payment failed',
  cancelled: 'Cancelled',
};
export const FINE_DISPUTE_LABEL: Record<FineDisputeStatus, string> = {
  none: 'No dispute',
  open: 'Disputed',
  under_review: 'Dispute under review',
  upheld: 'Dispute upheld',
  rejected: 'Dispute rejected',
  withdrawn: 'Dispute withdrawn',
};
export const FINE_SOURCE_LABEL: Record<FineSource, string> = {
  manual: 'Manually recorded',
  import: 'Imported',
  provider: 'Provider (Live integration)',
};

/** Attempt lifecycle for the official-link handoff. */
export type FineAttemptStatus = 'handoff_opened' | 'awaiting_receipt' | 'confirmed' | 'failed' | 'cancelled';
export const FINE_ATTEMPT_LABEL: Record<FineAttemptStatus, string> = {
  handoff_opened: 'Official portal opened',
  awaiting_receipt: 'Paid on portal, awaiting receipt',
  confirmed: 'Confirmed by verified receipt',
  failed: 'Failed',
  cancelled: 'Cancelled',
};
export const OPEN_ATTEMPT: readonly FineAttemptStatus[] = ['handoff_opened', 'awaiting_receipt'];

export const OPEN_DISPUTE: readonly FineDisputeStatus[] = ['open', 'under_review'];
export const DISPUTE_FLOW: Record<FineDisputeStatus, FineDisputeStatus[]> = {
  none: ['open'],
  open: ['under_review', 'withdrawn'],
  under_review: ['upheld', 'rejected', 'withdrawn'],
  upheld: [],
  rejected: ['open'],
  withdrawn: ['open'],
};

/** Official portals named by ZRP. Payment happens there, never in CHENGETA. */
export const OFFICIAL_FINE_PORTAL = 'https://www.paymyfines.gov.zw/';

export interface FineNoticeLike {
  id: string;
  vehicleId: string | null;
  vehicleLabel: string | null;
  department: string | null;
  branch: string | null;
  noticeDate: string;
  offenceDate: string;
  amount: { amount: number; currency: Currency } | null;
  amountVerified: boolean;
  verification: FineVerification;
  paymentStatus: FinePaymentStatus;
  disputeStatus: FineDisputeStatus;
  /** Attributed driver (set only when the attribution is matched). */
  driverId?: string | null;
  driverName?: string | null;
  attributionStatus?: AttributionStatus;
}

/** Why a payment cannot be started, or null when it can. */
export function paymentBlocker(n: Pick<FineNoticeLike, 'verification' | 'paymentStatus' | 'disputeStatus' | 'amountVerified'>): string | null {
  if (n.verification !== 'verified') return 'Verify the notice on the official portal before paying it.';
  if (OPEN_DISPUTE.includes(n.disputeStatus)) return 'This notice is under dispute. Resolve the dispute before paying.';
  if (n.paymentStatus === 'paid') return 'This notice is already paid.';
  if (n.paymentStatus === 'cancelled') return 'This notice has been cancelled.';
  if (n.paymentStatus === 'pending_payment' || n.paymentStatus === 'payment_processing') return 'A payment is already in progress for this notice.';
  return null;
}

const isOutstanding = (n: FineNoticeLike) => !['paid', 'cancelled'].includes(n.paymentStatus);

export interface FineSummary {
  total: number;
  outstanding: number;
  paid: number;
  disputed: number;
  unverified: number;
  inProgress: number;
  /** Verified outstanding amounts per currency. Currencies are never added together. */
  verifiedOutstanding: Record<Currency, number>;
  /** Outstanding notices whose amount has not been verified, so it is not in the total. */
  outstandingUnverifiedAmount: number;
  trend: { month: string; notices: number; verified: Record<Currency, number> }[];
  byVehicle: { vehicleId: string | null; label: string; notices: number; outstanding: number; verifiedOutstanding: Record<Currency, number> }[];
  byDepartment: { key: string; notices: number; outstanding: number }[];
  byBranch: { key: string; notices: number; outstanding: number }[];
  /** Notices per attributed driver. Only matched attributions count; suggestions do not. */
  byDriver: { driverId: string; name: string; notices: number; outstanding: number; paid: number; disputed: number; recent: number; repeatOffender: boolean; verifiedOutstanding: Record<Currency, number> }[];
  attribution: { matched: number; unassigned: number; awaitingReview: number; needsVerification: number };
}

const zeroMoney = (): Record<Currency, number> => ({ USD: 0, ZWG: 0 });
const add = (m: Record<Currency, number>, a: { amount: number; currency: Currency }) => {
  m[a.currency] = Math.round((m[a.currency] + a.amount) * 100) / 100;
};

export function summariseFines(notices: FineNoticeLike[], today: Date, months = 12): FineSummary {
  const verifiedOutstanding = zeroMoney();
  let outstandingUnverifiedAmount = 0;
  const monthKeys: string[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - i, 1));
    monthKeys.push(d.toISOString().slice(0, 7));
  }
  const trend = new Map(monthKeys.map((m) => [m, { month: m, notices: 0, verified: zeroMoney() }]));
  const byVehicle = new Map<string, FineSummary['byVehicle'][number]>();
  const group = (map: Map<string, { key: string; notices: number; outstanding: number }>, key: string, out: boolean) => {
    const g = map.get(key) ?? map.set(key, { key, notices: 0, outstanding: 0 }).get(key)!;
    g.notices++;
    if (out) g.outstanding++;
  };
  const byDept = new Map<string, { key: string; notices: number; outstanding: number }>();
  const byBranch = new Map<string, { key: string; notices: number; outstanding: number }>();
  const byDriver = new Map<string, FineSummary['byDriver'][number]>();
  const attribution = { matched: 0, unassigned: 0, awaitingReview: 0, needsVerification: 0 };
  const since = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - REPEAT_OFFENDER_MONTHS, today.getUTCDate())).toISOString().slice(0, 10);
  for (const n of notices) {
    const out = isOutstanding(n);
    const verifiedAmount = n.amount && n.amountVerified && n.verification === 'verified' ? n.amount : null;
    if (out) {
      if (verifiedAmount) add(verifiedOutstanding, verifiedAmount);
      else outstandingUnverifiedAmount++;
    }
    const t = trend.get(n.offenceDate.slice(0, 7));
    if (t) {
      t.notices++;
      if (verifiedAmount) add(t.verified, verifiedAmount);
    }
    const vk = n.vehicleId ?? 'unmatched';
    const v = byVehicle.get(vk) ?? byVehicle.set(vk, { vehicleId: n.vehicleId, label: n.vehicleLabel ?? 'Not matched to a vehicle', notices: 0, outstanding: 0, verifiedOutstanding: zeroMoney() }).get(vk)!;
    v.notices++;
    if (out) {
      v.outstanding++;
      if (verifiedAmount) add(v.verifiedOutstanding, verifiedAmount);
    }
    group(byDept, n.department || 'No department', out);
    group(byBranch, n.branch || 'No branch', out);
    const a = n.attributionStatus;
    if (a === 'matched') attribution.matched++;
    else if (a === 'unassigned') attribution.unassigned++;
    else if (a === 'ambiguous' || a === 'manual_review') attribution.awaitingReview++;
    else if (a === 'unverified') attribution.needsVerification++;
    if (n.driverId && (a === undefined || a === 'matched') && n.paymentStatus !== 'cancelled') {
      const d = byDriver.get(n.driverId) ?? byDriver.set(n.driverId, { driverId: n.driverId, name: n.driverName ?? 'Driver', notices: 0, outstanding: 0, paid: 0, disputed: 0, recent: 0, repeatOffender: false, verifiedOutstanding: zeroMoney() }).get(n.driverId)!;
      d.notices++;
      if (out) d.outstanding++;
      if (n.paymentStatus === 'paid') d.paid++;
      if (OPEN_DISPUTE.includes(n.disputeStatus)) d.disputed++;
      if (n.offenceDate >= since) d.recent++;
      if (out && verifiedAmount) add(d.verifiedOutstanding, verifiedAmount);
    }
  }
  for (const d of byDriver.values()) d.repeatOffender = d.recent >= REPEAT_OFFENDER_THRESHOLD;
  const sortGroups = (m: Map<string, { key: string; notices: number; outstanding: number }>) => [...m.values()].sort((a, b) => b.notices - a.notices);
  return {
    total: notices.length,
    outstanding: notices.filter(isOutstanding).length,
    paid: notices.filter((n) => n.paymentStatus === 'paid').length,
    disputed: notices.filter((n) => OPEN_DISPUTE.includes(n.disputeStatus)).length,
    unverified: notices.filter((n) => n.verification === 'unverified').length,
    inProgress: notices.filter((n) => n.paymentStatus === 'pending_payment' || n.paymentStatus === 'payment_processing').length,
    verifiedOutstanding,
    outstandingUnverifiedAmount,
    trend: [...trend.values()],
    byVehicle: [...byVehicle.values()].sort((a, b) => b.notices - a.notices).slice(0, 50),
    byDepartment: sortGroups(byDept),
    byBranch: sortGroups(byBranch),
    byDriver: [...byDriver.values()].sort((a, b) => b.outstanding - a.outstanding || b.notices - a.notices || a.name.localeCompare(b.name)),
    attribution,
  };
}

export const normaliseNoticeReference = (s: string) => s.replace(/[\s-]+/g, '').toUpperCase();

export const FINE_CSV_HEADERS = ['notice_reference', 'registration', 'vehicle', 'department', 'offence', 'offence_date', 'notice_date', 'location', 'amount', 'currency', 'amount_verified', 'verification', 'payment_status', 'dispute_status', 'source', 'last_verified_at', 'official_receipt', 'offence_time', 'driver', 'driver_attribution'];

/** Formula-safe CSV of notices. Amounts keep their own currency column. */
export function fineNoticesCsv(
  notices: (FineNoticeLike & { noticeReference: string; registration: string; offenceDescription: string; location: string | null; source: FineSource; lastVerifiedAt: string | null; officialReceiptRef: string | null; offenceTime?: string | null })[],
): string {
  return toCsv(
    FINE_CSV_HEADERS,
    notices.map((n) => [n.noticeReference, n.registration, n.vehicleLabel, n.department, n.offenceDescription, n.offenceDate, n.noticeDate, n.location, n.amount?.amount, n.amount?.currency, n.amountVerified ? 'yes' : 'no', n.verification, FINE_PAYMENT_LABEL[n.paymentStatus], FINE_DISPUTE_LABEL[n.disputeStatus], n.source, n.lastVerifiedAt, n.officialReceiptRef, n.offenceTime ?? '', n.driverName ?? '', n.attributionStatus ? ATTRIBUTION_STATUS_LABEL[n.attributionStatus] : '']),
  );
}
