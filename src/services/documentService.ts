import { env, isDemonstrationMode } from '@/config/env';
import { apiClient } from '@/services/api/client';
import { ApiError } from '@/services/api/errors';
import type { ApiResponse } from '@/types/api';
import type { DocumentMeta, DocumentUploadInput } from '@/types/records';
import { mockDocumentService } from '@/services/mock/fleet.mock';

export interface DocumentService {
  upload(orgId: string, input: DocumentUploadInput, onProgress?: (pct: number) => void): Promise<DocumentMeta>;
  /** Returns a short-lived, access-checked URL. Never a permanent public link. */
  getDownloadUrl(orgId: string, documentId: string): Promise<string>;
}

const httpDocumentService: DocumentService = {
  upload(_orgId, input, onProgress) {
    // XHR rather than fetch so upload progress can be reported.
    return new Promise((resolve, reject) => {
      const form = new FormData();
      form.append('file', input.file);
      form.append('category', input.category);
      if (input.vehicleId) form.append('vehicleId', input.vehicleId);
      if (input.driverId) form.append('driverId', input.driverId);
      if (input.recordId) form.append('recordId', input.recordId);
      if (input.expiryDate) form.append('expiryDate', input.expiryDate);
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${env.apiBaseUrl.replace(/\/$/, '')}/documents`);
      xhr.withCredentials = true;
      xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(Math.round((e.loaded / e.total) * 100));
      xhr.onload = () => {
        try {
          const body = JSON.parse(xhr.responseText);
          if (xhr.status >= 200 && xhr.status < 300) resolve((body as ApiResponse<DocumentMeta>).data);
          else reject(new ApiError(xhr.status, body));
        } catch {
          reject(new ApiError(xhr.status, { code: 'upload_failed', message: 'The upload failed.' }));
        }
      };
      xhr.onerror = () => reject(new ApiError(0, { code: 'network', message: 'The upload failed. Check your connection and try again.' }));
      xhr.send(form);
    });
  },
  getDownloadUrl: async (_orgId, documentId) =>
    (await apiClient.post<ApiResponse<{ url: string }>>(`/documents/${documentId}/download-url`)).data.url,
};

export const documentService: DocumentService = isDemonstrationMode ? mockDocumentService : httpDocumentService;
