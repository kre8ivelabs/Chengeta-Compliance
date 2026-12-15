import { useCallback, useState } from 'react';
import { Link } from 'react-router';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Tabs } from '@/components/ui/Tabs';
import { StatTile } from '@/components/ui/StatTile';
import { ErrorState } from '@/components/ui/ErrorState';
import { DemoDataBadge } from '@/components/ui/DemoDataBadge';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import { useBilling } from '@/hooks/useCommercialQueries';
import { usePaymentsOverview } from '@/hooks/usePaymentsQueries';
import { usePermission } from '@/hooks/usePermission';
import { useTabParam } from '@/hooks/useTabParam';
import { errorMessage } from '@/services/api/errors';
import { ROUTES } from '@/constants/routes';
import { SUBSCRIPTION_STATUS_LABEL, SUBSCRIPTION_STATUS_TONE } from '@/constants/commercialLabels';
import { InvoicesTab } from '@/features/admin/BillingPage';
import { CURRENCIES } from '@/types/compliance';
import type { FeeCategory } from '@/types/payments';
import type { SubscriptionStatus } from '@/types/commercial';
import { formatDate } from '@/utils/format';
import { ArrearsTab } from './ArrearsTab';
import { QuotationsTab, type QuoteDraft } from './QuotationsTab';
import { RequestsTab } from './RequestsTab';
import { HistoryTab, ReceiptsTab, ReconciliationTab, ReportsTab } from './RecordsTabs';
import { SettingsTab } from './SettingsTab';
import { PROVIDER_MODE_LABEL, PROVIDER_MODE_TONE, SETTLEMENT_LABEL } from './paymentLabels';
import { CurrencyAmounts, Notice, money } from './parts';

const TABS = ['overview', 'invoices', 'arrears', 'quotations', 'requests', 'history', 'receipts', 'reconciliation', 'reports', 'methods'] as const;
type Tab = (typeof TABS)[number];

function OverviewTab({ go }: { go: (t: Tab) => void }) {
  const o = usePaymentsOverview();
  if (o.isError) return <ErrorState message={errorMessage(o.error)} onRetry={() => void o.refetch()} />;
  if (!o.data) return <PageSkeleton />;
  const d = o.data;
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Awaiting approval" value={d.awaitingApproval} caption="Payment requests" tone={d.awaitingApproval ? 'warning' : 'neutral'} onClick={() => go('requests')} />
        <StatTile label="Ready to pay" value={d.awaitingPayment} caption="Approved, not yet paid" tone="brand" onClick={() => go('requests')} />
        <StatTile label="Awaiting confirmation" value={d.awaitingConfirmation} caption="Provider or approver" tone={d.awaitingConfirmation ? 'warning' : 'neutral'} onClick={() => go('requests')} />
        <StatTile label="Open quotations" value={d.openQuotations} caption="Draft or issued" tone="neutral" onClick={() => go('quotations')} />
      </div>
      <div className="grid gap-5 lg:grid-cols-3">
        <Card>
          <CardHeader title="Subscription" />
          <CardBody className="space-y-2 text-sm">
            <p className="text-lg font-semibold text-brand-deep">{d.subscription.planName}</p>
            <Badge tone={SUBSCRIPTION_STATUS_TONE[d.subscription.status as SubscriptionStatus]}>{SUBSCRIPTION_STATUS_LABEL[d.subscription.status as SubscriptionStatus]}</Badge>
            <p className="text-ink-secondary">Next date: {formatDate(d.subscription.renewsOn)}</p>
            <p className="text-ink-secondary">
              Owed to CHENGETA: <CurrencyAmounts amounts={d.chengetaOutstanding} empty="nothing" className="inline-flex font-medium text-ink" />
            </p>
            <Link to={`${ROUTES.billing}`} className="text-sm font-medium text-brand-secondary hover:underline">
              Subscription &amp; billing
            </Link>
          </CardBody>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader title="Compliance obligations" subtitle="Verified balances only; unverified and disputed amounts are shown apart." actions={<button type="button" className="text-sm font-medium text-brand-secondary hover:underline" onClick={() => go('arrears')}>Open register</button>} />
          <CardBody>
            <dl className="grid gap-4 sm:grid-cols-2">
              {CURRENCIES.map((c) => {
                const t = d.arrears.totals[c];
                return (
                  <div key={c} className="rounded-md border border-line p-3 text-sm">
                    <dt className="text-xs font-medium uppercase tracking-wide text-ink-muted">{c}</dt>
                    <dd className="mt-1 space-y-0.5">
                      <p>
                        Verified outstanding: <span className="font-semibold tabular-nums text-ink">{money(t?.verifiedMinor ?? 0, c)}</span>
                      </p>
                      <p className="text-ink-secondary">Unverified: {money(t?.unverifiedMinor ?? 0, c)} · Disputed: {money(t?.disputedMinor ?? 0, c)}</p>
                      <p className="text-ink-secondary">Paid this month: {money(d.paidThisMonth[c] ?? 0, c)}</p>
                    </dd>
                  </div>
                );
              })}
            </dl>
          </CardBody>
        </Card>
      </div>
      <Card>
        <CardHeader title="How payments reach each beneficiary" />
        <CardBody>
          <ul className="divide-y divide-line text-sm">
            {d.channels.map((c) => (
              <li key={c.beneficiaryId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  <span className="font-medium text-ink">{c.beneficiaryName}</span> <span className="text-ink-secondary">— {SETTLEMENT_LABEL[c.settlement]}</span>
                </span>
                <span className="flex flex-wrap gap-1.5">
                  {c.providers.length === 0 ? (
                    <span className="text-xs text-ink-muted">Pay directly, then record it here</span>
                  ) : (
                    c.providers.map((p) => (
                      <Badge key={p.name} tone={PROVIDER_MODE_TONE[p.mode]}>
                        {p.name} · {PROVIDER_MODE_LABEL[p.mode]}
                      </Badge>
                    ))
                  )}
                </span>
              </li>
            ))}
          </ul>
        </CardBody>
      </Card>
    </div>
  );
}

