import { ApiError } from '@/services/api/errors';
import { DEFAULT_PLANS } from '@/domain/entitlements';
import { DEFAULT_TRIAL_POLICY, trialDaysRemaining, trialEndFor, type TrialPolicy } from '@/domain/trial';
import type { PublicPlan } from '@/types/commercial';
import type { TrialOverview, TrialRow, TrialStatus } from '@/types/trial';
import { mockDelay } from './delay';
import { REGISTERED_ORG_PREFIX } from './db';
import { logPlatform, planByCode, platform, requirePlatformPermission, savePlatform } from './platformStore';
import { mockEntitlements } from './access.mock';

/**
 * Demonstration trial services. They follow the server rules on the data kept
 * in this browser. Prices are never shown in the demonstration: the public
 * catalogue reads "Pricing to be confirmed", as the server does until prices
 * are published.
 */

const DAY = 86_400_000;
let policy: TrialPolicy = { ...DEFAULT_TRIAL_POLICY };

export const mockPublicService = {
  async plans(): Promise<PublicPlan[]> {
    return mockDelay(
      DEFAULT_PLANS.filter((p) => p.active).map((p) => ({
        code: p.code,
        name: p.name,
        description: p.description,
        currency: null,
        monthlyPriceMinor: null,
        annualPriceMinor: null,
        pricesPublished: false,
        includedVehicles: p.includedVehicles,
        includedUsers: p.includedUsers,
        modules: [...p.modules],
        customAgreement: p.customAgreement,
        trialDays: p.customAgreement ? 0 : p.trialDays,
        selfServiceTrial: !p.customAgreement && p.trialDays > 0,
      })),
      150,
    );
  },
};

export const mockTrialService = {
  async status(organisationId: string): Promise<TrialStatus> {
    const sub = platform().subscriptions[organisationId];
    const modules = mockEntitlements(organisationId).entitled;
    const started = sub?.trialStartedAt ?? null;
    const ended = sub?.status === 'trialing' && sub.trialEndsAt && new Date(sub.trialEndsAt) <= new Date();
    const status: TrialStatus['status'] = started && sub && (sub.status === 'trialing' || sub.status === 'expired') ? (ended ? 'expired' : sub.status) : 'none';
    return mockDelay(
      {
        status,
        planName: sub ? planByCode(sub.planCode).name : '',
        startedAt: started,
        endsAt: status === 'none' ? null : (sub?.trialEndsAt ?? null),
        daysRemaining: status === 'trialing' ? trialDaysRemaining(sub!.trialEndsAt) : 0,
        modules,
      },
      100,
    );
  },
};

function rows(): TrialRow[] {
  const p = platform();
  const now = new Date();
  return p.organisations
    .filter((o) => o.id.startsWith(REGISTERED_ORG_PREFIX))
    .map((o) => {
      const s = p.subscriptions[o.id];
      const status = p.accountStatus[o.id] ?? 'active';
      const ended = s?.status === 'trialing' && s.trialEndsAt && new Date(s.trialEndsAt) <= now;
      const subStatus = ended ? 'expired' : (s?.status ?? null);
      const admin = p.registeredUsers.find((u) => u.organisationId === o.id && u.role === 'organisation_admin');
      const stage: TrialRow['stage'] =
        status === 'pending_activation' ? 'pending_verification' : status === 'pending_review' ? 'pending_review' : !s ? 'other' : subStatus === 'trialing' ? 'trialing' : subStatus === 'expired' ? 'expired' : s.trialStartedAt && subStatus === 'active' ? 'converted' : 'other';
      return {
        organisationId: o.id,
        name: o.name,
        country: o.country,
        industry: o.industry,
        registeredAt: o.createdAt,
        activatedAt: s?.trialStartedAt ?? null,
        stage,
        accountStatus: status,
        planName: s ? planByCode(s.planCode).name : null,
        subscriptionStatus: subStatus,
        trialStartedAt: s?.trialStartedAt ?? null,
        trialEndsAt: s?.trialEndsAt ?? null,
        daysRemaining: stage === 'trialing' ? trialDaysRemaining(s!.trialEndsAt, now) : null,
        administrator: admin ? { name: `${admin.firstName} ${admin.lastName}`, email: admin.email, emailVerified: status !== 'pending_activation' } : null,
        emailDomain: admin?.email.split('@')[1] ?? null,
        riskFlags: [],
        review: 'none' as const,
        reviewNote: null,
        reviewedBy: null,
        reviewedAt: null,
        remindersSent: [],
      };
    })
    .sort((a, b) => b.registeredAt.localeCompare(a.registeredAt));
}

