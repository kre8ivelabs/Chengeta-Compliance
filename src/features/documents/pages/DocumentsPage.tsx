import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import type { ColumnDef } from '@tanstack/react-table';
import { Download, FileText, ShieldCheck, Trash2, Upload } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { StatTile } from '@/components/ui/StatTile';
import { ErrorState } from '@/components/ui/ErrorState';
import { DemoDataBadge } from '@/components/ui/DemoDataBadge';
import { DataTable } from '@/components/tables/DataTable';
import { FilterBar } from '@/components/tables/FilterBar';
import { SearchInput } from '@/components/forms/SearchInput';
import { Select } from '@/components/forms/Select';
import { FormField } from '@/components/forms/FormField';
import { Textarea } from '@/components/forms/Textarea';
import { useToast } from '@/components/feedback/ToastProvider';
import { useDeleteDocument, useDocumentDownload, useDocuments, useDrivers, useReviewDocument, useVehicles } from '@/hooks/useFleetQueries';
import { usePermission } from '@/hooks/usePermission';
import { DOCUMENT_CATEGORY_LABEL, VERIFICATION_LABEL } from '@/constants/labels';
import { ROUTES } from '@/constants/routes';
import type { VerificationStatus } from '@/types/compliance';
import type { DocumentCategory, DocumentMeta } from '@/types/records';
import { errorMessage } from '@/services/api/errors';
import { formatDate, formatDateTime } from '@/utils/format';
import { UploadDocumentModal } from '../components/UploadDocumentModal';
import { RegulatoryNotice } from '@/features/operations/components/RegulatoryNotice';

const REVIEW_TONE: Record<VerificationStatus, BadgeTone> = { verified: 'success', pending: 'neutral', rejected: 'danger' };
const SCAN_LABEL: Record<DocumentMeta['scanStatus'], string> = { clean: 'Scanned clean', pending: 'Scan pending', not_configured: 'No scanner configured', infected: 'Blocked by scan' };
const ALL_CATEGORIES = Object.keys(DOCUMENT_CATEGORY_LABEL) as DocumentCategory[];

interface Row extends DocumentMeta {
  subject: string;
  subjectHref: string | null;
  expired: boolean;
}

