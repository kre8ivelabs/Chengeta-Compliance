import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Check, Circle, MinusCircle } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { ErrorState } from '@/components/ui/ErrorState';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import { useToast } from '@/components/feedback/ToastProvider';
import { usePermission } from '@/hooks/usePermission';
import { useBilling, useMarkOnboardingStep, useOnboarding } from '@/hooks/useCommercialQueries';
import { errorMessage } from '@/services/api/errors';
import { ROUTES } from '@/constants/routes';
import { ONBOARDING_STEPS, type ImportKind } from '@/types/commercial';
import { InvitationLinks, InviteModal } from '@/features/admin/UsersPage';
import { CsvImportPanel, ImportHistory } from './CsvImport';

type StepState = 'done' | 'skipped' | 'open';

function StepIcon({ s }: { s: StepState }) {
  if (s === 'done') return <Check className="h-4 w-4 text-success-text" aria-hidden />;
  if (s === 'skipped') return <MinusCircle className="h-4 w-4 text-ink-muted" aria-hidden />;
  return <Circle className="h-4 w-4 text-ink-muted" aria-hidden />;
}

export default function OnboardingPage() {
  const view = useOnboarding();
  const billing = useBilling();
  const mark = useMarkOnboardingStep();
  const canManage = usePermission('organisation.settings.manage');
  const canInvite = usePermission('users.invite');
  const { notify } = useToast();
  const navigate = useNavigate();
  const [active, setActive] = useState<number | null>(null);
  const [inviting, setInviting] = useState(false);
  const [links, setLinks] = useState<{ email: string; url: string }[] | null>(null);
  const [importKind, setImportKind] = useState<ImportKind>('vehicles');
  const [error, setError] = useState<string | null>(null);

  if (view.isError) return <ErrorState message={errorMessage(view.error)} onRetry={() => void view.refetch()} />;
  if (!view.data) return <PageSkeleton />;
  const { state, facts } = view.data;
  const stateOf = (n: number): StepState => (n <= 6 || state.completedSteps.includes(n) ? 'done' : state.skippedSteps.includes(n) ? 'skipped' : 'open');
  const firstOpen = [7, 8, 9, 10, 11].find((n) => stateOf(n) === 'open') ?? 11;
  const current = active ?? firstOpen;
  const doneCount = ONBOARDING_STEPS.filter((_, i) => stateOf(i + 1) !== 'open').length;

  const set = async (step: number, outcome: 'done' | 'skipped') => {
    setError(null);
    try {
      await mark.mutateAsync({ step, outcome });
      if (step === 11 && outcome === 'done') {
        notify({ tone: 'success', title: 'Onboarding complete' });
        navigate(ROUTES.dashboard);
        return;
      }
      setActive(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const actions = (step: number, opts: { canSkip?: boolean; doneLabel?: string; doneDisabled?: string } = {}) =>
    canManage ? (
      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
        <Button size="sm" loading={mark.isPending} disabled={!!opts.doneDisabled} onClick={() => void set(step, 'done')}>
          {opts.doneLabel ?? 'Mark as done'}
        </Button>
        {opts.canSkip !== false && (
          <Button size="sm" variant="ghost" onClick={() => void set(step, 'skipped')}>
            Skip for now
          </Button>
        )}
        {opts.doneDisabled && <span className="text-xs text-ink-secondary">{opts.doneDisabled}</span>}
      </div>
    ) : (
      <p className="border-t border-line pt-3 text-xs text-ink-secondary">Only an organisation administrator can mark onboarding steps.</p>
    );

  const sub = billing.data?.subscription;
  const checklist: [string, boolean][] = [
    ['Organisation registered', true],
    ['People invited', facts.invitedUsers > 0],
    ['Plan confirmed', stateOf(8) === 'done'],
    [`Vehicles in the register (${facts.vehicles})`, facts.vehicles > 0],
    [`Drivers in the register (${facts.drivers})`, facts.drivers > 0],
    ['Compliance requirements reviewed', facts.complianceConfigured],
    [`Compliance records captured (${facts.recordsCaptured})`, facts.recordsCaptured > 0],
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Set up your organisation"
        description="Finish these steps to start tracking compliance. You can skip a step and return to it later."
        actions={<Badge tone={state.completedAt ? 'success' : 'neutral'}>{state.completedAt ? 'Completed' : `${doneCount} of 11 steps`}</Badge>}
      />
      <div className="grid gap-6 lg:grid-cols-[16rem_1fr]">
        <nav aria-label="Onboarding steps">
          <ol className="space-y-1">
            {ONBOARDING_STEPS.map((label, i) => {
              const n = i + 1;
              const s = stateOf(n);
              const selectable = n >= 7;
              const cls = `flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm ${n === current ? 'bg-white font-semibold text-ink shadow-sm' : 'text-ink-secondary'}`;
              return (
                <li key={label}>
                  {selectable ? (
                    <button type="button" className={`${cls} hover:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-secondary`} aria-current={n === current ? 'step' : undefined} onClick={() => setActive(n)}>
                      <StepIcon s={s} /> <span className="tabular-nums">{n}.</span> {label}
                      <span className="sr-only">({s === 'open' ? 'to do' : s})</span>
                    </button>
                  ) : (
                    <span className={cls}>
                      <StepIcon s={s} /> <span className="tabular-nums">{n}.</span> {label}
                      <span className="sr-only">(done at registration)</span>
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
        </nav>

        <Card>
          <CardHeader title={`${current}. ${ONBOARDING_STEPS[current - 1]}`} actions={stateOf(current) !== 'open' && <Badge tone={stateOf(current) === 'done' ? 'success' : 'neutral'}>{stateOf(current) === 'done' ? 'Done' : 'Skipped'}</Badge>} />
          <CardBody className="space-y-4 text-sm">
            {current === 7 && (
              <>
                <p className="text-ink-secondary">Invite the people who manage your fleet, compliance and finance. Each person gets a role that limits what they can see and change.</p>
                <p>
                  Invited so far: <span className="font-semibold">{facts.invitedUsers}</span>
                </p>
                {canInvite && (
                  <Button size="sm" variant="secondary" onClick={() => setInviting(true)}>
                    Invite people
                  </Button>
                )}
                {actions(7)}
              </>
            )}
            {current === 8 && (
              <>
                <p className="text-ink-secondary">Your organisation is on a free trial. Review the plan, its limits and current prices before the trial ends.</p>
                {sub && (
                  <p>
                    Plan: <span className="font-semibold">{billing.data?.plan.name}</span>
                    {sub.trialEndsAt && <> · trial ends {new Date(sub.trialEndsAt).toLocaleDateString()}</>}
                  </p>
                )}
                <Link className="font-medium text-brand-secondary hover:underline" to={`${ROUTES.billing}?tab=plans`}>
                  Review plans and prices
                </Link>
                {actions(8, { doneLabel: 'Plan confirmed' })}
              </>
            )}
            {current === 9 && (
              <>
                <p className="text-ink-secondary">Bring in your existing vehicles and drivers from a spreadsheet, or add them one at a time from the registers.</p>
                <div className="flex gap-2" role="radiogroup" aria-label="What to import">
                  {(['vehicles', 'drivers'] as const).map((k) => (
                    <Button key={k} size="sm" variant={importKind === k ? 'primary' : 'secondary'} role="radio" aria-checked={importKind === k} onClick={() => setImportKind(k)}>
                      {k === 'vehicles' ? `Vehicles (${facts.vehicles})` : `Drivers (${facts.drivers})`}
                    </Button>
                  ))}
                </div>
                <CsvImportPanel key={importKind} kind={importKind} />
                <ImportHistory kind={importKind} />
                {actions(9, { doneDisabled: facts.vehicles === 0 ? 'Add or import at least one vehicle first, or skip.' : undefined })}
              </>
            )}
            {current === 10 && (
              <>
                <p className="text-ink-secondary">Confirm which compliance requirements apply to each vehicle type, and the documents you keep for them. CHENGETA suggests requirements by industry; your compliance officer decides what applies.</p>
                <div className="flex flex-wrap gap-3">
                  <Link className="font-medium text-brand-secondary hover:underline" to={`${ROUTES.organisation}?tab=compliance`}>
                    Compliance settings
                  </Link>
                  <Link className="font-medium text-brand-secondary hover:underline" to={ROUTES.complianceProfiles}>
                    Compliance profiles
                  </Link>
                </div>
                {actions(10, { doneLabel: 'Requirements reviewed' })}
              </>
            )}
            {current === 11 && (
              <>
                <ul className="space-y-1.5">
                  {checklist.map(([label, ok]) => (
                    <li key={label} className="flex items-center gap-2">
                      {ok ? <Check className="h-4 w-4 text-success-text" aria-hidden /> : <Circle className="h-4 w-4 text-ink-muted" aria-hidden />}
                      <span className={ok ? 'text-ink' : 'text-ink-secondary'}>{label}</span>
                      <span className="sr-only">{ok ? '(done)' : '(not yet)'}</span>
                    </li>
                  ))}
                </ul>
                <p className="text-xs text-ink-secondary">Uploading a document does not make a requirement compliant: records count once they are verified.</p>
                {actions(11, { canSkip: false, doneLabel: 'Finish onboarding' })}
              </>
            )}
            {error && (
              <p role="alert" className="font-medium text-danger-text">
                {error}
              </p>
            )}
          </CardBody>
        </Card>
      </div>
      <InviteModal
        open={inviting}
        onClose={() => setInviting(false)}
        onInvited={(l) => {
          setInviting(false);
          setLinks(l);
        }}
      />
      <InvitationLinks links={links} onClose={() => setLinks(null)} />
    </div>
  );
}

