/**
 * Free-trial rules, shared by the server, the web app and the demonstration
 * services. The server is the only authority: it starts trials, computes the
 * end date and decides eligibility. The browser only displays what it is told.
 *
 * A trial starts when the first administrator confirms their email address,
 * never when the registration form is submitted. Its length comes from the
 * chosen plan's trialDays (CHENGETA staff change it in Pricing, audited); the
 * default catalogue uses 14 calendar days. Timestamps are UTC instants.
 */

export const DEFAULT_TRIAL_DAYS = 14;
const DAY = 86_400_000;

/** Reminders before the end, in days. The expiry notice is sent separately. */
export const TRIAL_REMINDER_DAYS = [7, 3, 1] as const;
/** Marker stored for the expiry notice. */
export const TRIAL_EXPIRED_NOTICE = 0;

/** End of a trial that starts at `start`: exactly `days` × 24 hours later (UTC). */
export function trialEndFor(start: Date, days: number): Date {
  return new Date(start.getTime() + days * DAY);
}

/** Whole days left, rounded up: 13 days 2 hours left reads "14 days". 0 once ended. */
export function trialDaysRemaining(endsAt: Date | string | null, now: Date = new Date()): number {
  if (!endsAt) return 0;
  const ms = new Date(endsAt).getTime() - now.getTime();
  return ms <= 0 ? 0 : Math.ceil(ms / DAY);
}

/**
 * The reminder to send now, if any, given those already sent. When several
 * thresholds have passed (the job was not running), only the nearest one is
 * sent, and the earlier ones are marked so they are never sent late.
 */
export function trialReminderDue(endsAt: Date, sent: readonly number[], now: Date = new Date()): { send: number; mark: number[] } | null {
  const left = endsAt.getTime() - now.getTime();
  if (left <= 0) return null;
  const passed = TRIAL_REMINDER_DAYS.filter((d) => left <= d * DAY);
  if (!passed.length) return null;
  const nearest = Math.min(...passed);
  if (sent.includes(nearest)) return null;
  return { send: nearest, mark: passed.filter((d) => !sent.includes(d)) };
}

/**
 * Trial eligibility and abuse rules. Stored on CommercialSettings.trialPolicy;
 * missing fields take these defaults. Signals send a registration to staff
 * review; none of them blocks an organisation permanently, and an IP address
 * alone never does.
 */
export interface TrialPolicy {
  /** Self-service trials on or off. Off: every new registration waits for review. */
  selfServiceTrials: boolean;
  /** Registrations with a disposable email address are reviewed before the trial starts. */
  reviewDisposableEmail: boolean;
  /** More trials than this from one email domain within the window are reviewed. 0 turns the check off. */
  maxTrialsPerEmailDomain: number;
  domainWindowDays: number;
  /** More registrations than this from one network address in 24 hours are reviewed (with another signal, or on their own above twice the limit). 0 turns it off. */
  maxRegistrationsPerIpPerDay: number;
  /** Domains always reviewed. Lower case, no @. */
  reviewEmailDomains: string[];
}

export const DEFAULT_TRIAL_POLICY: TrialPolicy = {
  selfServiceTrials: true,
  reviewDisposableEmail: true,
  maxTrialsPerEmailDomain: 3,
  domainWindowDays: 90,
  maxRegistrationsPerIpPerDay: 5,
  reviewEmailDomains: [],
};

export function trialPolicyOf(stored: unknown): TrialPolicy {
  const s = (stored && typeof stored === 'object' ? stored : {}) as Partial<TrialPolicy>;
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : d);
  return {
    selfServiceTrials: typeof s.selfServiceTrials === 'boolean' ? s.selfServiceTrials : DEFAULT_TRIAL_POLICY.selfServiceTrials,
    reviewDisposableEmail: typeof s.reviewDisposableEmail === 'boolean' ? s.reviewDisposableEmail : DEFAULT_TRIAL_POLICY.reviewDisposableEmail,
    maxTrialsPerEmailDomain: num(s.maxTrialsPerEmailDomain, DEFAULT_TRIAL_POLICY.maxTrialsPerEmailDomain),
    domainWindowDays: num(s.domainWindowDays, DEFAULT_TRIAL_POLICY.domainWindowDays) || DEFAULT_TRIAL_POLICY.domainWindowDays,
    maxRegistrationsPerIpPerDay: num(s.maxRegistrationsPerIpPerDay, DEFAULT_TRIAL_POLICY.maxRegistrationsPerIpPerDay),
    reviewEmailDomains: Array.isArray(s.reviewEmailDomains) ? s.reviewEmailDomains.filter((d): d is string => typeof d === 'string').map((d) => d.toLowerCase()) : [],
  };
}

