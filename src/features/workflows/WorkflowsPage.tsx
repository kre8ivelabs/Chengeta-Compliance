import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Check, ChevronDown, Circle, GitBranch, X } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Tabs } from '@/components/ui/Tabs';
import { StatTile } from '@/components/ui/StatTile';
import { Skeleton } from '@/components/ui/Skeleton';
import { ErrorState } from '@/components/ui/ErrorState';
import { EmptyState } from '@/components/ui/EmptyState';
import { DemoDataBadge } from '@/components/ui/DemoDataBadge';
import { FormField } from '@/components/forms/FormField';
import { Input } from '@/components/forms/Input';
import { Textarea } from '@/components/forms/Textarea';
import { Checkbox } from '@/components/forms/Checkbox';
import { useToast } from '@/components/feedback/ToastProvider';
import { useAuth } from '@/app/contexts/AuthContext';
import { useAccessProfile } from '@/hooks/useAccess';
import { useCancelWorkflow, useCompleteWorkflowStep, useUpdateWorkflowTemplate, useWorkflows, useWorkflowTemplates } from '@/hooks/useAnalyticsQueries';
import { usePermission } from '@/hooks/usePermission';
import { useTabParam } from '@/hooks/useTabParam';
import { ROUTES } from '@/constants/routes';
import { ROLE_LABEL } from '@/constants/labels';
import { ALERT_KIND_LABEL } from '@/constants/operationsLabels';
import { errorMessage } from '@/services/api/errors';
import { formatDate, formatDateTime } from '@/utils/format';
import { cn } from '@/utils/cn';
import type { WorkflowView } from '@/types/intelligence';
import type { WorkflowTemplate } from '@/domain/workflows';

const TABS = ['active', 'closed', 'templates'] as const;

