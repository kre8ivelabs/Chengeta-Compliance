import { useId, useRef, useState, type DragEvent } from 'react';
import { CircleAlert, CircleCheck, FileText, Loader2, UploadCloud, X } from 'lucide-react';
import { ACCEPT_ATTRIBUTE, ACCEPTED_LABEL, validateDocumentFile } from '@/constants/documents';
import { formatBytes } from '@/utils/format';
import { cn } from '@/utils/cn';

export interface UploadItem {
  key: string;
  file: File;
  state: 'queued' | 'uploading' | 'done' | 'error';
  progress: number;
  error?: string;
}

interface FileUploadProps {
  items: UploadItem[];
  onAdd: (files: File[], rejected: string[]) => void;
  onRemove: (key: string) => void;
  multiple?: boolean;
  disabled?: boolean;
  label?: string;
}

/**
 * Drag-and-drop file picker with client-side type and size validation and
 * per-file progress. Validation here is a convenience; the server re-checks.
 */
export function FileUpload({ items, onAdd, onRemove, multiple = true, disabled, label = 'Supporting documents' }: FileUploadProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const accept = (list: FileList | null) => {
    if (!list) return;
    const files = Array.from(list).slice(0, multiple ? undefined : 1);
    const rejected: string[] = [];
    const ok = files.filter((f) => {
      const err = validateDocumentFile(f);
      if (err) rejected.push(err);
      return !err;
    });
    onAdd(ok, rejected);
    if (inputRef.current) inputRef.current.value = '';
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (!disabled) accept(e.dataTransfer.files);
  };

  return (
    <div className="space-y-2">
      <label
        htmlFor={inputId}
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn(
          'flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed px-4 py-5 text-center transition-colors',
          dragging ? 'border-brand-secondary bg-brand-light' : 'border-line-strong bg-workspace hover:border-brand-300 hover:bg-brand-50',
          disabled && 'pointer-events-none opacity-60',
        )}
      >
        <UploadCloud className="h-6 w-6 text-brand" aria-hidden />
        <span className="text-xs text-ink">
          <span className="font-medium text-brand">Choose {multiple ? 'files' : 'a file'}</span> or drag {multiple ? 'them' : 'it'} here
        </span>
        <span className="text-2xs text-ink-secondary">{ACCEPTED_LABEL}</span>
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          className="sr-only"
          accept={ACCEPT_ATTRIBUTE}
          multiple={multiple}
          disabled={disabled}
          aria-label={label}
          onChange={(e) => accept(e.target.files)}
        />
      </label>
      {items.length > 0 && (
        <ul className="space-y-1.5" aria-label="Selected files">
          {items.map((it) => (
            <li key={it.key} className="rounded-md border border-line bg-white px-3 py-2">
              <div className="flex items-center gap-2.5">
                <FileText className="h-4 w-4 shrink-0 text-ink-secondary" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-ink">{it.file.name}</p>
                  <p className="text-2xs text-ink-secondary">
                    {formatBytes(it.file.size)}
                    {it.state === 'uploading' && ` · uploading ${it.progress}%`}
                    {it.state === 'done' && ' · uploaded'}
                  </p>
                </div>
                {it.state === 'uploading' && <Loader2 className="h-4 w-4 animate-spin text-brand" aria-label="Uploading" />}
                {it.state === 'done' && <CircleCheck className="h-4 w-4 text-success" aria-label="Uploaded" />}
                {it.state === 'error' && <CircleAlert className="h-4 w-4 text-danger" aria-label="Upload failed" />}
                {(it.state === 'queued' || it.state === 'error') && (
                  <button
                    type="button"
                    onClick={() => onRemove(it.key)}
                    aria-label={`Remove ${it.file.name}`}
                    className="rounded p-0.5 text-ink-muted hover:bg-workspace hover:text-ink"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              {it.state === 'uploading' && (
                <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-[#E6EDF5]">
                  <div className="h-full rounded-full bg-brand transition-[width]" style={{ width: `${it.progress}%` }} />
                </div>
              )}
              {it.error && <p className="mt-1 text-2xs font-medium text-danger-text">{it.error}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
