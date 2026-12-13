import { useCallback, useState } from 'react';
import type { UploadItem } from '@/components/forms/FileUpload';
import type { DocumentCategory } from '@/types/records';
import { errorMessage } from '@/services/api/errors';
import { useUploadDocument } from './useFleetQueries';

interface UploadTarget {
  category: DocumentCategory;
  vehicleId?: string | null;
  driverId?: string | null;
  recordId?: string | null;
  expiryDate?: string | null;
}

let seq = 0;

/** Holds a queue of selected files and uploads them one by one with progress. */
export function useDocumentUploads() {
  const [items, setItems] = useState<UploadItem[]>([]);
  const [rejected, setRejected] = useState<string[]>([]);
  const upload = useUploadDocument();

  const patch = (key: string, p: Partial<UploadItem>) => setItems((list) => list.map((i) => (i.key === key ? { ...i, ...p } : i)));

  const add = useCallback((files: File[], errors: string[]) => {
    setRejected(errors);
    setItems((list) => [...list, ...files.map((file) => ({ key: `f${++seq}`, file, state: 'queued' as const, progress: 0 }))]);
  }, []);

  const remove = useCallback((key: string) => setItems((list) => list.filter((i) => i.key !== key)), []);

  const reset = useCallback(() => {
    setItems([]);
    setRejected([]);
  }, []);

  /** Uploads all queued files. Resolves with the ids of uploaded documents; throws if any failed. */
  const uploadAll = async (target: UploadTarget): Promise<string[]> => {
    const ids: string[] = [];
    let failed = 0;
    for (const item of items) {
      if (item.state === 'done') continue;
      patch(item.key, { state: 'uploading', progress: 0, error: undefined });
      try {
        const doc = await upload.mutateAsync({
          input: {
            file: item.file,
            category: target.category,
            vehicleId: target.vehicleId ?? undefined,
            driverId: target.driverId ?? undefined,
            recordId: target.recordId ?? undefined,
            expiryDate: target.expiryDate ?? undefined,
          },
          onProgress: (progress) => patch(item.key, { progress }),
        });
        ids.push(doc.id);
        patch(item.key, { state: 'done', progress: 100 });
      } catch (err) {
        failed++;
        patch(item.key, { state: 'error', error: errorMessage(err) });
      }
    }
    if (failed) throw new Error(`${failed} file${failed > 1 ? 's' : ''} could not be uploaded.`);
    return ids;
  };

  return { items, rejected, add, remove, reset, uploadAll, uploading: items.some((i) => i.state === 'uploading') };
}
