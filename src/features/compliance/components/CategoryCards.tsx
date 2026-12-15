import { FileWarning, Plus, RefreshCw, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Badge } from '@/components/ui/Badge';
import { CATEGORY_ICON } from '@/constants/categoryIcons';
import { COMPLIANCE_CATEGORY_LABEL, REQUIREMENT_LEVEL_LABEL } from '@/constants/labels';
import { usePermission } from '@/hooks/usePermission';
import type { RequirementView } from '@/types/fleet';
import type { ComplianceRecordView } from '@/types/records';
import { formatDate, formatDaysRemaining } from '@/utils/format';
import { cn } from '@/utils/cn';
import { STATUS_EDGE } from '@/constants/statusStyles';
import type { RecordTarget } from './UpdateRecordModal';

interface CategoryCardsProps {
  /** Requirement items from the compliance engine's evaluation. */
  requirements: RequirementView[];
  current: ComplianceRecordView[];
  vehicleId?: string | null;
  driverId?: string | null;
  onUpdate: (t: RecordTarget) => void;
  onReview?: (record: ComplianceRecordView) => void;
}

/**
 * One card per applicable requirement, with the status the compliance engine
 * assigned it. Required requirements with nothing on file show as Missing.
 */
export function CategoryCards({ requirements, current, vehicleId = null, driverId = null, onUpdate, onReview }: CategoryCardsProps) {
  const canUpdate = usePermission('compliance.update');
  const canVerify = usePermission('compliance.verify');
  return (
    <ul className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
      {requirements.map((req) => {
        const { category } = req;
        const recs = req.recordIds.map((id) => current.find((r) => r.id === id)).filter((r): r is ComplianceRecordView => !!r);
        const rec = recs[0];
        const Icon = CATEGORY_ICON[category];
        const label = COMPLIANCE_CATEGORY_LABEL[category];
        const optionalMissing = !rec && req.level !== 'required';
        return (
          <li
            key={category}
            className={cn(
              'flex flex-col rounded-card border border-l-4 border-line bg-white p-4 shadow-card',
              optionalMissing ? 'border-l-line-strong' : STATUS_EDGE[req.status],
            )}
          >
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-light text-brand">
                <Icon className="h-4 w-4" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-semibold text-ink">{label}</h3>
                <p className="truncate text-2xs text-ink-secondary">
                  {rec ? `${rec.issuer} · ${rec.reference}` : 'Nothing on file'}
                  {recs.length > 1 && ` · +${recs.length - 1} more`}
                </p>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              {optionalMissing ? <Badge tone="outline">Not held</Badge> : <StatusBadge status={req.status} />}
              {req.level !== 'required' && <Badge tone="outline">{REQUIREMENT_LEVEL_LABEL[req.level]}</Badge>}
              {rec && rec.documentCount === 0 && (
                <Badge tone="outline" icon={<FileWarning className="h-3 w-3" />}>
                  No document
                </Badge>
              )}
            </div>
            {req.reasons[0] && req.status !== 'compliant' && !optionalMissing && <p className="mt-2 text-2xs text-ink-secondary">{req.reasons[0]}</p>}
            <div className="mt-3 flex flex-1 items-end justify-between gap-2">
              <div className="text-xs">
                {rec ? (
                  <>
                    <p className="text-ink">Expires {formatDate(rec.expiryDate)}</p>
                    <p className="text-2xs text-ink-secondary">{formatDaysRemaining(rec.daysRemaining)}</p>
                  </>
                ) : (
                  <p className="text-ink-secondary">{optionalMissing ? 'Optional for this vehicle.' : 'Capture the current document.'}</p>
                )}
              </div>
              <div className="flex gap-1.5">
                {rec && rec.verification === 'pending' && canVerify && onReview && (
                  <Button size="sm" variant="secondary" leadingIcon={<ShieldCheck className="h-3.5 w-3.5" />} onClick={() => onReview(rec)} aria-label={`Review ${label}`}>
                    Review
                  </Button>
                )}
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
            </div>
          </li>
        );
      })}
    </ul>
  );
}
