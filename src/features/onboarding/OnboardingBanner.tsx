import { ButtonLink } from '@/components/ui/ButtonLink';
import { ROUTES } from '@/constants/routes';
import { useOnboarding } from '@/hooks/useCommercialQueries';

/** Shown on the dashboard until onboarding is finished. */
export function OnboardingBanner() {
  const view = useOnboarding();
  const st = view.data?.state;
  if (!st || st.completedAt) return null;
  const done = new Set([1, 2, 3, 4, 5, 6, ...st.completedSteps, ...st.skippedSteps]).size;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-brand-200 bg-brand-light px-4 py-3 text-sm">
      <span>
        <span className="font-semibold text-ink">Finish setting up your organisation.</span> <span className="text-ink-secondary">{done} of 11 steps done.</span>
      </span>
      <ButtonLink to={ROUTES.onboarding} size="sm">
        Continue set-up
      </ButtonLink>
    </div>
  );
}
