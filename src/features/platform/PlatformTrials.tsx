import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { StatTile } from '@/components/ui/StatTile';
import { ErrorState } from '@/components/ui/ErrorState';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import { FormField } from '@/components/forms/FormField';
import { Textarea } from '@/components/forms/Textarea';
import { Input } from '@/components/forms/Input';
import { Select } from '@/components/forms/Select';
import { Checkbox } from '@/components/forms/Checkbox';
import { useToast } from '@/components/feedback/ToastProvider';
import { usePlatformAudit } from '@/hooks/useCommercialQueries';
import { platformTrialService } from '@/services/trialService';
import { errorMessage } from '@/services/api/errors';
import { TRIAL_RISK_LABEL, TRIAL_RISK_SHORT, type TrialPolicy, type TrialStage } from '@/domain/trial';
import type { TrialOverview, TrialRow } from '@/types/trial';
import { formatDate, formatDateTime } from '@/utils/format';
import { SimpleTable } from '@/features/payments/parts';

/**
 * Control Centre trial management: self-registered organisations, their
 * trial window, abuse signals and the staff actions on them. Every action
 * needs a reason and is recorded in the platform audit log by the API, which
 * also enforces the permissions; the buttons shown here are a convenience.
 */
const STAGE: Record<TrialStage, { label: string; tone: BadgeTone }> = {
  pending_verification: { label: 'Awaiting email confirmation', tone: 'neutral' },
  pending_review: { label: 'Waiting for review', tone: 'warning' },
  declined: { label: 'Declined', tone: 'danger' },
  trialing: { label: 'On trial', tone: 'brand' },
  expired: { label: 'Trial ended', tone: 'warning' },
  converted: { label: 'Paid', tone: 'success' },
  other: { label: 'Other', tone: 'neutral' },
};
const FILTERS: { value: 'all' | TrialStage | 'expiring'; label: string }[] = [
  { value: 'all', label: 'All registrations' },
  { value: 'pending_review', label: 'Waiting for review' },
  { value: 'pending_verification', label: 'Awaiting email confirmation' },
  { value: 'trialing', label: 'On trial' },
  { value: 'expiring', label: 'Ending within 3 days' },
  { value: 'expired', label: 'Trial ended' },
  { value: 'converted', label: 'Paid' },
  { value: 'declined', label: 'Declined' },
];

type Action = 'review' | 'extend' | 'end' | 'convert' | 'history';
const KEY = ['platform', 'trials'] as const;

