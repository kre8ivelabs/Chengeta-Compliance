import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/feedback/ToastProvider';
import { useFleetImport, useImportHistory } from '@/hooks/useCommercialQueries';
import { Select } from '@/components/forms/Select';
import { onboardingService } from '@/services/commercialService';
import { useOrgId } from '@/hooks/useFleetQueries';
import { formatDateTime } from '@/utils/format';
import { errorMessage } from '@/services/api/errors';
import { csvHeaders, DRIVER_COLUMNS, failedRowsCsv, importTemplate, IMPORT_MAX_ROWS, suggestMapping, VEHICLE_COLUMNS, VEHICLE_REQUIRED, DRIVER_REQUIRED } from '@/domain/fleetImport';
import type { FleetImportResult, FleetImportRow, ImportColumnMapping, ImportKind, ImportRowStatus } from '@/types/commercial';

const TONE: Record<ImportRowStatus, 'success' | 'warning' | 'danger'> = { valid: 'success', duplicate: 'warning', invalid: 'danger' };
const STATUS: Record<ImportRowStatus, string> = { valid: 'Ready', duplicate: 'Duplicate', invalid: 'Needs fixing' };
const NOUN: Record<ImportKind, [string, string]> = { vehicles: ['vehicle', 'vehicles'], drivers: ['driver', 'drivers'] };

function downloadCsv(name: string, text: string) {
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
const downloadTemplate = (kind: ImportKind) => downloadCsv(`chengeta-${kind}-template.csv`, importTemplate(kind));
const downloadFailed = (kind: ImportKind, rows: FleetImportRow[], stem: string) => downloadCsv(`${stem.replace(/\.csv$/i, '')}-not-imported.csv`, failedRowsCsv(kind, rows));

/**
 * Validates a CSV file first (nothing is created), shows every row's outcome,
 * then imports only the rows marked ready. Duplicates and invalid rows are
 * listed, never silently dropped.
 */
export function CsvImportPanel({ kind, onImported }: { kind: ImportKind; onImported?: (r: FleetImportResult) => void }) {
  const run = useFleetImport();
  const { notify } = useToast();
  const qc = useQueryClient();
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [headers, setHeaders] = useState<string[]>([]);
  const [mapping, setMapping] = useState<ImportColumnMapping>({});
  const [preview, setPreview] = useState<FleetImportResult | null>(null);
  const [done, setDone] = useState<FleetImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [one, many] = NOUN[kind];
  const required: readonly string[] = kind === 'vehicles' ? VEHICLE_REQUIRED : DRIVER_REQUIRED;
  const columns: readonly string[] = kind === 'vehicles' ? VEHICLE_COLUMNS : DRIVER_COLUMNS;

  const check = async (f: File) => {
    setError(null);
    setPreview(null);
    setDone(null);
    if (!/\.csv$/i.test(f.name)) {
      setError('Choose a .csv file. Save spreadsheets as “CSV UTF-8” first.');
      return;
    }
    const text = await f.text();
    const hs = csvHeaders(text);
    const suggested = suggestMapping(hs, kind);
    setFile({ name: f.name, text });
    setHeaders(hs);
    setMapping(suggested);
    await validate(text, f.name, suggested);
  };
  const validate = async (text: string, name: string, m: ImportColumnMapping) => {
    setError(null);
    setPreview(null);
    try {
      setPreview(await run.mutateAsync({ kind, csv: text, dryRun: true, fileName: name, mapping: m }));
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const commit = async () => {
    if (!file) return;
    setError(null);
    try {
      const r = await run.mutateAsync({ kind, csv: file.text, dryRun: false, fileName: file.name, mapping });
      await qc.invalidateQueries({ queryKey: ['imports'] });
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
      {file && headers.length > 0 && !done && (
        <details className="rounded-md border border-line px-3 py-2" open={columns.some((c) => required.includes(c) && !mapping[c])}>
          <summary className="cursor-pointer font-medium text-ink">Match your columns ({Object.values(mapping).filter(Boolean).length} of {columns.length} matched)</summary>
          <p className="mt-1 text-xs text-ink-secondary">Choose which column in your file holds each field. Columns marked * are required.</p>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {columns.map((c) => (
              <label key={c} className="flex items-center justify-between gap-2 text-xs">
                <span className="font-mono text-ink">
                  {c}
                  {required.includes(c) && ' *'}
                </span>
                <Select
                  aria-label={`Column for ${c}`}
                  size="sm"
                  className="w-48"
                  value={mapping[c] ?? ''}
                  onChange={(e) => {
                    // One file column feeds one field: choosing it here clears it elsewhere.
                    const v = e.target.value;
                    const next = Object.fromEntries(Object.entries(mapping).map(([k, h]) => [k, v && h === v ? '' : h]));
                    setMapping({ ...next, [c]: v });
                  }}
                  options={[{ value: '', label: 'Not in my file' }, ...headers.map((h) => ({ value: h, label: h }))]}
                />
              </label>
            ))}
          </div>
          <Button size="sm" variant="secondary" className="mt-2" loading={run.isPending} onClick={() => void validate(file.text, file.name, mapping)}>
            Check again with these columns
          </Button>
        </details>
      )}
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
          <div className="flex flex-wrap gap-2">
            {preview && (
              <Button size="sm" disabled={preview.counts.valid === 0} loading={run.isPending} onClick={() => void commit()}>
                Import {preview.counts.valid} {preview.counts.valid === 1 ? one : many}
              </Button>
            )}
            {result.counts.duplicate + result.counts.invalid > 0 && (
              <Button size="sm" variant="ghost" onClick={() => downloadFailed(kind, result.rows, file?.name ?? kind)}>
                Download rows not imported (CSV)
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** Committed imports for this organisation, with the rows that were not imported. */
export function ImportHistory({ kind }: { kind: ImportKind }) {
  const history = useImportHistory(kind);
  const org = useOrgId();
  const [error, setError] = useState<string | null>(null);
  if (!history.data?.length) return null;
  const download = async (id: string, fileName: string) => {
    setError(null);
    try {
      const b = await onboardingService.importBatch(org, id);
      downloadFailed(kind, b.failedRows, fileName);
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <div className="space-y-1 text-xs">
      <p className="font-medium text-ink">Earlier {NOUN[kind][1]} imports</p>
      <ul className="divide-y divide-line rounded-md border border-line">
        {history.data.slice(0, 10).map((b) => (
          <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5">
            <span className="text-ink-secondary">
              {formatDateTime(b.createdAt)} · {b.fileName} · {b.createdBy} · <span className="text-ink">{b.created} imported</span>, {b.duplicates} duplicate, {b.invalid} not valid
            </span>
            {b.duplicates + b.invalid > 0 && (
              <Button size="sm" variant="ghost" onClick={() => void download(b.id, b.fileName)}>
                Rows not imported
              </Button>
            )}
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="text-danger-text">
          {error}
        </p>
      )}
    </div>
  );
}

export function CsvImportModal({ kind, open, onClose }: { kind: ImportKind; open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} size="lg" title={`Import ${NOUN[kind][1]} from CSV`}>
      <div className="space-y-4">
        <CsvImportPanel kind={kind} />
        <ImportHistory kind={kind} />
      </div>
    </Modal>
  );
}
