import { useMemo, useState, type MouseEvent, type ReactNode } from 'react';
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type FilterFn,
  type RowData,
  type RowSelectionState,
  type SortingState,
} from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react';
import { cn } from '@/utils/cn';
import { Pagination } from '@/components/ui/Pagination';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';

declare module '@tanstack/react-table' {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface ColumnMeta<TData extends RowData, TValue> {
    /** Classes applied to both header and cells, e.g. responsive visibility. */
    className?: string;
    align?: 'left' | 'right' | 'center';
  }
}

interface DataTableProps<T> {
  data: T[];
  columns: ColumnDef<T, any>[]; // eslint-disable-line @typescript-eslint/no-explicit-any
  /** Free-text filter applied across all accessor columns. */
  globalFilter?: string;
  pageSize?: number;
  loading?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
  initialSorting?: SortingState;
  caption: string;
  getRowId?: (row: T) => string;
  rowClassName?: (row: T) => string | undefined;
  /** Enables a checkbox column. Requires getRowId. */
  selectedIds?: string[];
  onSelectedIdsChange?: (ids: string[]) => void;
  /** Called when a row is clicked outside any interactive element. */
  onRowClick?: (row: T) => void;
  rowLabel?: (row: T) => string;
}

function isInteractive(e: MouseEvent): boolean {
  return !!(e.target as HTMLElement).closest('a,button,input,select,textarea,label,[role="menu"],[role="menuitem"]');
}

const includesText: FilterFn<unknown> = (row, columnId, filter: string) => {
  const v = row.getValue(columnId);
  return v != null && String(v).toLowerCase().includes(filter.toLowerCase());
};

