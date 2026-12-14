import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Skeleton } from '@/components/ui/Skeleton';
import { FormField } from '@/components/forms/FormField';
import { Input } from '@/components/forms/Input';
import { Select } from '@/components/forms/Select';
import { Checkbox } from '@/components/forms/Checkbox';
import { useToast } from '@/components/feedback/ToastProvider';
import { useAuth } from '@/app/contexts/AuthContext';
import { useApprovalPolicy, useDeleteFee, useFeeSchedule, usePaymentsReference, useSaveFee, useUpdateApprovalPolicy } from '@/hooks/usePaymentsQueries';
import { usePermission } from '@/hooks/usePermission';
import { errorMessage } from '@/services/api/errors';
import { ROLE_LABEL } from '@/constants/labels';
import { CURRENCIES, type Currency } from '@/types/compliance';
import type { ApprovalPolicy, FeeCategory } from '@/types/payments';
import { CHANNEL_LABEL, FEE_CATEGORY_LABEL, PROVIDER_MODE_LABEL, PROVIDER_MODE_TONE, SETTLEMENT_LABEL } from './paymentLabels';
import { Notice, SimpleTable, money, parseAmount } from './parts';

const APPROVER_ROLES = ['organisation_admin', 'finance_officer', 'compliance_manager'] as const;

export function SettingsTab() {
  return (
    <div className="space-y-5">
      <PaymentMethods />
      <PolicyCard />
      <FeeScheduleCard />
    </div>
  );
}

function PaymentMethods() {
  const ref = usePaymentsReference();
  if (!ref.data) return <Skeleton className="h-40" />;
  return (
    <Card>
      <CardHeader title="Payment methods" subtitle="How each beneficiary can be paid. A provider is listed only with its true status." />
      <CardBody className="space-y-4">
        <ul className="grid gap-3 md:grid-cols-2">
          {ref.data.providers.map((p) => (
            <li key={p.id} className="rounded-md border border-line p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-ink">{p.name}</span>
                <Badge tone={PROVIDER_MODE_TONE[p.mode]}>{PROVIDER_MODE_LABEL[p.mode]}</Badge>
              </div>
              <p className="mt-1 text-xs text-ink-secondary">{p.summary}</p>
              <p className="mt-1 text-xs text-ink-muted">Channels named by the provider: {p.channels.map((c) => CHANNEL_LABEL[c]).join(', ') || '—'}</p>
            </li>
          ))}
        </ul>
        <SimpleTable caption="Beneficiaries" headers={['Beneficiary', 'How it is paid', 'Currencies']}>
          {ref.data.beneficiaries.map((b) => (
            <tr key={b.id}>
              <td className="px-3 py-2 text-ink">
                {b.name} {b.demonstration && <Badge tone="warning">Demonstration</Badge>}
              </td>
              <td className="px-3 py-2 text-xs text-ink-secondary">
                {SETTLEMENT_LABEL[b.settlement]}
                {b.arrangementReference && <span className="block text-ink-muted">Arrangement {b.arrangementReference}</span>}
              </td>
              <td className="px-3 py-2 text-xs text-ink-secondary">{b.currencies.join(', ')}</td>
            </tr>
          ))}
        </SimpleTable>
        <Notice>
          CHENGETA does not hold your money. Third parties are paid through a provider only where a settlement arrangement with that provider exists; otherwise you pay them directly and record the payment here
          for confirmation.
        </Notice>
      </CardBody>
    </Card>
  );
}

function PolicyCard() {
  const policy = useApprovalPolicy();
  if (!policy.data) return <Skeleton className="h-40" />;
  return <PolicyForm key={policy.data.updatedAt} policy={policy.data} />;
}

