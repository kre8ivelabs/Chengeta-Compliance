import { useMemo, useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { DescriptionList } from '@/components/ui/DescriptionList';
import { FormField } from '@/components/forms/FormField';
import { Input } from '@/components/forms/Input';
import { Select } from '@/components/forms/Select';
import { Textarea } from '@/components/forms/Textarea';
import { useToast } from '@/components/feedback/ToastProvider';
import { useVehicles } from '@/hooks/useFleetQueries';
import { useCreateClaim, useRecordRows, useUpdateClaimStatus } from '@/hooks/useOperationsQueries';
import { usePermission } from '@/hooks/usePermission';
import { CLAIM_STATUS_LABEL, CLAIM_STATUS_TONE, CLAIM_TYPE_LABEL } from '@/constants/operationsLabels';
import { CLAIM_FLOW } from '@/domain/claims';
import { formatMoney } from '@/domain/money';
import { CURRENCIES, type Currency } from '@/types/compliance';
import type { ClaimStatus, ClaimType, ClaimView } from '@/types/operations';
import { ApiError, errorMessage } from '@/services/api/errors';
import { formatDate, formatDateTime } from '@/utils/format';
import { toIsoDate } from '@/utils/dates';

const fieldErr = (e: unknown, f: string) => (e instanceof ApiError ? e.details?.[f]?.[0] : undefined);

export function NewClaimModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const vehicles = useVehicles();
  const policies = useRecordRows(['insurance'], true);
  const create = useCreateClaim();
  const { notify } = useToast();
  const [v, setV] = useState({ vehicleId: '', policyRecordId: '', type: 'accident' as ClaimType, incidentDate: toIsoDate(new Date()), location: '', description: '', amount: '', excess: '', currency: 'USD' as Currency, insurerReference: '' });
  const [err, setErr] = useState<unknown>(null);
  const vehiclePolicies = useMemo(() => (policies.data ?? []).filter((p) => p.vehicleId === v.vehicleId).sort((a, b) => b.expiryDate.localeCompare(a.expiryDate)), [policies.data, v.vehicleId]);
  if (!open) return null;
  const set = (patch: Partial<typeof v>) => setV((s) => ({ ...s, ...patch }));
  const vehicle = vehicles.data?.find((x) => x.id === v.vehicleId);

  const submit = async () => {
    setErr(null);
    if (!v.vehicleId || !v.policyRecordId || !v.location.trim() || v.description.trim().length < 10 || !(Number(v.amount) > 0)) {
      setErr(new ApiError(422, { code: 'validation_error', message: 'Complete the required fields. The description needs at least 10 characters.' }));
      return;
    }
    try {
      const claim = await create.mutateAsync({
        vehicleId: v.vehicleId,
        driverId: vehicle?.driverId ?? null,
        policyRecordId: v.policyRecordId,
        type: v.type,
        incidentDate: v.incidentDate,
        location: v.location.trim(),
        description: v.description.trim(),
        amountClaimed: { amount: Number(v.amount), currency: v.currency },
        excess: v.excess ? { amount: Number(v.excess), currency: v.currency } : undefined,
        insurerReference: v.insurerReference.trim() || undefined,
      });
      notify({ tone: 'success', title: `Claim ${claim.claimNumber} recorded`, description: 'Submit it to the insurer, then update its status here.' });
      onClose();
    } catch (e) {
      setErr(e);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Record an insurance claim"
      description="Keeps your organisation’s record of the claim. The claim itself is lodged with the insurer."
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={create.isPending} onClick={() => void submit()}>
            Record claim
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Vehicle" required error={fieldErr(err, 'vehicleId')}>
          {(ids) => <Select id={ids.id} value={v.vehicleId} onChange={(e) => set({ vehicleId: e.target.value, policyRecordId: '' })} placeholder="Choose a vehicle" options={(vehicles.data ?? []).map((x) => ({ value: x.id, label: `${x.fleetNumber} · ${x.registration}` }))} />}
        </FormField>
        <FormField label="Policy" required error={fieldErr(err, 'policyRecordId')} hint={v.vehicleId && vehiclePolicies.length === 0 ? 'No insurance policy on record for this vehicle.' : undefined}>
          {(ids) => (
            <Select
              id={ids.id}
              value={v.policyRecordId}
              disabled={!v.vehicleId}
              onChange={(e) => set({ policyRecordId: e.target.value })}
              placeholder="Choose the policy"
              options={vehiclePolicies.map((p) => ({ value: p.id, label: `${p.reference} · ${p.details.insurer ?? p.issuer} · ${formatDate(p.issueDate)}–${formatDate(p.expiryDate)}` }))}
            />
          )}
        </FormField>
        <FormField label="Claim type" required>
          {(ids) => <Select id={ids.id} value={v.type} onChange={(e) => set({ type: e.target.value as ClaimType })} options={Object.entries(CLAIM_TYPE_LABEL).map(([value, label]) => ({ value, label }))} />}
        </FormField>
        <FormField label="Incident date" required error={fieldErr(err, 'incidentDate')}>
          {(ids) => <Input id={ids.id} type="date" max={toIsoDate(new Date())} value={v.incidentDate} onChange={(e) => set({ incidentDate: e.target.value })} />}
        </FormField>
        <FormField label="Location" required className="sm:col-span-2">
          {(ids) => <Input id={ids.id} value={v.location} maxLength={160} onChange={(e) => set({ location: e.target.value })} />}
        </FormField>
        <FormField label="What happened" required className="sm:col-span-2">
          {(ids) => <Textarea id={ids.id} value={v.description} maxLength={1000} onChange={(e) => set({ description: e.target.value })} />}
        </FormField>
        <FormField label="Amount claimed" required error={fieldErr(err, 'amount')}>
          {(ids) => <Input id={ids.id} inputMode="decimal" value={v.amount} onChange={(e) => set({ amount: e.target.value })} placeholder="0.00" />}
        </FormField>
        <FormField label="Currency" hint="Amounts are kept in this currency and never converted.">
          {(ids) => <Select id={ids.id} value={v.currency} onChange={(e) => set({ currency: e.target.value as Currency })} options={CURRENCIES.map((c) => ({ value: c, label: c }))} />}
        </FormField>
        <FormField label="Excess">
          {(ids) => <Input id={ids.id} inputMode="decimal" value={v.excess} onChange={(e) => set({ excess: e.target.value })} placeholder="0.00" />}
        </FormField>
        <FormField label="Insurer’s claim reference" hint="If the insurer has issued one.">
          {(ids) => <Input id={ids.id} value={v.insurerReference} maxLength={60} onChange={(e) => set({ insurerReference: e.target.value })} />}
        </FormField>
      </div>
      {!!err && (
        <p role="alert" className="mt-4 text-xs text-danger-text">
          {errorMessage(err)}
        </p>
      )}
    </Modal>
  );
}

export function ClaimDetailModal({ claim, onClose }: { claim: ClaimView | null; onClose: () => void }) {
  const update = useUpdateClaimStatus();
  const canWrite = usePermission('insurance.manage');
  const { notify } = useToast();
  const [next, setNext] = useState<ClaimStatus | ''>('');
  const [note, setNote] = useState('');
  const [ref, setRef] = useState('');
  const [settled, setSettled] = useState('');
  const [err, setErr] = useState<string | null>(null);
  if (!claim) return null;
  const options = CLAIM_FLOW[claim.status];

  const submit = async () => {
    if (!next) return;
    setErr(null);
    try {
      await update.mutateAsync({
        id: claim.id,
        status: next,
        note: note.trim() || undefined,
        insurerReference: ref.trim() || undefined,
        amountSettled: next === 'settled' ? { amount: Number(settled), currency: claim.amountClaimed.currency } : undefined,
      });
      notify({ tone: 'success', title: `Claim ${claim.claimNumber} updated`, description: CLAIM_STATUS_LABEL[next] });
      onClose();
    } catch (e) {
      setErr(errorMessage(e));
    }
  };

  return (
    <Modal open onClose={onClose} title={`Claim ${claim.claimNumber}`} description={`${claim.vehicleLabel} · ${CLAIM_TYPE_LABEL[claim.type]}`} size="lg">
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={CLAIM_STATUS_TONE[claim.status]}>{CLAIM_STATUS_LABEL[claim.status]}</Badge>
        </div>
        <DescriptionList
          columns={3}
          items={[
            { label: 'Insurer', value: claim.insurer },
            { label: 'Policy', value: <span className="font-mono">{claim.policyNumber}</span> },
            { label: 'Insurer reference', value: claim.insurerReference ?? '—' },
            { label: 'Incident date', value: formatDate(claim.incidentDate) },
            { label: 'Reported', value: formatDate(claim.reportedDate) },
            { label: 'Location', value: claim.location },
            { label: 'Amount claimed', value: formatMoney(claim.amountClaimed) },
            { label: 'Excess', value: claim.excess ? formatMoney(claim.excess) : '—' },
            { label: 'Settled', value: claim.amountSettled ? formatMoney(claim.amountSettled) : '—' },
          ]}
        />
        <p className="text-sm text-ink">{claim.description}</p>

        {canWrite && options.length > 0 && (
          <section aria-label="Update status" className="space-y-3 rounded-lg border border-line p-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label="Move to">
                {(ids) => <Select id={ids.id} value={next} onChange={(e) => setNext(e.target.value as ClaimStatus)} placeholder="Choose the next status" options={options.map((s) => ({ value: s, label: CLAIM_STATUS_LABEL[s] }))} />}
              </FormField>
              {(next === 'submitted' || next === 'under_assessment') && !claim.insurerReference && (
                <FormField label="Insurer’s claim reference">{(ids) => <Input id={ids.id} value={ref} onChange={(e) => setRef(e.target.value)} />}</FormField>
              )}
              {next === 'settled' && (
                <FormField label={`Amount settled (${claim.amountClaimed.currency})`} required>
                  {(ids) => <Input id={ids.id} inputMode="decimal" value={settled} onChange={(e) => setSettled(e.target.value)} />}
                </FormField>
              )}
            </div>
            <FormField label="Note" hint={next === 'rejected' || next === 'withdrawn' ? 'Required: explain the decision.' : 'Optional.'}>
              {(ids) => <Textarea id={ids.id} value={note} onChange={(e) => setNote(e.target.value)} className="min-h-[60px]" maxLength={500} />}
            </FormField>
            {err && (
              <p role="alert" className="text-xs text-danger-text">
                {err}
              </p>
            )}
            <Button size="sm" disabled={!next} loading={update.isPending} onClick={() => void submit()}>
              Update status
            </Button>
          </section>
        )}

        <section aria-labelledby="claim-history">
          <h3 id="claim-history" className="mb-2 text-2xs font-semibold uppercase tracking-[0.06em] text-ink-secondary">
            Status history
          </h3>
          <ol className="space-y-2 border-l border-line pl-3">
            {[...claim.history].reverse().map((h, i) => (
              <li key={`${h.at}-${i}`} className="text-xs">
                <p className="text-ink">
                  <span className="font-medium">{CLAIM_STATUS_LABEL[h.to]}</span>
                  {h.note ? ` — ${h.note}` : ''}
                </p>
                <p className="text-2xs text-ink-secondary">
                  {h.actor} · {formatDateTime(h.at)}
                </p>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </Modal>
  );
}