export function DataTable<T>({
  data,
  columns,
  globalFilter = '',
  pageSize = 8,
  loading,
  emptyTitle = 'No records found',
  emptyDescription,
  emptyAction,
  initialSorting = [],
  caption,
  getRowId,
  rowClassName,
  selectedIds,
  onSelectedIdsChange,
  onRowClick,
  rowLabel,
}: DataTableProps<T>) {
  const selectable = !!onSelectedIdsChange;
  const rowSelection: RowSelectionState = useMemo(
    () => Object.fromEntries((selectedIds ?? []).map((id) => [id, true])),
    [selectedIds],
  );
  const allColumns = useMemo<ColumnDef<T, any>[]>(() => { // eslint-disable-line @typescript-eslint/no-explicit-any
    if (!selectable) return columns;
    return [
      {
        id: '__select',
        enableSorting: false,
        meta: { className: 'w-10' },
        header: ({ table }) => (
          <input
            type="checkbox"
            aria-label="Select all matching rows"
            className="h-4 w-4 rounded border-line-strong accent-brand"
            checked={table.getIsAllRowsSelected()}
            ref={(el) => {
              if (el) el.indeterminate = table.getIsSomeRowsSelected();
            }}
            onChange={table.getToggleAllRowsSelectedHandler()}
          />
        ),
        cell: ({ row }) => (
          <input
            type="checkbox"
            aria-label={`Select ${rowLabel?.(row.original) ?? 'row'}`}
            className="h-4 w-4 rounded border-line-strong accent-brand"
            checked={row.getIsSelected()}
            disabled={!row.getCanSelect()}
            onChange={row.getToggleSelectedHandler()}
          />
        ),
      },
      ...columns,
    ];
  }, [columns, selectable, rowLabel]);
  const [sorting, setSorting] = useState<SortingState>(initialSorting);
  const [pagination, setPagination] = useState({ pageIndex: 0, pageSize });
  const [lastFilter, setLastFilter] = useState(globalFilter);
  if (lastFilter !== globalFilter) {
    // Reset to the first page whenever the filter text changes.
    setLastFilter(globalFilter);
    setPagination((p) => ({ ...p, pageIndex: 0 }));
  }

  const table = useReactTable({
    data,
    columns: allColumns,
    state: { sorting, globalFilter, pagination, rowSelection },
    enableRowSelection: selectable,
    onRowSelectionChange: (updater) => {
      const next = typeof updater === 'function' ? updater(rowSelection) : updater;
      onSelectedIdsChange?.(Object.keys(next).filter((k) => next[k]));
    },
    onSortingChange: setSorting,
    onPaginationChange: setPagination,
    globalFilterFn: includesText as FilterFn<T>,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getRowId,
    autoResetPageIndex: false,
  });

  const rows = table.getRowModel().rows;
  const total = table.getFilteredRowModel().rows.length;
  const pageCount = table.getPageCount();
  if (pagination.pageIndex > 0 && pagination.pageIndex >= pageCount) {
    setPagination((p) => ({ ...p, pageIndex: Math.max(0, pageCount - 1) }));
  }

  const alignClass = (align?: 'left' | 'right' | 'center') =>
    align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left';

  return (
    <div>
      <div className="relative overflow-x-auto">
        <table className="w-full min-w-[640px] border-collapse text-xs">
          <caption className="sr-only">{caption}</caption>
          <thead>
            {table.getHeaderGroups().map((hg) => (
              <tr key={hg.id} className="border-y border-line bg-[#F8FAFD]">
                {hg.headers.map((header) => {
                  const meta = header.column.columnDef.meta;
                  const canSort = header.column.getCanSort();
                  const sorted = header.column.getIsSorted();
                  return (
                    <th
                      key={header.id}
                      scope="col"
                      aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : undefined}
                      className={cn(
                        'whitespace-nowrap px-3 py-2.5 text-2xs font-medium uppercase tracking-[0.05em] text-ink-secondary first:pl-5 last:pr-5',
                        alignClass(meta?.align),
                        meta?.className,
                      )}
                    >
                      {header.isPlaceholder ? null : canSort ? (
                        <button
                          type="button"
                          onClick={header.column.getToggleSortingHandler()}
                          className={cn(
                            'inline-flex items-center gap-1 uppercase hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-secondary rounded-sm',
                            sorted && 'text-ink',
                          )}
                        >
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          {sorted === 'asc' ? (
                            <ArrowUp className="h-3 w-3" aria-hidden />
                          ) : sorted === 'desc' ? (
                            <ArrowDown className="h-3 w-3" aria-hidden />
                          ) : (
                            <ChevronsUpDown className="h-3 w-3 opacity-50" aria-hidden />
                          )}
                        </button>
                      ) : (
                        flexRender(header.column.columnDef.header, header.getContext())
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody>
            {loading
              ? Array.from({ length: Math.min(pageSize, 6) }, (_, i) => (
                  <tr key={i} className="border-b border-line/70">
                    {table.getVisibleLeafColumns().map((c) => (
                      <td key={c.id} className={cn('px-3 py-3 first:pl-5 last:pr-5', c.columnDef.meta?.className)}>
                        <Skeleton className="h-3.5 w-full max-w-[8rem]" />
                      </td>
                    ))}
                  </tr>
                ))
              : rows.map((row) => (
                  <tr
                    key={row.id}
                    onClick={onRowClick ? (e: MouseEvent) => !isInteractive(e) && onRowClick(row.original) : undefined}
                    className={cn(
                      'border-b border-line/70 transition-colors hover:bg-brand-50',
                      onRowClick && 'cursor-pointer',
                      row.getIsSelected() && 'bg-brand-light/60',
                      rowClassName?.(row.original),
                    )}
                  >
                    {row.getVisibleCells().map((cell) => {
                      const meta = cell.column.columnDef.meta;
                      return (
                        <td
                          key={cell.id}
                          className={cn('px-3 py-2.5 align-middle text-ink first:pl-5 last:pr-5', alignClass(meta?.align), meta?.className)}
                        >
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      );
                    })}
                  </tr>
                ))}
          </tbody>
        </table>
      </div>
      {!loading && total === 0 && <EmptyState title={emptyTitle} description={emptyDescription} action={emptyAction} />}
      {!loading && total > 0 && (
        <Pagination
          className="px-5 pt-3"
          page={pagination.pageIndex}
          pageCount={pageCount}
          pageSize={pagination.pageSize}
          total={total}
          onPageChange={(p) => setPagination((s) => ({ ...s, pageIndex: p }))}
        />
      )}
    </div>
  );
}
