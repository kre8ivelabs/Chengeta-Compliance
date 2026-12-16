import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { FormField } from '@/components/forms/FormField';
import { Select } from '@/components/forms/Select';
import { Textarea } from '@/components/forms/Textarea';
import { useToast } from '@/components/feedback/ToastProvider';
import { useDrivers } from '@/hooks/useFleetQueries';
import { useDecideAttribution, useDecideAttributionRequest, useRequestAttribution, useWithdrawAttributionRequest } from '@/hooks/useFineQueries';
import { usePermission } from '@/hooks/usePermission';
import { ROUTES } from '@/constants/routes';
import { ATTRIBUTION_METHOD_LABEL, ATTRIBUTION_STATUS_LABEL, FINE_LOCAL_ZONE_LABEL } from '@/domain/fineAttribution';
import type { FineAttributionAction, FineNoticeDetail } from '@/types/fines';
import { errorMessage } from '@/services/api/errors';
import { formatDateTime } from '@/utils/format';
import { AttributionBadge } from './FineBadges';

type Mode = null | 'confirm' | 'correct' | 'assign' | 'unassign' | 'rematch' | 'request' | { decide: string; decision: 'accepted' | 'rejected' };

export const EVENT_LABEL: Record<string, string> = {
  automatic: 'Matched from the assignment history',
  confirmed: 'Driver confirmed',
  corrected: 'Driver corrected',
  assigned: 'Driver assigned after investigation',
  unassigned: 'Recorded as no identifiable driver',
  reset: 'Matching re-run',
  request_submitted: 'Request submitted',
  request_accepted: 'Request accepted',
  request_rejected: 'Request rejected',
  request_withdrawn: 'Request withdrawn',
};

/**
 * Who was driving: the attribution, the evidence behind it, the decisions
 * reviewers took and requests from staff. Earlier entries are never removed.
 */
