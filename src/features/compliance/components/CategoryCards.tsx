import { FileWarning, Plus, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Badge } from '@/components/ui/Badge';
import { CATEGORY_ICON } from '@/constants/categoryIcons';
import { COMPLIANCE_CATEGORY_LABEL } from '@/constants/labels';
import { usePermission } from '@/hooks/usePermission';
import type { ComplianceCategory } from '@/types/compliance';
import type { ComplianceRecordView } from '@/types/records';
import { formatDate, formatDaysRemaining } from '@/utils/format';
import { cn } from '@/utils/cn';
import type { RecordTarget } from './UpdateRecordModal';

const EDGE = { compliant: 'border-l-success', expiring: 'border-l-warning', overdue: 'border-l-danger', pending: 'border-l-neutral' } as const;

interface CategoryCardsProps {
  required: readonly ComplianceCategory[];
  current: ComplianceRecordView[];
  vehicleId?: string | null;
  driverId?: string | null;
  onUpdate: (t: RecordTarget) => void;
}

/** One card per required category with its current status and an update action. */
export function CategoryCards({ required, current, vehicleId = null, driverId = null, onUpdate }: CategoryCardsProps) {
  const canUpdate = usePermission('compliance:update');
  return (
    <ul className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
      {required.map((category) => {
        const rec = current.find((r) => r.category === category);
        const Icon = CATEGORY_ICON[category];
        const label = COMPLIANCE_CATEGORY_LABEL[category];
        return (
          <li
            key={category}
            className={cn('flex flex-col rounded-card border border-l-4 border-line bg-white p-4 shadow-card', rec ? EDGE[rec.status] : 'border-l-danger')}
          >
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-light text-brand">
                <Icon className="h-4 w-4" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-semibold text-ink">{label}</h3>
                <p className="truncate text-2xs text-ink-secondary">{rec ? `${rec.issuer} · ${rec.reference}` : 'Nothing on file'}</p>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              {rec ? <StatusBadge status={rec.status} /> : <Badge tone="danger">Not on record</Badge>}
              {rec && rec.documentCount === 0 && (
                <Badge tone="outline" icon={<FileWarning className="h-3 w-3" />}>
                  No document
                </Badge>
              )}
            </div>
            <div className="mt-3 flex items-end justify-between gap-2">
              <div className="text-xs">
                {rec ? (
                  <>
                    <p className="text-ink">Expires {formatDate(rec.expiryDate)}</p>
                    <p className="text-2xs text-ink-secondary">{formatDaysRemaining(rec.daysRemaining)}</p>
                  </>
                ) : (
                  <p className="text-ink-secondary">Capture the current document.</p>
                )}
              </div>
              {canUpdate && (
                <Button
                  size="sm"
                  variant="secondary"
                  leadingIcon={rec ? <RefreshCw className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                  onClick={() => onUpdate(rec ? { record: rec } : { category, vehicleId, driverId })}
                  aria-label={`${rec ? 'Update' : 'Capture'} ${label}`}
                >
                  {rec ? 'Update' : 'Capture'}
                </Button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
