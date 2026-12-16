import { describe, expect, it } from 'vitest';
import { assessTrialRisk, DEFAULT_TRIAL_DAYS, DEFAULT_TRIAL_POLICY, emailDomainOf, shortCodeFor, trialDaysRemaining, trialEndFor, trialPolicyOf, trialReminderDue } from '../trial';
import { DEFAULT_PLANS } from '../entitlements';

const DAY = 86_400_000;
const start = new Date('2026-12-01T10:00:00Z');

describe('trial window', () => {
  it('is 14 days by default for every self-service plan', () => {
    expect(DEFAULT_TRIAL_DAYS).toBe(14);
    for (const p of DEFAULT_PLANS.filter((x) => !x.customAgreement)) expect(p.trialDays).toBe(14);
  });

  it('ends exactly 14 × 24 hours after it starts, in UTC', () => {
    expect(trialEndFor(start, 14).toISOString()).toBe('2026-12-15T10:00:00.000Z');
  });

  it('counts whole days left, rounded up, and 0 once ended', () => {
    const end = trialEndFor(start, 14);
    expect(trialDaysRemaining(end, start)).toBe(14);
    expect(trialDaysRemaining(end, new Date(start.getTime() + 2 * 3_600_000))).toBe(14);
    expect(trialDaysRemaining(end, new Date(end.getTime() - 1))).toBe(1);
    expect(trialDaysRemaining(end, end)).toBe(0);
    expect(trialDaysRemaining(null, start)).toBe(0);
  });
});

describe('trial reminders', () => {
  const end = trialEndFor(start, 14);
  const at = (daysLeft: number) => new Date(end.getTime() - daysLeft * DAY);

  it('sends nothing before 7 days are left', () => {
    expect(trialReminderDue(end, [], at(8))).toBeNull();
  });

  it('sends the 7, 3 and 1 day reminders once each', () => {
    expect(trialReminderDue(end, [], at(7))).toEqual({ send: 7, mark: [7] });
    expect(trialReminderDue(end, [7], at(6))).toBeNull();
    expect(trialReminderDue(end, [7], at(3))).toEqual({ send: 3, mark: [3] });
    expect(trialReminderDue(end, [7, 3], at(1))).toEqual({ send: 1, mark: [1] });
    expect(trialReminderDue(end, [7, 3, 1], at(0.5))).toBeNull();
  });

  it('sends only the nearest reminder when the job missed earlier ones', () => {
    expect(trialReminderDue(end, [], at(0.5))).toEqual({ send: 1, mark: [7, 3, 1] });
  });

  it('sends no reminder after the end (expiry is handled separately)', () => {
    expect(trialReminderDue(end, [], new Date(end.getTime() + 1))).toBeNull();
  });
});

describe('trial eligibility', () => {
  const base = { adminEmail: 'ops@haulage.co.zw', domainTrials: 0, networkRegistrations: 0 };

  it('allows an ordinary registration', () => {
    expect(assessTrialRisk(DEFAULT_TRIAL_POLICY, base)).toEqual({ flags: [], decision: 'allow' });
  });

  it('sends disposable addresses, listed domains and repeat domains to review', () => {
    expect(assessTrialRisk(DEFAULT_TRIAL_POLICY, { ...base, adminEmail: 'x@mailinator.com' })).toEqual({ flags: ['disposable_email'], decision: 'review' });
    expect(assessTrialRisk({ ...DEFAULT_TRIAL_POLICY, reviewEmailDomains: ['haulage.co.zw'] }, base).decision).toBe('review');
    expect(assessTrialRisk(DEFAULT_TRIAL_POLICY, { ...base, domainTrials: 3 })).toEqual({ flags: ['domain_trial_count'], decision: 'review' });
  });

  it('does not hold a registration on the network address alone unless far above the limit', () => {
    expect(assessTrialRisk(DEFAULT_TRIAL_POLICY, { ...base, networkRegistrations: 5 })).toEqual({ flags: ['network_registration_count'], decision: 'allow' });
    expect(assessTrialRisk(DEFAULT_TRIAL_POLICY, { ...base, networkRegistrations: 10 }).decision).toBe('review');
  });

  it('reviews everything when self-service trials are off', () => {
    expect(assessTrialRisk({ ...DEFAULT_TRIAL_POLICY, selfServiceTrials: false }, base).decision).toBe('review');
  });

  it('turns a check off with 0', () => {
    expect(assessTrialRisk({ ...DEFAULT_TRIAL_POLICY, maxTrialsPerEmailDomain: 0, maxRegistrationsPerIpPerDay: 0 }, { ...base, domainTrials: 50, networkRegistrations: 50 }).decision).toBe('allow');
  });

  it('reads a stored policy defensively', () => {
    expect(trialPolicyOf(null)).toEqual(DEFAULT_TRIAL_POLICY);
    expect(trialPolicyOf({ maxTrialsPerEmailDomain: -1, reviewEmailDomains: ['Example.CO.ZW', 4] })).toMatchObject({ maxTrialsPerEmailDomain: 3, reviewEmailDomains: ['example.co.zw'] });
  });
});

describe('helpers', () => {
  it('reads the email domain', () => {
    expect(emailDomainOf(' Admin@Haulage.CO.ZW ')).toBe('haulage.co.zw');
  });
  it('derives a short code from the legal name', () => {
    expect(shortCodeFor('Zambezi Freight & Haulage (Pvt) Ltd')).toBe('ZFH');
    expect(shortCodeFor('Acme')).toBe('ACM');
  });
});