export function PlatformTrials({ canManage, canBill }: { canManage: boolean; canBill: boolean }) {
  const q = useQuery({ queryKey: KEY, queryFn: () => platformTrialService.overview() });
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['value']>('all');
  const [acting, setActing] = useState<{ row: TrialRow; action: Action } | null>(null);
  const [editingPolicy, setEditingPolicy] = useState(false);
  if (q.isError) return <ErrorState message={errorMessage(q.error)} onRetry={() => void q.refetch()} />;
  if (!q.data) return <PageSkeleton />;
  const { metrics: m, rows, policy } = q.data;
  const shown = rows.filter((r) => filter === 'all' || (filter === 'expiring' ? r.stage === 'trialing' && (r.daysRemaining ?? 99) <= 3 : r.stage === filter));
  const tile = (f: typeof filter) => ({ onClick: () => setFilter(filter === f ? 'all' : f), active: filter === f });

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Registrations" value={m.registrations} caption={`${m.pendingVerification} awaiting email confirmation`} tone="neutral" {...tile('pending_verification')} />
        <StatTile label="Active trials" value={m.active} caption={`${m.expiringSoon} ending within 3 days`} {...tile('trialing')} />
        <StatTile label="Waiting for review" value={m.pendingReview} tone={m.pendingReview ? 'warning' : 'neutral'} {...tile('pending_review')} />
        <StatTile label="Ended" value={m.expired} tone="neutral" {...tile('expired')} />
        <StatTile label="Converted to paid" value={m.converted} caption={m.conversionRate == null ? 'No trials started yet' : `${m.conversionRate}% of trials started`} tone="success" {...tile('converted')} />
        <StatTile label="Ending soon" value={m.expiringSoon} tone={m.expiringSoon ? 'warning' : 'neutral'} {...tile('expiring')} />
      </div>

      <Card>
        <CardHeader
          title="Free trials"
          subtitle="Organisations that registered on the website. Organisation details and status only; customer records stay private without a support grant."
          actions={<Select aria-label="Show" size="sm" className="w-56" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} options={FILTERS} />}
        />
        <CardBody className="p-0">
          <SimpleTable
            caption="Free trials"
            minWidth={980}
            headers={['Organisation', 'Administrator', 'Stage', 'Trial window', 'Signals', { label: 'Actions', srOnly: true }]}
            empty={shown.length === 0 && <p className="px-5 py-6 text-sm text-ink-secondary">No registrations match.</p>}
          >
            {shown.map((r) => (
              <tr key={r.organisationId} data-testid={`trial-row-${r.organisationId}`}>
                <td className="px-3 py-2.5">
                  <span className="font-medium text-ink">{r.name}</span>
                  <p className="text-xs text-ink-muted">
                    {r.industry} · {r.country}
                  </p>
                  <p className="text-xs text-ink-muted">
                    Registered {formatDate(r.registeredAt)}
                    {r.activatedAt && <> · activated {formatDate(r.activatedAt)}</>}
                  </p>
                </td>
                <td className="px-3 py-2.5 text-xs">
                  {r.administrator ? (
                    <>
                      <span className="text-ink">{r.administrator.name}</span>
                      <p className="text-ink-muted">
                        {r.administrator.email} · {r.administrator.emailVerified ? 'confirmed' : 'not confirmed'}
                      </p>
                    </>
                  ) : (
                    '—'
                  )}
                </td>
                <td className="px-3 py-2.5">
                  <Badge tone={STAGE[r.stage].tone}>{STAGE[r.stage].label}</Badge>
                  {r.planName && <p className="mt-1 text-xs text-ink-secondary">{r.planName} plan</p>}
                  {r.reviewNote && <p className="mt-1 max-w-[14rem] text-xs text-ink-muted">Review: {r.reviewNote}</p>}
                </td>
                <td className="px-3 py-2.5 text-xs text-ink-secondary">
                  {r.trialStartedAt ? (
                    <>
                      {formatDate(r.trialStartedAt)} – {r.trialEndsAt ? formatDate(r.trialEndsAt) : r.stage === 'converted' ? 'converted' : '—'}
                      {r.stage === 'trialing' && r.daysRemaining != null && <p className="text-ink">{r.daysRemaining} days left</p>}
                    </>
                  ) : (
                    'Not started'
                  )}
                </td>
                <td className="px-3 py-2.5 text-xs text-ink-secondary">
                  {r.riskFlags.length ? (
                    <ul className="flex max-w-[11rem] flex-wrap gap-1">
                      {r.riskFlags.map((f) => (
                        <li key={f} title={TRIAL_RISK_LABEL[f]} className="whitespace-nowrap rounded-full bg-warning-soft px-2 py-0.5 text-warning-text">
                          {TRIAL_RISK_SHORT[f]}
                          <span className="sr-only">: {TRIAL_RISK_LABEL[f]}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    'None'
                  )}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-right">
                  <div className="flex flex-col items-end gap-1">
                    {canManage && r.stage === 'pending_review' && (
                      <Button size="sm" variant="secondary" onClick={() => setActing({ row: r, action: 'review' })}>
                        Review
                      </Button>
                    )}
                    {canManage && (r.stage === 'trialing' || r.stage === 'expired') && (
                      <Button size="sm" variant="ghost" onClick={() => setActing({ row: r, action: 'extend' })}>
                        Extend
                      </Button>
                    )}
                    {canManage && r.stage === 'trialing' && (
                      <Button size="sm" variant="ghost" onClick={() => setActing({ row: r, action: 'end' })}>
                        End trial
                      </Button>
                    )}
                    {canBill && (r.stage === 'trialing' || r.stage === 'expired') && (
                      <Button size="sm" variant="ghost" onClick={() => setActing({ row: r, action: 'convert' })}>
                        Convert to paid
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => setActing({ row: r, action: 'history' })}>
                      History
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </SimpleTable>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Trial eligibility rules"
          subtitle="Registrations that match a rule wait for staff review instead of starting a trial. No organisation is blocked automatically, and a network address alone does not hold a registration unless it is far above the limit."
          actions={
            canManage && (
              <Button size="sm" variant="secondary" onClick={() => setEditingPolicy(true)}>
                Change rules
              </Button>
            )
          }
        />
        <CardBody>
          <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
            <Rule label="Self-service trials">{policy.selfServiceTrials ? 'On' : 'Off: every registration is reviewed'}</Rule>
            <Rule label="Disposable email addresses">{policy.reviewDisposableEmail ? 'Reviewed' : 'Not checked'}</Rule>
            <Rule label="Trials per email domain">{policy.maxTrialsPerEmailDomain ? `${policy.maxTrialsPerEmailDomain} in ${policy.domainWindowDays} days` : 'Not checked'}</Rule>
            <Rule label="Registrations per network address">{policy.maxRegistrationsPerIpPerDay ? `${policy.maxRegistrationsPerIpPerDay} a day` : 'Not checked'}</Rule>
            <Rule label="Domains always reviewed">{policy.reviewEmailDomains.join(', ') || 'None'}</Rule>
          </dl>
        </CardBody>
      </Card>

      {acting?.action === 'history' && <TrialHistory row={acting.row} onClose={() => setActing(null)} />}
      {acting && acting.action !== 'history' && <TrialAction row={acting.row} action={acting.action} onClose={() => setActing(null)} />}
      {editingPolicy && <PolicyEditor policy={policy} onClose={() => setEditingPolicy(false)} />}
    </div>
  );
}

function Rule({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-md bg-workspace px-3 py-2">
      <dt className="text-xs text-ink-secondary">{label}</dt>
      <dd className="text-ink">{children}</dd>
    </div>
  );
}

function useTrialMutation<A>(fn: (a: A) => Promise<TrialOverview>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (data) => {
      qc.setQueryData(KEY, data);
      void qc.invalidateQueries({ queryKey: ['platform'] });
    },
  });
}

const TITLES: Record<Exclude<Action, 'history'>, string> = {
  review: 'Review registration',
  extend: 'Extend trial',
  end: 'End trial',
  convert: 'Convert to a paid subscription',
};

function TrialAction({ row, action, onClose }: { row: TrialRow; action: Exclude<Action, 'history'>; onClose: () => void }) {
  const { notify } = useToast();
  const [reason, setReason] = useState('');
  const [days, setDays] = useState('7');
  const [period, setPeriod] = useState<'monthly' | 'annual'>('monthly');
  const [error, setError] = useState<string | null>(null);
  const mutation = useTrialMutation(async (decision: 'approve' | 'decline' | null) => {
    if (action === 'review') return platformTrialService.review(row.organisationId, decision ?? 'approve', reason);
    if (action === 'extend') return platformTrialService.extend(row.organisationId, Number(days), reason);
    if (action === 'end') return platformTrialService.end(row.organisationId, reason);
    const r = await platformTrialService.convert(row.organisationId, period, reason);
    notify({ tone: 'success', title: `Activation invoice ${r.invoiceNumber} issued`, description: 'The subscription becomes active when payment is confirmed.' });
    return r;
  });
  const run = async (decision: 'approve' | 'decline' | null = null) => {
    setError(null);
    try {
      await mutation.mutateAsync(decision);
      if (action !== 'convert') {
        notify({ tone: 'success', title: action === 'review' ? (decision === 'approve' ? 'Registration approved; trial started' : 'Registration declined') : action === 'extend' ? 'Trial extended' : 'Trial ended' });
      }
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const description: Record<typeof action, string> = {
    review: `Approving starts the ${row.planName ?? ''} trial now. Declining keeps the organisation and its administrator, who can still contact support; nothing is deleted.`,
    extend: 'Adds days from the current end date (or from today if the trial has ended). Reminders are sent again for the new end date.',
    end: 'The trial ends now. The organisation keeps its records and can still reach billing, support and account settings.',
    convert: 'Issues an activation invoice for the plan. The subscription becomes active only when the payment is confirmed.',
  };
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={`${TITLES[action]}: ${row.name}`}
      description={description[action]}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          {action === 'review' ? (
            <>
              <Button variant="danger" loading={mutation.isPending} onClick={() => void run('decline')}>
                Decline
              </Button>
              <Button loading={mutation.isPending} onClick={() => void run('approve')}>
                Approve and start trial
              </Button>
            </>
          ) : (
            <Button variant={action === 'end' ? 'danger' : 'primary'} loading={mutation.isPending} onClick={() => void run()}>
              {action === 'extend' ? 'Extend' : action === 'end' ? 'End trial' : 'Issue activation invoice'}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        {action === 'review' && row.riskFlags.length > 0 && (
          <ul className="list-disc space-y-1 pl-5 text-sm text-ink-secondary">
            {row.riskFlags.map((f) => (
              <li key={f}>{TRIAL_RISK_LABEL[f]}</li>
            ))}
          </ul>
        )}
        {action === 'extend' && (
          <FormField label="Days to add" required>
            {(ids) => <Input id={ids.id} type="number" min={1} max={90} value={days} onChange={(e) => setDays(e.target.value)} />}
          </FormField>
        )}
        {action === 'convert' && (
          <FormField label="Billing period" required>
            {(ids) => (
              <Select
                id={ids.id}
                value={period}
                onChange={(e) => setPeriod(e.target.value as 'monthly' | 'annual')}
                options={[
                  { value: 'monthly', label: 'Monthly' },
                  { value: 'annual', label: 'Annual' },
                ]}
              />
            )}
          </FormField>
        )}
        <FormField label="Reason" hint="At least 10 characters. Recorded in the platform audit log." required error={error ?? undefined}>
          {(ids) => <Textarea id={ids.id} invalid={ids.invalid} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />}
        </FormField>
      </div>
    </Modal>
  );
}

function TrialHistory({ row, onClose }: { row: TrialRow; onClose: () => void }) {
  const audit = usePlatformAudit();
  const entries = (audit.data ?? []).filter((e) => e.organisationId === row.organisationId);
  return (
    <Modal open onClose={onClose} title={`History: ${row.name}`} description="Staff and system actions on this organisation, from the platform audit log." footer={<Button variant="secondary" onClick={onClose}>Close</Button>}>
      {audit.isError ? (
        <p className="text-sm text-danger-text">{errorMessage(audit.error)}</p>
      ) : !audit.data ? (
        <p className="text-sm text-ink-secondary">Loading…</p>
      ) : entries.length === 0 ? (
        <p className="text-sm text-ink-secondary">No entries.</p>
      ) : (
        <ol className="space-y-2 text-sm">
          {entries.map((e) => (
            <li key={e.id} className="rounded-md bg-workspace px-3 py-2">
              <p className="text-xs text-ink-muted">
                {formatDateTime(e.at)} · {e.actor} · {e.action.replace(/_/g, ' ')}
              </p>
              <p className="text-ink-secondary">{e.summary}</p>
            </li>
          ))}
        </ol>
      )}
    </Modal>
  );
}

function PolicyEditor({ policy, onClose }: { policy: TrialPolicy; onClose: () => void }) {
  const { notify } = useToast();
  const [p, setP] = useState(policy);
  const [domains, setDomains] = useState(policy.reviewEmailDomains.join(', '));
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const save = useTrialMutation((next: TrialPolicy) => platformTrialService.setPolicy(next, reason));
  const num = (k: 'maxTrialsPerEmailDomain' | 'domainWindowDays' | 'maxRegistrationsPerIpPerDay', label: string, hint: string) => (
    <FormField label={label} hint={hint}>
      {(ids) => <Input id={ids.id} type="number" min={0} value={String(p[k])} onChange={(e) => setP({ ...p, [k]: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} />}
    </FormField>
  );
  const run = async () => {
    setError(null);
    const reviewEmailDomains = domains
      .split(/[\s,]+/)
      .map((d) => d.trim().toLowerCase().replace(/^@/, ''))
      .filter(Boolean);
    try {
      await save.mutateAsync({ ...p, reviewEmailDomains });
      notify({ tone: 'success', title: 'Trial eligibility rules saved' });
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Trial eligibility rules"
      description="Changes apply to new registrations only."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={save.isPending} onClick={() => void run()}>
            Save rules
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Checkbox label="Self-service trials (off: every registration waits for review)" checked={p.selfServiceTrials} onChange={(e) => setP({ ...p, selfServiceTrials: e.target.checked })} />
        <Checkbox label="Review registrations that use a disposable email address" checked={p.reviewDisposableEmail} onChange={(e) => setP({ ...p, reviewDisposableEmail: e.target.checked })} />
        <div className="grid gap-3 sm:grid-cols-3">
          {num('maxTrialsPerEmailDomain', 'Trials per email domain', '0 turns the check off.')}
          {num('domainWindowDays', 'Within days', 'Window for the domain check.')}
          {num('maxRegistrationsPerIpPerDay', 'Registrations per address a day', '0 turns the check off.')}
        </div>
        <FormField label="Domains always reviewed" hint="Separate with commas, for example example.com.">
          {(ids) => <Input id={ids.id} value={domains} onChange={(e) => setDomains(e.target.value)} />}
        </FormField>
        <FormField label="Reason" hint="At least 10 characters. Recorded in the platform audit log." required error={error ?? undefined}>
          {(ids) => <Textarea id={ids.id} invalid={ids.invalid} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />}
        </FormField>
      </div>
    </Modal>
  );
}
