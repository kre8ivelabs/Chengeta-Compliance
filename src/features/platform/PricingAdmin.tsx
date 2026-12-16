import { FEATURE_LABEL, TIERED_FEATURES } from '@/domain/access';
import { useState } from 'react';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { ErrorState } from '@/components/ui/ErrorState';
import { Skeleton } from '@/components/ui/Skeleton';
import { FormField } from '@/components/forms/FormField';
import { Input } from '@/components/forms/Input';
import { Select } from '@/components/forms/Select';
import { Textarea } from '@/components/forms/Textarea';
import { Checkbox } from '@/components/forms/Checkbox';
import { useToast } from '@/components/feedback/ToastProvider';
import { useCommercialAdmin, useSetCustomTerms, useUpdateCommercialSettings, useUpdatePlan, useUpdateServiceFee } from '@/hooks/usePaymentsQueries';
import { errorMessage } from '@/services/api/errors';
import { ALL_MODULES, MODULE_LABEL, annualPrice, formatPlanPrice } from '@/domain/entitlements';
import type { CommercialSettings, CustomTerms, PlanConfig, ServiceFee } from '@/types/commercial';
import type { CommercialAdminView } from '@/services/paymentsService';
import { commercialAdminServerSupport } from '@/services/paymentsService';
import { formatDateTime } from '@/utils/format';
import { SimpleTable, money, parseAmount } from '@/features/payments/parts';

const optAmount = (v: number | null) => (v == null ? '' : (v / 100).toFixed(2));
const optInt = (v: number | null) => (v == null ? '' : String(v));
const readAmount = (s: string) => (s.trim() === '' ? null : parseAmount(s));
const readInt = (s: string) => (s.trim() === '' ? null : Number(s));

function useFail() {
  const { notify } = useToast();
  return (e: unknown) => notify({ tone: 'error', title: 'Not saved', description: errorMessage(e) });
}