export function AttributionSection({ n }: { n: FineNoticeDetail }) {
  const canManage = usePermission('fines.attribution.manage');
  const canRequest = usePermission('fines.attribution.request');
  const drivers = useDrivers();
  const decide = useDecideAttribution();
  const request = useRequestAttribution();
  const decideRequest = useDecideAttributionRequest();
  const withdraw = useWithdrawAttributionRequest();
  const { notify } = useToast();
  const [mode, setMode] = useState<Mode>(null);
  const [driverId, setDriverId] = useState('');
  const [reason, setReason] = useState('');
  const [kind, setKind] = useState<'correction' | 'identification'>(n.driverId ? 'correction' : 'identification');
  const [error, setError] = useState<string | null>(null);
  const a = n.attribution;
  const driverOptions = (drivers.data ?? []).map((d) => ({ value: d.id, label: `${d.firstName} ${d.lastName} · ${d.employeeNumber}` }));
  const candidateOptions = a.candidates.map((c) => ({ value: c.driverId, label: `${c.driverName ?? 'Driver'} · ${formatDateTime(c.startsAt)} to ${c.endsAt ? formatDateTime(c.endsAt) : 'now'}` }));
  const openRequests = n.attributionRequests.filter((r) => r.status === 'open');
  const busy = decide.isPending || request.isPending || decideRequest.isPending || withdraw.isPending;

  const start = (m: Mode) => {
    setMode(m);
    setError(null);
    setReason('');
    setDriverId(m === 'confirm' ? (a.suggestedDriverId ?? a.candidates[0]?.driverId ?? '') : '');
  };
  const run = async (fn: () => Promise<unknown>, title: string) => {
    setError(null);
    try {
      await fn();
      notify({ tone: 'success', title });
      setMode(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const submitDecision = () => {
    if (mode === null || typeof mode === 'object' || mode === 'request') return;
    const body: FineAttributionAction =
      mode === 'confirm' ? ({ action: 'confirm', reason: reason.trim(), ...(driverId ? { driverId } : {}) } as FineAttributionAction) : mode === 'correct' || mode === 'assign' ? { action: mode, driverId, reason: reason.trim() } : { action: mode, reason: reason.trim() };
    void run(() => decide.mutateAsync({ id: n.id, body }), mode === 'rematch' ? 'Matching re-run' : 'Driver attribution saved');
  };

  return (
    <section className="border-t border-line pt-4" aria-labelledby={`attr-${n.id}`}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 id={`attr-${n.id}`} className="text-xs font-semibold uppercase tracking-[0.05em] text-ink-secondary">
          Driver at the time of the offence
        </h3>
        <AttributionBadge value={a.status} />
      </div>
      <div className="space-y-2 rounded-lg border border-line p-3 text-xs">
        <p className="text-ink">
          {n.driverId ? (
            <>
              <Link className="font-medium text-brand hover:underline" to={`${ROUTES.drivers}/${n.driverId}?tab=fines`}>
                {n.driverName}
              </Link>{' '}
              · {ATTRIBUTION_METHOD_LABEL[a.method]}
            </>
          ) : a.suggestedDriverName ? (
            <>
              Suggested: <span className="font-medium">{a.suggestedDriverName}</span> <span className="text-ink-secondary">(not linked yet)</span>
            </>
          ) : (
            <span className="text-ink-secondary">No driver linked.</span>
          )}
        </p>
        {a.reason && <p className="text-ink-secondary">{a.reason}</p>}
        <p className="text-2xs text-ink-secondary">
          Offence {n.offenceDate}
          {n.offenceTime ? ` at ${n.offenceTime}` : ' (no time on the notice)'} · {FINE_LOCAL_ZONE_LABEL}
          {a.confidence !== 'none' && ` · confidence ${a.confidence}`}
          {a.attributedBy && ` · last change by ${a.attributedBy}`}
        </p>
        {a.candidates.length > 1 && (
          <ul className="mt-1 space-y-0.5">
            {a.candidates.map((c) => (
              <li key={c.assignmentId} className="text-ink-secondary">
                Candidate: <span className="text-ink">{c.driverName ?? 'Driver'}</span> assigned {formatDateTime(c.startsAt)} to {c.endsAt ? formatDateTime(c.endsAt) : 'now'}
              </li>
            ))}
          </ul>
        )}
      </div>

      {error && (
        <p role="alert" className="mt-2 rounded-md bg-danger-soft px-3 py-2 text-xs text-danger-text">
          {error}
        </p>
      )}

      {(canManage || canRequest) && mode === null && (
        <div className="mt-3 flex flex-wrap gap-2">
          {canManage && (a.suggestedDriverId || a.candidates.length > 0) && a.status !== 'matched' && (
            <Button size="sm" onClick={() => start('confirm')}>
              Confirm {a.candidates.length > 1 ? 'a candidate' : 'suggested driver'}
            </Button>
          )}
          {canManage && n.driverId && (
            <Button size="sm" variant="secondary" onClick={() => start('correct')}>
              Correct driver
            </Button>
          )}
          {canManage && !n.driverId && (
            <Button size="sm" variant="secondary" onClick={() => start('assign')}>
              Assign after investigation
            </Button>
          )}
          {canManage && (n.driverId || a.status !== 'unassigned') && (
            <Button size="sm" variant="ghost" onClick={() => start('unassign')}>
              No identifiable driver
            </Button>
          )}
          {canManage && (
            <Button size="sm" variant="ghost" onClick={() => start('rematch')}>
              Re-run matching
            </Button>
          )}
          {canRequest && (
            <Button size="sm" variant="ghost" onClick={() => start('request')}>
              Request {n.driverId ? 'a correction' : 'identification'}
            </Button>
          )}
        </div>
      )}

      {mode !== null && typeof mode !== 'object' && mode !== 'request' && (
        <div className="mt-3 space-y-3 rounded-lg border border-line p-4">
          {mode === 'confirm' && a.candidates.length > 1 && (
            <FormField label="Candidate driver" required>
              {(ids) => <Select id={ids.id} value={driverId} onChange={(e) => setDriverId(e.target.value)} options={candidateOptions} />}
            </FormField>
          )}
          {(mode === 'correct' || mode === 'assign') && (
            <FormField label={mode === 'correct' ? 'Correct driver' : 'Driver identified'} required>
              {(ids) => <Select id={ids.id} value={driverId} onChange={(e) => setDriverId(e.target.value)} placeholder="Choose a driver" options={driverOptions.filter((o) => o.value !== n.driverId)} />}
            </FormField>
          )}
          {mode === 'rematch' && <p className="text-xs text-ink-secondary">Sets aside any earlier reviewer decision and matches again from the assignment history. The earlier decision stays in the log.</p>}
          <FormField label="Reason and evidence" required hint="For example the trip sheet, gate log or roster you checked. At least 5 characters. Kept in the audit trail.">
            {(ids) => <Textarea id={ids.id} value={reason} onChange={(e) => setReason(e.target.value)} />}
          </FormField>
          <div className="flex gap-2">
            <Button size="sm" loading={decide.isPending} disabled={reason.trim().length < 5 || ((mode === 'correct' || mode === 'assign') && !driverId)} onClick={submitDecision}>
              Save decision
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setMode(null)}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      {mode === 'request' && (
        <div className="mt-3 space-y-3 rounded-lg border border-line p-4">
          <p className="text-xs text-ink-secondary">A reviewer decides the request. Nothing changes on the notice until then.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Request">
              {(ids) => <Select id={ids.id} value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} options={[{ value: 'correction', label: 'Correct the driver' }, { value: 'identification', label: 'Identify the driver' }]} />}
            </FormField>
            <FormField label="Driver you believe it was (optional)">
              {(ids) => <Select id={ids.id} value={driverId} onChange={(e) => setDriverId(e.target.value)} placeholder="Not sure" options={driverOptions} />}
            </FormField>
          </div>
          <FormField label="Explanation" required hint="At least 10 characters.">
            {(ids) => <Textarea id={ids.id} value={reason} onChange={(e) => setReason(e.target.value)} />}
          </FormField>
          <div className="flex gap-2">
            <Button size="sm" loading={request.isPending} disabled={reason.trim().length < 10} onClick={() => void run(() => request.mutateAsync({ id: n.id, kind, proposedDriverId: driverId || null, reason: reason.trim() }), 'Request submitted')}>
              Submit request
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setMode(null)}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      {n.attributionRequests.length > 0 && (
        <div className="mt-3 space-y-2">
          <p className="text-2xs font-medium uppercase tracking-[0.05em] text-ink-secondary">Requests</p>
          {n.attributionRequests.map((r) => (
            <div key={r.id} className="rounded-lg border border-line p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  {r.kind === 'correction' ? 'Correction' : 'Identification'} by {r.requestedBy} · {formatDateTime(r.createdAt)}
                </span>
                <Badge tone={r.status === 'open' ? 'warning' : r.status === 'accepted' ? 'success' : 'outline'}>{r.status === 'open' ? 'Open' : r.status === 'accepted' ? 'Accepted' : r.status === 'rejected' ? 'Rejected' : 'Withdrawn'}</Badge>
              </div>
              <p className="mt-1 text-ink">{r.reason}</p>
              {r.proposedDriverName && <p className="text-ink-secondary">Proposed driver: {r.proposedDriverName}</p>}
              {r.resolution && <p className="text-ink-secondary">{r.resolvedBy}: {r.resolution}</p>}
              {r.status === 'open' && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {canManage && !r.mine && (
                    <>
                      <Button size="sm" onClick={() => { start({ decide: r.id, decision: 'accepted' }); setDriverId(r.proposedDriverId ?? ''); }}>
                        Accept
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => start({ decide: r.id, decision: 'rejected' })}>
                        Reject
                      </Button>
                    </>
                  )}
                  {r.mine && (
                    <Button size="sm" variant="ghost" loading={withdraw.isPending} onClick={() => void run(() => withdraw.mutateAsync(r.id), 'Request withdrawn')}>
                      Withdraw
                    </Button>
                  )}
                </div>
              )}
              {typeof mode === 'object' && mode?.decide === r.id && (
                <div className="mt-3 space-y-3">
                  {mode.decision === 'accepted' && (
                    <FormField label="Driver" required>
                      {(ids) => <Select id={ids.id} value={driverId} onChange={(e) => setDriverId(e.target.value)} placeholder="Choose a driver" options={driverOptions} />}
                    </FormField>
                  )}
                  <FormField label="Reason" required hint="At least 5 characters.">
                    {(ids) => <Textarea id={ids.id} value={reason} onChange={(e) => setReason(e.target.value)} />}
                  </FormField>
                  <div className="flex gap-2">
                    <Button size="sm" loading={decideRequest.isPending} disabled={reason.trim().length < 5 || (mode.decision === 'accepted' && !driverId)} onClick={() => void run(() => decideRequest.mutateAsync({ requestId: r.id, decision: mode.decision, driverId: driverId || null, reason: reason.trim() }), mode.decision === 'accepted' ? 'Request accepted' : 'Request rejected')}>
                      {mode.decision === 'accepted' ? 'Accept request' : 'Reject request'}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setMode(null)}>
                      Back
                    </Button>
                  </div>
                </div>
              )}
            </div>
          ))}
          {openRequests.length > 0 && !canManage && <p className="text-2xs text-ink-secondary">A reviewer with attribution rights decides open requests.</p>}
        </div>
      )}

      {n.attributionEvents.length > 0 && (
        <div className="mt-3">
          <p className="mb-1 text-2xs font-medium uppercase tracking-[0.05em] text-ink-secondary">Attribution log</p>
          <ol className="space-y-1 text-xs">
            {n.attributionEvents.map((e) => (
              <li key={e.id}>
                <span className="text-ink-secondary">{formatDateTime(e.at)}</span> · {e.actor} · {EVENT_LABEL[e.kind] ?? e.kind}
                {e.fromDriverId !== e.toDriverId && (
                  <span>
                    {' '}
                    · {e.fromDriverName ?? 'no driver'} → {e.toDriverName ?? 'no driver'}
                  </span>
                )}
                {e.fromStatus !== e.toStatus && <span className="text-ink-secondary"> · {ATTRIBUTION_STATUS_LABEL[e.toStatus]}</span>}
                {e.reason && <span className="block text-ink-secondary">{e.reason}</span>}
              </li>
            ))}
          </ol>
        </div>
      )}
      {busy && <span className="sr-only">Working…</span>}
    </section>
  );
}