function StepList({ w, onComplete }: { w: WorkflowView; onComplete: (stepId: string, note: string) => Promise<void> }) {
  const { user: authUser } = useAuth();
  const orgRole = useAccessProfile().data?.role;
  const user = authUser ? { ...authUser, role: orgRole ?? authUser.role } : null;
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <ol className="space-y-0">
      {w.steps.map((s, i) => {
        const mine = !!user && (user.role === 'organisation_admin' || user.role === s.role);
        return (
          <li key={s.id} className="relative flex gap-3 pb-4 last:pb-0">
            {i < w.steps.length - 1 && <span className="absolute left-[11px] top-6 h-[calc(100%-1rem)] w-px bg-line" aria-hidden />}
            <span
              className={cn(
                'relative mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-2xs font-semibold',
                s.status === 'done' ? 'border-success bg-success text-white' : s.isNext ? 'border-brand bg-brand-light text-brand' : 'border-line bg-white text-ink-muted',
              )}
              aria-hidden
            >
              {s.status === 'done' ? <Check className="h-3.5 w-3.5" /> : i + 1}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-ink">
                {s.name} <span className="sr-only">({s.status === 'done' ? 'done' : s.isNext ? 'next step' : 'not started'})</span>
              </p>
              <p className="text-2xs text-ink-secondary">
                {ROLE_LABEL[s.role]} · {s.description}
              </p>
              {s.status === 'done' && (
                <p className="mt-1 text-2xs text-ink-secondary">
                  Done by {s.completedBy}, {formatDateTime(s.completedAt!)}
                  {s.note && <span className="text-ink"> · “{s.note}”</span>}
                </p>
              )}
              {s.isNext &&
                (mine ? (
                  <div className="mt-2 space-y-2">
                    <FormField label={s.requiresNote ? 'Note (required)' : 'Note (optional)'} error={error ?? undefined}>
                      {(ids) => <Textarea id={ids.id} aria-describedby={ids.describedBy} value={note} onChange={(e) => setNote(e.target.value)} className="min-h-[52px]" maxLength={500} />}
                    </FormField>
                    <Button
                      size="sm"
                      loading={busy}
                      leadingIcon={<Check className="h-3.5 w-3.5" />}
                      onClick={async () => {
                        if (s.requiresNote && !note.trim()) return setError('Add a note to complete this step.');
                        setBusy(true);
                        setError(null);
                        try {
                          await onComplete(s.id, note);
                          setNote('');
                        } catch (e) {
                          setError(errorMessage(e));
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      Complete step
                    </Button>
                  </div>
                ) : (
                  <p className="mt-1 text-2xs text-ink-secondary">Waiting for a {ROLE_LABEL[s.role].toLowerCase()}.</p>
                ))}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function WorkflowCard({ w, open, onToggle, onCancel }: { w: WorkflowView; open: boolean; onToggle: () => void; onCancel: () => void }) {
  const complete = useCompleteWorkflowStep();
  const canManage = usePermission('alerts.manage');
  const { notify } = useToast();
  const next = w.steps.find((s) => s.isNext);
  return (
    <li id={`wf-${w.id}`} className="rounded-card border border-line bg-white shadow-card" aria-label={`${w.name} for ${w.subjectLabel}`}>
      <button type="button" className="flex w-full flex-wrap items-center gap-2 px-4 py-3 text-left" onClick={onToggle} aria-expanded={open}>
        <GitBranch className="h-4 w-4 text-brand" aria-hidden />
        <span className="text-sm font-semibold text-ink">{w.name}</span>
        <span className="text-xs text-ink-secondary">· {w.subjectLabel}</span>
        <span className="ml-auto flex items-center gap-2">
          {w.status === 'active' && w.overdue && <Badge tone="danger">Overdue</Badge>}
          {w.status === 'completed' && <Badge tone="success">Completed</Badge>}
          {w.status === 'cancelled' && <Badge tone="neutral">Cancelled</Badge>}
          <Badge tone="outline">
            {w.progress.done} of {w.progress.total} steps
          </Badge>
          <ChevronDown className={cn('h-4 w-4 text-ink-secondary transition-transform', open && 'rotate-180')} aria-hidden />
        </span>
        <span className="w-full text-2xs text-ink-secondary">
          {w.status === 'active' && next ? `Next: ${next.name} (${ROLE_LABEL[next.role]}) · ` : ''}Due {formatDate(w.dueDate)} · started by {w.startedBy}, {formatDate(w.startedAt)}
          {w.completedAt && ` · completed ${formatDate(w.completedAt)}`}
          {w.cancelledReason && ` · cancelled: ${w.cancelledReason}`}
        </span>
      </button>
      {open && (
        <div className="space-y-3 border-t border-line px-4 py-4">
          <StepList
            w={w}
            onComplete={async (stepId, note) => {
              await complete.mutateAsync({ id: w.id, stepId, note: note || undefined });
              notify({ tone: 'success', title: 'Step completed', description: w.steps.find((s) => s.id === stepId)?.name });
            }}
          />
          <div className="flex flex-wrap gap-2 border-t border-line pt-3">
            {w.link && (
              <Link to={w.link} className="text-xs font-medium text-brand hover:underline">
                Open the record
              </Link>
            )}
            {w.alertId && (
              <Link to={`${ROUTES.renewals}?alert=${w.alertId}`} className="text-xs font-medium text-brand hover:underline">
                Open the alert
              </Link>
            )}
            {w.status === 'active' && canManage && (
              <Button size="sm" variant="ghost" className="ml-auto" leadingIcon={<X className="h-3.5 w-3.5" />} onClick={onCancel}>
                Cancel workflow
              </Button>
            )}
          </div>
        </div>
      )}
    </li>
  );
}

function CancelModal({ w, onClose }: { w: WorkflowView | null; onClose: () => void }) {
  const cancel = useCancelWorkflow();
  const { notify } = useToast();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  if (!w) return null;
  return (
    <Modal
      open
      onClose={onClose}
      title="Cancel workflow"
      description={`${w.name} for ${w.subjectLabel}. The alert stays open.`}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Keep workflow
          </Button>
          <Button
            variant="danger"
            loading={cancel.isPending}
            onClick={async () => {
              if (!reason.trim()) return setError('Give a reason for cancelling.');
              try {
                await cancel.mutateAsync({ id: w.id, reason });
                notify({ tone: 'success', title: 'Workflow cancelled' });
                onClose();
              } catch (e) {
                setError(errorMessage(e));
              }
            }}
          >
            Cancel workflow
          </Button>
        </>
      }
    >
      <FormField label="Reason" required error={error ?? undefined}>
        {(ids) => <Textarea id={ids.id} aria-describedby={ids.describedBy} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />}
      </FormField>
    </Modal>
  );
}

function TemplateRow({ t, canManage }: { t: WorkflowTemplate; canManage: boolean }) {
  const update = useUpdateWorkflowTemplate();
  const { notify } = useToast();
  const [days, setDays] = useState(String(t.targetDays));
  const save = async (patch: { enabled?: boolean; targetDays?: number }) => {
    try {
      await update.mutateAsync({ id: t.id, ...patch });
      notify({ tone: 'success', title: 'Workflow template updated', description: t.name });
    } catch (e) {
      notify({ tone: 'error', title: 'Could not update the template', description: errorMessage(e) });
      setDays(String(t.targetDays));
    }
  };
  return (
    <li className="py-4 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm font-semibold text-ink">{t.name}</p>
        {!t.enabled && <Badge tone="neutral">Disabled</Badge>}
        <span className="text-2xs text-ink-secondary">Starts from: {t.startsFrom.map((k) => ALERT_KIND_LABEL[k]).join(', ')}</span>
      </div>
      <p className="mt-0.5 text-xs text-ink-secondary">{t.description}</p>
      <ol className="mt-2 flex flex-wrap gap-x-1 gap-y-1 text-2xs text-ink-secondary">
        {t.steps.map((s, i) => (
          <li key={s.id} className="flex items-center gap-1">
            <Circle className="h-2 w-2 fill-brand-300 text-brand-300" aria-hidden />
            {i + 1}. {s.name} <span className="text-ink-muted">({ROLE_LABEL[s.role]})</span>
            {i < t.steps.length - 1 && <span aria-hidden className="mx-1 text-ink-muted">→</span>}
          </li>
        ))}
      </ol>
      {canManage && (
        <div className="mt-2 flex flex-wrap items-end gap-3">
          <Checkbox label="Enabled" checked={t.enabled} onChange={(e) => void save({ enabled: e.target.checked })} />
          <label className="flex items-center gap-2 text-xs text-ink-secondary">
            Target days
            <Input className="h-8 w-20 text-xs" inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} onBlur={() => Number(days) !== t.targetDays && void save({ targetDays: Number(days) })} aria-label={`Target days for ${t.name}`} />
          </label>
        </div>
      )}
    </li>
  );
}

export default function WorkflowsPage() {
  const [tab, setTab] = useTabParam(TABS, 'active');
  const [params, setParams] = useSearchParams();
  const q = useWorkflows();
  const templates = useWorkflowTemplates();
  const { user: authUser } = useAuth();
  const orgRole = useAccessProfile().data?.role;
  const user = authUser ? { ...authUser, role: orgRole ?? authUser.role } : null;
  const canSettings = usePermission('organisation.settings.manage');
  const [onlyMine, setOnlyMine] = useState(false);
  const [openId, setOpenId] = useState<string | null>(params.get('workflow'));
  const [cancelling, setCancelling] = useState<WorkflowView | null>(null);

  const list = q.data ?? [];
  const active = list.filter((w) => w.status === 'active');
  const closed = list.filter((w) => w.status !== 'active');
  const waitingOnMe = active.filter((w) => user && w.nextRole && (user.role === 'organisation_admin' || user.role === w.nextRole));
  const shown = useMemo(() => (tab === 'active' ? (onlyMine ? waitingOnMe : active) : closed), [tab, onlyMine, active, closed, waitingOnMe]);

  useEffect(() => {
    const id = params.get('workflow');
    if (id && q.data) {
      const w = q.data.find((x) => x.id === id);
      if (w && w.status !== 'active' && tab === 'active') setTab('closed');
      requestAnimationFrame(() => document.getElementById(`wf-${id}`)?.scrollIntoView({ block: 'center' }));
    }
  }, [params, q.data, tab, setTab]);

  const toggle = (id: string) => {
    setOpenId((cur) => (cur === id ? null : id));
    if (params.get('workflow')) {
      params.delete('workflow');
      setParams(params, { replace: true });
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={<DemoDataBadge />}
        title="Workflows"
        description="Step-by-step work to resolve alerts. Each step is assigned to a role and completed in order, and every step is recorded in the audit trail."
      />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile label="Active" value={active.length} tone="brand" onClick={() => (setTab('active'), setOnlyMine(false))} active={tab === 'active' && !onlyMine} />
        <StatTile label="Waiting on your role" value={waitingOnMe.length} tone="warning" onClick={() => (setTab('active'), setOnlyMine(true))} active={tab === 'active' && onlyMine} />
        <StatTile label="Overdue" value={active.filter((w) => w.overdue).length} tone="danger" />
        <StatTile label="Completed" value={list.filter((w) => w.status === 'completed').length} tone="success" onClick={() => setTab('closed')} active={tab === 'closed'} />
      </div>
      <Tabs
        label="Workflows"
        value={tab}
        onChange={setTab}
        items={[
          { value: 'active', label: 'Active', count: active.length },
          { value: 'closed', label: 'Completed and cancelled', count: closed.length },
          { value: 'templates', label: 'Templates', count: templates.data?.length },
        ]}
      />
      <div id={`${tab}-panel`} role="tabpanel">
        {q.error ? (
          <Card>
            <ErrorState message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
          </Card>
        ) : q.isLoading ? (
          <Skeleton className="h-64 w-full" />
        ) : tab === 'templates' ? (
          <Card>
            <CardHeader title="Workflow templates" subtitle="Offered on alerts of the matching kind and requirement. Steps are completed by the role shown, or by an organisation administrator." />
            <CardBody>
              <ul className="divide-y divide-line">
                {(templates.data ?? []).map((t) => (
                  <TemplateRow key={`${t.id}-${t.targetDays}-${t.enabled}`} t={t} canManage={canSettings} />
                ))}
              </ul>
            </CardBody>
          </Card>
        ) : shown.length === 0 ? (
          <Card>
            <CardBody>
              <EmptyState
                title={tab === 'active' ? (onlyMine ? 'Nothing is waiting on your role' : 'No active workflows') : 'No completed or cancelled workflows'}
                description="Start a workflow from an alert in Renewals & Alerts."
                action={
                  <Link to={ROUTES.renewals} className="text-sm font-medium text-brand hover:underline">
                    Open Renewals & Alerts
                  </Link>
                }
              />
            </CardBody>
          </Card>
        ) : (
          <ul className="space-y-3">
            {shown.map((w) => (
              <WorkflowCard key={w.id} w={w} open={openId === w.id} onToggle={() => toggle(w.id)} onCancel={() => setCancelling(w)} />
            ))}
          </ul>
        )}
      </div>
      <CancelModal key={cancelling?.id ?? 'none'} w={cancelling} onClose={() => setCancelling(null)} />
    </div>
  );
}
