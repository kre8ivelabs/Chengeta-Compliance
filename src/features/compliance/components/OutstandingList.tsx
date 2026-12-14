import { CircleCheck, Plus, RefreshCw, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { CATEGORY_ICON } from '@/constants/categoryIcons';
import { usePermission } from '@/hooks/usePermission';
import { cn } from '@/utils/cn';
import type { OutstandingItem } from '../utils';
import type { RecordTarget } from './UpdateRecordModal';
import type { ComplianceRecordView } from '@/types/records';

const TONE = {
  danger: 'bg-danger-soft text-danger-text',
  warning: 'bg-warning-soft text-warning-text',
  neutral: 'bg-neutral-soft text-neutral-text',
} as const;

interface OutstandingListProps {
  items: OutstandingItem[];
  onUpdate: (t: RecordTarget) => void;
  vehicleId?: string | null;
  driverId?: string | null;
  /** Opens the verification review; shown to users with compliance:verify. */
  onReview?: (record: ComplianceRecordView) => void;
}

export function OutstandingList({ items, onUpdate, onReview, vehicleId = null, driverId = null }: OutstandingListProps) {
  const canUpdate = usePermission('compliance:update');
  const canVerify = usePermission('compliance:verify');
  if (items.length === 0) {
    return (
      <p className="flex items-center gap-2 rounded-lg bg-success-soft px-3.5 py-3 text-xs font-medium text-success-text">
        <CircleCheck className="h-4 w-4" aria-hidden /> All requirements are valid, verified and documented.
      </p>
    );
  }
  return (
    <ul className="divide-y divide-line/70">
      {items.map((it) => {
        const Icon = CATEGORY_ICON[it.category];
        return (
          <li key={it.key} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
            <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', TONE[it.severity])}>
              <Icon className="h-4 w-4" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-ink">{it.title}</p>
              <p className="text-2xs text-ink-secondary">{it.detail}</p>
            </div>
            {it.needsReview && it.record && canVerify && onReview ? (
              <Button size="sm" variant="secondary" leadingIcon={<ShieldCheck className="h-3.5 w-3.5" />} onClick={() => onReview(it.record!)}>
                Review
              </Button>
            ) : canUpdate && (
              <Button
                size="sm"
                variant="secondary"
                leadingIcon={it.record ? <RefreshCw className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                onClick={() => onUpdate(it.record ? { record: it.record } : { category: it.category, vehicleId, driverId })}
              >
                {it.record ? 'Update' : 'Capture'}
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