function overview(): TrialOverview {
  const r = rows();
  const now = Date.now();
  const started = r.filter((x) => x.trialStartedAt).length;
  const converted = r.filter((x) => x.stage === 'converted').length;
  return {
    rows: r,
    policy,
    metrics: {
      registrations: r.length,
      pendingVerification: r.filter((x) => x.stage === 'pending_verification').length,
      pendingReview: r.filter((x) => x.stage === 'pending_review').length,
      active: r.filter((x) => x.stage === 'trialing').length,
      expiringSoon: r.filter((x) => x.stage === 'trialing' && x.trialEndsAt && new Date(x.trialEndsAt).getTime() - now <= 3 * DAY).length,
      expired: r.filter((x) => x.stage === 'expired').length,
      converted,
      conversionRate: started ? Math.round((converted / started) * 100) : null,
    },
  };
}

const needReason = (reason: string | undefined) => {
  if (!reason || reason.trim().length < 10) throw new ApiError(422, { code: 'validation_error', message: 'Give a reason of at least 10 characters.', details: { reason: ['Give a reason of at least 10 characters.'] } });
  return reason.trim();
};

export const mockPlatformTrialService = {
  async overview(): Promise<TrialOverview> {
    requirePlatformPermission('platform:organisations:read');
    return mockDelay(overview(), 150);
  },
  async review(_organisationId: string, decision: 'approve' | 'decline', reason: string): Promise<TrialOverview> {
    requirePlatformPermission('platform:subscriptions:manage');
    needReason(reason);
    // Demonstration registrations are never flagged, so there is nothing to review here.
    throw new ApiError(409, { code: 'conflict', message: `Only a registration that is waiting for review can be ${decision === 'approve' ? 'approved' : 'declined'}. Demonstration registrations are never flagged; flagged registrations appear with the API server.` });
  },
  async end(organisationId: string, reason: string): Promise<TrialOverview> {
    requirePlatformPermission('platform:subscriptions:manage');
    const why = needReason(reason);
    const p = platform();
    const s = p.subscriptions[organisationId];
    if (!s || s.status !== 'trialing') throw new ApiError(409, { code: 'conflict', message: 'Only an active trial can be ended.' });
    const now = new Date().toISOString();
    p.subscriptions[organisationId] = { ...s, status: 'expired', trialEndsAt: now, currentPeriodEnd: now };
    logPlatform('trial_ended', organisationId, `Ended the trial: ${why}`);
    savePlatform();
    return mockDelay(overview(), 150);
  },
  async extend(organisationId: string, days: number, reason: string): Promise<TrialOverview> {
    requirePlatformPermission('platform:subscriptions:manage');
    const why = needReason(reason);
    const p = platform();
    const s = p.subscriptions[organisationId];
    if (!s || (s.status !== 'trialing' && s.status !== 'expired')) throw new ApiError(409, { code: 'conflict', message: 'Only a trial can be extended.' });
    const base = s.trialEndsAt && new Date(s.trialEndsAt) > new Date() ? new Date(s.trialEndsAt) : new Date();
    const ends = trialEndFor(base, days).toISOString();
    p.subscriptions[organisationId] = { ...s, status: 'trialing', trialEndsAt: ends, currentPeriodEnd: ends };
    logPlatform('subscription_extend_trial', organisationId, `Extended the trial by ${days} days: ${why}`);
    savePlatform();
    return mockDelay(overview(), 150);
  },
  async convert(_organisationId: string, _billingPeriod: 'monthly' | 'annual', reason: string): Promise<TrialOverview & { invoiceNumber: string }> {
    requirePlatformPermission('platform:billing:manage');
    needReason(reason);
    throw new ApiError(409, { code: 'demo_only', message: 'Activation invoices are issued by the API server. In the demonstration, the organisation administrator can request activation under Subscription & Billing.' });
  },
  async setPolicy(next: TrialPolicy, reason: string): Promise<TrialOverview> {
    requirePlatformPermission('platform:subscriptions:manage');
    const why = needReason(reason);
    policy = { ...next };
    logPlatform('trial_policy_changed', null, `Changed the trial eligibility rules: ${why}`);
    savePlatform();
    return mockDelay(overview(), 150);
  },
};
