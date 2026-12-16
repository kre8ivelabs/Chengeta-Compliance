import { useEffect, useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/forms/FormField';
import { Select } from '@/components/forms/Select';
import { Input } from '@/components/forms/Input';
import { FileUpload } from '@/components/forms/FileUpload';
import { useToast } from '@/components/feedback/ToastProvider';
import { useDocumentUploads } from '@/hooks/useDocumentUploads';
import { DOCUMENT_CATEGORY_LABEL } from '@/constants/labels';
import type { DocumentCategory } from '@/types/records';
import { errorMessage } from '@/services/api/errors';
import { useSettings } from '@/hooks/useOperationsQueries';

interface UploadDocumentModalProps {
  open: boolean;
  onClose: () => void;
  subjectLabel: string;
  vehicleId?: string;
  driverId?: string;
  categories: DocumentCategory[];
}

/** Attach supporting documents to a vehicle or driver file. */
export function UploadDocumentModal({ open, onClose, subjectLabel, vehicleId, driverId, categories: offered }: UploadDocumentModalProps) {
  const { notify } = useToast();
  const settings = useSettings();
  // Types the organisation has switched off are not offered for new uploads. 'other' is always available.
  const disabled = settings.data?.disabledDocumentCategories ?? [];
  const categories = offered.filter((c) => c === 'other' || !disabled.includes(c));
  const uploads = useDocumentUploads();
  const [category, setCategory] = useState<DocumentCategory>(categories[0] ?? 'other');
  const [expiry, setExpiry] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      uploads.reset();
      setCategory(categories[0] ?? 'other');
      setExpiry('');
      setError(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const submit = async () => {
    setError(null);
    if (uploads.items.length === 0) {
      setError('Choose at least one file to upload.');
      return;
    }
    try {
      const ids = await uploads.uploadAll({ category, vehicleId, driverId, expiryDate: expiry || null });
      notify({ tone: 'success', title: `${ids.length} document${ids.length > 1 ? 's' : ''} uploaded`, description: `Attached to ${subjectLabel}.` });
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <Modal
      open={open}
      onClose={uploads.uploading ? () => undefined : onClose}
      title="Upload documents"
      description={`Attach supporting documents to ${subjectLabel}.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={uploads.uploading}>
            Cancel
          </Button>
          <Button onClick={submit} loading={uploads.uploading}>
            Upload
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Document type" required>
            {(ids) => (
              <Select
                {...ids}
                aria-describedby={ids.describedBy}
                value={category}
                onChange={(e) => setCategory(e.target.value as DocumentCategory)}
                options={categories.map((c) => ({ value: c, label: DOCUMENT_CATEGORY_LABEL[c] }))}
              />
            )}
          </FormField>
          <FormField label="Document expiry date" hint="Optional">
            {(ids) => <Input id={ids.id} type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} />}
          </FormField>
        </div>
        <FileUpload items={uploads.items} onAdd={uploads.add} onRemove={uploads.remove} disabled={uploads.uploading} />
        {[...uploads.rejected, ...(error ? [error] : [])].map((m) => (
          <p key={m} role="alert" className="text-xs font-medium text-danger-text">
            {m}
          </p>
        ))}
      </div>
    </Modal>
  );
}
