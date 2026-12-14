import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ArrowUpRight, Check, CircleDot, MessageSquare, PlayCircle, RotateCcw } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button, buttonClasses } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Skeleton } from '@/components/ui/Skeleton';
import { DescriptionList } from '@/components/ui/DescriptionList';
import { FormField } from '@/components/forms/FormField';
import { Select } from '@/components/forms/Select';
import { Input } from '@/components/forms/Input';
import { Textarea } from '@/components/forms/Textarea';
import { useToast } from '@/components/feedback/ToastProvider';
import { useAcknowledgeAlert, useAlert, useCommentAlert, useMembers, useUpdateAlert } from '@/hooks/useOperationsQueries';
import { usePermission } from '@/hooks/usePermission';
import { ALERT_KIND_LABEL, ALERT_PRIORITY_LABEL, ALERT_PRIORITY_TONE, ALERT_STATUS_LABEL, ALERT_STATUS_TONE } from '@/constants/operationsLabels';
import { COMPLIANCE_CATEGORY_LABEL, ROLE_LABEL } from '@/constants/labels';
import { reminderStageLabel } from '@/domain/compliance/status';
import type { AlertPriority } from '@/domain/alerts';
import { errorMessage } from '@/services/api/errors';
import { AlertWorkflowSection } from '@/features/workflows/AlertWorkflowSection';
import { formatDate, formatDateTime } from '@/utils/format';

const HISTORY_LABEL: Record<string, string> = {
  created: 'Alert created',
  stage_changed: 'Reminder stage reached',
  acknowledged: 'Acknowledged',
  assigned: 'Assignment changed',
  status_changed: 'Status changed',
  commented: 'Comment added',
  escalated: 'Escalated',
  resolved: 'Resolved',
  auto_resolved: 'Resolved automatically',
  reopened: 'Reopened',
  priority_changed: 'Priority changed',
  due_changed: 'Due date changed',
};