export function PricingAdmin() {
  const view = useCommercialAdmin();
  const [editing, setEditing] = useState<PlanConfig | null>(null);
  const [terms, setTerms] = useState<CommercialAdminView['customTerms'][number] | null>(null);
  if (view.isError) return <ErrorState message={errorMessage(view.error)} onRetry={() => void view.refetch()} />;
  if (!view.data) return <Skeleton className="h-64" />;
  const v = view.data;
  const discount = v.settings.annualDiscountPercent;
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Subscription plans" subtitle="Changes apply to invoices issued from now on. Issued invoices keep their own prices." />
        <CardBody className="p-0">
          <SimpleTable caption="Plans" minWidth={980} headers={['Plan', 'Monthly', 'Annual', 'Vehicles', 'Extra vehicle / month', 'Users', 'Trial', 'Version', { label: 'Edit', srOnly: true }]}>
            {v.plans.map((p) => (
              <tr key={p.code}>
                <td className="px-3 py-2.5">
                  <span className="font-medium text-ink">{p.name}</span> {!p.active && <Badge tone="neutral">Retired</Badge>}
                  <p className="text-xs text-ink-muted">{p.modules.length} modules</p>
                </td>
                <td className="px-3 py-2.5 tabular-nums">{p.customAgreement ? 'By agreement' : formatPlanPrice(p, 'monthly', discount)}</td>
                <td className="px-3 py-2.5 tabular-nums">
                  {p.customAgreement ? 'By agreement' : formatPlanPrice(p, 'annual', discount)}
                  {p.annualPriceMinor == null && !p.customAgreement && <p className="text-xs text-ink-muted">12 × monthly less {discount}%</p>}
                </td>
                <td className="px-3 py-2.5">{p.includedVehicles ?? (p.customAgreement ? 'Agreed' : 'Unlimited')}</td>
                <td className="px-3 py-2.5 tabular-nums">{p.additionalVehicleMinor == null ? (p.customAgreement ? 'Agreed' : 'Hard limit') : money(p.additionalVehicleMinor, p.currency)}</td>
                <td className="px-3 py-2.5">{p.includedUsers ?? (p.customAgreement ? 'Agreed' : 'Unlimited')}</td>
                <td className="px-3 py-2.5">{p.trialDays} days</td>
                <td className="px-3 py-2.5 text-xs text-ink-secondary">
                  v{p.version}
                  <p className="text-ink-muted">{p.updatedBy}</p>
                </td>
                <td className="px-3 py-2.5 text-right">
                  <Button size="sm" variant="secondary" onClick={() => setEditing(p)}>
                    Edit
                  </Button>
                </td>
              </tr>
            ))}
          </SimpleTable>
        </CardBody>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <SettingsForm key={`s-${v.settings.version}`} settings={v.settings} />
        <Card>
          <CardHeader title="Customer agreements" subtitle="Negotiated prices and limits for one customer. Enterprise customers need one before they can be invoiced." />
          <CardBody className="p-0">
            <SimpleTable caption="Customer agreements" minWidth={480} headers={['Organisation', 'Plan', 'Agreement', { label: 'Edit', srOnly: true }]}>
              {v.customTerms.map((c) => (
                <tr key={c.organisationId}>
                  <td className="px-3 py-2.5 text-ink">{c.organisationName}</td>
                  <td className="px-3 py-2.5 text-ink-secondary">{v.plans.find((p) => p.code === c.planCode)?.name}</td>
                  <td className="px-3 py-2.5 text-xs text-ink-secondary">{c.terms ? `${c.terms.agreementReference} · ${c.terms.monthlyPriceMinor != null ? `${money(c.terms.monthlyPriceMinor, 'USD')}/month` : 'plan price'}${c.terms.discountPercent ? ` · ${c.terms.discountPercent}% off` : ''}` : 'Standard plan terms'}</td>
                  <td className="px-3 py-2.5 text-right">
                    <Button size="sm" variant="ghost" onClick={() => setTerms(c)}>
                      {c.terms ? 'Edit' : 'Add'}
                    </Button>
                  </td>
                </tr>
              ))}
            </SimpleTable>
          </CardBody>
        </Card>
      </div>

      {commercialAdminServerSupport.serviceFees ? (
        <ServiceFees fees={v.settings.serviceFees} />
      ) : (
        <Card>
          <CardHeader title="Onboarding and service fees" subtitle="Not yet available in the live service. Service work is quoted and invoiced outside the platform until it is." />
        </Card>
      )}

      <Card>
        <CardHeader title="Pricing change history" subtitle="Every change to plans, discounts and service fees. Kept permanently." />
        <CardBody>
          {v.pricingChanges.length === 0 ? (
            <p className="text-sm text-ink-secondary">No changes since the initial configuration.</p>
          ) : (
            <ol className="space-y-3 text-sm">
              {v.pricingChanges.map((c) => (
                <li key={c.id}>
                  <p className="font-medium text-ink">
                    {c.subject} → version {c.version}
                  </p>
                  <ul className="text-xs text-ink-secondary">
                    {c.changes.map((x) => (
                      <li key={x.field}>
                        {x.field}: {x.from} → {x.to}
                      </li>
                    ))}
                  </ul>
                  <p className="text-xs text-ink-muted">
                    {c.actor} · {formatDateTime(c.at)}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </CardBody>
      </Card>
      {editing && <PlanModal plan={editing} discount={discount} onClose={() => setEditing(null)} />}
      {terms && <TermsModal row={terms} onClose={() => setTerms(null)} />}
    </div>
  );
}

function PlanModal({ plan, discount, onClose }: { plan: PlanConfig; discount: number; onClose: () => void }) {
  const update = useUpdatePlan();
  const { notify } = useToast();
  const [f, setF] = useState({
    name: plan.name,
    description: plan.description,
    monthly: optAmount(plan.monthlyPriceMinor),
    annual: optAmount(plan.annualPriceMinor),
    vehicles: optInt(plan.includedVehicles),
    users: optInt(plan.includedUsers),
    extra: optAmount(plan.additionalVehicleMinor),
    onboarding: optAmount(plan.onboardingFeeMinor ?? null),
    trialDays: String(plan.trialDays),
    restrictions: plan.restrictions.join('\n'),
    modules: plan.modules,
    features: plan.features ?? [],
    active: plan.active,
  });
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const monthly = readAmount(f.monthly);
  const derived = annualPrice({ monthlyPriceMinor: Number.isNaN(monthly ?? 0) ? null : monthly, annualPriceMinor: readAmount(f.annual) }, discount);
  const save = async () => {
    setErrors({});
    try {
      await update.mutateAsync({
        code: plan.code,
        input: {
          name: f.name,
          description: f.description,
          monthlyPriceMinor: monthly,
          annualPriceMinor: readAmount(f.annual),
          includedVehicles: readInt(f.vehicles),
          includedUsers: readInt(f.users),
          additionalVehicleMinor: readAmount(f.extra),
          onboardingFeeMinor: readAmount(f.onboarding),
          features: f.features,
          modules: f.modules,
          restrictions: f.restrictions.split('\n'),
          trialDays: Number(f.trialDays),
          active: f.active,
        },
        reason,
      });
      notify({ tone: 'success', title: `${f.name} saved`, description: 'Applies to invoices issued from now on.' });
      onClose();
    } catch (e) {
      setErrors((e as { details?: Record<string, string[]> }).details ?? { form: [errorMessage(e)] });
    }
  };
  const err = (k: string) => errors[k]?.[0];
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={`Edit ${plan.name} (version ${plan.version})`}
      description="Prices in US dollars. Leave a limit empty for no limit; leave the extra-vehicle rate empty to make the vehicle limit a hard limit."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={update.isPending} onClick={() => void save()}>
            Save as version {plan.version + 1}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <FormField label="Name" required error={err('name')}>
          {(ids) => <Input id={ids.id} invalid={ids.invalid} value={f.name} onChange={set('name')} />}
        </FormField>
        <FormField label="Description" className="sm:col-span-2">
          {(ids) => <Input id={ids.id} value={f.description} onChange={set('description')} />}
        </FormField>
        <FormField label="Monthly price" required={!plan.customAgreement} error={err('monthlyPriceMinor')}>
          {(ids) => <Input id={ids.id} invalid={ids.invalid} inputMode="decimal" value={f.monthly} onChange={set('monthly')} />}
        </FormField>
        <FormField label="Annual price" hint={derived != null ? `Empty: ${money(derived, plan.currency)} (${discount}% off)` : undefined} error={err('annualPriceMinor')}>
          {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} inputMode="decimal" value={f.annual} onChange={set('annual')} />}
        </FormField>
        <FormField label="Trial days" error={err('trialDays')}>
          {(ids) => <Input id={ids.id} type="number" min={0} max={90} invalid={ids.invalid} value={f.trialDays} onChange={set('trialDays')} />}
        </FormField>
        <FormField label="Included vehicles" error={err('includedVehicles')}>
          {(ids) => <Input id={ids.id} type="number" min={0} invalid={ids.invalid} value={f.vehicles} onChange={set('vehicles')} />}
        </FormField>
        <FormField label="Extra vehicle per month" error={err('additionalVehicleMinor')}>
          {(ids) => <Input id={ids.id} invalid={ids.invalid} inputMode="decimal" value={f.extra} onChange={set('extra')} />}
        </FormField>
        <FormField label="Included users" error={err('includedUsers')}>
          {(ids) => <Input id={ids.id} type="number" min={0} invalid={ids.invalid} value={f.users} onChange={set('users')} />}
        </FormField>
        <FormField label="One-off onboarding fee" hint="Empty: no onboarding fee." error={err('onboardingFeeMinor')}>
          {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} inputMode="decimal" value={f.onboarding} onChange={set('onboarding')} />}
        </FormField>
        <fieldset className="sm:col-span-2">
          <legend className="mb-1 text-xs font-medium text-ink">PayMyFines features in this plan {err('features') && <span className="text-danger-text">— {err('features')}</span>}</legend>
          <div className="grid gap-1 sm:grid-cols-2">
            {TIERED_FEATURES.map((ft) => (
              <Checkbox key={ft} label={FEATURE_LABEL[ft]} checked={f.features.includes(ft)} onChange={(e) => setF({ ...f, features: e.target.checked ? [...f.features, ft] : f.features.filter((x) => x !== ft) })} />
            ))}
          </div>
        </fieldset>
        <fieldset className="sm:col-span-3">
          <legend className="mb-1 text-xs font-medium text-ink">Modules {err('modules') && <span className="text-danger-text">— {err('modules')}</span>}</legend>
          <div className="grid gap-1 sm:grid-cols-2">
            {ALL_MODULES.map((m) => (
              <Checkbox key={m} label={MODULE_LABEL[m]} checked={f.modules.includes(m)} onChange={(e) => setF({ ...f, modules: e.target.checked ? [...f.modules, m] : f.modules.filter((x) => x !== m) })} />
            ))}
          </div>
        </fieldset>
        <FormField label="Restrictions shown on the plan card (one per line)" className="sm:col-span-2">
          {(ids) => <Textarea id={ids.id} rows={3} value={f.restrictions} onChange={set('restrictions')} />}
        </FormField>
        <div className="flex items-end">
          <Checkbox label="Available for new sign-ups" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />
        </div>
        <FormField label="Reason for the change" required hint="Kept in the pricing history and the platform audit log." error={err('reason')} className="sm:col-span-3">
          {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} value={reason} onChange={(e) => setReason(e.target.value)} />}
        </FormField>
      </div>
      {errors.form && (
        <p role="alert" className="mt-3 text-sm font-medium text-danger-text">
          {errors.form[0]}
        </p>
      )}
    </Modal>
  );
}

