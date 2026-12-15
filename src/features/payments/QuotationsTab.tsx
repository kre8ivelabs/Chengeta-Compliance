import { useEffect, useMemo, useState } from 'react';
import { Download, FilePlus2 } from 'lucide-react';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { ErrorState } from '@/components/ui/ErrorState';
import { Skeleton } from '@/components/ui/Skeleton';
import { FormField } from '@/components/forms/FormField';
import { Input } from '@/components/forms/Input';
import { Textarea } from '@/components/forms/Textarea';
import { Checkbox } from '@/components/forms/Checkbox';
import { useToast } from '@/components/feedback/ToastProvider';
import { useOrganisation } from '@/app/contexts/OrganisationContext';
import { useConvertQuotation, useCreateQuotation, useDecideQuotation, useIssueQuotation, usePaymentsReference, usePreviewQuotation, useQuotations } from '@/hooks/usePaymentsQueries';
import { usePermission } from '@/hooks/usePermission';
import { errorMessage } from '@/services/api/errors';
import type { FeeCategory, Quotation, QuotationLine, QuotationScope } from '@/types/payments';
import { formatDate, formatDateTime } from '@/utils/format';
import { AMOUNT_SOURCE_LABEL, FEE_CATEGORY_LABEL, QUOTATION_STATUS_LABEL, QUOTATION_STATUS_TONE, VERIFICATION_LABEL, VERIFICATION_TONE } from './paymentLabels';
import { downloadQuotationPdf } from './quotationPdf';
import { Notice, SimpleTable, money } from './parts';

const SCOPE_LABEL: Record<QuotationScope, string> = { vehicle: 'Individual vehicle', fleet: 'Fleet-wide', category: 'By category', full_settlement: 'Full settlement', custom: 'Selected vehicles' };
const CATEGORIES = Object.keys(FEE_CATEGORY_LABEL) as FeeCategory[];

export interface QuoteDraft {
  vehicleIds: string[];
  categories: FeeCategory[];
}

