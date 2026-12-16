import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { ExternalLink } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { DescriptionList } from '@/components/ui/DescriptionList';
import { ErrorState } from '@/components/ui/ErrorState';
import { Skeleton } from '@/components/ui/Skeleton';
import { Checkbox } from '@/components/forms/Checkbox';
import { FormField } from '@/components/forms/FormField';
import { Input } from '@/components/forms/Input';
import { Select } from '@/components/forms/Select';
import { Textarea } from '@/components/forms/Textarea';
import { useToast } from '@/components/feedback/ToastProvider';
import { useDrivers } from '@/hooks/useFleetQueries';
import {
  useCancelFine,
  useFineNotice,
  useOpenFineDispute,
  useRecordFineReceipt,
  useReviewFineReceipt,
  useSetFineAttempt,
  useSetFineDispute,
  useStartFinePayment,
  useVerifyFine,
} from '@/hooks/useFineQueries';
import { useFeatureEntitlement, usePermission } from '@/hooks/usePermission';
import { ROUTES } from '@/constants/routes';
import { DISPUTE_FLOW, FINE_ATTEMPT_LABEL, FINE_DISPUTE_LABEL, FINE_SOURCE_LABEL, OFFICIAL_FINE_PORTAL, OPEN_ATTEMPT, OPEN_DISPUTE } from '@/domain/fines';
import { formatMoney } from '@/domain/money';
import { CURRENCIES, type Currency } from '@/types/compliance';
import type { FineNoticeDetail } from '@/types/fines';
import { errorMessage } from '@/services/api/errors';
import { formatDate, formatDateTime } from '@/utils/format';
import { toIsoDate } from '@/utils/dates';
import { DisputeBadge, PaymentBadge, VerificationBadge } from './FineBadges';
import { NoticeFormModal } from './NoticeFormModal';
import { AttributionSection } from './AttributionSection';
import { AttributionBadge } from './FineBadges';

type Action = null | 'verify' | 'receipt' | 'dispute' | 'dispute_status' | 'cancel' | 'attempt_failed' | 'attempt_cancelled' | 'reject_receipt' | 'confirm_handoff';

const newKey = () => `fine-${crypto.randomUUID()}`;

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-line pt-4">
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.05em] text-ink-secondary">{title}</h3>
      {children}
    </section>
  );
}

