import { useState } from 'react';
import { Link } from 'react-router';
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Check, CircleSlash, Clock, Download, Landmark, Minus, Receipt, ShieldCheck } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { Tabs } from '@/components/ui/Tabs';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { ErrorState } from '@/components/ui/ErrorState';
import { ProgressBar } from '@/components/ui/ProgressBar';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import { FormField } from '@/components/forms/FormField';
import { Input } from '@/components/forms/Input';
import { useToast } from '@/components/feedback/ToastProvider';
import { useOrganisation } from '@/app/contexts/OrganisationContext';
import { useActivateSubscription, useBilling, useCancelScheduledChange, useChangePlan, useReportPayment, useSetCancelAtPeriodEnd } from '@/hooks/useCommercialQueries';
import { usePayInvoice } from '@/hooks/usePaymentsQueries';
import { usePermission } from '@/hooks/usePermission';
import { useTabParam } from '@/hooks/useTabParam';
import { ApiError, errorMessage } from '@/services/api/errors';
import { ROUTES } from '@/constants/routes';
import { INVOICE_KIND_LABEL, INVOICE_STATUS_LABEL, INVOICE_STATUS_TONE, SUBSCRIPTION_STATUS_LABEL, SUBSCRIPTION_STATUS_TONE } from '@/constants/commercialLabels';
import { ALL_MODULES, MODULE_LABEL, additionalVehicles, downgradeBlockers, effectiveTerms, formatMinorAmount, formatPlanPrice, modulesLost, planRank } from '@/domain/entitlements';
import type { BillingOverview, BillingPeriod, Invoice, PlanConfig } from '@/types/commercial';
import type { PaymentRequest } from '@/types/payments';
import { PayDialog } from '@/features/payments/PayDialog';
import { CHANNEL_LABEL, PROVIDER_MODE_LABEL, PROVIDER_MODE_TONE } from '@/features/payments/paymentLabels';
import { Select } from '@/components/forms/Select';
import { formatDate, formatDateTime } from '@/utils/format';
import { downloadReceiptPdf } from './billing/receiptPdf';

const TABS = ['overview', 'plans', 'invoices', 'history'] as const;
const PERIOD_LABEL: Record<BillingPeriod, string> = { monthly: 'Monthly', annual: 'Annual' };
const balanceOf = (i: Invoice) => Math.max(0, i.totalMinor - i.paidMinor - i.creditedMinor);
const OPEN = ['issued', 'overdue', 'partially_paid', 'payment_reported'];

function daysLeft(iso: string): number {
  return Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000));
}

function limitText(p: Pick<PlanConfig, 'includedVehicles' | 'includedUsers' | 'additionalVehicleMinor' | 'customAgreement' | 'currency'>) {
  if (p.customAgreement && p.includedVehicles == null) return ['Vehicles and users as agreed', 'Pricing set in a signed agreement'];
  return [
    p.includedVehicles == null ? 'Unlimited vehicles' : `${p.includedVehicles.toLocaleString()} vehicles included`,
    p.additionalVehicleMinor != null ? `Then ${formatMinorAmount(p.additionalVehicleMinor, p.currency)} per extra vehicle per month` : 'No vehicles beyond the limit',
    p.includedUsers == null ? 'Unlimited users' : `Up to ${p.includedUsers.toLocaleString()} users`,
  ];
}

/** Shows the charge for the next period, line by line, exactly as it would be invoiced today. */
function ChargeBreakdown({ data }: { data: BillingOverview }) {
  const c = data.nextCharge;
  if (!c.priced) return <p className="text-sm text-ink-secondary">The price for this plan is set in your agreement with CHENGETA. It appears here once recorded.</p>;
  return (
    <table className="w-full text-sm">
      <caption className="sr-only">Next {c.period} charge</caption>
      <tbody className="divide-y divide-line">
        {c.lines.map((l) => (
          <tr key={l.description}>
            <td className="py-1.5 pr-3 text-ink-secondary">
              {l.description}
              {l.quantity > 1 && <span className="text-xs text-ink-muted"> · {l.quantity} × {formatMinorAmount(l.unitMinor, c.currency)}</span>}
            </td>
            <td className="py-1.5 text-right tabular-nums text-ink">{formatMinorAmount(l.amountMinor, c.currency)}</td>
          </tr>
        ))}
        <tr>
          <td className="pt-2 font-semibold text-ink">Total per {c.period === 'monthly' ? 'month' : 'year'} at current usage</td>
          <td className="pt-2 text-right font-semibold tabular-nums text-ink">{formatMinorAmount(c.totalMinor, c.currency)}</td>
        </tr>
      </tbody>
    </table>
  );
}

// ---------------------------------------------------------------------

