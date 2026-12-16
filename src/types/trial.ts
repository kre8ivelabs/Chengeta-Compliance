import type { TrialPolicy, TrialRiskFlag, TrialStage } from '../domain/trial';

/** One self-registered organisation in the Control Centre trial list. */
export interface TrialRow {
  organisationId: string;
  name: string;
  country: string;
  industry: string;
  registeredAt: string;
  activatedAt: string | null;
  stage: TrialStage;
  accountStatus: string;
  planName: string | null;
  subscriptionStatus: string | null;
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  /** Whole days left, computed by the server. */
  daysRemaining: number | null;
  administrator: { name: string; email: string; emailVerified: boolean } | null;
  emailDomain: string | null;
  riskFlags: TrialRiskFlag[];
  review: 'none' | 'pending' | 'approved' | 'declined';
  reviewNote: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  remindersSent: number[];
}

export interface TrialMetrics {
  registrations: number;
  pendingVerification: number;
  pendingReview: number;
  active: number;
  /** Active trials ending within 3 days. */
  expiringSoon: number;
  expired: number;
  /** Trials that became paid (active or past due) subscriptions. */
  converted: number;
  /** converted ÷ trials started, as a whole percentage; null before any trial. */
  conversionRate: number | null;
}

export interface TrialOverview {
  metrics: TrialMetrics;
  rows: TrialRow[];
  policy: TrialPolicy;
}

/** What the customer sees about their own trial. Every value comes from the server. */
export interface TrialStatus {
  status: 'trialing' | 'expired' | 'none';
  planName: string;
  startedAt: string | null;
  endsAt: string | null;
  daysRemaining: number;
  modules: string[];
}

export type { TrialPolicy, TrialRiskFlag, TrialStage };