function Totals({ totals }: { totals: Quotation['totals'] }) {
  const rows = Object.entries(totals);
  if (!rows.length) return <p className="text-sm text-ink-secondary">Nothing selected.</p>;
  return (
    <dl className="grid gap-3 text-sm sm:grid-cols-2">
      {rows.map(([c, t]) => (
        <div key={c} className="rounded-md border border-line p-3">
          <dt className="text-xs font-medium uppercase tracking-wide text-ink-muted">{c}</dt>
          <dd className="mt-1 space-y-0.5">
            <p>
              Official: <span className="font-semibold tabular-nums text-ink">{money(t?.officialMinor ?? 0, c)}</span>
            </p>
            <p className="text-ink-secondary">
              CHENGETA estimates (not payable): <span className="tabular-nums">{money(t?.estimateMinor ?? 0, c)}</span>
            </p>
            <p>
              Payable now: <span className="font-semibold tabular-nums text-brand-deep">{money(t?.payMinor ?? 0, c)}</span>
            </p>
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Lines({ lines }: { lines: QuotationLine[] }) {
  return (
    <SimpleTable caption="Quotation lines" minWidth={900} headers={['Vehicle', 'Category', 'Beneficiary · reference', 'Source', 'Basis', { label: 'Amount', right: true }, { label: 'Payable now', right: true }]}>
      {lines.map((l) => (
        <tr key={l.id} className={l.basis === 'estimate' ? 'bg-workspace/60' : undefined}>
          <td className="px-3 py-2 text-ink">{l.vehicleLabel ?? 'Organisation'}</td>
          <td className="px-3 py-2 text-ink-secondary">
            {FEE_CATEGORY_LABEL[l.category]}
            <p className="text-xs text-ink-muted">{l.description}</p>
          </td>
          <td className="px-3 py-2 text-xs text-ink-secondary">
            {l.beneficiaryName}
            <p className="text-ink-muted">{l.reference}</p>
          </td>
          <td className="px-3 py-2 text-xs text-ink-secondary">{AMOUNT_SOURCE_LABEL[l.source]}</td>
          <td className="px-3 py-2">
            {l.basis === 'official' ? <Badge tone="success">Official</Badge> : <Badge tone="outline">CHENGETA estimate</Badge>}
            {l.basis === 'official' || l.source === 'chengeta_estimate' ? null : (
              <Badge tone={VERIFICATION_TONE[l.verification]} className="ml-1">
                {VERIFICATION_LABEL[l.verification]}
              </Badge>
            )}
          </td>
          <td className="px-3 py-2 text-right tabular-nums text-ink">
            {money(l.amountMinor + l.penaltiesMinor, l.currency)}
            {l.penaltiesMinor > 0 && <p className="text-xs text-ink-muted">incl. {money(l.penaltiesMinor, l.currency)} penalties</p>}
          </td>
          <td className="px-3 py-2 text-right tabular-nums text-ink">{l.payMinor ? money(l.payMinor, l.currency) : '—'}</td>
        </tr>
      ))}
    </SimpleTable>
  );
}

export function QuotationsTab({ draft, onDraftUsed, onOpenRequests }: { draft: QuoteDraft | null; onDraftUsed: () => void; onOpenRequests: () => void }) {
  const quotations = useQuotations();
  const canManage = usePermission('payments.initiate');
  const [building, setBuilding] = useState<{ draft: QuoteDraft | null; revise: Quotation | null } | null>(null);
  const [viewing, setViewing] = useState<Quotation | null>(null);

  useEffect(() => {
    if (draft) {
      setBuilding({ draft, revise: null });
      onDraftUsed();
    }
  }, [draft, onDraftUsed]);

  if (quotations.isError) return <ErrorState message={errorMessage(quotations.error)} onRetry={() => void quotations.refetch()} />;
  if (quotations.isLoading) return <Skeleton className="h-64" />;
  const list = quotations.data ?? [];
  const current = viewing ? (list.find((q) => q.id === viewing.id) ?? viewing) : null;

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader
          title="Compliance quotations"
          subtitle="Consolidate what is owed across vehicles and categories, approve it, then pay each beneficiary."
          actions={
            canManage && (
              <Button size="sm" onClick={() => setBuilding({ draft: null, revise: null })}>
                <FilePlus2 className="h-4 w-4" aria-hidden /> New quotation
              </Button>
            )
          }
        />
        <CardBody className="p-0">
          <SimpleTable
            caption="Quotations"
            headers={['Quotation', 'Scope', 'Prepared', 'Valid until', 'Payable now', 'Status']}
            empty={list.length === 0 && <p className="px-5 py-6 text-sm text-ink-secondary">No quotations yet.</p>}
          >
            {list.map((q) => (
              <tr key={q.id}>
                <td className="px-3 py-2.5">
                  <button type="button" className="text-left font-medium text-brand-secondary underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-secondary" onClick={() => setViewing(q)}>
                    {q.number}
                  </button>
                  <p className="text-xs text-ink-muted">{q.title}</p>
                </td>
                <td className="px-3 py-2.5 text-ink-secondary">
                  {SCOPE_LABEL[q.scope]} · {q.lines.length} line{q.lines.length === 1 ? '' : 's'}
                </td>
                <td className="px-3 py-2.5 text-ink-secondary">
                  {formatDate(q.createdAt)}
                  <p className="text-xs text-ink-muted">{q.createdBy}</p>
                </td>
                <td className="px-3 py-2.5 text-ink-secondary">{formatDate(q.expiresAt)}</td>
                <td className="px-3 py-2.5 tabular-nums text-ink">
                  {Object.entries(q.totals).map(([c, t]) => (
                    <p key={c}>{money(t?.payMinor ?? 0, c)}</p>
                  ))}
                </td>
                <td className="px-3 py-2.5">
                  <Badge tone={QUOTATION_STATUS_TONE[q.status]}>{QUOTATION_STATUS_LABEL[q.status]}</Badge>
                </td>
              </tr>
            ))}
          </SimpleTable>
        </CardBody>
      </Card>
      {building && <BuilderModal draft={building.draft} revise={building.revise} onClose={() => setBuilding(null)} onCreated={(q) => { setBuilding(null); setViewing(q); }} />}
      {current && (
        <QuotationModal
          q={current}
          onClose={() => setViewing(null)}
          onRevise={() => {
            setViewing(null);
            setBuilding({ draft: null, revise: current });
          }}
          onOpenRequests={() => {
            setViewing(null);
            onOpenRequests();
          }}
        />
      )}
    </div>
  );
}

function BuilderModal({ draft, revise, onClose, onCreated }: { draft: QuoteDraft | null; revise: Quotation | null; onClose: () => void; onCreated: (q: Quotation) => void }) {
  const ref = usePaymentsReference();
  const preview = usePreviewQuotation();
  const create = useCreateQuotation();
  const { notify } = useToast();
  const initialVehicles = revise ? [...new Set(revise.lines.map((l) => l.vehicleId).filter((v): v is string => !!v))] : (draft?.vehicleIds ?? []);
  const [allVehicles, setAllVehicles] = useState(revise ? initialVehicles.length === 0 || revise.scope === 'fleet' || revise.scope === 'full_settlement' : !draft);
  const [vehicleIds, setVehicleIds] = useState<string[]>(initialVehicles);
  const [categories, setCategories] = useState<FeeCategory[]>(revise ? [...new Set(revise.lines.map((l) => l.category))] : (draft?.categories.length ? draft.categories : CATEGORIES));
  const [includeEstimates, setIncludeEstimates] = useState(false);
  const [allowPartial, setAllowPartial] = useState(revise?.allowPartial ?? false);
  const [title, setTitle] = useState(revise?.title ?? '');
  const [validDays, setValidDays] = useState('14');
  const [notes, setNotes] = useState(revise?.notes ?? '');
  const [vehicleFilter, setVehicleFilter] = useState('');
  const [pay, setPay] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const selection = useMemo(() => ({ vehicleIds: allVehicles ? ('all' as const) : vehicleIds, categories: categories.length === CATEGORIES.length ? ('all' as const) : categories, includeEstimates }), [allVehicles, vehicleIds, categories, includeEstimates]);
  const { mutate: runPreview } = preview;
  useEffect(() => {
    if (!allVehicles && vehicleIds.length === 0) return;
    runPreview([selection]);
  }, [selection, allVehicles, vehicleIds.length, runPreview]);

  const scope: QuotationScope = allVehicles ? (categories.length === CATEGORIES.length ? 'full_settlement' : 'category') : vehicleIds.length === 1 ? 'vehicle' : 'custom';
  const vehicles = (ref.data?.vehicles ?? []).filter((v) => !vehicleFilter || v.label.toLowerCase().includes(vehicleFilter.toLowerCase()));

  const submit = async () => {
    setError(null);
    const payAmounts: Record<string, number> = {};
    for (const [k, v] of Object.entries(pay)) if (v.trim()) payAmounts[k] = Math.round(Number(v) * 100);
    try {
      const q = await create.mutateAsync([{ ...selection, title, scope, allowPartial, validDays: Number(validDays), notes, revisionOf: revise?.id, payAmounts }]);
      notify({ tone: 'success', title: `Quotation ${q.number} prepared`, description: 'Issue it for approval when ready.' });
      onCreated(q);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const lines = !allVehicles && vehicleIds.length === 0 ? [] : (preview.data?.lines ?? []);
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={revise ? `Revise ${revise.number}` : 'New compliance quotation'}
      description="Amounts are taken from your arrears register. Estimates come only from your own fee schedule and are never payable."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={create.isPending} disabled={lines.length === 0} onClick={() => void submit()}>
            {revise ? 'Save revision' : 'Prepare quotation'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <FormField label="Title" required className="sm:col-span-2">
            {(ids) => <Input id={ids.id} value={title} maxLength={100} placeholder="December licence renewals" onChange={(e) => setTitle(e.target.value)} />}
          </FormField>
          <FormField label="Valid for (days)" required>
            {(ids) => <Input id={ids.id} type="number" min={1} max={60} value={validDays} onChange={(e) => setValidDays(e.target.value)} />}
          </FormField>
        </div>
        <fieldset className="space-y-2">
          <legend className="text-xs font-medium text-ink">Vehicles</legend>
          <Checkbox label="All vehicles (fleet-wide)" checked={allVehicles} onChange={(e) => setAllVehicles(e.target.checked)} />
          {!allVehicles && (
            <div className="rounded-md border border-line p-2">
              <Input aria-label="Filter vehicles" placeholder="Filter by fleet number or registration" value={vehicleFilter} onChange={(e) => setVehicleFilter(e.target.value)} className="mb-2" />
              <div className="grid max-h-40 gap-1 overflow-y-auto sm:grid-cols-2">
                {vehicles.map((v) => (
                  <Checkbox key={v.id} label={v.label} checked={vehicleIds.includes(v.id)} onChange={(e) => setVehicleIds(e.target.checked ? [...vehicleIds, v.id] : vehicleIds.filter((x) => x !== v.id))} />
                ))}
              </div>
              <p className="mt-1 text-xs text-ink-muted">{vehicleIds.length} selected</p>
            </div>
          )}
        </fieldset>
        <fieldset>
          <legend className="mb-1 text-xs font-medium text-ink">Fee categories</legend>
          <div className="grid gap-1 sm:grid-cols-3">
            {CATEGORIES.map((c) => (
              <Checkbox key={c} label={FEE_CATEGORY_LABEL[c]} checked={categories.includes(c)} onChange={(e) => setCategories(e.target.checked ? [...categories, c] : categories.filter((x) => x !== c))} />
            ))}
          </div>
        </fieldset>
        <div className="flex flex-wrap gap-4">
          <Checkbox label="Show CHENGETA estimates from our fee schedule (information only)" checked={includeEstimates} onChange={(e) => setIncludeEstimates(e.target.checked)} />
          <Checkbox label="Allow part payment" checked={allowPartial} onChange={(e) => setAllowPartial(e.target.checked)} />
        </div>
        {preview.isPending ? (
          <p className="text-sm text-ink-secondary">Working out the totals…</p>
        ) : lines.length === 0 ? (
          <Notice tone="warning">Nothing is recorded for this selection.</Notice>
        ) : (
          <>
            <Totals totals={preview.data?.totals ?? {}} />
            {allowPartial && (
              <details className="rounded-md border border-line p-2 text-sm">
                <summary className="cursor-pointer font-medium text-ink">Set part-payment amounts</summary>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {lines
                    .filter((l) => l.basis === 'official' && l.obligationId)
                    .map((l) => (
                      <FormField key={l.id} label={`${l.vehicleLabel ?? 'Organisation'} — ${l.reference}`} hint={`Owed ${money(l.amountMinor + l.penaltiesMinor, l.currency)}`}>
                        {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} inputMode="decimal" value={pay[l.obligationId!] ?? ''} placeholder={((l.amountMinor + l.penaltiesMinor) / 100).toFixed(2)} onChange={(e) => setPay({ ...pay, [l.obligationId!]: e.target.value })} />}
                      </FormField>
                    ))}
                </div>
              </details>
            )}
            <div className="max-h-72 overflow-y-auto rounded-md border border-line">
              <Lines lines={lines} />
            </div>
          </>
        )}
        <FormField label="Notes">
          {(ids) => <Textarea id={ids.id} rows={2} value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} />}
        </FormField>
        {error && (
          <p role="alert" className="text-sm font-medium text-danger-text">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}

function QuotationModal({ q, onClose, onRevise, onOpenRequests }: { q: Quotation; onClose: () => void; onRevise: () => void; onOpenRequests: () => void }) {
  const { current } = useOrganisation();
  const canManage = usePermission('payments.initiate');
  const canApprove = usePermission('payments.verify');
  const issue = useIssueQuotation();
  const decide = useDecideQuotation();
  const convert = useConvertQuotation();
  const { notify } = useToast();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const act = async (fn: () => Promise<unknown>, title: string | null, description?: string) => {
    setError(null);
    try {
      await fn();
      if (title) notify({ tone: 'success', title, description });
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const busy = issue.isPending || decide.isPending || convert.isPending;
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={`${q.number} — ${q.title}`}
      description={`${QUOTATION_STATUS_LABEL[q.status]} · revision ${q.revision} · valid until ${formatDate(q.expiresAt)}`}
      footer={
        <div className="flex w-full flex-wrap justify-between gap-2">
          <Button variant="ghost" onClick={() => void downloadQuotationPdf(q, current?.name ?? '', true).catch((e: unknown) => notify({ tone: 'error', title: 'Could not create the PDF', description: errorMessage(e) }))}>
            <Download className="h-4 w-4" aria-hidden /> PDF
          </Button>
          <div className="flex flex-wrap gap-2">
            {canManage && ['draft', 'issued', 'rejected', 'expired', 'approved'].includes(q.status) && (
              <Button variant="secondary" disabled={busy} onClick={onRevise}>
                Revise
              </Button>
            )}
            {canManage && q.status === 'draft' && (
              <Button loading={issue.isPending} onClick={() => void act(() => issue.mutateAsync([q.id]), 'Issued for approval')}>
                Issue for approval
              </Button>
            )}
            {canApprove && q.status === 'issued' && !rejecting && (
              <>
                <Button variant="secondary" disabled={busy} onClick={() => setRejecting(true)}>
                  Reject
                </Button>
                <Button loading={decide.isPending} onClick={() => void act(() => decide.mutateAsync([q.id, 'approved', '']), 'Quotation approved', 'Raise payment requests next.')}>
                  Approve
                </Button>
              </>
            )}
            {rejecting && (
              <Button variant="danger" loading={decide.isPending} onClick={() => void act(() => decide.mutateAsync([q.id, 'rejected', reason]), 'Quotation rejected')}>
                Confirm rejection
              </Button>
            )}
            {canManage && q.status === 'approved' && (
              <Button
                loading={convert.isPending}
                onClick={() =>
                  void act(async () => {
                    const r = await convert.mutateAsync([q.id]);
                    notify({ tone: 'success', title: `${r.requests.length} payment request${r.requests.length === 1 ? '' : 's'} raised`, description: r.excluded.length ? `${r.excluded.length} line(s) left out: estimates, unverified or already requested.` : undefined });
                    onOpenRequests();
                  }, null)
                }
              >
                Raise payment requests
              </Button>
            )}
            {q.status === 'converted' && (
              <Button variant="secondary" onClick={onOpenRequests}>
                View payment requests
              </Button>
            )}
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        <Totals totals={q.totals} />
        {q.rejectionReason && <Notice tone="warning">Rejected by {q.decidedBy}: {q.rejectionReason}</Notice>}
        {q.decidedAt && q.status !== 'rejected' && (
          <p className="text-xs text-ink-secondary">
            {q.status === 'converted' || q.status === 'approved' ? 'Approved' : 'Decided'} by {q.decidedBy} on {formatDateTime(q.decidedAt)}.
          </p>
        )}
        {rejecting && (
          <FormField label="Reason for rejecting" required>
            {(ids) => <Textarea id={ids.id} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />}
          </FormField>
        )}
        <Lines lines={q.lines} />
        <p className="text-xs text-ink-muted">Each beneficiary is paid separately in its own currency. Payment requests follow your organisation’s approval policy.</p>
        {error && (
          <p role="alert" className="text-sm font-medium text-danger-text">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