function PolicyForm({ policy }: { policy: ApprovalPolicy }) {
  const { user } = useAuth();
  const update = useUpdateApprovalPolicy();
  const { notify } = useToast();
  const isAdmin = user?.role === 'organisation_admin';
  const [makerChecker, setMakerChecker] = useState(policy.makerChecker);
  const [thr, setThr] = useState<Record<Currency, string>>({ USD: (policy.thresholds.USD / 100).toFixed(2), ZWG: (policy.thresholds.ZWG / 100).toFixed(2) });
  const [second, setSecond] = useState<Record<Currency, string>>({ USD: policy.secondApprovalThresholds.USD == null ? '' : (policy.secondApprovalThresholds.USD / 100).toFixed(2), ZWG: policy.secondApprovalThresholds.ZWG == null ? '' : (policy.secondApprovalThresholds.ZWG / 100).toFixed(2) });
  const [approvers, setApprovers] = useState(policy.approverRoles);
  const [refunders, setRefunders] = useState(policy.refundApproverRoles);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setError(null);
    try {
      await update.mutateAsync([
        {
          makerChecker,
          thresholds: { USD: parseAmount(thr.USD), ZWG: parseAmount(thr.ZWG) },
          secondApprovalThresholds: { USD: second.USD.trim() ? parseAmount(second.USD) : null, ZWG: second.ZWG.trim() ? parseAmount(second.ZWG) : null },
          approverRoles: approvers,
          refundApproverRoles: refunders,
        },
      ]);
      notify({ tone: 'success', title: 'Approval policy saved', description: 'It applies to payment requests raised from now on.' });
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const toggle = (list: string[], set: (v: string[]) => void, role: string, on: boolean) => set(on ? [...list, role] : list.filter((r) => r !== role));
  return (
    <Card>
      <CardHeader title="Payment approval policy" subtitle={`Last changed by ${policy.updatedBy}. Only an organisation administrator can change it.`} />
      <CardBody className="space-y-4">
        <Checkbox label="Separation of duties: the person who raises a payment cannot approve it above the threshold" checked={makerChecker} disabled={!isAdmin} onChange={(e) => setMakerChecker(e.target.checked)} />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {CURRENCIES.map((c) => (
            <FormField key={`t-${c}`} label={`Needs another approver above (${c})`}>
              {(ids) => <Input id={ids.id} inputMode="decimal" disabled={!isAdmin} value={thr[c]} onChange={(e) => setThr({ ...thr, [c]: e.target.value })} />}
            </FormField>
          ))}
          {CURRENCIES.map((c) => (
            <FormField key={`s-${c}`} label={`Needs two approvers above (${c})`} hint="Leave empty to turn off.">
              {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} inputMode="decimal" disabled={!isAdmin} value={second[c]} onChange={(e) => setSecond({ ...second, [c]: e.target.value })} />}
            </FormField>
          ))}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <fieldset>
            <legend className="mb-1 text-xs font-medium text-ink">Who can approve payments</legend>
            {APPROVER_ROLES.map((r) => (
              <Checkbox key={r} label={ROLE_LABEL[r]} disabled={!isAdmin} checked={approvers.includes(r)} onChange={(e) => toggle(approvers, setApprovers, r, e.target.checked)} className="flex" />
            ))}
          </fieldset>
          <fieldset>
            <legend className="mb-1 text-xs font-medium text-ink">Who can approve refunds</legend>
            {APPROVER_ROLES.map((r) => (
              <Checkbox key={r} label={ROLE_LABEL[r]} disabled={!isAdmin} checked={refunders.includes(r)} onChange={(e) => toggle(refunders, setRefunders, r, e.target.checked)} className="flex" />
            ))}
          </fieldset>
        </div>
        {error && (
          <p role="alert" className="text-sm font-medium text-danger-text">
            {error}
          </p>
        )}
        {isAdmin && (
          <Button loading={update.isPending} onClick={() => void save()}>
            Save policy
          </Button>
        )}
      </CardBody>
    </Card>
  );
}

