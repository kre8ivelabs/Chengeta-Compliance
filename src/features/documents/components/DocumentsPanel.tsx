import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Download, FileText, Upload } from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { DataTable } from '@/components/tables/DataTable';
import { ErrorState } from '@/components/ui/ErrorState';
import { useToast } from '@/components/feedback/ToastProvider';
import { usePermission } from '@/hooks/usePermission';
import { useDocumentDownload } from '@/hooks/useFleetQueries';
import { DOCUMENT_CATEGORY_LABEL } from '@/constants/labels';
import type { DocumentCategory, DocumentMeta } from '@/types/records';
import { formatBytes, formatDate } from '@/utils/format';
import { errorMessage } from '@/services/api/errors';
import { UploadDocumentModal } from './UploadDocumentModal';

interface DocumentsPanelProps {
  documents?: DocumentMeta[];
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
  subjectLabel: string;
  vehicleId?: string;
  driverId?: string;
  categories: DocumentCategory[];
}

export function DocumentsPanel({ documents, isLoading, error, onRetry, subjectLabel, vehicleId, driverId, categories }: DocumentsPanelProps) {
  const canUpload = usePermission('documents.upload');
  const [open, setOpen] = useState(false);
  const download = useDocumentDownload();
  const { notify } = useToast();

  const openDocument = async (doc: DocumentMeta) => {
    try {
      // The server returns a short-lived signed URL; private storage URLs are never stored client-side.
      const url = await download.mutateAsync(doc.id);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      notify({ tone: 'info', title: 'File not available', description: errorMessage(err) });
    }
  };

  const columns = useMemo<ColumnDef<DocumentMeta>[]>(
    () => [
      {
        accessorKey: 'name',
        header: 'Document',
        cell: ({ row }) => (
          <div className="flex min-w-[12rem] items-center gap-2.5">
            <FileText className="h-4 w-4 shrink-0 text-ink-secondary" aria-hidden />
            <div className="min-w-0">
              <p className="truncate font-medium text-ink">{row.original.name}</p>
              <p className="text-2xs text-ink-secondary">
                {formatBytes(row.original.sizeBytes)}
                {row.original.version > 1 && ` · version ${row.original.version}`}
              </p>
            </div>
          </div>
        ),
      },
      { accessorKey: 'category', header: 'Type', cell: ({ getValue }) => DOCUMENT_CATEGORY_LABEL[getValue<DocumentCategory>()] },
      {
        accessorKey: 'expiryDate',
        header: 'Expiry',
        cell: ({ getValue }) => (getValue<string | null>() ? formatDate(getValue<string>()) : '—'),
      },
      { accessorKey: 'uploadedBy', header: 'Uploaded by', meta: { className: 'hidden lg:table-cell' } },
      { accessorKey: 'uploadedAt', header: 'Uploaded', cell: ({ getValue }) => formatDate(getValue<string>()) },
      {
        id: 'actions',
        header: '',
        enableSorting: false,
        meta: { align: 'right' },
        cell: ({ row }) => (
          <Button size="sm" variant="ghost" leadingIcon={<Download className="h-3.5 w-3.5" />} onClick={() => openDocument(row.original)}>
            Open
          </Button>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  return (
    <Card>
      <CardHeader
        title="Documents"
        subtitle={documents ? `${documents.length} file${documents.length === 1 ? '' : 's'} on record` : undefined}
        actions={
          canUpload ? (
            <Button size="sm" leadingIcon={<Upload className="h-3.5 w-3.5" />} onClick={() => setOpen(true)}>
              Upload
            </Button>
          ) : (
            <Badge tone="outline">Read only</Badge>
          )
        }
      />
      {error ? (
        <ErrorState message={errorMessage(error)} onRetry={onRetry} className="m-5" />
      ) : (
        <DataTable
          data={documents ?? []}
          columns={columns}
          caption={`Documents for ${subjectLabel}`}
          getRowId={(d) => d.id}
          loading={isLoading}
          pageSize={10}
          initialSorting={[{ id: 'uploadedAt', desc: true }]}
          emptyTitle="No documents uploaded"
          emptyDescription={canUpload ? 'Upload licence discs, cover notes, certificates and receipts here.' : undefined}
        />
      )}
      <UploadDocumentModal
        open={open}
        onClose={() => setOpen(false)}
        subjectLabel={subjectLabel}
        vehicleId={vehicleId}
        driverId={driverId}
        categories={categories}
      />
    </Card>
  );
}
