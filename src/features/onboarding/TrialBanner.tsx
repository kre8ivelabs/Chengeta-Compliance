import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/app/contexts/AuthContext';
import { useOrgId } from '@/hooks/useFleetQueries';
import { usePermission } from '@/hooks/useAccess';
import { ButtonLink } from '@/components/ui/ButtonLink';
import { MODULE_LABEL } from '@/domain/entitlements';
import { ROUTES } from '@/constants/routes';
import { trialService } from '@/services/trialService';
import { formatLocalDate } from './trialFormat';

/**
 * The customer's 14-day free trial indicator. Every value (dates, days left,
 * modules) comes from the server; the browser only formats dates in the
 * person's local time zone. Shown for trialing and expired trials only.
 */
export function TrialBanner() {
  const { user } = useAuth();
  const org = useOrgId();
  const canChoosePlan = usePermission('subscription.manage');
  const [showModules, setShowModules] = useState(false);
  const { data } = useQuery({
    queryKey: ['trial', org],
    queryFn: () => trialService.status(org),
    enabled: !!org && !!user && !user.platformRole,
    staleTime: 60_000,
  });
  if (!data || data.status === 'none') return null;

  const labels = data.modules.map((m) => MODULE_LABEL[m as keyof typeof MODULE_LABEL] ?? m);
  const expired = data.status === 'expired';
  const dates = `${data.startedAt ? formatLocalDate(data.startedAt) : '—'} to ${data.endsAt ? formatLocalDate(data.endsAt) : '—'}`;

  return (
    <section
      aria-label="Free trial"
      data-testid="trial-banner"
      className={`rounded-card px-4 py-3 text-sm ${expired ? 'border border-warning bg-warning-soft' : 'bg-brand-light'}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold text-ink">
            {expired ? 'Your 14-day free trial has ended' : '14-Day Free Trial'}
            <span className="font-normal text-ink-secondary"> · {data.planName} plan</span>
          </p>
          <p className="text-ink-secondary">
            {expired ? (
              <>Your records are kept. Choose a plan to restore access to the trial modules. Billing and account settings stay available.</>
            ) : (
              <>
                <span data-testid="trial-days-remaining" className="font-medium text-ink">
                  {data.daysRemaining} {data.daysRemaining === 1 ? 'day' : 'days'} remaining
                </span>{' '}
                · <span data-testid="trial-banner-dates">{dates}</span> ·{' '}
                <button type="button" className="text-brand-secondary underline" aria-expanded={showModules} onClick={() => setShowModules((v) => !v)}>
                  {labels.length} modules included
                </button>
              </>
            )}
          </p>
        </div>
        {canChoosePlan ? (
          <ButtonLink to={ROUTES.billing} size="sm" variant={expired ? 'primary' : 'secondary'}>
            {expired ? 'Choose a plan' : 'Upgrade or select a plan'}
          </ButtonLink>
        ) : (
          <span className="text-xs text-ink-secondary">Ask your account administrator to choose a plan.</span>
        )}
      </div>
      {showModules && !expired && (
        <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Modules in your trial">
          {labels.map((l) => (
            <li key={l} className="rounded-full bg-white px-2.5 py-0.5 text-xs text-ink-secondary">
              {l}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