function FeeScheduleCard() {
  const fees = useFeeSchedule();
  const ref = usePaymentsReference();
  const save = useSaveFee();
  const del = useDeleteFee();
  const canManage = usePermission('payments:manage');
  const { notify } = useToast();
  const blank = { category: 'vehicle_licence', vehicleType: '', beneficiaryId: '', description: '', amount: '', currency: 'USD', sourceNote: '' };
  const [f, setF] = useState(blank);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const vehicleTypes = [...new Set((ref.data?.vehicles ?? []).map((v) => v.type))];
  const submit = async () => {
    setErrors({});
    try {
      await save.mutateAsync([{ category: f.category as FeeCategory, vehicleType: f.vehicleType || null, beneficiaryId: f.beneficiaryId, description: f.description, amountMinor: parseAmount(f.amount), currency: f.currency as Currency, sourceNote: f.sourceNote }]);
      notify({ tone: 'success', title: 'Fee added to the schedule' });
      setF(blank);
    } catch (e) {
      setErrors((e as { details?: Record<string, string[]> }).details ?? { form: [errorMessage(e)] });
    }
  };
  return (
    <Card>
      <CardHeader title="Fee schedule (for estimates only)" subtitle="Your own record of usual fees. Quotations show these as CHENGETA estimates; they are never payable and never official." />
      <CardBody className="space-y-4">
        <SimpleTable caption="Fee schedule" headers={['Category', 'Vehicle type', 'Description', 'Source', { label: 'Amount', right: true }, { label: 'Remove', srOnly: true }]} empty={(fees.data ?? []).length === 0 && <p className="px-3 py-4 text-sm text-ink-secondary">No fees recorded.</p>}>
          {(fees.data ?? []).map((x) => (
            <tr key={x.id}>
              <td className="px-3 py-2 text-ink">{FEE_CATEGORY_LABEL[x.category]}</td>
              <td className="px-3 py-2 text-ink-secondary">{x.vehicleType ?? 'Any'}</td>
              <td className="px-3 py-2 text-ink-secondary">{x.description}</td>
              <td className="px-3 py-2 text-xs text-ink-secondary">{x.sourceNote}</td>
              <td className="px-3 py-2 text-right tabular-nums text-ink">{money(x.amountMinor, x.currency)}</td>
              <td className="px-3 py-2 text-right">
                {canManage && (
                  <Button size="sm" variant="ghost" aria-label={`Remove ${x.description}`} loading={del.isPending && del.variables?.[0] === x.id} onClick={() => void del.mutateAsync([x.id]).catch((e: unknown) => notify({ tone: 'error', title: 'Could not remove', description: errorMessage(e) }))}>
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </SimpleTable>
        {canManage && (
          <div className="grid gap-3 rounded-md border border-line p-3 sm:grid-cols-3">
            <FormField label="Category">{(ids) => <Select id={ids.id} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} options={Object.entries(FEE_CATEGORY_LABEL).map(([value, label]) => ({ value, label }))} />}</FormField>
            <FormField label="Vehicle type">{(ids) => <Select id={ids.id} value={f.vehicleType} onChange={(e) => setF({ ...f, vehicleType: e.target.value })} placeholder="Any" options={vehicleTypes.map((t) => ({ value: t, label: t }))} />}</FormField>
            <FormField label="Beneficiary">{(ids) => <Select id={ids.id} value={f.beneficiaryId} onChange={(e) => setF({ ...f, beneficiaryId: e.target.value })} placeholder="Choose…" options={(ref.data?.beneficiaries ?? []).filter((b) => b.type !== 'chengeta').map((b) => ({ value: b.id, label: b.name }))} />}</FormField>
            <FormField label="Description" error={errors.description?.[0]}>{(ids) => <Input id={ids.id} invalid={ids.invalid} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />}</FormField>
            <FormField label="Amount" error={errors.amount?.[0]}>
              {(ids) => (
                <div className="flex gap-2">
                  <Input id={ids.id} invalid={ids.invalid} inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
                  <Select aria-label="Currency" className="w-24" value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })} options={CURRENCIES.map((c) => ({ value: c, label: c }))} />
                </div>
              )}
            </FormField>
            <FormField label="Where the figure comes from" error={errors.sourceNote?.[0]}>{(ids) => <Input id={ids.id} invalid={ids.invalid} value={f.sourceNote} placeholder="Last ZINARA receipt, Oct 2026" onChange={(e) => setF({ ...f, sourceNote: e.target.value })} />}</FormField>
            {errors.form && (
              <p role="alert" className="text-sm font-medium text-danger-text sm:col-span-3">
                {errors.form[0]}
              </p>
            )}
            <div className="sm:col-span-3">
              <Button size="sm" loading={save.isPending} disabled={!f.beneficiaryId} onClick={() => void submit()}>
                Add fee
              </Button>
            </div>
          </div>
        )}
      </CardBody>
    </Card>
  );
}
