import { useSearchParams, Link } from 'react-router';
import { FlaskConical, ShieldAlert } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { ErrorState } from '@/components/ui/ErrorState';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import { useToast } from '@/components/feedback/ToastProvider';
import { useSimulatorAction, useSimulatorCheckout } from '@/hooks/usePaymentsQueries';
import { errorMessage } from '@/services/api/errors';
import { ROUTES } from '@/constants/routes';
import { isDemonstrationMode } from '@/config/env';
import { formatDateTime } from '@/utils/format';
import { CHANNEL_LABEL, PAYMENT_STATUS_LABEL, PAYMENT_STATUS_TONE, TRANSACTION_STATUS_LABEL, TRANSACTION_STATUS_TONE } from './paymentLabels';
import { money } from './parts';

const OUTCOME_TONE = { applied: 'success', duplicate: 'neutral', ignored: 'neutral', rejected: 'danger' } as const;

/**
 * Stands in for a provider's hosted checkout in demonstration mode. Choosing
 * an outcome makes the simulator send a signed notification to the webhook
 * receiver; only that notification changes the payment. Returning to the app
 * changes nothing on its own.
 */
export default function CheckoutSimulatorPage() {
  const [params] = useSearchParams();
  const txn = params.get('txn') ?? '';
  const checkout = useSimulatorCheckout(txn);
  const action = useSimulatorAction();
  const { notify } = useToast();

  if (!isDemonstrationMode) return <ErrorState message="The payment simulator exists only in demonstration mode. Real payments are completed on the provider’s own page." />;
  if (!txn) return <ErrorState message="No payment was given." />;
  if (checkout.isError) return <ErrorState message={errorMessage(checkout.error)} onRetry={() => void checkout.refetch()} />;
  if (!checkout.data) return <PageSkeleton />;
  const { transaction: t, request: r, events } = checkout.data;
  const open = t.status === 'initiated' || t.status === 'processing';

  const run = async (a: Parameters<typeof action.mutateAsync>[0]['action']) => {
    try {
      const ev = await action.mutateAsync({ transactionId: t.id, action: a });
      notify({ tone: ev.outcome === 'applied' ? 'success' : ev.outcome === 'rejected' ? 'warning' : 'info', title: `Notification ${ev.outcome}`, description: ev.detail });
    } catch (e) {
      notify({ tone: 'error', title: 'Simulator error', description: errorMessage(e) });
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Payment simulator" description="Demonstration checkout. No money moves and no provider is contacted." />
      <div role="note" className="flex items-start gap-3 rounded-card border border-warning/40 bg-warning-soft px-4 py-3 text-sm text-warning-text">
        <FlaskConical className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        This page plays the part of a payment provider. In production the customer pays on the provider’s own page, and the provider’s signed notification to the CHENGETA server is what marks a payment as paid.
      </div>
      <Card>
        <CardHeader title={`${money(t.amountMinor, t.currency)} to ${r.beneficiaryName}`} subtitle={`${r.reference} · ${CHANNEL_LABEL[t.channel]} · provider reference ${t.providerReference ?? '—'}`} />
        <CardBody className="space-y-4">
          <div className="flex flex-wrap gap-2 text-sm">
            <span>Attempt:</span>
            <Badge tone={TRANSACTION_STATUS_TONE[t.status]}>{TRANSACTION_STATUS_LABEL[t.status]}</Badge>
            <span>Payment request:</span>
            <Badge tone={PAYMENT_STATUS_TONE[r.status]}>{PAYMENT_STATUS_LABEL[r.status]}</Badge>
          </div>
          <div>
            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-ink-muted">Simulate the provider’s result</p>
            <div className="flex flex-wrap gap-2">
              <Button disabled={!open} loading={action.isPending && action.variables?.action === 'succeeded'} onClick={() => void run('succeeded')}>
                Payment succeeds
              </Button>
              <Button variant="secondary" disabled={!open} loading={action.isPending && action.variables?.action === 'partial'} onClick={() => void run('partial')}>
                Half is paid
              </Button>
              <Button variant="secondary" disabled={t.status !== 'initiated'} loading={action.isPending && action.variables?.action === 'processing'} onClick={() => void run('processing')}>
                Still processing
              </Button>
              <Button variant="danger" disabled={!open} loading={action.isPending && action.variables?.action === 'failed'} onClick={() => void run('failed')}>
                Payment fails
              </Button>
            </div>
          </div>
          <div>
            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-ink-muted">Security checks</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="ghost" disabled={events.length === 0} onClick={() => void run('replay')}>
                Resend last notification
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void run('forge')}>
                <ShieldAlert className="h-4 w-4" aria-hidden /> Send a forged notification
              </Button>
            </div>
            <p className="mt-1 text-xs text-ink-muted">A repeated notification is ignored; one without a valid signature is rejected. Neither changes the payment.</p>
          </div>
          <Link to={`${ROUTES.payments}?tab=requests`} className="inline-flex text-sm font-medium text-brand-secondary hover:underline">
            Back to payment requests
          </Link>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Notifications received" subtitle="What the webhook receiver did with each one." />
        <CardBody>
          {events.length === 0 ? (
            <p className="text-sm text-ink-secondary">None yet.</p>
          ) : (
            <ol className="space-y-2 text-sm">
              {events.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center gap-2">
                  <Badge tone={OUTCOME_TONE[e.outcome]}>{e.outcome}</Badge>
                  <span className="text-ink-secondary">{e.detail}</span>
                  <span className="text-xs text-ink-muted">
                    {formatDateTime(e.receivedAt)} · signature {e.signatureValid ? 'valid' : 'invalid'}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
