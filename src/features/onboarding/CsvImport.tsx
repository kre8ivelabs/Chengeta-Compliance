import { useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/feedback/ToastProvider';
import { useFleetImport } from '@/hooks/useCommercialQueries';
import { errorMessage } from '@/services/api/errors';
import { importTemplate, IMPORT_MAX_ROWS, VEHICLE_REQUIRED, DRIVER_REQUIRED } from '@/domain/fleetImport';
import type { FleetImportResult, ImportKind, ImportRowStatus } from '@/types/commercial';

const TONE: Record<ImportRowStatus, 'success' | 'warning' | 'danger'> = { valid: 'success', duplicate: 'warning', invalid: 'danger' };
const STATUS: Record<ImportRowStatus, string> = { valid: 'Ready', duplicate: 'Duplicate', invalid: 'Needs fixing' };
const NOUN: Record<ImportKind, [string, string]> = { vehicles: ['vehicle', 'vehicles'], drivers: ['driver', 'drivers'] };

function downloadTemplate(kind: ImportKind) {
  const blob = new Blob([importTemplate(kind)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `chengeta-${kind}-template.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Validates a CSV file first (nothing is created), shows every row's outcome,
 * then imports only the rows marked ready. Duplicates and invalid rows are
 * listed, never silently dropped.
 */
export function CsvImportPanel({ kind, onImported }: { kind: ImportKind; onImported?: (r: FleetImportResult) => void }) {
  const run = useFleetImport();
  const { notify } = useToast();
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [preview, setPreview] = useState<FleetImportResult | null>(null);
  const [done, setDone] = useState<FleetImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [one, many] = NOUN[kind];
  const required = kind === 'vehicles' ? VEHICLE_REQUIRED : DRIVER_REQUIRED;

  const check = async (f: File) => {
    setError(null);
    setPreview(null);
    setDone(null);
    if (!/\.csv$/i.test(f.name)) {
      setError('Choose a .csv file. Save spreadsheets as “CSV UTF-8” first.');
      return;
    }
    const text = await f.text();
    setFile({ name: f.name, text });
    try {
      setPreview(await run.mutateAsync({ kind, csv: text, dryRun: true }));
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const commit = async () => {
    if (!file) return;
    setError(null);
    try {
      const r = await run.mutateAsync({ kind, csv: file.text, dryRun: false });
      setDone(r);
      setPreview(null);
      notify({ tone: 'success', title: `${r.created} ${r.created === 1 ? one : many} imported`, description: r.rows.length - r.created ? `${r.rows.length - r.created} row(s) were not imported; see the list.` : undefined });
      onImported?.(r);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const result = done ?? preview;
  return (
    <div className="space-y-3 text-sm">
      <p className="text-ink-secondary">
        Required columns: <span className="font-mono text-xs">{required.join(', ')}</span>. Up to {IMPORT_MAX_ROWS.toLocaleString()} rows per file. Each row is checked first; nothing is created until you confirm.
        {kind === 'drivers' && ' Licence and certificate dates create records marked pending verification.'}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" variant="secondary" onClick={() => downloadTemplate(kind)}>
          Download template
        </Button>
        <label className="text-sm">
          <span className="sr-only">Choose {many} CSV file</span>
          <input
            type="file"
            accept=".csv,text/csv"
            aria-label={`Choose ${many} CSV file`}
            className="block text-sm text-ink-secondary file:mr-3 file:rounded-md file:border file:border-line file:bg-white file:px-3 file:py-1.5 file:text-sm"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void check(f);
              e.target.value = '';
            }}
          />
        </label>
        {run.isPending && <span className="text-ink-muted">Checking…</span>}
      </div>
      {error && (
        <p role="alert" className="font-medium text-danger-text">
          {error}
        </p>
      )}
      {result && (
        <div className="space-y-2">
          <p className="flex flex-wrap items-center gap-2" aria-live="polite">
            <span className="font-medium text-ink">{file?.name}:</span>
            <Badge tone="success">{result.counts.valid} ready</Badge>
            <Badge tone="warning">{result.counts.duplicate} duplicate</Badge>
            <Badge tone="danger">{result.counts.invalid} need fixing</Badge>
            {done && <span className="text-success-text">Imported {done.created}.</span>}
          </p>
          <div className="max-h-64 overflow-auto rounded-md border border-line">
            <table className="w-full text-left text-xs">
              <caption className="sr-only">Rows in the file</caption>
              <thead className="sticky top-0 bg-workspace text-ink-secondary">
                <tr>
                  <th scope="col" className="px-3 py-2">Line</th>
                  <th scope="col" className="px-3 py-2">{one[0]!.toUpperCase() + one.slice(1)}</th>
                  <th scope="col" className="px-3 py-2">Status</th>
                  <th scope="col" className="px-3 py-2">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {result.rows.map((r) => (
                  <tr key={r.line}>
                    <td className="px-3 py-1.5 tabular-nums">{r.line}</td>
                    <td className="px-3 py-1.5 text-ink">{r.label}</td>
                    <td className="px-3 py-1.5">
                      <Badge tone={TONE[r.status]}>{done && r.status === 'valid' ? 'Imported' : STATUS[r.status]}</Badge>
                    </td>
                    <td className="px-3 py-1.5 text-ink-secondary">{r.messages.join(' ') || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {preview && (
            <Button size="sm" disabled={preview.counts.valid === 0} loading={run.isPending} onClick={() => void commit()}>
              Import {preview.counts.valid} {preview.counts.valid === 1 ? one : many}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

export function CsvImportModal({ kind, open, onClose }: { kind: ImportKind; open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} size="lg" title={`Import ${NOUN[kind][1]} from CSV`}>
      <CsvImportPanel kind={kind} />
    </Modal>
  );
}
