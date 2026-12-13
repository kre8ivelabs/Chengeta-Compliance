import { RingGauge } from '@/components/charts/RingGauge';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { COMPLIANCE_STATUS_LABEL } from '@/constants/labels';
import { TONE_COLOR } from '@/styles/tokens';
import type { ComplianceStatus } from '@/types/compliance';
import { scoreTone } from '@/utils/compliance';
import { cn } from '@/utils/cn';

const DOT: Record<ComplianceStatus, string> = { compliant: 'bg-success', expiring: 'bg-warning', overdue: 'bg-danger', pending: 'bg-neutral' };
const LABEL: Record<ComplianceStatus, string> = { compliant: 'Valid', expiring: 'Expiring', overdue: 'Expired', pending: 'Pending' };

interface ComplianceScoreCardProps {
  score: number;
  status: ComplianceStatus;
  counts: Record<ComplianceStatus, number>;
  size?: 'md' | 'lg';
  className?: string;
}

/** Score ring with the valid / expiring / expired / pending breakdown beside it. */
export function ComplianceScoreCard({ score, status, counts, size = 'md', className }: ComplianceScoreCardProps) {
  const px = size === 'lg' ? 104 : 80;
  return (
    <div className={cn('flex items-center gap-5', className)}>
      <RingGauge value={score} size={px} stroke={size === 'lg' ? 9 : 7} color={TONE_COLOR[scoreTone(score)]} label="Compliance score">
        <span className="flex flex-col items-center">
          <span className={cn('font-semibold tabular-nums text-ink', size === 'lg' ? 'text-2xl' : 'text-lg')}>{score}</span>
          <span className="text-2xs text-ink-secondary">score</span>
        </span>
      </RingGauge>
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex items-center gap-2">
          <StatusBadge status={status} />
          <span className="sr-only">Overall status {COMPLIANCE_STATUS_LABEL[status]}</span>
        </div>
        <dl className="grid max-w-xs grid-cols-2 gap-x-6 gap-y-1">
          {(['compliant', 'expiring', 'overdue', 'pending'] as const).map((s) => (
            <div key={s} className="flex items-center justify-between gap-2 text-xs">
              <dt className="flex items-center gap-1.5 text-ink-secondary">
                <span className={cn('h-2 w-2 rounded-full', DOT[s])} aria-hidden />
                {LABEL[s]}
              </dt>
              <dd className="font-semibold tabular-nums text-ink">{counts[s]}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
