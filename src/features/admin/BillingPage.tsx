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
import { useAuth } from '@/app/contexts/AuthContext';
import { useOrganisation } from '@/app/contexts/OrganisationContext';
import { useActivateSubscription, useBilling, useCancelScheduledChange, useChangePlan, useReportPayment, useSetCancelAtPeriodEnd } from '@/hooks/useCommercialQueries';
import { usePermission } from '@/hooks/usePermission';
import { useTabParam } from '@/hooks/useTabParam';
import { ApiError, errorMessage } from '@/services/api/errors';
import { ROUTES } from '@/constants/routes';
import { INTEGRATION_STATUS_LABEL } from '@/constants/operationsLabels';
import { INVOICE_STATUS_LABEL, INVOICE_STATUS_TONE, SUBSCRIPTION_STATUS_LABEL, SUBSCRIPTION_STATUS_TONE, formatMinor } from '@/constants/commercialLabels';
import { ALL_MODULES, MODULE_LABEL, downgradeBlockers, formatPrice, modulesLost, planRank } from '@/domain/entitlements';
import type { BillingOverview, Invoice, PlanConfig } from '@/types/commercial';
import { formatDate, formatDateTime } from '@/utils/format';
import { downloadReceiptPdf } from './billing/receiptPdf';

const TABS = ['overview', 'plans', 'invoices', 'history'] as const;

function daysLeft(iso: string): number {
  return Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000));
}

function limit(n: number | null, noun: string) {
  return n == null ? `Unlimited ${noun}` : `Up to ${n.toLocaleString()} ${noun}`;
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

function Usage({ label, used, max }: { label: string; used: number; max: number | null }) {
  const pct = max ? (used / max) * 100 : 0;
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between text-sm">
        <span className="text-ink-secondary">{label}</span>
        <span className="font-semibold tabular-nums text-ink">
          {used.toLocaleString()} <span className="font-normal text-ink-muted">/ {max == null ? 'unlimited' : max.toLocaleString()}</span>
        </span>
      </div>
      {max != null && <ProgressBar value={pct} label={`${label}: ${used} of ${max}`} tone={pct >= 100 ? 'danger' : pct >= 85 ? 'warning' : 'brand'} />}
    </div>
  );
}