function StatusNotice({ data, canManage, onCancelChange, cancelling }: { data: BillingOverview; canManage: boolean; onCancelChange: () => void; cancelling: boolean }) {
  const { subscription: sub, plans } = data;
  const notices: { tone: 'brand' | 'warning' | 'danger'; text: string; action?: React.ReactNode }[] = [];
  if (sub.status === 'trialing' && sub.trialEndsAt) {
    const d = daysLeft(sub.trialEndsAt);
    notices.push({
      tone: d <= 7 ? 'warning' : 'brand',
      text: d === 0 ? 'Your trial has ended. Records are read-only until the subscription is activated.' : `Your trial ends on ${formatDate(sub.trialEndsAt)} (${d} day${d === 1 ? '' : 's'} left). Activate the subscription to keep full access.`,
    });
  }
  if (data.pendingActivationInvoiceId) {
    const inv = data.invoices.find((i) => i.id === data.pendingActivationInvoiceId);
    notices.push({
      tone: 'brand',
      text: `Activation requested. Your paid subscription starts when CHENGETA confirms payment of ${inv ? `invoice ${inv.number}` : 'the activation invoice'}. Reporting a payment reference does not activate it by itself.`,
    });
  }
  if (sub.status === 'expired') notices.push({ tone: 'danger', text: 'Your trial has ended. Records are read-only until the subscription is activated and CHENGETA confirms payment.' });
  if (data.accountStatus === 'suspended' && sub.status !== 'suspended') notices.push({ tone: 'danger', text: 'CHENGETA has suspended this account. Records are read-only. Contact CHENGETA support.' });
  if (sub.status === 'past_due') notices.push({ tone: 'warning', text: 'An invoice is overdue. Pay it and report the payment reference below. CHENGETA may suspend the account if it stays unpaid.' });
  if (sub.status === 'suspended') notices.push({ tone: 'danger', text: 'The account is suspended. Your records are read-only. Contact CHENGETA support to restore access.' });
  if (sub.status === 'cancelled') notices.push({ tone: 'danger', text: 'The subscription has ended. Your records remain available read-only for the retention period.' });
  if (sub.cancelAtPeriodEnd) notices.push({ tone: 'warning', text: `The subscription is set to end on ${formatDate(sub.currentPeriodEnd)}.` });
  if (sub.scheduledChange) {
    const to = plans.find((p) => p.code === sub.scheduledChange!.planCode);
    notices.push({
      tone: 'brand',
      text: `Moving to ${to?.name ?? sub.scheduledChange.planCode} on ${formatDate(sub.scheduledChange.effectiveAt)}, as requested by ${sub.scheduledChange.requestedBy}.`,
      action: canManage && (
        <Button size="sm" variant="secondary" loading={cancelling} onClick={onCancelChange}>
          Keep current plan
        </Button>
      ),
    });
  }
  if (!notices.length) return null;
  const toneClass = { brand: 'border-brand-200 bg-brand-light text-brand-deep', warning: 'border-warning/40 bg-warning-soft text-warning-text', danger: 'border-danger/40 bg-danger-soft text-danger-text' };
  return (
    <div className="space-y-2">
      {notices.map((n) => (
        <div key={n.text} role="status" className={`flex flex-wrap items-center gap-3 rounded-card border px-4 py-3 text-sm ${toneClass[n.tone]}`}>
          {n.tone === 'brand' ? <Clock className="h-4 w-4 shrink-0" aria-hidden /> : <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />}
          <p className="flex-1">{n.text}</p>
          {n.action}
        </div>
      ))}
    </div>
  );
}

function Usage({ label, used, max, soft }: { label: string; used: number; max: number | null; soft?: boolean }) {
  const pct = max ? (used / max) * 100 : 0;
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between text-sm">
        <span className="text-ink-secondary">{label}</span>
        <span className="font-semibold tabular-nums text-ink">
          {used.toLocaleString()} <span className="font-normal text-ink-muted">/ {max == null ? 'unlimited' : `${max.toLocaleString()}${soft ? ' included' : ''}`}</span>
        </span>
      </div>
      {max != null && <ProgressBar value={Math.min(100, pct)} label={`${label}: ${used} of ${max}`} tone={pct > 100 && soft ? 'brand' : pct >= 100 ? 'danger' : pct >= 85 ? 'warning' : 'brand'} />}
      {soft && max != null && used > max && <p className="text-xs text-ink-secondary">{(used - max).toLocaleString()} additional, charged per vehicle.</p>}
    </div>
  );
}