function SettingsForm({ settings }: { settings: CommercialSettings }) {
  const update = useUpdateCommercialSettings();
  const fail = useFail();
  const { notify } = useToast();
  const [discount, setDiscount] = useState(String(settings.annualDiscountPercent));
  const [terms, setTerms] = useState(String(settings.paymentTermsDays));
  const [reason, setReason] = useState('');
  return (
    <Card>
      <CardHeader title="Commercial settings" subtitle={`Version ${settings.version} · last changed by ${settings.updatedBy}`} />
      <CardBody className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="Annual billing discount (%)">{(ids) => <Input id={ids.id} inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} />}</FormField>
          <FormField label="Payment terms (days)">{(ids) => <Input id={ids.id} type="number" min={0} max={90} value={terms} onChange={(e) => setTerms(e.target.value)} />}</FormField>
          <FormField label="Reason for the change" required hint="Kept in the pricing history." className="sm:col-span-2">
            {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} value={reason} onChange={(e) => setReason(e.target.value)} />}
          </FormField>
        </div>
        <Button
          size="sm"
          loading={update.isPending}
          onClick={() =>
            update
              .mutateAsync({ annualDiscountPercent: Number(discount), paymentTermsDays: Number(terms), reason })
              .then(() => {
                setReason('');
                notify({ tone: 'success', title: 'Commercial settings saved' });
              })
              .catch(fail)
          }
        >
          Save settings
        </Button>
      </CardBody>
    </Card>
  );
}