function OverviewTab({ data, canManage, isAdmin }: { data: BillingOverview; canManage: boolean; isAdmin: boolean }) {
  const { subscription: sub, plan, usage } = data;
  const activate = useActivateSubscription();
  const cancelAtEnd = useSetCancelAtPeriodEnd();
  const { notify } = useToast();
  const [confirm, setConfirm] = useState<'activate' | 'cancel' | 'resume' | null>(null);
  const priced = plan.priceMinor != null && !!plan.currency;

  const run = async () => {
    try {
      if (confirm === 'activate') await activate.mutateAsync();
      else await cancelAtEnd.mutateAsync(confirm === 'cancel');
      notify({ tone: 'success', title: confirm === 'activate' ? 'Subscription activated' : confirm === 'cancel' ? 'Cancellation scheduled' : 'Subscription will continue', description: confirm === 'activate' ? 'Your first invoice is under Invoices.' : undefined });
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
            <p className="mt-2 text-sm font-medium text-ink">{formatPrice(plan)}</p>
            {!priced && <p className="text-xs text-ink-muted">CHENGETA confirms pricing with each customer. The price appears here once it has been set.</p>}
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
            <Usage label="Vehicles" used={usage.vehicles} max={plan.maxVehicles} />
            <Usage label="Users (active and invited)" used={usage.users} max={plan.maxUsers} />
          </div>
          {canManage && (
            <div className="flex flex-wrap gap-2 border-t border-line pt-4">
              {sub.status === 'trialing' && (
                <Button disabled={!priced} title={priced ? undefined : 'Available once CHENGETA has set the plan price'} onClick={() => setConfirm('activate')}>
                  Activate subscription
                </Button>
              )}
              <Link to={`${ROUTES.billing}?tab=plans`} className="inline-flex h-10 items-center rounded-md border border-line-strong px-4 text-sm font-medium text-ink hover:bg-workspace">
                Compare plans
              </Link>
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
            ? `The trial ends now and a ${plan.billingPeriod} period starts. CHENGETA issues an invoice for ${formatPrice(plan)}, payable by bank transfer.`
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
  const locked = sub.status === 'suspended' || sub.status === 'cancelled';

  const submit = async () => {
    if (!target) return;
    try {
      await change.mutateAsync(target.code);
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
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {data.plans.map((p) => {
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
                <p className="text-sm font-semibold text-ink">{formatPrice(p)}</p>
                <ul className="space-y-1 text-xs text-ink-secondary">
                  <li>{limit(p.maxVehicles, 'vehicles')}</li>
                  <li>{limit(p.maxUsers, 'users')}</li>
                  <li>{p.trialDays}-day trial for new organisations</li>
                </ul>
                <ul className="flex-1 space-y-1 border-t border-line pt-3 text-xs">
                  {ALL_MODULES.map((m) => (
                    <li key={m} className={`flex items-center gap-1.5 ${p.modules.includes(m) ? 'text-ink' : 'text-ink-muted line-through decoration-ink-muted/50'}`}>
                      {p.modules.includes(m) ? <Check className="h-3.5 w-3.5 shrink-0 text-success" aria-hidden /> : <Minus className="h-3.5 w-3.5 shrink-0" aria-hidden />}
                      {MODULE_LABEL[m]}
                    </li>
                  ))}
                </ul>
                {canManage && !isCurrent && !isScheduled && (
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
      <p className="mt-4 text-xs text-ink-muted">Upgrades take effect immediately. Moves to a smaller plan take effect at the end of the current period, once your vehicles and users fit its limits.</p>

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
              New price: <span className="font-medium text-ink">{formatPrice(target)}</span>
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
      title={`Report payment for ${invoice.number}`}
      description="Tell CHENGETA the reference of the bank transfer you made. The invoice is marked paid only after CHENGETA confirms receipt."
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
          Amount due: <span className="font-semibold text-ink">{formatMinor(invoice.amountMinor, invoice.currency)}</span>
        </p>
        <FormField label="Bank payment reference" required error={error ?? undefined}>
          {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} value={reference} maxLength={60} onChange={(e) => setReference(e.target.value)} placeholder="e.g. FT24350ZW1182" />}
        </FormField>
      </div>
    </Modal>
  );
}

function InvoicesTab({ data, canManage }: { data: BillingOverview; canManage: boolean }) {
  const { current } = useOrganisation();
  const { notify } = useToast();
  const [paying, setPaying] = useState<Invoice | null>(null);
  const outstanding = data.invoices.filter((i) => i.status === 'issued' || i.status === 'overdue');
  const byCurrency = outstanding.reduce<Record<string, number>>((acc, i) => ({ ...acc, [i.currency]: (acc[i.currency] ?? 0) + i.amountMinor }), {});

  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="Outstanding" />
          <CardBody>
            {outstanding.length === 0 ? (
              <p className="text-sm text-ink-secondary">Nothing outstanding.</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {Object.entries(byCurrency).map(([cur, amt]) => (
                  <li key={cur} className="text-lg font-semibold text-ink">
                    {formatMinor(amt, cur)}
                  </li>
                ))}
                <li className="text-xs text-ink-muted">
                  {outstanding.length} invoice{outstanding.length === 1 ? '' : 's'} awaiting payment. Amounts in different currencies are shown separately.
                </li>
              </ul>
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="How to pay" />
          <CardBody className="space-y-3 text-sm">
            <div className="flex items-start gap-2">
              <Landmark className="mt-0.5 h-4 w-4 shrink-0 text-brand-secondary" aria-hidden />
              {data.manualPaymentInstructions ? (
                <p className="whitespace-pre-line text-ink">{data.manualPaymentInstructions}</p>
              ) : (
                <p className="text-ink-secondary">CHENGETA has not published bank transfer details yet. Raise a billing ticket under Help &amp; Support to receive them.</p>
              )}
            </div>
            <p className="flex items-center gap-2 text-xs text-ink-secondary">
              Online payment ({data.paymentProvider.name}): <Badge tone="outline">{INTEGRATION_STATUS_LABEL[data.paymentProvider.status]}</Badge>
            </p>
            <p className="flex items-start gap-2 text-xs text-ink-muted">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              CHENGETA Compliance does not take card payments, hold funds or keep a wallet balance. Payments go directly to CHENGETA TECHNOLOGIES’ bank account and are confirmed by our finance team.
            </p>
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader title="Invoices" subtitle="Subscription invoices from CHENGETA TECHNOLOGIES." />
        <CardBody className="overflow-x-auto p-0">
          {data.invoices.length === 0 ? (
            <p className="px-5 py-6 text-sm text-ink-secondary">No invoices yet. {data.subscription.status === 'trialing' ? 'Your first invoice is issued when the subscription is activated.' : ''}</p>
          ) : (
            <table className="w-full min-w-[820px] text-sm">
              <caption className="sr-only">Invoices</caption>
              <thead>
                <tr className="border-b border-line bg-workspace text-left text-xs text-ink-secondary">
                  {['Invoice', 'Period', 'Issued', 'Due', 'Amount', 'Status', ''].map((h) => (
                    <th key={h} scope="col" className="px-4 py-2.5 font-medium">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td className="px-4 py-3 font-medium text-ink">
                      {inv.number}
                      <p className="text-xs font-normal text-ink-muted">{inv.planName}</p>
                    </td>
                    <td className="px-4 py-3 text-ink-secondary">
                      {formatDate(inv.periodStart)} – {formatDate(inv.periodEnd)}
                    </td>
                    <td className="px-4 py-3 text-ink-secondary">{formatDate(inv.issuedAt)}</td>
                    <td className="px-4 py-3 text-ink-secondary">{formatDate(inv.dueDate)}</td>
                    <td className="px-4 py-3 font-medium tabular-nums text-ink">{formatMinor(inv.amountMinor, inv.currency)}</td>
                    <td className="px-4 py-3">
                      <Badge tone={INVOICE_STATUS_TONE[inv.status]}>{INVOICE_STATUS_LABEL[inv.status]}</Badge>
                      {inv.paymentReference && <p className="mt-1 text-xs text-ink-muted">Ref. {inv.paymentReference}</p>}
                      {inv.voidReason && <p className="mt-1 text-xs text-ink-muted">{inv.voidReason}</p>}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {canManage && (inv.status === 'issued' || inv.status === 'overdue') && (
                        <Button size="sm" variant="secondary" onClick={() => setPaying(inv)}>
                          Report payment
                        </Button>
                      )}
                      {inv.status === 'paid' && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => downloadReceiptPdf(inv, current?.name ?? '').catch((e: unknown) => notify({ tone: 'error', title: 'Could not create the receipt', description: errorMessage(e) }))}
                        >
                          <Download className="h-4 w-4" aria-hidden /> Receipt
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardBody>
      </Card>
      <ReportPaymentModal key={paying?.id ?? 'none'} invoice={paying} onClose={() => setPaying(null)} />
    </div>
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
  const canManage = usePermission('billing:manage');
  const { user } = useAuth();
  const cancelChange = useCancelScheduledChange();
  const { notify } = useToast();
  const [tab, setTab] = useTabParam(TABS, 'overview');

  if (billing.isLoading) return <PageSkeleton />;
  if (billing.isError || !billing.data) return <ErrorState message={errorMessage(billing.error)} onRetry={() => void billing.refetch()} />;
  const data = billing.data;
  const outstanding = data.invoices.filter((i) => i.status === 'issued' || i.status === 'overdue').length;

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
        {tab === 'overview' && <OverviewTab data={data} canManage={canManage} isAdmin={user?.role === 'organisation_admin'} />}
        {tab === 'plans' && <PlansTab data={data} canManage={canManage} />}
        {tab === 'invoices' && <InvoicesTab data={data} canManage={canManage} />}
        {tab === 'history' && <HistoryTab data={data} />}
      </div>
      {!canManage && <p className="text-xs text-ink-muted">Only an organisation administrator or finance officer can change the subscription or report payments.</p>}
    </div>
  );
}