function OverviewTab({ data, canManage, isAdmin }: { data: BillingOverview; canManage: boolean; isAdmin: boolean }) {
  const { subscription: sub, plan, usage } = data;
  const activate = useActivateSubscription();
  const cancelAtEnd = useSetCancelAtPeriodEnd();
  const change = useChangePlan();
  const { notify } = useToast();
  const [confirm, setConfirm] = useState<'activate' | 'cancel' | 'resume' | null>(null);
  const [period, setPeriod] = useState<BillingPeriod>(sub.billingPeriod);
  const terms = effectiveTerms(plan, sub.customTerms);
  const priced = data.nextCharge.priced;
  const otherPeriod: BillingPeriod = sub.billingPeriod === 'monthly' ? 'annual' : 'monthly';

  const switchPeriod = async () => {
    try {
      await change.mutateAsync({ code: plan.code, period: otherPeriod });
      notify({ tone: 'success', title: `${PERIOD_LABEL[otherPeriod]} billing scheduled`, description: `Starts on ${formatDate(sub.currentPeriodEnd)}.` });
    } catch (e) {
      notify({ tone: 'error', title: 'Could not change the billing period', description: errorMessage(e) });
    }
  };

  const run = async () => {
    try {
      if (confirm === 'activate') await activate.mutateAsync(period);
      else await cancelAtEnd.mutateAsync(confirm === 'cancel');
      notify({ tone: 'success', title: confirm === 'activate' ? 'Activation invoice issued' : confirm === 'cancel' ? 'Cancellation scheduled' : 'Subscription will continue', description: confirm === 'activate' ? 'Pay it and report the payment reference under Invoices. CHENGETA activates the subscription once payment is confirmed.' : undefined });
    } catch (e) {
      notify({ tone: 'error', title: 'Could not update the subscription', description: errorMessage(e) });
    }
    setConfirm(null);
  };

  return (
    <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
      <Card>
        <CardHeader title="Current plan" actions={<Badge tone={SUBSCRIPTION_STATUS_TONE[sub.status]}>{SUBSCRIPTION_STATUS_LABEL[sub.status]}</Badge>} />
        <CardBody className="space-y-5">
          <div>
            <p className="text-2xl font-semibold text-brand-deep">{plan.name}</p>
            <p className="text-sm text-ink-secondary">{plan.description}</p>
            <p className="mt-2 text-sm font-medium text-ink">
              {sub.customTerms ? `Agreement ${sub.customTerms.agreementReference}` : formatPlanPrice(plan, sub.billingPeriod, data.settings.annualDiscountPercent)}
            </p>
            {sub.customTerms && sub.customTerms.discountPercent > 0 && <p className="text-xs text-ink-secondary">{sub.customTerms.discountPercent}% agreed discount applies.</p>}
          </div>
          <dl className="grid gap-3 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-xs text-ink-muted">Billing period</dt>
              <dd className="font-medium text-ink">{sub.billingPeriod === 'monthly' ? 'Monthly' : 'Annual'}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">{sub.status === 'trialing' ? 'Trial ends' : sub.cancelAtPeriodEnd ? 'Ends' : 'Renews'}</dt>
              <dd className="font-medium text-ink">{formatDate(sub.status === 'trialing' && sub.trialEndsAt ? sub.trialEndsAt : sub.currentPeriodEnd)}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">Current period started</dt>
              <dd className="font-medium text-ink">{formatDate(sub.currentPeriodStart)}</dd>
            </div>
          </dl>
          <div className="space-y-3">
            <Usage label="Vehicles" used={usage.vehicles} max={terms.includedVehicles} soft={terms.additionalVehicleMinor != null} />
            <Usage label="Users (active and invited)" used={usage.users} max={terms.includedUsers} />
          </div>
          <div className="border-t border-line pt-4">
            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-ink-muted">{sub.status === 'trialing' ? 'What you will pay after the trial' : 'Next period'}</p>
            <ChargeBreakdown data={data} />
            {additionalVehicles(terms, usage) > 0 && <p className="mt-2 text-xs text-ink-muted">Extra vehicles are charged at the rate in force when each invoice is issued.</p>}
          </div>
          {canManage && (
            <div className="flex flex-wrap gap-2 border-t border-line pt-4">
              {(sub.status === 'trialing' || sub.status === 'expired') && !data.pendingActivationInvoiceId && (
                <>
                  <Select
                    aria-label="Billing period"
                    className="w-56"
                    value={period}
                    onChange={(e) => setPeriod(e.target.value as BillingPeriod)}
                    options={[
                      { value: 'monthly', label: 'Monthly billing' },
                      { value: 'annual', label: `Annual billing (${data.settings.annualDiscountPercent}% off the plan price)` },
                    ]}
                  />
                  <Button disabled={!priced} title={priced ? undefined : 'Available once CHENGETA has recorded your agreement'} onClick={() => setConfirm('activate')}>
                    Activate subscription
                  </Button>
                </>
              )}
              <Link to={`${ROUTES.billing}?tab=plans`} className="inline-flex h-10 items-center rounded-md border border-line-strong px-4 text-sm font-medium text-ink hover:bg-workspace">
                Compare plans
              </Link>
              {sub.status === 'active' && !sub.scheduledChange && priced && (
                <Button variant="ghost" loading={change.isPending} onClick={() => void switchPeriod()}>
                  Switch to {otherPeriod} billing
                </Button>
              )}
              {isAdmin && (sub.status === 'active' || sub.status === 'past_due') && (
                <Button variant={sub.cancelAtPeriodEnd ? 'secondary' : 'ghost'} onClick={() => setConfirm(sub.cancelAtPeriodEnd ? 'resume' : 'cancel')}>
                  {sub.cancelAtPeriodEnd ? 'Keep subscription' : 'Cancel at end of period'}
                </Button>
              )}
            </div>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Included modules" subtitle="Pages and features available on your plan." />
        <CardBody>
          <ul className="space-y-2 text-sm">
            {ALL_MODULES.map((m) => {
              const on = plan.modules.includes(m);
              return (
                <li key={m} className={`flex items-center gap-2 ${on ? 'text-ink' : 'text-ink-muted'}`}>
                  {on ? <Check className="h-4 w-4 text-success" aria-hidden /> : <Minus className="h-4 w-4" aria-hidden />}
                  {MODULE_LABEL[m]}
                  <span className="sr-only">{on ? '(included)' : '(not included)'}</span>
                </li>
              );
            })}
          </ul>
        </CardBody>
      </Card>

      <ConfirmDialog
        open={!!confirm}
        title={confirm === 'activate' ? `Activate ${plan.name}?` : confirm === 'cancel' ? 'Cancel at the end of the period?' : 'Keep the subscription?'}
        message={
          confirm === 'activate'
            ? `CHENGETA issues an activation invoice for ${formatPlanPrice(plan, period, data.settings.annualDiscountPercent)}${additionalVehicles(terms, usage) > 0 ? ' plus your additional vehicles' : ''}, billed ${period}. Your trial continues until CHENGETA confirms the payment; the paid period starts then.`
            : confirm === 'cancel'
              ? `Full access continues until ${formatDate(sub.currentPeriodEnd)}. After that your records are read-only for the retention period. You can change your mind before then.`
              : 'The scheduled cancellation is withdrawn and the subscription renews as normal.'
        }
        confirmLabel={confirm === 'activate' ? 'Activate' : confirm === 'cancel' ? 'Schedule cancellation' : 'Keep subscription'}
        tone={confirm === 'cancel' ? 'danger' : 'primary'}
        loading={activate.isPending || cancelAtEnd.isPending}
        onCancel={() => setConfirm(null)}
        onConfirm={() => void run()}
      />
    </div>
  );
}

// ---------------------------------------------------------------------

function PlansTab({ data, canManage }: { data: BillingOverview; canManage: boolean }) {
  const change = useChangePlan();
  const { notify } = useToast();
  const [target, setTarget] = useState<PlanConfig | null>(null);
  const [error, setError] = useState<string[]>([]);
  const current = data.plan;
  const sub = data.subscription;
  const [period, setPeriod] = useState<BillingPeriod>(sub.billingPeriod);
  const locked = sub.status === 'suspended' || sub.status === 'cancelled';
  const discount = data.settings.annualDiscountPercent;

  const submit = async () => {
    if (!target) return;
    try {
      await change.mutateAsync({ code: target.code, period });
      notify({ tone: 'success', title: planRank(target.code) > planRank(current.code) ? `Upgraded to ${target.name}` : `Move to ${target.name} scheduled` });
      setTarget(null);
    } catch (e) {
      setError(e instanceof ApiError && e.details?.planCode ? e.details.planCode : [errorMessage(e)]);
    }
  };

  const upgrade = target ? planRank(target.code) > planRank(current.code) : false;
  const lost = target ? modulesLost(current, target) : [];
  const blockers = target && !upgrade ? downgradeBlockers(target, data.usage) : [];

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div role="radiogroup" aria-label="Show prices for" className="inline-flex rounded-md border border-line-strong p-0.5">
          {(['monthly', 'annual'] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={period === v}
              onClick={() => setPeriod(v)}
              className={`rounded px-3 py-1.5 text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-secondary ${period === v ? 'bg-brand-secondary text-white' : 'text-ink-secondary hover:bg-workspace'}`}
            >
              {PERIOD_LABEL[v]}
            </button>
          ))}
        </div>
        {discount > 0 && <p className="text-xs text-ink-secondary">Annual billing saves {discount}% on the plan price. Extra vehicles are not discounted.</p>}
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {data.plans.filter((p) => p.active || p.code === current.code).map((p) => {
          const isCurrent = p.code === current.code;
          const isScheduled = sub.scheduledChange?.planCode === p.code;
          const up = planRank(p.code) > planRank(current.code);
          return (
            <Card key={p.code} className={isCurrent ? 'ring-2 ring-brand-secondary' : undefined}>
              <CardBody className="flex h-full flex-col gap-4">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-lg font-semibold text-brand-deep">{p.name}</h3>
                    {isCurrent && <Badge tone="brand">Current plan</Badge>}
                    {isScheduled && <Badge tone="warning">Scheduled</Badge>}
                  </div>
                  <p className="mt-1 text-xs text-ink-secondary">{p.description}</p>
                </div>
                <p className="text-sm font-semibold text-ink">{formatPlanPrice(p, period, discount)}</p>
                <ul className="space-y-1 text-xs text-ink-secondary">
                  {limitText(p).map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                  {p.trialDays > 0 && <li>{p.trialDays}-day trial for new organisations</li>}
                  {p.restrictions.map((r) => (
                    <li key={r} className="text-ink-muted">
                      {r}
                    </li>
                  ))}
                </ul>
                <ul className="flex-1 space-y-1 border-t border-line pt-3 text-xs">
                  {ALL_MODULES.map((m) => (
                    <li key={m} className={`flex items-center gap-1.5 ${p.modules.includes(m) ? 'text-ink' : 'text-ink-muted line-through decoration-ink-muted/50'}`}>
                      {p.modules.includes(m) ? <Check className="h-3.5 w-3.5 shrink-0 text-success" aria-hidden /> : <Minus className="h-3.5 w-3.5 shrink-0" aria-hidden />}
                      {MODULE_LABEL[m]}
                    </li>
                  ))}
                </ul>
                {canManage && !isCurrent && !isScheduled && p.customAgreement && (
                  <Link to={`${ROUTES.help}?new=billing&subject=${encodeURIComponent(`${p.name} agreement enquiry`)}`} className="inline-flex h-10 items-center justify-center rounded-md border border-line-strong px-4 text-sm font-medium text-ink hover:bg-workspace">
                    Ask CHENGETA about {p.name}
                  </Link>
                )}
                {canManage && !isCurrent && !isScheduled && !p.customAgreement && (
                  <Button
                    variant={up ? 'primary' : 'secondary'}
                    disabled={locked}
                    onClick={() => {
                      setError([]);
                      setTarget(p);
                    }}
                  >
                    {up ? <ArrowUpRight className="h-4 w-4" aria-hidden /> : <ArrowDownRight className="h-4 w-4" aria-hidden />}
                    {up ? `Upgrade to ${p.name}` : `Move to ${p.name}`}
                  </Button>
                )}
              </CardBody>
            </Card>
          );
        })}
      </div>
      <p className="mt-4 text-xs text-ink-muted">
        Upgrades take effect immediately and the rest of the current period is invoiced at the difference. Moves to a smaller plan, and changes of billing period, take effect at the end of the current period. Prices may change; an invoice already issued never changes.
      </p>

      <Modal
        open={!!target}
        onClose={() => setTarget(null)}
        size="sm"
        title={upgrade ? `Upgrade to ${target?.name}` : `Move to ${target?.name}`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setTarget(null)}>
              Cancel
            </Button>
            <Button loading={change.isPending} disabled={blockers.length > 0} onClick={() => void submit()}>
              {upgrade ? 'Upgrade now' : 'Schedule move'}
            </Button>
          </>
        }
      >
        {target && (
          <div className="space-y-3 text-sm text-ink-secondary">
            <p>{upgrade ? `${target.name} applies immediately. The new price applies from your next invoice.` : `You keep ${current.name} until ${formatDate(sub.status === 'trialing' && sub.trialEndsAt ? sub.trialEndsAt : sub.currentPeriodEnd)}, then move to ${target.name}.`}</p>
            <p>
              New price: <span className="font-medium text-ink">{formatPlanPrice(target, period, discount)}</span> ({period} billing)
              {target.additionalVehicleMinor != null && target.includedVehicles != null && data.usage.vehicles > target.includedVehicles && (
                <> plus {data.usage.vehicles - target.includedVehicles} additional vehicles at {formatMinorAmount(target.additionalVehicleMinor, target.currency)} each per month</>
              )}
              .
            </p>
            {lost.length > 0 && (
              <div className="rounded-md border border-warning/40 bg-warning-soft p-3 text-warning-text">
                <p className="font-medium">These modules will no longer be available:</p>
                <ul className="mt-1 list-disc pl-5">
                  {lost.map((m) => (
                    <li key={m}>{MODULE_LABEL[m]}</li>
                  ))}
                </ul>
                <p className="mt-1 text-xs">Records in them are kept and become available again if you upgrade.</p>
              </div>
            )}
            {[...blockers, ...error.filter((e) => !blockers.includes(e))].map((b) => (
              <p key={b} role="alert" className="flex gap-2 font-medium text-danger-text">
                <CircleSlash className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> {b}
              </p>
            ))}
          </div>
        )}
      </Modal>
    </>
  );
}