function ServiceFees({ fees }: { fees: ServiceFee[] }) {
  const [editing, setEditing] = useState<ServiceFee | null>(null);
  return (
    <Card>
      <CardHeader title="Onboarding and service fees" subtitle="A service can be invoiced only once its price is set." />
      <CardBody className="p-0">
        <SimpleTable caption="Service fees" headers={['Service', 'Unit', 'Price', 'Status', { label: 'Edit', srOnly: true }]}>
          {fees.map((f) => (
            <tr key={f.code}>
              <td className="px-3 py-2.5 text-ink">{f.name}</td>
              <td className="px-3 py-2.5 text-ink-secondary">{f.unit.replace('_', ' ')}</td>
              <td className="px-3 py-2.5 tabular-nums">{f.amountMinor == null ? <span className="text-ink-muted">Not set</span> : money(f.amountMinor, f.currency)}</td>
              <td className="px-3 py-2.5">{f.active ? <Badge tone="success">Available</Badge> : <Badge tone="neutral">Not offered</Badge>}</td>
              <td className="px-3 py-2.5 text-right">
                <Button size="sm" variant="ghost" onClick={() => setEditing(f)}>
                  Edit
                </Button>
              </td>
            </tr>
          ))}
        </SimpleTable>
      </CardBody>
      {editing && <FeeModal fee={editing} onClose={() => setEditing(null)} />}
    </Card>
  );
}

