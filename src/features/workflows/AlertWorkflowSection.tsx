import { useState } from 'react';
import { Link } from 'react-router';
import { GitBranch } from 'lucide-react';
import { Button, buttonClasses } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Select } from '@/components/forms/Select';
import { useToast } from '@/components/feedback/ToastProvider';
import { useStartWorkflow, useWorkflows, useWorkflowTemplates } from '@/hooks/useAnalyticsQueries';
import { templatesFor } from '@/domain/workflows';
import type { AlertView } from '@/types/operations';
import { ROUTES } from '@/constants/routes';
import { ROLE_LABEL } from '@/constants/labels';
import { errorMessage } from '@/services/api/errors';
import { formatDate } from '@/utils/format';

/** Shows the workflow running for an alert, or offers the templates that apply to it. */
export function AlertWorkflowSection({ alert, canManage, onNavigate }: { alert: AlertView; canManage: boolean; onNavigate: () => void }) {
  const workflows = useWorkflows();
  const templates = useWorkflowTemplates();
  const start = useStartWorkflow();
  const { notify } = useToast();
  const [choice, setChoice] = useState('');
  const [error, setError] = useState<string | null>(null);
  const running = workflows.data?.find((w) => w.alertId === alert.id && w.status === 'active');
  const options = templatesFor(templates.data ?? [], alert.kind, alert.category);

  if (running) {
    const next = running.steps.find((s) => s.isNext);
    return (
      <section aria-label="Workflow progress" className="flex flex-wrap items-center gap-2 rounded-lg border border-line p-3 text-xs">
        <GitBranch className="h-4 w-4 text-brand" aria-hidden />
        <span className="font-medium text-ink">{running.name}</span>
        <Badge tone={running.overdue ? 'danger' : 'brand'}>
          Step {running.progress.done + 1} of {running.progress.total}
        </Badge>
        {next && (
          <span className="text-ink-secondary">
            Next: {next.name} ({ROLE_LABEL[next.role]}) · due {formatDate(running.dueDate)}
          </span>
        )}
        <Link to={`${ROUTES.workflows}?workflow=${running.id}`} className={buttonClasses('link', 'sm', 'ml-auto')} onClick={onNavigate}>
          Open workflow
        </Link>
      </section>
    );
  }
  if (!canManage || alert.status === 'resolved' || options.length === 0) return null;
  const selected = choice || options[0]!.id;
  const run = async () => {
    setError(null);
    try {
      await start.mutateAsync({ templateId: selected, alertId: alert.id });
      notify({ tone: 'success', title: 'Workflow started', description: options.find((t) => t.id === selected)?.name });
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <section aria-label="Start a workflow" className="space-y-2 rounded-lg border border-dashed border-line p-3">
      <p className="text-xs text-ink-secondary">Track the fix step by step, with each step assigned to the right role.</p>
      <div className="flex flex-wrap gap-2">
        <Select size="sm" aria-label="Workflow" className="min-w-[16rem] flex-1" value={selected} onChange={(e) => setChoice(e.target.value)} options={options.map((t) => ({ value: t.id, label: `${t.name} · ${t.steps.length} steps` }))} />
        <Button size="sm" leadingIcon={<GitBranch className="h-3.5 w-3.5" />} loading={start.isPending} onClick={() => void run()}>
          Start workflow
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-xs text-danger-text">
          {error}
        </p>
      )}
    </section>
  );
}
