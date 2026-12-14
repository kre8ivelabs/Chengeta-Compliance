import { useEffect, useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/forms/FormField';
import { Textarea } from '@/components/forms/Textarea';
import { DescriptionList } from '@/components/ui/DescriptionList';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { useToast } from '@/components/feedback/ToastProvider';
import { useVerifyRecord } from '@/hooks/useFleetQueries';
import { COMPLIANCE_CATEGORY_LABEL, VERIFICATION_LABEL } from '@/constants/labels';
import { errorMessage } from '@/services/api/errors';
import type { ComplianceRecordView } from '@/types/records';
import { formatDate } from '@/utils/format';

interface VerifyRecordModalProps {
  record: ComplianceRecordView | null;
  onClose: () => void;
}

/**
 * Verification is a separate, permissioned decision from uploading. A record
 * only counts as compliant once someone with compliance:verify confirms it
 * against the original document. Rejection requires a reason.
 */
export function VerifyRecordModal({ record, onClose }: VerifyRecordModalProps) {
  const verify = useVerifyRecord();
  const { notify } = useToast();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<'verified' | 'rejected' | null>(null);

  useEffect(() => {
    setReason('');
    setError(null);
    setMode(null);
  }, [record?.id]);

  if (!record) return null;
  const label = COMPLIANCE_CATEGORY_LABEL[record.category];

  const submit = async (decision: 'verified' | 'rejected') => {
    setMode(decision);
    if (decision === 'rejected' && reason.trim().length < 5) {
      setError('Give a reason for rejecting this record (at least 5 characters).');
      return;
    }
    setError(null);
    try {
      await verify.mutateAsync({ recordId: record.id, decision, reason: decision === 'rejected' ? reason.trim() : undefined });
      notify({
        tone: decision === 'verified' ? 'success' : 'warning',
        title: decision === 'verified' ? `${label} verified` : `${label} rejected`,
        description: `Reference ${record.reference}`,
      });
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={`Review ${label.toLowerCase()}`}
      description="Compare the captured details with the original document before deciding."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" loading={verify.isPending && mode === 'rejected'} disabled={verify.isPending} onClick={() => void submit('rejected')}>
            Reject
          </Button>
          <Button loading={verify.isPending && mode === 'verified'} disabled={verify.isPending} onClick={() => void submit('verified')}>
            Mark verified
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <DescriptionList
          columns={2}
          items={[
            { label: 'Status', value: <StatusBadge status={record.status} /> },
            { label: 'Issuer', value: record.issuer },
            { label: 'Reference', value: <span className="font-mono">{record.reference}</span> },
            { label: 'Valid from', value: formatDate(record.issueDate) },
            { label: 'Expires', value: formatDate(record.expiryDate) },
            { label: 'Supporting documents', value: record.documentCount === 0 ? 'None uploaded' : String(record.documentCount) },
            { label: 'Verification', value: VERIFICATION_LABEL[record.verification] },
          ]}
        />
        {record.documentCount === 0 && (
          <p className="rounded-md border border-warning/30 bg-warning-soft px-3 py-2 text-xs text-ink">
            No supporting document is on file. Verify only if you have seen the original.
          </p>
        )}
        <FormField label="Reason (required to reject)" error={error ?? undefined}>
          {(ids) => (
            <Textarea
              id={ids.id}
              aria-describedby={ids.describedBy}
              invalid={ids.invalid}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="For example: reference number does not match the certificate."
              maxLength={500}
            />
          )}
        </FormField>
      </div>
    </Modal>
  );
}