export default function PaymentsCentrePage() {
  const [tab, setTab] = useTabParam(TABS, 'overview');
  const [draft, setDraft] = useState<QuoteDraft | null>(null);
  const billing = useBilling();
  const canBilling = usePermission('subscription.invoices.pay');
  const clearDraft = useCallback(() => setDraft(null), []);
  const quote = (vehicleIds: string[], categories: FeeCategory[]) => {
    setDraft({ vehicleIds, categories });
    setTab('quotations');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Finance & Payments"
        description="Your CHENGETA subscription and invoices, compliance obligations, quotations, payments, receipts and reconciliation in one place."
        actions={<DemoDataBadge label="Demonstration payments — no real money moves" />}
      />
      <Notice>
        CHENGETA manages your compliance and payment records. It does not hold funds, issue licences, permits or certificates, or act for any authority. A payment counts as paid only when the payment
        provider confirms it, or when an approver confirms a direct payment against the beneficiary’s receipt.
      </Notice>
      <Tabs
        label="Finance and payments sections"
        value={tab}
        onChange={setTab}
        items={[
          { value: 'overview', label: 'Overview' },
          { value: 'invoices', label: 'CHENGETA invoices' },
          { value: 'arrears', label: 'Arrears' },
          { value: 'quotations', label: 'Quotations' },
          { value: 'requests', label: 'Payment requests' },
          { value: 'history', label: 'Payment history' },
          { value: 'receipts', label: 'Receipts' },
          { value: 'reconciliation', label: 'Reconciliation' },
          { value: 'reports', label: 'Reports' },
          { value: 'methods', label: 'Methods & policy' },
        ]}
      />
      <div id={`${tab}-panel`} role="tabpanel">
        {tab === 'overview' && <OverviewTab go={setTab} />}
        {tab === 'invoices' && (billing.data ? <InvoicesTab data={billing.data} canManage={canBilling} /> : billing.isError ? <ErrorState message={errorMessage(billing.error)} onRetry={() => void billing.refetch()} /> : <PageSkeleton />)}
        {tab === 'arrears' && <ArrearsTab onQuote={quote} />}
        {tab === 'quotations' && <QuotationsTab draft={draft} onDraftUsed={clearDraft} onOpenRequests={() => setTab('requests')} />}
        {tab === 'requests' && <RequestsTab />}
        {tab === 'history' && <HistoryTab />}
        {tab === 'receipts' && <ReceiptsTab />}
        {tab === 'reconciliation' && <ReconciliationTab />}
        {tab === 'reports' && <ReportsTab />}
        {tab === 'methods' && <SettingsTab />}
      </div>
    </div>
  );
}