export function AlertDetailModal({ alertId, onClose }: { alertId: string | null; onClose: () => void }) {
  const alert = useAlert(alertId);
  const members = useMembers();
  const ack = useAcknowledgeAlert();
  const update = useUpdateAlert();
  const comment = useCommentAlert();
  const canManage = usePermission('alerts:manage');
  const { notify } = useToast();
  const [note, setNote] = useState('');
  const [commentText, setCommentText] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setNote('');
    setCommentText('');
    setError(null);
  }, [alertId]);

  if (!alertId) return null;
  const a = alert.data;
  const busy = ack.isPending || update.isPending || comment.isPending;

  const run = async (fn: () => Promise<unknown>, done: string) => {
    setError(null);
    try {
      await fn();
      notify({ tone: 'success', title: done });
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const patch = (p: Parameters<typeof update.mutateAsync>[0]['patch'], done: string) => run(() => update.mutateAsync({ id: alertId, patch: p }), done);

  return (
    <Modal open onClose={onClose} title={a?.title ?? 'Alert'} description={a ? `${ALERT_KIND_LABEL[a.kind]}${a.subjectLabel ? ` · ${a.subjectLabel}` : ''}` : undefined} size="lg">
      {!a ? (
        <Skeleton className="h-64" />
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={ALERT_STATUS_TONE[a.status]}>{ALERT_STATUS_LABEL[a.status]}</Badge>
            <Badge tone={ALERT_PRIORITY_TONE[a.priority]}>{ALERT_PRIORITY_LABEL[a.priority]} priority</Badge>
            {a.stage !== null && <Badge tone="outline">{reminderStageLabel(a.stage)}</Badge>}
            {a.escalationLevel > 0 && <Badge tone="danger">Escalated · level {a.escalationLevel}</Badge>}
            {a.link && (
              <Link to={a.link} className={buttonClasses('link', 'sm', 'ml-auto')} onClick={onClose}>
                Open the record <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            )}
          </div>
          <p className="text-sm text-ink">{a.detail}</p>
          <DescriptionList
            columns={3}
            items={[
              { label: 'Requirement', value: a.category ? COMPLIANCE_CATEGORY_LABEL[a.category] : '—' },
              { label: 'Due', value: formatDate(a.dueDate) },
              { label: 'Assigned to', value: a.assigneeName ?? 'Unassigned' },
              { label: 'Created', value: formatDateTime(a.createdAt) },
              { label: 'Last updated', value: formatDateTime(a.updatedAt) },
              { label: 'Resolved', value: a.resolvedAt ? formatDateTime(a.resolvedAt) : '—' },
            ]}
          />

          <AlertWorkflowSection alert={a} canManage={canManage} onNavigate={onClose} />

          {canManage && (
            <section aria-label="Alert handling" className="space-y-3 rounded-lg border border-line p-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <FormField label="Assignee">
                  {(ids) => (
                    <Select
                      id={ids.id}
                      size="sm"
                      value={a.assigneeId ?? ''}
                      disabled={busy}
                      placeholder="Unassigned"
                      options={(members.data ?? []).filter((m) => m.status === 'active' && m.role !== 'auditor').map((m) => ({ value: m.id, label: `${m.name} · ${ROLE_LABEL[m.role]}` }))}
                      onChange={(e) => void patch({ assigneeId: e.target.value || null }, 'Assignment updated')}
                    />
                  )}
                </FormField>
                <FormField label="Priority">
                  {(ids) => (
                    <Select
                      id={ids.id}
                      size="sm"
                      value={a.priority}
                      disabled={busy}
                      options={(Object.keys(ALERT_PRIORITY_LABEL) as AlertPriority[]).map((p) => ({ value: p, label: ALERT_PRIORITY_LABEL[p] }))}
                      onChange={(e) => void patch({ priority: e.target.value as AlertPriority }, 'Priority updated')}
                    />
                  )}
                </FormField>
                <FormField label="Due date">
                  {(ids) => <Input id={ids.id} type="date" key={a.dueDate} defaultValue={a.dueDate} disabled={busy} onBlur={(e) => e.target.value && e.target.value !== a.dueDate && void patch({ dueDate: e.target.value }, 'Due date updated')} />}
                </FormField>
              </div>
              {a.status !== 'resolved' && (
                <FormField label="Resolution note" hint="Required to resolve. Say what was done.">
                  {(ids) => <Textarea id={ids.id} value={note} onChange={(e) => setNote(e.target.value)} className="min-h-[60px]" maxLength={500} />}
                </FormField>
              )}
              {error && (
                <p role="alert" className="text-xs text-danger-text">
                  {error}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                {a.status === 'open' && (
                  <Button size="sm" variant="secondary" leadingIcon={<CircleDot className="h-3.5 w-3.5" />} disabled={busy} onClick={() => void run(() => ack.mutateAsync(alertId), 'Alert acknowledged')}>
                    Acknowledge
                  </Button>
                )}
                {(a.status === 'open' || a.status === 'acknowledged') && (
                  <Button size="sm" variant="secondary" leadingIcon={<PlayCircle className="h-3.5 w-3.5" />} disabled={busy} onClick={() => void patch({ status: 'in_progress' }, 'Marked in progress')}>
                    Start work
                  </Button>
                )}
                {a.status !== 'resolved' ? (
                  <Button size="sm" leadingIcon={<Check className="h-3.5 w-3.5" />} disabled={busy} onClick={() => void patch({ status: 'resolved', note }, 'Alert resolved')}>
                    Resolve
                  </Button>
                ) : (
                  <Button size="sm" variant="secondary" leadingIcon={<RotateCcw className="h-3.5 w-3.5" />} disabled={busy} onClick={() => void patch({ status: 'open', note: 'Reopened manually.' }, 'Alert reopened')}>
                    Reopen
                  </Button>
                )}
              </div>
              <p className="text-2xs text-ink-secondary">
                Resolving records that the work is done. If the underlying record is still out of date, the alert reopens at the next reminder stage.
              </p>
            </section>
          )}

          <div className="grid gap-5 md:grid-cols-2">
            <section aria-labelledby="alert-comments">
              <h3 id="alert-comments" className="mb-2 text-2xs font-semibold uppercase tracking-[0.06em] text-ink-secondary">
                Comments ({a.comments.length})
              </h3>
              <ul className="space-y-2">
                {a.comments.map((c) => (
                  <li key={c.id} className="rounded-md bg-workspace px-3 py-2 text-xs">
                    <p className="text-ink">{c.text}</p>
                    <p className="mt-1 text-2xs text-ink-secondary">
                      {c.author} · {formatDateTime(c.at)}
                    </p>
                  </li>
                ))}
                {a.comments.length === 0 && <li className="text-xs text-ink-secondary">No comments yet.</li>}
              </ul>
              {canManage && (
                <div className="mt-3 space-y-2">
                  <Textarea aria-label="Add a comment" value={commentText} onChange={(e) => setCommentText(e.target.value)} className="min-h-[60px]" maxLength={1000} placeholder="Add a comment for the team" />
                  <Button
                    size="sm"
                    variant="secondary"
                    leadingIcon={<MessageSquare className="h-3.5 w-3.5" />}
                    disabled={busy || commentText.trim().length < 2}
                    onClick={() =>
                      void run(async () => {
                        await comment.mutateAsync({ id: alertId, text: commentText });
                        setCommentText('');
                      }, 'Comment added')
                    }
                  >
                    Add comment
                  </Button>
                </div>
              )}
            </section>
            <section aria-labelledby="alert-history">
              <h3 id="alert-history" className="mb-2 text-2xs font-semibold uppercase tracking-[0.06em] text-ink-secondary">
                History
              </h3>
              <ol className="space-y-2 border-l border-line pl-3">
                {[...a.history].reverse().map((h, i) => (
                  <li key={`${h.at}-${i}`} className="text-xs">
                    <p className="text-ink">
                      <span className="font-medium">{HISTORY_LABEL[h.action] ?? h.action}</span>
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
        </div>
      )}
    </Modal>
  );
}
