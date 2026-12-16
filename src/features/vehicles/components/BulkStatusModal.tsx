import { useEffect, useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/forms/FormField';
import { Select } from '@/components/forms/Select';
import { useToast } from '@/components/feedback/ToastProvider';
import { useBulkVehicleStatus } from '@/hooks/useFleetQueries';
import { OPERATIONAL_STATUS_LABEL } from '@/constants/labels';
import type { OperationalStatus } from '@/types/compliance';
import { errorMessage } from '@/services/api/errors';

export function BulkStatusModal({ ids, open, onClose, onDone }: { ids: string[]; open: boolean; onClose: () => void; onDone: () => void }) {
  const [status, setStatus] = useState<OperationalStatus>('in_operation');
  const mutation = useBulkVehicleStatus();
  const { notify } = useToast();

  useEffect(() => {
    if (open) mutation.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const submit = async () => {
    try {
      await mutation.mutateAsync({ ids, status });
      notify({ tone: 'success', title: 'Operational status updated', description: `${ids.length} vehicle${ids.length > 1 ? 's' : ''} set to ${OPERATIONAL_STATUS_LABEL[status].toLowerCase()}.` });
      onDone();
      onClose();
    } catch {
      /* shown below */
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      title="Change operational status"
      description={`Applies to ${ids.length} selected vehicle${ids.length > 1 ? 's' : ''}.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} loading={mutation.isPending}>
            Apply
          </Button>
        </>
      }
    >
      <FormField label="New status">
        {(f) => (
          <Select
            id={f.id}
            value={status}
            onChange={(e) => setStatus(e.target.value as OperationalStatus)}
            options={Object.entries(OPERATIONAL_STATUS_LABEL).map(([value, label]) => ({ value, label }))}
          />
        )}
      </FormField>
      {mutation.error && (
        <p role="alert" className="mt-3 text-xs font-medium text-danger-text">
          {errorMessage(mutation.error)}
        </p>
      )}
    </Modal>
  );
}