// ---------------------------------------------------------------------

function ReportPaymentModal({ invoice, onClose }: { invoice: Invoice | null; onClose: () => void }) {
  const report = useReportPayment();
  const { notify } = useToast();
  const [reference, setReference] = useState('');
  const [error, setError] = useState<string | null>(null);
  if (!invoice) return null;
  const submit = async () => {
    try {
      await report.mutateAsync({ invoiceId: invoice.id, reference });
      notify({ tone: 'success', title: 'Payment reference recorded', description: 'CHENGETA will confirm once the money arrives.' });
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={`Report bank transfer for ${invoice.number}`}
      description="Tell CHENGETA the reference of the bank transfer you made. The invoice is marked paid only after CHENGETA finds the money on its bank statement."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={report.isPending} onClick={() => void submit()}>
            Record reference
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-ink-secondary">
          Amount due: <span className="font-semibold text-ink">{formatMinorAmount(balanceOf(invoice), invoice.currency)}</span>
        </p>
        <FormField label="Bank payment reference" required error={error ?? undefined}>
          {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} value={reference} maxLength={60} onChange={(e) => setReference(e.target.value)} placeholder="e.g. FT24350ZW1182" />}
        </FormField>
      </div>
    </Modal>
  );
}

export function InvoicesTab({ data, canManage }: { data: BillingOverview; canManage: boolean }) {
  const { current } = useOrganisation();
  const { notify } = useToast();
  const payInvoice = usePayInvoice();
  const [reporting, setReporting] = useState<Invoice | null>(null);
  const [paying, setPaying] = useState<PaymentRequest | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const open = data.invoices.filter((i) => OPEN.includes(i.status));
  const outstanding = Object.entries(data.outstanding).filter(([, v]) => (v ?? 0) > 0);
  const online = data.paymentOptions.length > 0;

  const payOnline = async (inv: Invoice) => {
    try {
      setPaying(await payInvoice.mutateAsync([inv.id]));
    } catch (e) {
      notify({ tone: 'error', title: 'Could not open a payment', description: errorMessage(e) });
    }
  };
  const receipt = (inv: Invoice) => {
    const rs = data.receipts.filter((r) => r.subjectId === inv.id);
    if (!rs.length) return notify({ tone: 'warning', title: 'No receipt yet', description: 'A receipt is issued once a payment is confirmed.' });
    for (const r of rs) downloadReceiptPdf(r, current?.name ?? '', true).catch((e: unknown) => notify({ tone: 'error', title: 'Could not create the receipt', description: errorMessage(e) }));
  };

  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="Outstanding with CHENGETA" subtitle="CHENGETA service invoices only. Licence, insurance, toll and permit amounts are under Finance & Payments." />
          <CardBody>
            {outstanding.length === 0 ? (
              <p className="text-sm text-ink-secondary">Nothing outstanding.</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {outstanding.map(([cur, amt]) => (
                  <li key={cur} className="text-lg font-semibold text-ink">
                    {formatMinorAmount(amt ?? 0, cur)}
                  </li>
                ))}
                <li className="text-xs text-ink-muted">
                  {open.length} invoice{open.length === 1 ? '' : 's'} awaiting payment. Amounts in different currencies are shown separately.
                </li>
              </ul>
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="How to pay" />
          <CardBody className="space-y-3 text-sm">
            {data.paymentOptions.map((o) => (
              <div key={o.providerName} className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-ink">{o.providerName}</span>
                <Badge tone={PROVIDER_MODE_TONE[o.mode]}>{PROVIDER_MODE_LABEL[o.mode]}</Badge>
                <span className="text-xs text-ink-secondary">{o.channels.map((c) => CHANNEL_LABEL[c]).join(', ')}</span>
              </div>
            ))}
            {!online && <p className="text-ink-secondary">Online payment is not available yet.</p>}
            <div className="flex items-start gap-2">
              <Landmark className="mt-0.5 h-4 w-4 shrink-0 text-brand-secondary" aria-hidden />
              {data.manualPaymentInstructions ? (
                <p className="whitespace-pre-line text-ink">{data.manualPaymentInstructions}</p>
              ) : (
                <p className="text-ink-secondary">CHENGETA has not published bank transfer details yet. Raise a billing ticket under Help &amp; Support to receive them.</p>
              )}
            </div>
            <p className="flex items-start gap-2 text-xs text-ink-muted">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              CHENGETA Compliance keeps no wallet balance. An invoice is marked paid only when the payment provider confirms it or CHENGETA finance finds the transfer on its bank statement.
            </p>
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader title="Invoices" subtitle="Subscription and service invoices from CHENGETA TECHNOLOGIES." />
        <CardBody className="overflow-x-auto p-0">
          {data.invoices.length === 0 ? (
            <p className="px-5 py-6 text-sm text-ink-secondary">No invoices yet. {data.subscription.status === 'trialing' ? 'Your first invoice is issued when the subscription is activated.' : ''}</p>
          ) : (
            <table className="w-full min-w-[900px] text-sm">
              <caption className="sr-only">Invoices</caption>
              <thead>
                <tr className="border-b border-line bg-workspace text-left text-xs text-ink-secondary">
                  {['Invoice', 'Period', 'Issued', 'Due', 'Total', 'Balance', 'Status', ''].map((h) => (
                    <th key={h || 'actions'} scope="col" className="px-4 py-2.5 font-medium">
                      {h || <span className="sr-only">Actions</span>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.invoices.map((inv) => (
                  <InvoiceRow
                    key={inv.id}
                    inv={inv}
                    expanded={expanded === inv.id}
                    onToggle={() => setExpanded(expanded === inv.id ? null : inv.id)}
                    actions={
                      <div className="flex flex-wrap justify-end gap-1.5">
                        {canManage && ['issued', 'overdue', 'partially_paid'].includes(inv.status) && online && (
                          <Button size="sm" loading={payInvoice.isPending && payInvoice.variables?.[0] === inv.id} onClick={() => void payOnline(inv)}>
                            Pay online
                          </Button>
                        )}
                        {canManage && ['issued', 'overdue', 'partially_paid'].includes(inv.status) && (
                          <Button size="sm" variant="secondary" onClick={() => setReporting(inv)}>
                            Report transfer
                          </Button>
                        )}
                        {(inv.status === 'paid' || inv.status === 'partially_paid') && (
                          <Button size="sm" variant="ghost" onClick={() => receipt(inv)}>
                            <Download className="h-4 w-4" aria-hidden /> Receipt
                          </Button>
                        )}
                      </div>
                    }
                  />
                ))}
              </tbody>
            </table>
          )}
        </CardBody>
      </Card>

      {data.creditNotes.length > 0 && (
        <Card>
          <CardHeader title="Credit notes" />
          <CardBody>
            <ul className="divide-y divide-line text-sm">
              {data.creditNotes.map((c) => (
                <li key={c.id} className="flex flex-wrap justify-between gap-2 py-2">
                  <span>
                    <span className="font-medium text-ink">{c.number}</span> <span className="text-ink-secondary">on {c.invoiceNumber} — {c.reason}</span>
                  </span>
                  <span className="tabular-nums text-ink">
                    −{formatMinorAmount(c.amountMinor, c.currency)} · {formatDate(c.issuedAt)}
                  </span>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      )}
      <ReportPaymentModal key={reporting?.id ?? 'none'} invoice={reporting} onClose={() => setReporting(null)} />
      <PayDialog request={paying} onClose={() => setPaying(null)} />
    </div>
  );
}

function InvoiceRow({ inv, expanded, onToggle, actions }: { inv: Invoice; expanded: boolean; onToggle: () => void; actions: React.ReactNode }) {
  return (
    <>
      <tr>
        <td className="px-4 py-3 font-medium text-ink">
          <button type="button" className="text-left underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-secondary" aria-expanded={expanded} onClick={onToggle}>
            {inv.number}
          </button>
          <p className="text-xs font-normal text-ink-muted">
            {INVOICE_KIND_LABEL[inv.kind]}
            {inv.planName ? ` · ${inv.planName}` : ''}
          </p>
        </td>
        <td className="px-4 py-3 text-ink-secondary">{inv.periodStart && inv.periodEnd ? `${formatDate(inv.periodStart)} – ${formatDate(inv.periodEnd)}` : '—'}</td>
        <td className="px-4 py-3 text-ink-secondary">{formatDate(inv.issuedAt)}</td>
        <td className="px-4 py-3 text-ink-secondary">{formatDate(inv.dueDate)}</td>
        <td className="px-4 py-3 tabular-nums text-ink">{formatMinorAmount(inv.totalMinor, inv.currency)}</td>
        <td className="px-4 py-3 font-medium tabular-nums text-ink">{inv.status === 'void' ? '—' : formatMinorAmount(balanceOf(inv), inv.currency)}</td>
        <td className="px-4 py-3">
          <Badge tone={INVOICE_STATUS_TONE[inv.status]}>{INVOICE_STATUS_LABEL[inv.status]}</Badge>
          {inv.paymentReference && <p className="mt-1 text-xs text-ink-muted">Ref. {inv.paymentReference}</p>}
          {inv.voidReason && <p className="mt-1 text-xs text-ink-muted">{inv.voidReason}</p>}
        </td>
        <td className="px-4 py-3 text-right">{actions}</td>
      </tr>
      {expanded && (
        <tr className="bg-workspace">
          <td colSpan={8} className="px-4 py-3">
            <table className="w-full max-w-xl text-xs">
              <caption className="sr-only">Lines on {inv.number}</caption>
              <tbody>
                {inv.lines.map((l) => (
                  <tr key={l.description}>
                    <td className="py-1 pr-3 text-ink-secondary">
                      {l.description}
                      {l.quantity > 1 ? ` (${l.quantity} × ${formatMinorAmount(l.unitMinor, inv.currency)})` : ''}
                    </td>
                    <td className="py-1 text-right tabular-nums text-ink">{formatMinorAmount(l.amountMinor, inv.currency)}</td>
                  </tr>
                ))}
                {inv.paidMinor > 0 && (
                  <tr>
                    <td className="py-1 pr-3 text-ink-secondary">Paid</td>
                    <td className="py-1 text-right tabular-nums text-ink">−{formatMinorAmount(inv.paidMinor, inv.currency)}</td>
                  </tr>
                )}
                {inv.creditedMinor > 0 && (
                  <tr>
                    <td className="py-1 pr-3 text-ink-secondary">Credited</td>
                    <td className="py-1 text-right tabular-nums text-ink">−{formatMinorAmount(inv.creditedMinor, inv.currency)}</td>
                  </tr>
                )}
              </tbody>
            </table>
            {inv.pricingVersion != null && <p className="mt-1 text-xs text-ink-muted">Priced at pricing version {inv.pricingVersion}. Later price changes do not alter this invoice.</p>}
          </td>
        </tr>
      )}
    </>
  );
}

function HistoryTab({ data }: { data: BillingOverview }) {
  return (
    <Card>
      <CardHeader title="Subscription history" subtitle="Plan changes, renewals and status changes, most recent first." />
      <CardBody>
        {data.history.length === 0 ? (
          <p className="text-sm text-ink-secondary">No changes yet.</p>
        ) : (
          <ol className="space-y-3">
            {data.history.map((e) => (
              <li key={e.id} className="flex gap-3 text-sm">
                <Receipt className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted" aria-hidden />
                <div>
                  <p className="text-ink">{e.summary}</p>
                  <p className="text-xs text-ink-muted">
                    {formatDateTime(e.at)} · {e.actor}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </CardBody>
    </Card>
  );
}

export default function BillingPage() {
  const billing = useBilling();
  const canManage = usePermission('subscription.manage');
  const canPayInvoices = usePermission('subscription.invoices.pay');
  const cancelChange = useCancelScheduledChange();
  const { notify } = useToast();
  const [tab, setTab] = useTabParam(TABS, 'overview');

  if (billing.isLoading) return <PageSkeleton />;
  if (billing.isError || !billing.data) return <ErrorState message={errorMessage(billing.error)} onRetry={() => void billing.refetch()} />;
  const data = billing.data;
  const outstanding = data.invoices.filter((i) => OPEN.includes(i.status)).length;

  return (
    <div className="space-y-6">
      <PageHeader title="Subscription & Billing" description="Your CHENGETA Compliance plan, usage, invoices and payment records." />
      <StatusNotice
        data={data}
        canManage={canManage}
        cancelling={cancelChange.isPending}
        onCancelChange={() =>
          cancelChange
            .mutateAsync()
            .then(() => notify({ tone: 'success', title: 'Plan change cancelled' }))
            .catch((e: unknown) => notify({ tone: 'error', title: 'Could not cancel the plan change', description: errorMessage(e) }))
        }
      />
      <Tabs
        label="Billing sections"
        value={tab}
        onChange={setTab}
        items={[
          { value: 'overview', label: 'Overview' },
          { value: 'plans', label: 'Plans' },
          { value: 'invoices', label: 'Invoices', count: outstanding || undefined },
          { value: 'history', label: 'History' },
        ]}
      />
      <div id={`${tab}-panel`} role="tabpanel">
        {tab === 'overview' && <OverviewTab data={data} canManage={canManage} isAdmin={canManage} />}
        {tab === 'plans' && <PlansTab data={data} canManage={canManage} />}
        {tab === 'invoices' && <InvoicesTab data={data} canManage={canPayInvoices} />}
        {tab === 'history' && <HistoryTab data={data} />}
      </div>
      {!canManage && <p className="text-xs text-ink-muted">Only an organisation administrator can change the subscription. {canPayInvoices ? 'You can report payments of CHENGETA invoices.' : 'Finance officers report payments of CHENGETA invoices.'}</p>}
    </div>
  );
}
