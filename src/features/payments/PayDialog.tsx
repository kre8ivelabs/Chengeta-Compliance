import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { Info, ShieldCheck } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { FormField } from '@/components/forms/FormField';
import { Input } from '@/components/forms/Input';
import { Select } from '@/components/forms/Select';
import { useToast } from '@/components/feedback/ToastProvider';
import { usePaymentsReference, useRecordDirectPayment, useStartPayment } from '@/hooks/usePaymentsQueries';
import { errorMessage } from '@/services/api/errors';
import { ROUTES } from '@/constants/routes';
import { formatMinorAmount } from '@/domain/entitlements';
import { remainingDue } from '@/domain/payments/lifecycle';
import { providersFor } from '@/domain/payments/providers';
import type { PaymentChannel, PaymentRequest } from '@/types/payments';
import { CHANNEL_LABEL, PROVIDER_MODE_LABEL, PROVIDER_MODE_TONE, SETTLEMENT_LABEL, newIdempotencyKey } from './paymentLabels';

const toMinor = (v: string) => Math.round(Number(v) * 100);

/**
 * Pays one payment request. Shows only the routes that are genuinely
 * available for its beneficiary: a provider checkout where a settlement
 * arrangement exists, otherwise the beneficiary's own payment channel with a
 * way to record the payment for confirmation.
 */
export function PayDialog({ request, onClose }: { request: PaymentRequest | null; onClose: () => void }) {
  if (!request) return null;
  return <PayDialogBody key={request.id} request={request} onClose={onClose} />;
}

