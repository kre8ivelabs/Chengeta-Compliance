/** Accepted upload formats. The backend re-validates type (by content) and size. */
export const ACCEPTED_DOCUMENT_TYPES: Record<string, string[]> = {
  'application/pdf': ['.pdf'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
};

export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;

export const ACCEPT_ATTRIBUTE = Object.entries(ACCEPTED_DOCUMENT_TYPES)
  .flatMap(([mime, exts]) => [mime, ...exts])
  .join(',');

export const ACCEPTED_LABEL = 'PDF, JPG, PNG, DOCX or XLSX up to 10 MB';

export function validateDocumentFile(file: File): string | null {
  const ext = `.${file.name.split('.').pop()?.toLowerCase() ?? ''}`;
  const allowedExt = Object.values(ACCEPTED_DOCUMENT_TYPES).flat();
  if (!allowedExt.includes(ext) || (file.type && !(file.type in ACCEPTED_DOCUMENT_TYPES))) {
    return `${file.name}: this file type is not supported. Use ${ACCEPTED_LABEL}.`;
  }
  if (file.size > MAX_DOCUMENT_BYTES) return `${file.name}: the file is larger than 10 MB.`;
  if (file.size === 0) return `${file.name}: the file is empty.`;
  return null;
}
