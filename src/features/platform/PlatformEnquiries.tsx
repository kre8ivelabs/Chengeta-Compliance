import { useState } from 'react';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { ErrorState } from '@/components/ui/ErrorState';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import { FormField } from '@/components/forms/FormField';
import { Select } from '@/components/forms/Select';
import { Textarea } from '@/components/forms/Textarea';
import { useToast } from '@/components/feedback/ToastProvider';
import { SimpleTable } from '@/features/payments/parts';
import { usePlatformEnquiries, useUpdateEnquiry } from '@/hooks/useEnquiries';
import { errorMessage } from '@/services/api/errors';
import { ENQUIRY_TYPE_LABEL, type EnquiryStatus, type EnquiryView } from '@/types/commercial';
import { formatDateTime } from '@/utils/format';

const STATUS_LABEL: Record<EnquiryStatus, string> = { new: 'New', in_progress: 'In progress', closed: 'Closed' };
const STATUS_TONE = { new: 'brand', in_progress: 'warning', closed: 'neutral' } as const;

/** Enquiries sent through the public website's contact form. */
export function PlatformEnquiries({ canManage }: { canManage: boolean }) {
  const [status, setStatus] = useState<EnquiryStatus | ''>('');
  const list = usePlatformEnquiries(status || undefined);
  const [open, setOpen] = useState<EnquiryView | null>(null);
  if (list.isError) return <ErrorState message={errorMessage(list.error)} onRetry={() => void list.refetch()} />;
  if (!list.data) return <PageSkeleton />;
  return (
    <Card>
      <CardHeader
        title="Website enquiries"
        subtitle="Sent through the contact form on the public website. No email is sent automatically: follow up from here."
        actions={
          <Select
            aria-label="Show"
            size="sm"
            className="w-40"
            value={status}
            onChange={(e) => setStatus(e.target.value as EnquiryStatus | '')}
            options={[{ value: '', label: 'All' }, ...Object.entries(STATUS_LABEL).map(([value, label]) => ({ value, label }))]}
          />
        }
      />
      <CardBody className="p-0">
        <SimpleTable caption="Website enquiries" headers={['Reference', 'From', 'Type', 'Status', 'Received']} empty={list.data.length === 0 && <p className="px-5 py-6 text-sm text-ink-secondary">No enquiries.</p>}>
          {list.data.map((e) => (
            <tr key={e.id}>
              <td className="px-3 py-2.5">
                <button type="button" className="font-medium text-brand-secondary hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-secondary" onClick={() => setOpen(e)}>
                  {e.reference}
                </button>
              </td>
              <td className="px-3 py-2.5">
                <p className="text-ink">{e.fullName}</p>
                <p className="text-xs text-ink-muted">{e.organisation}</p>
              </td>
              <td className="px-3 py-2.5 text-xs text-ink-secondary">{ENQUIRY_TYPE_LABEL[e.type] ?? e.type}</td>
              <td className="px-3 py-2.5">
                <Badge tone={STATUS_TONE[e.status]}>{STATUS_LABEL[e.status]}</Badge>
              </td>
              <td className="px-3 py-2.5 text-xs text-ink-secondary">{formatDateTime(e.createdAt)}</td>
            </tr>
          ))}
        </SimpleTable>
      </CardBody>
      {open && <EnquiryModal e={open} canManage={canManage} onClose={() => setOpen(null)} />}
    </Card>
  );
}

function EnquiryModal({ e, canManage, onClose }: { e: EnquiryView; canManage: boolean; onClose: () => void }) {
  const update = useUpdateEnquiry();
  const toast = useToast();
  const [status, setStatus] = useState<EnquiryStatus>(e.status === 'new' ? 'in_progress' : e.status);
  const [note, setNote] = useState('');
  const save = () =>
    update.mutate(
      { id: e.id, status, note },
      {
        onSuccess: () => {
          toast.notify({ tone: 'success', title: `Enquiry ${e.reference} updated.` });
          onClose();
        },
      },
    );
  return (
    <Modal
      open
      onClose={onClose}
      title={`Enquiry ${e.reference}`}
      description={`${ENQUIRY_TYPE_LABEL[e.type] ?? e.type} · received ${formatDateTime(e.createdAt)}`}
      size="lg"
      footer={
        canManage ? (
          <>
            <Button variant="secondary" onClick={onClose}>Close</Button>
            <Button onClick={save} loading={update.isPending} disabled={note.trim().length < 3}>Save</Button>
          </>
        ) : (
          <Button variant="secondary" onClick={onClose}>Close</Button>
        )
      }
    >
      <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
        {[
          ['Name', e.fullName],
          ['Organisation', e.organisation],
          ['Email', e.email],
          ['Phone', e.phone],
          ...(e.planCode ? [['Plan', e.planCode]] : []),
          ...(e.fleetSize ? [['Fleet size', e.fleetSize]] : []),
        ].map(([k, v]) => (
          <div key={k}>
            <dt className="text-xs text-ink-muted">{k}</dt>
            <dd className="break-words text-ink">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-4 whitespace-pre-wrap rounded-md bg-workspace p-3 text-sm text-ink">{e.message}</p>
      {e.notes.length > 0 && (
        <ol className="mt-4 space-y-2 text-sm">
          {e.notes.map((n, i) => (
            <li key={i} className="border-l-2 border-line pl-3">
              <p className="text-xs text-ink-muted">
                {formatDateTime(n.at)} · {n.by}
                {n.status ? ` · ${STATUS_LABEL[n.status]}` : ''}
              </p>
              <p className="text-ink">{n.text}</p>
            </li>
          ))}
        </ol>
      )}
      {canManage && (
        <div className="mt-5 grid gap-4 sm:grid-cols-[12rem_1fr]">
          <FormField label="Status">
            {(ids) => <Select id={ids.id} value={status} onChange={(ev) => setStatus(ev.target.value as EnquiryStatus)} options={Object.entries(STATUS_LABEL).map(([value, label]) => ({ value, label }))} />}
          </FormField>
          <FormField label="Note" required hint="Recorded with your name." error={update.isError ? errorMessage(update.error) : undefined}>
            {(ids) => <Textarea id={ids.id} aria-describedby={ids.describedBy} rows={3} value={note} onChange={(ev) => setNote(ev.target.value)} />}
          </FormField>
        </div>
      )}
    </Modal>
  );
}