function FeeModal({ fee, onClose }: { fee: ServiceFee; onClose: () => void }) {
  const update = useUpdateServiceFee();
  const { notify } = useToast();
  const [name, setName] = useState(fee.name);
  const [amount, setAmount] = useState(optAmount(fee.amountMinor));
  const [unit, setUnit] = useState(fee.unit);
  const [active, setActive] = useState(fee.active);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    try {
      await update.mutateAsync({ code: fee.code, input: { name, amountMinor: readAmount(amount), unit, active }, reason });
      notify({ tone: 'success', title: 'Service fee saved' });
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
      title={`Edit ${fee.name}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={update.isPending} onClick={() => void save()}>
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <FormField label="Name">{(ids) => <Input id={ids.id} value={name} onChange={(e) => setName(e.target.value)} />}</FormField>
        <FormField label={`Price (${fee.currency})`}>{(ids) => <Input id={ids.id} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />}</FormField>
        <FormField label="Charged">
          {(ids) => (
            <Select
              id={ids.id}
              value={unit}
              onChange={(e) => setUnit(e.target.value as ServiceFee['unit'])}
              options={[
                { value: 'once', label: 'Once' },
                { value: 'per_session', label: 'Per session' },
                { value: 'per_day', label: 'Per day' },
                { value: 'per_vehicle', label: 'Per vehicle' },
              ]}
            />
          )}
        </FormField>
        <Checkbox label="Offered to customers" checked={active} onChange={(e) => setActive(e.target.checked)} />
        <FormField label="Reason for the change" required>{(ids) => <Input id={ids.id} value={reason} onChange={(e) => setReason(e.target.value)} />}</FormField>
        {error && (
          <p role="alert" className="text-sm font-medium text-danger-text">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}

function TermsModal({ row, onClose }: { row: CommercialAdminView['customTerms'][number]; onClose: () => void }) {
  const set = useSetCustomTerms();
  const { notify } = useToast();
  const t: Partial<CustomTerms> = row.terms ?? {};
  const [f, setF] = useState({
    ref: t.agreementReference ?? '',
    monthly: optAmount(t.monthlyPriceMinor ?? null),
    annual: optAmount(t.annualPriceMinor ?? null),
    vehicles: optInt(t.includedVehicles ?? null),
    users: optInt(t.includedUsers ?? null),
    extra: optAmount(t.additionalVehicleMinor ?? null),
    discount: String(t.discountPercent ?? 0),
  });
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const ch = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = async (remove: boolean) => {
    setErrors({});
    try {
      await set.mutateAsync({
        orgId: row.organisationId,
        terms: remove
          ? null
          : {
              agreementReference: f.ref,
              monthlyPriceMinor: readAmount(f.monthly),
              annualPriceMinor: readAmount(f.annual),
              includedVehicles: readInt(f.vehicles),
              includedUsers: readInt(f.users),
              additionalVehicleMinor: readAmount(f.extra),
              discountPercent: Number(f.discount),
            },
        reason,
      });
      notify({ tone: 'success', title: remove ? 'Agreement removed' : 'Agreement recorded', description: 'Applies from the next invoice.' });
      onClose();
    } catch (e) {
      setErrors((e as { details?: Record<string, string[]> }).details ?? { form: [errorMessage(e)] });
    }
  };
  const err = (k: string) => errors[k]?.[0];
  return (
    <Modal
      open
      onClose={onClose}
      size="md"
      title={`Agreement for ${row.organisationName}`}
      description="Record only terms that have been signed. Empty fields fall back to the plan."
      footer={
        <>
          {row.terms && (
            <Button variant="ghost" onClick={() => void save(true)}>
              Remove agreement
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={set.isPending} onClick={() => void save(false)}>
            Save agreement
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label="Signed agreement reference" required error={err('agreementReference')} className="sm:col-span-2">
          {(ids) => <Input id={ids.id} invalid={ids.invalid} value={f.ref} onChange={ch('ref')} />}
        </FormField>
        <FormField label="Monthly price" error={err('monthlyPriceMinor')}>{(ids) => <Input id={ids.id} inputMode="decimal" value={f.monthly} onChange={ch('monthly')} />}</FormField>
        <FormField label="Annual price" error={err('annualPriceMinor')}>{(ids) => <Input id={ids.id} inputMode="decimal" value={f.annual} onChange={ch('annual')} />}</FormField>
        <FormField label="Included vehicles" error={err('includedVehicles')}>{(ids) => <Input id={ids.id} type="number" value={f.vehicles} onChange={ch('vehicles')} />}</FormField>
        <FormField label="Included users" error={err('includedUsers')}>{(ids) => <Input id={ids.id} type="number" value={f.users} onChange={ch('users')} />}</FormField>
        <FormField label="Extra vehicle per month" error={err('additionalVehicleMinor')}>{(ids) => <Input id={ids.id} inputMode="decimal" value={f.extra} onChange={ch('extra')} />}</FormField>
        <FormField label="Discount (%)" error={err('discountPercent')}>{(ids) => <Input id={ids.id} inputMode="decimal" value={f.discount} onChange={ch('discount')} />}</FormField>
        <FormField label="Reason for the change" required hint="Kept in the pricing history and the platform audit log." error={err('reason')} className="sm:col-span-2">
          {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} value={reason} onChange={(e) => setReason(e.target.value)} />}
        </FormField>
      </div>
      {errors.form && (
        <p role="alert" className="mt-3 text-sm font-medium text-danger-text">
          {errors.form[0]}
        </p>
      )}
    </Modal>
  );
}
