import type { ReactNode } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { RefreshCw, Plus } from 'lucide-react';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { DescriptionList, type DescriptionItem } from '@/components/ui/DescriptionList';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { RecordsTable } from '@/features/compliance/components/RecordsTable';
import type { RecordTarget } from '@/features/compliance/components/UpdateRecordModal';
import { usePermission } from '@/hooks/usePermission';
import { COMPLIANCE_CATEGORY_LABEL } from '@/constants/labels';
import type { ComplianceCategory } from '@/types/compliance';
import type { ComplianceRecordView } from '@/types/records';
import { formatDate, formatDaysRemaining } from '@/utils/format';

interface CategoryRecordsTabProps {
  category: ComplianceCategory;
  records?: ComplianceRecordView[];
  required: boolean;
  vehicleId: string;
  title: string;
  details: (r: ComplianceRecordView) => DescriptionItem[];
  onUpdate: (t: RecordTarget) => void;
  footnote?: ReactNode;
  historyColumns?: ColumnDef<ComplianceRecordView>[];
}

/** Current record and history for one category (insurance, inspections, permits). */
export function CategoryRecordsTab({ category, records, required, vehicleId, title, details, onUpdate, footnote, historyColumns }: CategoryRecordsTabProps) {
  const canUpdate = usePermission('compliance.update');
  const label = COMPLIANCE_CATEGORY_LABEL[category];
  if (!records) return <Skeleton className="h-64" />;
  const mine = records.filter((r) => r.category === category);
  const current = mine.find((r) => r.current);
  const history = mine.filter((r) => !r.current);

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader
          title={title}
          subtitle={current ? `${label} · ${current.reference}` : undefined}
          actions={
            canUpdate && required ? (
              <Button
                size="sm"
                leadingIcon={current ? <RefreshCw className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                onClick={() => onUpdate(current ? { record: current } : { category, vehicleId, driverId: null })}
              >
                {current ? 'Update' : 'Capture'}
              </Button>
            ) : undefined
          }
        />
        <CardBody>
          {current ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-3">
                <StatusBadge status={current.status} />
                <span className="text-xs text-ink-secondary">
                  Valid {formatDate(current.issueDate)} to {formatDate(current.expiryDate)} · {formatDaysRemaining(current.daysRemaining)}
                </span>
              </div>
              <DescriptionList columns={3} items={details(current)} />
              {footnote && <p className="text-2xs text-ink-secondary">{footnote}</p>}
            </div>
          ) : (
            <EmptyState
              title={required ? `No ${label.toLowerCase()} on record` : `${label} is not required for this vehicle category`}
              description={required ? 'Capture the details from the document issued by the authority or provider.' : undefined}
            />
          )}
        </CardBody>
      </Card>
      {(current || history.length > 0) && (
        <Card>
          <CardHeader title="History" subtitle="Earlier periods are kept when a renewal is recorded." />
          <RecordsTable records={history} history caption={`${label} history`} extraColumns={historyColumns} />
        </Card>
      )}
    </div>
  );
}