function PayDialogBody({ request, onClose }: { request: PaymentRequest; onClose: () => void }) {
  const ref = usePaymentsReference();
  const start = useStartPayment();
  const record = useRecordDirectPayment();
  const navigate = useNavigate();
  const { notify } = useToast();
  // One key per attempt: a double click or a retry after a network error cannot start a second payment.
  const [key] = useState(newIdempotencyKey);
  const due = remainingDue(request.amountMinor, request.paidMinor, request.refundedMinor);
  const [amount, setAmount] = useState((due / 100).toFixed(2));
  const [providerId, setProviderId] = useState('');
  const [channel, setChannel] = useState<PaymentChannel | ''>('');
  const [receipt, setReceipt] = useState('');
  const [paidOn, setPaidOn] = useState(new Date().toISOString().slice(0, 10));
  const [error, setError] = useState<string | null>(null);

  const beneficiary = ref.data?.beneficiaries.find((b) => b.id === request.beneficiaryId);
  const providers = useMemo(() => (beneficiary && ref.data ? providersFor(beneficiary, ref.data.providers, request.currency, true) : []), [beneficiary, ref.data, request.currency]);
  const direct = request.settlement === 'beneficiary_channel' || request.settlement === 'manual_transfer';
  const provider = providers.find((p) => p.id === (providerId || providers[0]?.id));
  const chosenChannel = channel || provider?.channels[0] || '';
  const amountMinor = toMinor(amount);
  const amountError = !Number.isFinite(amountMinor) || amountMinor <= 0 || amountMinor > due ? `Enter an amount between 0.01 and ${(due / 100).toFixed(2)}.` : null;

  const pay = async () => {
    setError(null);
    if (amountError) return setError(amountError);
    try {
      if (direct) {
        await record.mutateAsync([request.id, { amountMinor, beneficiaryReceipt: receipt, paidOn, idempotencyKey: key }]);
        notify({ tone: 'success', title: 'Payment recorded', description: 'It shows as awaiting confirmation until an approver checks it against the beneficiary’s receipt.' });
        onClose();
        return;
      }
      if (!provider || !chosenChannel) return setError('Choose how to pay.');
      const t = await start.mutateAsync([request.id, { providerId: provider.id, channel: chosenChannel, amountMinor, idempotencyKey: key }]);
      if (t.checkoutUrl) {
        navigate(`${ROUTES.paymentCheckout}?txn=${encodeURIComponent(t.id)}`);
        return;
      }
      notify({ tone: 'info', title: 'Payment started', description: 'The payment is marked paid only when the provider confirms it.' });
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="md"
      title={`Pay ${request.reference}`}
      description={`${request.beneficiaryName} · ${formatMinorAmount(due, request.currency)} outstanding`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={start.isPending || record.isPending} disabled={!ref.data || (!direct && providers.length === 0)} onClick={() => void pay()}>
            {direct ? 'Record payment' : 'Continue to payment'}
          </Button>
        </>
      }
    >
      {!ref.data ? (
        <p className="text-sm text-ink-secondary">Loading payment options…</p>
      ) : (
        <div className="space-y-4 text-sm">
          <p className="flex items-start gap-2 rounded-md border border-line bg-workspace px-3 py-2 text-ink-secondary">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand-secondary" aria-hidden />
            {SETTLEMENT_LABEL[request.settlement]}.
            {beneficiary?.demonstration && ' This beneficiary exists only in the demonstration.'}
          </p>
          <FormField label={`Amount (${request.currency})`} required hint={`Outstanding: ${formatMinorAmount(due, request.currency)}. You may pay part now.`} error={amountError ?? undefined}>
            {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />}
          </FormField>

          {direct ? (
            <>
              <div className="rounded-md border border-line p-3">
                <p className="font-medium text-ink">How to pay {request.beneficiaryName}</p>
                <p className="mt-1 whitespace-pre-line text-ink-secondary">{beneficiary?.instructions || 'Use the beneficiary’s own payment channel.'}</p>
                <p className="mt-2 text-xs text-ink-muted">CHENGETA does not collect or forward this payment. Pay the beneficiary directly, then record their receipt number here.</p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField label="Beneficiary’s receipt number" required>
                  {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} value={receipt} maxLength={60} onChange={(e) => setReceipt(e.target.value)} />}
                </FormField>
                <FormField label="Paid on" required>
                  {(ids) => <Input id={ids.id} type="date" aria-describedby={ids.describedBy} value={paidOn} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setPaidOn(e.target.value)} />}
                </FormField>
              </div>
            </>
          ) : providers.length === 0 ? (
            <p role="alert" className="text-danger-text">
              No payment provider is set up for {request.beneficiaryName} in {request.currency}. Contact CHENGETA support.
            </p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label="Payment provider" required>
                {(ids) => (
                  <Select
                    id={ids.id}
                    value={provider?.id ?? ''}
                    onChange={(e) => {
                      setProviderId(e.target.value);
                      setChannel('');
                    }}
                    options={providers.map((p) => ({ value: p.id, label: `${p.name} (${PROVIDER_MODE_LABEL[p.mode]})` }))}
                  />
                )}
              </FormField>
              <FormField label="Pay with" required>
                {(ids) => <Select id={ids.id} value={chosenChannel} onChange={(e) => setChannel(e.target.value as PaymentChannel)} options={(provider?.channels ?? []).map((c) => ({ value: c, label: CHANNEL_LABEL[c] }))} />}
              </FormField>
              {provider && (
                <p className="flex items-center gap-2 text-xs text-ink-secondary sm:col-span-2">
                  <Badge tone={PROVIDER_MODE_TONE[provider.mode]}>{PROVIDER_MODE_LABEL[provider.mode]}</Badge>
                  {provider.mode === 'demonstration' ? 'No real money moves. The simulator shows how a provider confirms a payment.' : provider.summary}
                </p>
              )}
            </div>
          )}
          <p className="flex items-start gap-2 text-xs text-ink-muted">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            A payment is marked paid only when the provider confirms it or an approver confirms a direct payment, never because a page says “success”.
          </p>
          {error && (
            <p role="alert" className="font-medium text-danger-text">
              {error}
            </p>
          )}
        </div>
      )}
    </Modal>
  );
}