function ReviewModal({ doc, onClose }: { doc: Row | null; onClose: () => void }) {
  const review = useReviewDocument();
  const { notify } = useToast();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  if (!doc) return null;
  const decide = async (decision: 'verified' | 'rejected') => {
    setError(null);
    if (decision === 'rejected' && reason.trim().length < 5) return setError('Give a reason for rejecting (at least 5 characters).');
    try {
      await review.mutateAsync({ documentId: doc.id, decision, reason: decision === 'rejected' ? reason.trim() : undefined });
      notify({ tone: decision === 'verified' ? 'success' : 'warning', title: decision === 'verified' ? 'Document verified' : 'Document rejected', description: doc.recordId ? 'The decision also applies to the compliance record it supports.' : doc.name });
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Review document"
      description={`${doc.name} · ${doc.subject}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" disabled={review.isPending} onClick={() => void decide('rejected')}>
            Reject
          </Button>
          <Button loading={review.isPending} onClick={() => void decide('verified')}>
            Mark verified
          </Button>
        </>
      }
    >
      {doc.recordId && <p className="mb-3 text-xs text-ink-secondary">This document supports a compliance record. Your decision is applied to the record and all of its documents.</p>}
      <FormField label="Reason (required to reject)" error={error ?? undefined}>
        {(ids) => <Textarea id={ids.id} invalid={ids.invalid} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />}
      </FormField>
    </Modal>
  );
}

function DeleteModal({ doc, onClose }: { doc: Row | null; onClose: () => void }) {
  const del = useDeleteDocument();
  const { notify } = useToast();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  if (!doc) return null;
  const submit = async () => {
    setError(null);
    if (reason.trim().length < 3) return setError('Give a reason.');
    try {
      await del.mutateAsync({ documentId: doc.id, reason: reason.trim() });
      notify({ tone: 'success', title: 'Document deleted', description: 'It is hidden from users and kept under the retention policy for audit.' });
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Delete document"
      description={doc.name}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" loading={del.isPending} onClick={() => void submit()}>
            Delete
          </Button>
        </>
      }
    >
      <p className="mb-3 text-xs text-ink-secondary">The file is removed from view but retained under your retention policy. The deletion is recorded in the audit log.</p>
      <FormField label="Reason" required error={error ?? undefined}>
        {(ids) => <Textarea id={ids.id} invalid={ids.invalid} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />}
      </FormField>
    </Modal>
  );
}

export default function DocumentsPage() {
  const docs = useDocuments();
  const vehicles = useVehicles();
  const drivers = useDrivers();
  const download = useDocumentDownload();
  const canVerify = usePermission('compliance:verify');
  const canDelete = usePermission('documents:delete');
  const canUpload = usePermission('documents:upload');
  const { notify } = useToast();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [review, setReview] = useState<VerificationStatus | ''>('');
  const [subjectType, setSubjectType] = useState('');
  const [reviewing, setReviewing] = useState<Row | null>(null);
  const [deleting, setDeleting] = useState<Row | null>(null);
  const [uploading, setUploading] = useState(false);
  const today = new Date().toISOString().slice(0, 10);

  const rows = useMemo<Row[]>(() => {
    const vById = new Map((vehicles.data ?? []).map((v) => [v.id, v]));
    const dById = new Map((drivers.data ?? []).map((d) => [d.id, d]));
    return (docs.data ?? []).map((d) => {
      const v = d.vehicleId ? vById.get(d.vehicleId) : undefined;
      const dr = d.driverId ? dById.get(d.driverId) : undefined;
      return {
        ...d,
        subject: v ? `${v.fleetNumber} · ${v.registration}` : dr ? dr.fullName : 'Organisation',
        subjectHref: v ? `${ROUTES.vehicles}/${v.id}?tab=documents` : dr ? `${ROUTES.drivers}/${dr.id}?tab=documents` : null,
        expired: !!d.expiryDate && d.expiryDate < today,
      };
    });
  }, [docs.data, vehicles.data, drivers.data, today]);

  const filtered = rows.filter(
    (r) =>
      (!category || r.category === category) &&
      (!review || r.reviewStatus === review) &&
      (!subjectType || (subjectType === 'vehicle' ? !!r.vehicleId : subjectType === 'driver' ? !!r.driverId : !r.vehicleId && !r.driverId)) &&
      (!search || [r.name, r.subject, r.uploadedBy].some((s) => s.toLowerCase().includes(search.toLowerCase()))),
  );

  const open = async (doc: Row) => {
    try {
      const url = await download.mutateAsync(doc.id);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      notify({ tone: 'info', title: 'File not available', description: errorMessage(err) });
    }
  };

  const columns: ColumnDef<Row>[] = [
    {
      accessorKey: 'name',
      header: 'Document',
      cell: ({ row }) => (
        <div className="flex min-w-[13rem] items-center gap-2.5">
          <FileText className="h-4 w-4 shrink-0 text-ink-secondary" aria-hidden />
          <div className="min-w-0">
            <p className="truncate font-medium text-ink">{row.original.name}</p>
            <p className="text-2xs text-ink-secondary">
              {DOCUMENT_CATEGORY_LABEL[row.original.category]}
              {row.original.version > 1 ? ` · v${row.original.version}` : ''}
            </p>
          </div>
        </div>
      ),
    },
    {
      accessorKey: 'subject',
      header: 'Belongs to',
      cell: ({ row }) =>
        row.original.subjectHref ? (
          <Link to={row.original.subjectHref} className="text-brand hover:underline">
            {row.original.subject}
          </Link>
        ) : (
          row.original.subject
        ),
    },
    { accessorKey: 'uploadedAt', header: 'Uploaded', meta: { className: 'hidden lg:table-cell' }, cell: ({ row }) => <div className="whitespace-nowrap">{formatDateTime(row.original.uploadedAt)}<span className="block text-2xs text-ink-secondary">{row.original.uploadedBy}</span></div> },
    { id: 'expiry', accessorFn: (r) => r.expiryDate ?? '', header: 'Expiry', meta: { className: 'hidden md:table-cell' }, cell: ({ row }) => (row.original.expiryDate ? <span className={row.original.expired ? 'text-danger-text' : ''}>{formatDate(row.original.expiryDate)}</span> : '—') },
    {
      accessorKey: 'reviewStatus',
      header: 'Review',
      cell: ({ row }) => (
        <div className="flex flex-wrap gap-1">
          <Badge tone={REVIEW_TONE[row.original.reviewStatus]}>{row.original.reviewStatus === 'pending' ? 'Uploaded, not verified' : VERIFICATION_LABEL[row.original.reviewStatus]}</Badge>
          {row.original.expired && <Badge tone="danger">Expired</Badge>}
        </div>
      ),
    },
    { accessorKey: 'scanStatus', header: 'Scan', meta: { className: 'hidden xl:table-cell' }, cell: ({ row }) => <span className="text-2xs text-ink-secondary">{SCAN_LABEL[row.original.scanStatus]}</span> },
    {
      id: 'actions',
      header: '',
      enableSorting: false,
      meta: { align: 'right' },
      cell: ({ row }) => (
        <div className="flex justify-end gap-1">
          {canVerify && row.original.reviewStatus === 'pending' && (
            <Button size="sm" variant="secondary" leadingIcon={<ShieldCheck className="h-3.5 w-3.5" />} onClick={() => setReviewing(row.original)} aria-label={`Review ${row.original.name}`}>
              Review
            </Button>
          )}
          <Button size="icon-sm" variant="ghost" aria-label={`Download ${row.original.name}`} onClick={() => void open(row.original)}>
            <Download className="h-3.5 w-3.5" />
          </Button>
          {canDelete && (
            <Button size="icon-sm" variant="ghost" aria-label={`Delete ${row.original.name}`} onClick={() => setDeleting(row.original)}>
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      ),
    },
  ];

  const count = (s: VerificationStatus) => rows.filter((r) => r.reviewStatus === s).length;
  if (docs.error) return <ErrorState message={errorMessage(docs.error)} onRetry={() => docs.refetch()} />;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Document Centre"
        eyebrow={<DemoDataBadge />}
        description="Every document uploaded for your fleet, drivers and organisation, with its review state."
        actions={
          canUpload && (
            <Button leadingIcon={<Upload className="h-4 w-4" />} onClick={() => setUploading(true)}>
              Upload organisation document
            </Button>
          )
        }
      />
      <RegulatoryNotice>
        Files are held in private storage and opened through short-lived, access-checked links; every download is recorded. Uploading does not make a requirement compliant: a document counts only once someone with verification rights has checked it.
      </RegulatoryNotice>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Documents" value={rows.length} onClick={() => setReview('')} active={!review} />
        <StatTile label="Uploaded, not verified" value={count('pending')} tone="neutral" onClick={() => setReview('pending')} active={review === 'pending'} />
        <StatTile label="Verified" value={count('verified')} tone="success" onClick={() => setReview('verified')} active={review === 'verified'} />
        <StatTile label="Rejected" value={count('rejected')} tone="danger" onClick={() => setReview('rejected')} active={review === 'rejected'} />
      </div>
      <Card>
        <FilterBar
          canClear={!!(search || category || review || subjectType)}
          onClear={() => {
            setSearch('');
            setCategory('');
            setReview('');
            setSubjectType('');
          }}
          resultLabel={`${filtered.length} of ${rows.length} documents`}
        >
          <SearchInput value={search} onChange={setSearch} label="Search documents" placeholder="File name, vehicle, driver, uploader…" className="w-full sm:w-72" />
          <Select size="sm" aria-label="Filter by type" value={category} onChange={(e) => setCategory(e.target.value)} placeholder="All document types" options={ALL_CATEGORIES.map((c) => ({ value: c, label: DOCUMENT_CATEGORY_LABEL[c] }))} />
          <Select size="sm" aria-label="Filter by owner" value={subjectType} onChange={(e) => setSubjectType(e.target.value)} placeholder="Vehicles, drivers and organisation" options={[{ value: 'vehicle', label: 'Vehicles' }, { value: 'driver', label: 'Drivers' }, { value: 'organisation', label: 'Organisation' }]} />
          <Select size="sm" aria-label="Filter by review" value={review} onChange={(e) => setReview(e.target.value as VerificationStatus | '')} placeholder="Any review state" options={[{ value: 'pending', label: 'Uploaded, not verified' }, { value: 'verified', label: 'Verified' }, { value: 'rejected', label: 'Rejected' }]} />
        </FilterBar>
        <DataTable data={filtered} columns={columns} loading={docs.isLoading} caption="Document register" getRowId={(r) => r.id} initialSorting={[{ id: 'uploadedAt', desc: true }]} emptyTitle="No documents match these filters" />
      </Card>
      <ReviewModal key={reviewing?.id ?? 'r'} doc={reviewing} onClose={() => setReviewing(null)} />
      <DeleteModal key={deleting?.id ?? 'd'} doc={deleting} onClose={() => setDeleting(null)} />
      <UploadDocumentModal open={uploading} onClose={() => setUploading(false)} subjectLabel="your organisation" categories={['permit', 'insurance_policy', 'payment_receipt', 'vehicle_record', 'other']} />
    </div>
  );
}