/** A short, non-exhaustive list of disposable-mail domains. Extend through reviewEmailDomains. */
export const DISPOSABLE_EMAIL_DOMAINS = new Set([
  'mailinator.com',
  'guerrillamail.com',
  'guerrillamail.net',
  '10minutemail.com',
  'tempmail.com',
  'temp-mail.org',
  'yopmail.com',
  'trashmail.com',
  'sharklasers.com',
  'getnada.com',
  'dispostable.com',
  'maildrop.cc',
  'throwawaymail.com',
  'fakeinbox.com',
]);

export const emailDomainOf = (email: string) => email.trim().toLowerCase().split('@')[1] ?? '';

export type TrialRiskFlag = 'self_service_off' | 'disposable_email' | 'listed_domain' | 'domain_trial_count' | 'network_registration_count';

export const TRIAL_RISK_LABEL: Record<TrialRiskFlag, string> = {
  self_service_off: 'Self-service trials are turned off: every registration is reviewed.',
  disposable_email: 'The administrator used a disposable email address.',
  listed_domain: 'The email domain is on the review list.',
  domain_trial_count: 'Several trials were already started from this email domain recently.',
  network_registration_count: 'Several registrations came from the same network address within 24 hours.',
};

/** Short form for tables; the full sentence is TRIAL_RISK_LABEL. */
export const TRIAL_RISK_SHORT: Record<TrialRiskFlag, string> = {
  self_service_off: 'Self-service off',
  disposable_email: 'Disposable email',
  listed_domain: 'Listed domain',
  domain_trial_count: 'Repeat domain',
  network_registration_count: 'Repeat network address',
};

export interface TrialRiskInput {
  adminEmail: string;
  /** Trials started (or registrations awaiting activation) from the same email domain within the window. */
  domainTrials: number;
  /** Registrations from the same network address in the last 24 hours, this one excluded. */
  networkRegistrations: number;
}

/**
 * Signals and the decision for one registration. "review" holds the trial
 * until CHENGETA staff approve it; the organisation and its data are kept.
 */
export function assessTrialRisk(policy: TrialPolicy, input: TrialRiskInput): { flags: TrialRiskFlag[]; decision: 'allow' | 'review' } {
  const flags: TrialRiskFlag[] = [];
  const domain = emailDomainOf(input.adminEmail);
  if (!policy.selfServiceTrials) flags.push('self_service_off');
  if (policy.reviewDisposableEmail && DISPOSABLE_EMAIL_DOMAINS.has(domain)) flags.push('disposable_email');
  if (policy.reviewEmailDomains.includes(domain)) flags.push('listed_domain');
  if (policy.maxTrialsPerEmailDomain > 0 && input.domainTrials >= policy.maxTrialsPerEmailDomain) flags.push('domain_trial_count');
  if (policy.maxRegistrationsPerIpPerDay > 0 && input.networkRegistrations >= policy.maxRegistrationsPerIpPerDay) flags.push('network_registration_count');
  // A shared network (an office, a mobile carrier) is common: the address alone
  // sends a registration to review only far above the limit.
  const ipOnly = flags.length === 1 && flags[0] === 'network_registration_count';
  const review = flags.length > 0 && (!ipOnly || input.networkRegistrations >= policy.maxRegistrationsPerIpPerDay * 2);
  return { flags, decision: review ? 'review' : 'allow' };
}

/** Where a registered organisation is in the trial journey. */
export type TrialStage = 'pending_verification' | 'pending_review' | 'declined' | 'trialing' | 'expired' | 'converted' | 'other';

/** Initials of the legal name (2–4 characters), for the short code shown in the app when none is given. */
export function shortCodeFor(legalName: string): string {
  const skip = new Set(['THE', 'AND', 'OF', 'PVT', 'LTD', 'PRIVATE', 'LIMITED']);
  const words = legalName.toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').split(/\s+/).filter((w) => w && !skip.has(w));
  let code = words.map((w) => w[0]).join('').slice(0, 4);
  if (code.length < 2) code = (words[0] ?? '').slice(0, 3);
  return code.length >= 2 ? code : 'ORG';
}

/**
 * Version of the terms of use and privacy notice accepted at registration.
 * Change it when the published legal pages change, so each acceptance records what was agreed.
 */
export const TERMS_VERSION = '2026-12-draft';