export function FineNoticePanel({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useFineNotice(id);
  return (
    <Modal open onClose={onClose} title={q.data ? `Traffic notice ${q.data.noticeReference}` : 'Traffic notice'} description={q.data ? `${q.data.offenceDescription} · ${formatDate(q.data.offenceDate)}` : undefined} size="lg">
      {q.isLoading && <Skeleton className="h-40" />}
      {q.error && <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />}
      {q.data && <Body n={q.data} />}
    </Modal>
  );
}

function Body({ n }: { n: FineNoticeDetail }) {
  // Permissions from the role, features from the plan (Professional and above). Display only: the API enforces both.
  const verification = useFeatureEntitlement('fine_verification_disputes').available;
  const handoff = useFeatureEntitlement('fine_portal_handoff').available;
  const attribution = useFeatureEntitlement('fine_driver_attribution').available;
  const canWrite = usePermission('fines.update');
  const canVerify = usePermission('fines.verify') && verification;
  const canVerifyReceipt = usePermission('fines.payment.verify') && verification;
  const canDispute = usePermission('fines.dispute.manage') && verification;
  const mayPay = usePermission('fines.payment.initiate');
  const canPay = mayPay && handoff;
  const canRecordReceipt = mayPay && verification;
  const canAttribute = usePermission('fines.attribution.manage') && attribution;
  const drivers = useDrivers();
  const { notify } = useToast();
  const verify = useVerifyFine();
  const cancel = useCancelFine();
  const start = useStartFinePayment();
  const attempt = useSetFineAttempt();
  const receipt = useRecordFineReceipt();
  const review = useReviewFineReceipt();
  const openDispute = useOpenFineDispute();
  const setDispute = useSetFineDispute();
  // One key per handoff: a retried click returns the same attempt instead of creating another.
  const keyRef = useRef(newKey());
  const [action, setAction] = useState<Action>(null);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [f, setF] = useState({ amountVerified: !!n.amount, driverId: n.driverId ?? '', note: '', receiptNumber: '', amount: n.amount ? String(n.amount.amount) : '', currency: (n.amount?.currency ?? 'USD') as Currency, paidAt: toIsoDate(new Date()), reason: '', officialReference: '', disputeStatus: '' as '' | 'under_review' | 'upheld' | 'rejected' | 'withdrawn', receiptId: '' });
  const set = (p: Partial<typeof f>) => setF((s) => ({ ...s, ...p }));
  const openAttempt = n.attempts.find((a) => OPEN_ATTEMPT.includes(a.status));
  const pendingReceipts = n.payments.filter((p) => p.status === 'pending_verification');
  const activeDispute = n.disputes.find((d) => OPEN_DISPUTE.includes(d.status));
  const settled = n.paymentStatus === 'paid' || n.paymentStatus === 'cancelled';

  const run = async (fn: () => Promise<unknown>, success: string, description?: string) => {
    setError(null);
    try {
      await fn();
      notify({ tone: 'success', title: success, description });
      setAction(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const busy = verify.isPending || cancel.isPending || start.isPending || attempt.isPending || receipt.isPending || review.isPending || openDispute.isPending || setDispute.isPending;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <VerificationBadge value={n.verification} />
        <PaymentBadge value={n.paymentStatus} />
        {n.disputeStatus !== 'none' && <DisputeBadge value={n.disputeStatus} />}
        <Badge tone="outline">{FINE_SOURCE_LABEL[n.source]}</Badge>
      </div>

      <DescriptionList
        items={[
          { label: 'Vehicle', value: n.vehicleId ? <Link className="text-brand hover:underline" to={`${ROUTES.vehicles}/${n.vehicleId}`}>{n.vehicleLabel}</Link> : <span className="text-ink-muted">Not matched ({n.registration})</span> },
          { label: 'Driver', value: <span className="inline-flex flex-wrap items-center gap-1.5">{n.driverName ?? <span className="text-ink-muted">{n.attribution.suggestedDriverName ? `Suggested: ${n.attribution.suggestedDriverName}` : 'Not linked'}</span>}<AttributionBadge value={n.attributionStatus} /></span> },
          { label: 'Offence time', value: n.offenceTime ?? <span className="text-ink-muted">Not on the notice</span> },
          { label: 'Amount', value: n.amount ? `${formatMoney(n.amount)}${n.amountVerified ? '' : ' (not verified)'}` : <span className="text-ink-muted">Not recorded</span> },
          { label: 'Offence code', value: n.offenceCode ?? '—' },
          { label: 'Location', value: n.location ?? '—' },
          { label: 'Notice date', value: formatDate(n.noticeDate) },
          { label: 'Last verified', value: n.lastVerifiedAt ? `${formatDateTime(n.lastVerifiedAt)} by ${n.lastVerifiedBy}` : <span className="text-ink-muted">Never verified</span> },
          { label: 'Official receipt', value: n.officialReceiptRef ?? '—' },
        ]}
      />

      {error && (
        <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-xs text-danger-text">
          {error}
        </p>
      )}

      {/* ---------- What can be done next ---------- */}
      <div className="flex flex-wrap gap-2">
        {canVerify && !settled && (
          <Button size="sm" variant={n.verification === 'verified' ? 'secondary' : 'primary'} onClick={() => setAction('verify')}>
            {n.verification === 'verified' ? 'Re-verify' : 'Verify against official portal'}
          </Button>
        )}
        {canPay && !n.paymentBlocker && (
          <Button size="sm" onClick={() => setAction('confirm_handoff')}>
            Pay on the official portal
          </Button>
        )}
        {canRecordReceipt && !settled && (
          <Button size="sm" variant="secondary" onClick={() => setAction('receipt')}>
            Record official receipt
          </Button>
        )}
        {canDispute && !settled && DISPUTE_FLOW[n.disputeStatus].includes('open') && (
          <Button size="sm" variant="secondary" onClick={() => setAction('dispute')}>
            Dispute
          </Button>
        )}
        {canWrite && n.paymentStatus !== 'paid' && (
          <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
            Correct details
          </Button>
        )}
        {canVerify && !settled && (
          <Button size="sm" variant="ghost" onClick={() => setAction('cancel')}>
            Mark cancelled
          </Button>
        )}
      </div>
      {n.paymentBlocker && canPay && !settled && <p className="text-2xs text-ink-secondary">Payment: {n.paymentBlocker}</p>}

      {action === 'verify' && (
        <div className="space-y-3 rounded-lg border border-line p-4">
          <p className="text-xs text-ink-secondary">
            Look up the notice on the{' '}
            <a href={OFFICIAL_FINE_PORTAL} target="_blank" rel="noopener noreferrer" className="text-brand hover:underline">
              official ZRP portal
            </a>{' '}
            and confirm what it shows. CHENGETA is not connected to it and cannot check for you.
          </p>
          <Checkbox label="The amount shown on the official portal matches the amount recorded here" checked={f.amountVerified} disabled={!n.amount} onChange={(e) => set({ amountVerified: e.target.checked })} />
          {canAttribute ? (
            <FormField label="Driver responsible" hint="Leave as matched to keep the attribution from the assignment history. Choosing a driver records a reviewer decision.">
              {(ids) => <Select id={ids.id} value={f.driverId} onChange={(e) => set({ driverId: e.target.value })} placeholder="Keep the matched attribution" options={(drivers.data ?? []).map((d) => ({ value: d.id, label: `${d.firstName} ${d.lastName}${d.id === n.attribution.suggestedDriverId ? ' (suggested)' : ''}` }))} />}
            </FormField>
          ) : (
            <p className="text-2xs text-ink-secondary">The driver is matched from the assignment history once the notice is verified.</p>
          )}
          <FormField label="Note">{(ids) => <Input id={ids.id} value={f.note} onChange={(e) => set({ note: e.target.value })} placeholder="What you checked" />}</FormField>
          <div className="flex gap-2">
            <Button size="sm" loading={verify.isPending} onClick={() => void run(() => verify.mutateAsync({ id: n.id, amountVerified: f.amountVerified, ...(canAttribute && f.driverId && f.driverId !== n.driverId ? { driverId: f.driverId } : {}), note: f.note.trim() || undefined }), 'Notice verified')}>
              Confirm verification
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setAction(null)}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      {action === 'confirm_handoff' && (
        <div className="space-y-3 rounded-lg border border-line p-4">
          <p className="text-xs text-ink">You will pay on the official ZRP portal, not in CHENGETA. CHENGETA does not take or hold the payment and is not a ZRP agent.</p>
          <p className="text-xs text-ink-secondary">The notice shows as Pending payment until an official receipt is recorded and verified by a second person. Opening the portal or saying you paid does not mark it Paid.</p>
          <div className="flex gap-2">
            <Button
              size="sm"
              loading={start.isPending}
              onClick={() =>
                void run(async () => {
                  const h = await start.mutateAsync({ id: n.id, idempotencyKey: keyRef.current });
                  keyRef.current = newKey();
                  window.open(h.officialUrl, '_blank', 'noopener,noreferrer');
                }, 'Payment started on the official portal', 'Record the official receipt when you have it.')
              }
            >
              Continue to the official portal
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setAction(null)}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      {openAttempt && (
        <div className="space-y-3 rounded-lg border border-brand/30 bg-brand-soft/40 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium text-ink">
              {FINE_ATTEMPT_LABEL[openAttempt.status]} · started {formatDateTime(openAttempt.createdAt)} by {openAttempt.initiatedBy}
            </p>
            <a href={openAttempt.officialUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline">
              Open the official portal <ExternalLink className="h-3 w-3" />
            </a>
          </div>
          {canPay && (
            <div className="flex flex-wrap gap-2">
              {openAttempt.status === 'handoff_opened' && (
                <Button size="sm" variant="secondary" loading={attempt.isPending} onClick={() => void run(() => attempt.mutateAsync({ attemptId: openAttempt.id, status: 'awaiting_receipt' }), 'Waiting for the official receipt', 'The notice is not Paid until the receipt is verified.')}>
                  Paid on the portal: awaiting receipt
                </Button>
              )}
              <Button size="sm" variant="ghost" onClick={() => setAction('attempt_failed')}>
                Payment failed
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setAction('attempt_cancelled')}>
                Cancel attempt
              </Button>
            </div>
          )}
        </div>
      )}

      {(action === 'attempt_failed' || action === 'attempt_cancelled') && openAttempt && (
        <div className="space-y-3 rounded-lg border border-line p-4">
          <FormField label={action === 'attempt_failed' ? 'What went wrong?' : 'Why is the attempt cancelled?'} required>
            {(ids) => <Input id={ids.id} value={f.note} onChange={(e) => set({ note: e.target.value })} />}
          </FormField>
          <div className="flex gap-2">
            <Button size="sm" loading={attempt.isPending} disabled={!f.note.trim()} onClick={() => void run(() => attempt.mutateAsync({ attemptId: openAttempt.id, status: action === 'attempt_failed' ? 'failed' : 'cancelled', note: f.note.trim() }), action === 'attempt_failed' ? 'Payment recorded as failed' : 'Attempt cancelled')}>
              Save
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setAction(null)}>
              Back
            </Button>
          </div>
        </div>
      )}

      {action === 'receipt' && (
        <div className="space-y-3 rounded-lg border border-line p-4">
          <p className="text-xs text-ink-secondary">Copy the details from the official receipt. A second person with verification rights checks it before the notice is Paid.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Official receipt number" required>{(ids) => <Input id={ids.id} value={f.receiptNumber} onChange={(e) => set({ receiptNumber: e.target.value })} />}</FormField>
            <FormField label="Paid on" required>{(ids) => <Input id={ids.id} type="date" max={toIsoDate(new Date())} value={f.paidAt} onChange={(e) => set({ paidAt: e.target.value })} />}</FormField>
            <FormField label="Amount on the receipt" required>{(ids) => <Input id={ids.id} inputMode="decimal" value={f.amount} onChange={(e) => set({ amount: e.target.value })} />}</FormField>
            <FormField label="Currency" required>{(ids) => <Select id={ids.id} value={f.currency} onChange={(e) => set({ currency: e.target.value as Currency })} options={CURRENCIES.map((c) => ({ value: c, label: c }))} />}</FormField>
          </div>
          <div className="flex gap-2">
            <Button
              size="sm"
              loading={receipt.isPending}
              disabled={!f.receiptNumber.trim() || !(Number(f.amount) > 0)}
              onClick={() => void run(() => receipt.mutateAsync({ id: n.id, receiptNumber: f.receiptNumber.trim(), amount: { amount: Number(f.amount), currency: f.currency }, paidAt: f.paidAt, attemptId: openAttempt?.id }), 'Receipt recorded', 'It needs verification by a second person.')}
            >
              Record receipt
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setAction(null)}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      {action === 'dispute' && (
        <div className="space-y-3 rounded-lg border border-line p-4">
          <FormField label="Grounds for the dispute" required hint="At least 10 characters.">{(ids) => <Textarea id={ids.id} value={f.reason} onChange={(e) => set({ reason: e.target.value })} />}</FormField>
          <FormField label="ZRP reference (if any)">{(ids) => <Input id={ids.id} value={f.officialReference} onChange={(e) => set({ officialReference: e.target.value })} />}</FormField>
          <div className="flex gap-2">
            <Button size="sm" loading={openDispute.isPending} disabled={f.reason.trim().length < 10} onClick={() => void run(() => openDispute.mutateAsync({ id: n.id, reason: f.reason.trim(), officialReference: f.officialReference.trim() || undefined }), 'Dispute opened', 'Payment is blocked until the dispute is resolved.')}>
              Open dispute
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setAction(null)}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      {action === 'cancel' && (
        <div className="space-y-3 rounded-lg border border-line p-4">
          <FormField label="Why does the notice no longer apply?" required hint="For example, withdrawn by ZRP. At least 10 characters.">{(ids) => <Textarea id={ids.id} value={f.reason} onChange={(e) => set({ reason: e.target.value })} />}</FormField>
          <div className="flex gap-2">
            <Button size="sm" variant="danger" loading={cancel.isPending} disabled={f.reason.trim().length < 10} onClick={() => void run(() => cancel.mutateAsync({ id: n.id, reason: f.reason.trim() }), 'Notice marked cancelled')}>
              Mark cancelled
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setAction(null)}>
              Back
            </Button>
          </div>
        </div>
      )}

      {attribution ? (
        <AttributionSection n={n} />
      ) : (
        !(verification && handoff) && (
          <p className="rounded-md bg-workspace px-3 py-2 text-xs text-ink-secondary" data-testid="paymyfines-upgrade">
            PayMyFines workflows (verification and disputes, official-portal payment, receipts and driver attribution) are included from the Professional plan. An administrator can upgrade under Subscription &amp; Billing.
          </p>
        )
      )}

      {/* ---------- Receipts ---------- */}
      {n.payments.length > 0 && (
        <Section title="Official receipts">
          <ul className="space-y-2">
            {n.payments.map((p) => (
              <li key={p.id} className="rounded-lg border border-line p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono">{p.receiptNumber}</span>
                  <Badge tone={p.status === 'verified' ? 'success' : p.status === 'rejected' ? 'danger' : 'warning'}>{p.status === 'pending_verification' ? 'Awaiting verification' : p.status === 'verified' ? 'Verified' : 'Rejected'}</Badge>
                </div>
                <p className="mt-1 text-ink-secondary">
                  {formatMoney(p.amount)} paid {formatDate(p.paidAt)} · recorded by {p.recordedBy}
                  {p.verifiedBy && ` · ${p.status === 'verified' ? 'verified' : 'rejected'} by ${p.verifiedBy}`}
                  {p.rejectionReason && ` · ${p.rejectionReason}`}
                </p>
                {canVerifyReceipt && p.status === 'pending_verification' && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button size="sm" loading={review.isPending && f.receiptId === p.id} onClick={() => { set({ receiptId: p.id }); void run(() => review.mutateAsync({ receiptId: p.id, decision: 'verified', reason: f.note.trim() || undefined }), 'Receipt verified', 'The notice is now Paid.'); }}>
                      Verify receipt
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => { set({ receiptId: p.id }); setAction('reject_receipt'); }}>
                      Reject
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
          {canVerifyReceipt && pendingReceipts.length > 0 && action !== 'reject_receipt' && (
            <FormField label="Note for the verification (required if the amount differs from the notice)" className="mt-3">
              {(ids) => <Input id={ids.id} value={f.note} onChange={(e) => set({ note: e.target.value })} />}
            </FormField>
          )}
          {action === 'reject_receipt' && (
            <div className="mt-3 space-y-3 rounded-lg border border-line p-4">
              <FormField label="Why is the receipt rejected?" required>{(ids) => <Input id={ids.id} value={f.reason} onChange={(e) => set({ reason: e.target.value })} />}</FormField>
              <div className="flex gap-2">
                <Button size="sm" variant="danger" loading={review.isPending} disabled={!f.reason.trim()} onClick={() => void run(() => review.mutateAsync({ receiptId: f.receiptId, decision: 'rejected', reason: f.reason.trim() }), 'Receipt rejected')}>
                  Reject receipt
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setAction(null)}>
                  Back
                </Button>
              </div>
            </div>
          )}
        </Section>
      )}

      {/* ---------- Disputes ---------- */}
      {n.disputes.length > 0 && (
        <Section title="Disputes">
          <ul className="space-y-2">
            {n.disputes.map((d) => (
              <li key={d.id} className="rounded-lg border border-line p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>Opened {formatDate(d.createdAt)} by {d.openedBy}</span>
                  <DisputeBadge value={d.status} />
                </div>
                <p className="mt-1 text-ink">{d.reason}</p>
                {d.officialReference && <p className="mt-1 text-ink-secondary">ZRP reference: {d.officialReference}</p>}
                {d.outcome && <p className="mt-1 text-ink-secondary">Outcome: {d.outcome}</p>}
              </li>
            ))}
          </ul>
          {canDispute && activeDispute && (
            <div className="mt-3 space-y-3 rounded-lg border border-line p-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField label="Move the dispute to">
                  {(ids) => <Select id={ids.id} value={f.disputeStatus} onChange={(e) => set({ disputeStatus: e.target.value as typeof f.disputeStatus })} placeholder="Choose" options={DISPUTE_FLOW[activeDispute.status].map((s) => ({ value: s, label: FINE_DISPUTE_LABEL[s] }))} />}
                </FormField>
                <FormField label="Official reference" hint="Required for an upheld or rejected decision.">{(ids) => <Input id={ids.id} value={f.officialReference} onChange={(e) => set({ officialReference: e.target.value })} />}</FormField>
              </div>
              <FormField label="Note" required>{(ids) => <Input id={ids.id} value={f.note} onChange={(e) => set({ note: e.target.value })} />}</FormField>
              <Button size="sm" loading={setDispute.isPending} disabled={!f.disputeStatus || f.note.trim().length < 3} onClick={() => void run(() => setDispute.mutateAsync({ disputeId: activeDispute.id, status: f.disputeStatus as 'under_review', note: f.note.trim(), officialReference: f.officialReference.trim() || undefined }), 'Dispute updated')}>
                Update dispute
              </Button>
            </div>
          )}
        </Section>
      )}

      {/* ---------- Attempts and history ---------- */}
      {n.attempts.length > 0 && (
        <Section title="Payment attempts">
          <ul className="space-y-1 text-xs">
            {n.attempts.map((a) => (
              <li key={a.id} className="flex flex-wrap justify-between gap-2">
                <span>
                  {formatDateTime(a.createdAt)} · {a.initiatedBy}
                  {a.resolution && <span className="text-ink-secondary"> · {a.resolution}</span>}
                </span>
                <span className="text-ink-secondary">{FINE_ATTEMPT_LABEL[a.status]}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Section title="History">
        <ol className="space-y-1 text-xs">
          {[...n.history].reverse().map((h, i) => (
            <li key={i}>
              <span className="text-ink-secondary">{formatDateTime(h.at)}</span> · {h.actor} · {h.action.replace(/_/g, ' ')}
              {h.note && <span className="text-ink-secondary"> · {h.note}</span>}
            </li>
          ))}
        </ol>
      </Section>
      {busy && <span className="sr-only">Working…</span>}
      {editing && <NoticeFormModal notice={n} onClose={() => setEditing(false)} />}
    </div>
  );
}
