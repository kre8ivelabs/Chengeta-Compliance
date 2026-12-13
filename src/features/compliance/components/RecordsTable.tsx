import { useMemo } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { FileWarning, RefreshCw } from 'lucide-react';
import { DataTable } from '@/components/tables/DataTable';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { COMPLIANCE_CATEGORY_LABEL } from '@/constants/labels';
import { CATEGORY_ICON } from '@/constants/categoryIcons';
import type { ComplianceRecordView } from '@/types/records';
import { formatDate, formatDaysRemaining } from '@/utils/format';
import { usePermission } from '@/hooks/usePermission';

interface RecordsTableProps {
  records: ComplianceRecordView[];
  loading?: boolean;
  caption: string;
  onUpdate?: (record: ComplianceRecordView) => void;
  /** History tables show superseded records, without actions. */
  history?: boolean;
  /** Category-specific columns, e.g. insurer and premium. */
  extraColumns?: ColumnDef<ComplianceRecordView>[];
}

export function RecordsTable({ records, loading, caption, onUpdate, history, extraColumns }: RecordsTableProps) {
  const canUpdate = usePermission('compliance:update');
  const columns = useMemo<ColumnDef<ComplianceRecordView>[]>(() => {
    const cols: ColumnDef<ComplianceRecordView>[] = [
      {
        accessorKey: 'category',
        header: 'Requirement',
        sortingFn: (a, b) => COMPLIANCE_CATEGORY_LABEL[a.original.category].localeCompare(COMPLIANCE_CATEGORY_LABEL[b.original.category]),
        cell: ({ row }) => {
          const Icon = CATEGORY_ICON[row.original.category];
          return (
            <span className="flex min-w-[10rem] items-center gap-2">
              <Icon className="h-4 w-4 shrink-0 text-brand" aria-hidden />
              <span className="font-medium text-ink">{COMPLIANCE_CATEGORY_LABEL[row.original.category]}</span>
            </span>
          );
        },
      },
      { accessorKey: 'reference', header: 'Reference', cell: ({ getValue }) => <span className="whitespace-nowrap font-mono text-xs">{getValue<string>()}</span> },
      { accessorKey: 'issuer', header: 'Issued by', meta: { className: 'hidden xl:table-cell' } },
      { accessorKey: 'issueDate', header: 'Issued', cell: ({ getValue }) => formatDate(getValue<string>()), meta: { className: 'hidden lg:table-cell' } },
      {
        accessorKey: 'expiryDate',
        header: history ? 'Expired / expires' : 'Expiry',
        cell: ({ row }) => (
          <div className="whitespace-nowrap">
            <p>{formatDate(row.original.expiryDate)}</p>
            {!history && <p className="text-2xs text-ink-secondary">{formatDaysRemaining(row.original.daysRemaining)}</p>}
          </div>
        ),
      },
    ];
    if (extraColumns) cols.push(...extraColumns);
    if (!history) {
      cols.push(
        {
          accessorKey: 'status',
          header: 'Status',
          cell: ({ row }) => (
            <div className="flex flex-wrap items-center gap-1.5">
              <StatusBadge status={row.original.status} />
              {row.original.documentCount === 0 && (
                <Badge tone="outline" icon={<FileWarning className="h-3 w-3" />}>
                  No document
                </Badge>
              )}
            </div>
          ),
        },
        {
          id: 'actions',
          header: '',
          enableSorting: false,
          meta: { align: 'right' },
          cell: ({ row }) =>
            canUpdate && onUpdate ? (
              <Button
                size="sm"
                variant="secondary"
                leadingIcon={<RefreshCw className="h-3.5 w-3.5" />}
                onClick={() => onUpdate(row.original)}
                aria-label={`Update ${COMPLIANCE_CATEGORY_LABEL[row.original.category]}`}
              >
                Update
              </Button>
            ) : null,
        },
      );
    } else {
      cols.push({ accessorKey: 'officer', header: 'Recorded by', meta: { className: 'hidden md:table-cell' } });
    }
    return cols;
  }, [history, canUpdate, onUpdate, extraColumns]);

  return (
    <DataTable
      data={records}
      columns={columns}
      caption={caption}
      getRowId={(r) => r.id}
      loading={loading}
      pageSize={history ? 8 : 10}
      initialSorting={[{ id: 'expiryDate', desc: !!history }]}
      emptyTitle={history ? 'No earlier records' : 'No compliance records'}
      emptyDescription={history ? 'Renewals will build up the history here.' : undefined}
    />
  );
}
