import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { FileDown, FileSpreadsheet, FileText, Lock } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Skeleton';
import { ErrorState } from '@/components/ui/ErrorState';
import { EmptyState } from '@/components/ui/EmptyState';
import { Pagination } from '@/components/ui/Pagination';
import { DemoDataBadge } from '@/components/ui/DemoDataBadge';
import { Input } from '@/components/forms/Input';
import { Select } from '@/components/forms/Select';
import { ScopeFilters, type Scope } from '@/components/filters/ScopeFilters';
import { useToast } from '@/components/feedback/ToastProvider';
import { useAuth } from '@/app/contexts/AuthContext';
import { useIntelligence, useRecordReportExport, useReport } from '@/hooks/useAnalyticsQueries';
import { usePermission } from '@/hooks/usePermission';
import { ROLE_PERMISSIONS } from '@/constants/permissions';
import { REPORTS, type ReportId, type ReportResult } from '@/types/reports';
import { errorMessage } from '@/services/api/errors';
import { addDays, toIsoDate } from '@/utils/dates';
import { formatDateTime } from '@/utils/format';
import { cn } from '@/utils/cn';
import { exportReportCsv, exportReportPdf } from './exportReport';

const PAGE = 20;

function Preview({ r }: { r: ReportResult }) {
  const [page, setPage] = useState(0);
  const pageCount = Math.max(1, Math.ceil(r.rows.length / PAGE));
  const rows = r.rows.slice(page * PAGE, page * PAGE + PAGE);
  return (
    <>
      {r.summary.length > 0 && (
        <dl className="grid grid-cols-2 gap-3 px-5 pb-4 sm:grid-cols-4">
          {r.summary.map((s) => (
            <div key={s.label} className="rounded-lg border border-line px-3 py-2">
              <dt className="text-2xs text-ink-secondary">{s.label}</dt>
              <dd className="text-sm font-semibold tabular-nums text-ink">{s.value}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="relative overflow-x-auto">
        <table className="w-full text-xs">
          <caption className="sr-only">{r.title}</caption>
          <thead className="border-y border-line bg-[#F8FAFD] text-left text-2xs uppercase tracking-wide text-ink-secondary">
            <tr>
              {r.columns.map((c) => (
                <th key={c.key} scope="col" className={cn('whitespace-nowrap px-3 py-2 font-medium first:pl-5 last:pr-5', c.align === 'right' && 'text-right')}>
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((row, i) => (
              <tr key={page * PAGE + i}>
                {row.map((cell, j) => (
                  <td key={j} className={cn('px-3 py-2 first:pl-5 last:pr-5', r.columns[j]?.align === 'right' && 'text-right tabular-nums')}>
                    {cell ?? ''}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {r.rows.length === 0 && <EmptyState title="No rows for these parameters" description="Change the filters or the period." />}
      </div>
      <Pagination className="px-5 py-3" page={page} pageCount={pageCount} pageSize={PAGE} total={r.rows.length} onPageChange={setPage} />
      {r.notes.length > 0 && (
        <ul className="space-y-1 border-t border-line px-5 py-3 text-2xs text-ink-secondary">
          {r.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
    </>
  );
}

export default function ReportsPage() {
  const [params, setParams] = useSearchParams();
  const { user } = useAuth();
  const canExport = usePermission('reports:export');
  const { notify } = useToast();
  const recordExport = useRecordReportExport();
  const available = REPORTS.filter((r) => !r.permission || (user && ROLE_PERMISSIONS[user.role].includes(r.permission)));
  const requested = params.get('report') as ReportId | null;
  const def = available.find((r) => r.id === requested) ?? available[0]!;
  const [scope, setScope] = useState<Scope>({});
  const [from, setFrom] = useState(toIsoDate(addDays(new Date(), -90)));
  const [to, setTo] = useState(toIsoDate(new Date()));
  const [horizon, setHorizon] = useState(30);
  const [busy, setBusy] = useState<'csv' | 'pdf' | null>(null);
  const options = useIntelligence({ months: 3 }).data?.options;

  const reportParams = useMemo(
    () => ({
      ...(def.uses.scope ? scope : {}),
      ...(def.uses.dateRange ? { from, to } : {}),
      ...(def.uses.horizon ? { horizon } : {}),
    }),
    [def, scope, from, to, horizon],
  );
  const q = useReport(def.id, reportParams);
  const report = q.data && q.data.id === def.id ? q.data : undefined;

  const doExport = async (format: 'csv' | 'pdf') => {
    if (!report) return;
    setBusy(format);
    try {
      await recordExport.mutateAsync({ id: report.id, format, rows: report.rows.length });
      if (format === 'csv') exportReportCsv(report);
      else await exportReportPdf(report);
      notify({ tone: 'success', title: `${format.toUpperCase()} exported`, description: `${report.title} · ${report.rows.length} rows. The export is recorded in the audit trail.` });
    } catch (e) {
      notify({ tone: 'error', title: 'Export failed', description: errorMessage(e) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader eyebrow={<DemoDataBadge />} title="Reports & Analytics" description="Compliance, expenditure and audit reports from the records held in CHENGETA, with CSV and PDF export." />
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[18rem_minmax(0,1fr)]">
        <Card aria-label="Report list" className="self-start">
          <CardHeader title="Reports" subtitle={`${available.length} available to your role`} />
          <ul className="px-2 pb-2">
            {available.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={() => setParams({ report: r.id }, { replace: true })}
                  aria-current={r.id === def.id ? 'true' : undefined}
                  className={cn('flex w-full items-start gap-2.5 rounded-md px-3 py-2 text-left transition-colors', r.id === def.id ? 'bg-brand-light' : 'hover:bg-[#F5F8FC]')}
                >
                  <FileText className={cn('mt-0.5 h-4 w-4 shrink-0', r.id === def.id ? 'text-brand' : 'text-ink-muted')} aria-hidden />
                  <span>
                    <span className={cn('block text-sm', r.id === def.id ? 'font-semibold text-brand-deep' : 'text-ink')}>{r.title}</span>
                    <span className="block text-2xs text-ink-secondary">{r.description}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Card>

        <Card aria-label={def.title} className="min-w-0">
          <CardHeader
            title={def.title}
            subtitle={report ? `${report.parameters} · generated ${formatDateTime(report.generatedAt)}` : def.description}
            actions={
              canExport ? (
                <div className="flex gap-2">
                  <Button size="sm" variant="secondary" leadingIcon={<FileSpreadsheet className="h-3.5 w-3.5" />} disabled={!report || !!busy} loading={busy === 'csv'} onClick={() => void doExport('csv')}>
                    Export CSV
                  </Button>
                  <Button size="sm" leadingIcon={<FileDown className="h-3.5 w-3.5" />} disabled={!report || !!busy} loading={busy === 'pdf'} onClick={() => void doExport('pdf')}>
                    Export PDF
                  </Button>
                </div>
              ) : (
                <span className="inline-flex items-center gap-1 text-2xs text-ink-secondary">
                  <Lock className="h-3 w-3" aria-hidden /> Export not available to your role
                </span>
              )
            }
          />
          <CardBody className="flex flex-wrap items-center gap-2 pt-0">
            {def.uses.scope && <ScopeFilters value={scope} onChange={setScope} options={options} />}
            {def.uses.dateRange && (
              <>
                <Input type="date" aria-label="From" className="h-8 w-40 text-xs" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} />
                <Input type="date" aria-label="To" className="h-8 w-40 text-xs" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} />
              </>
            )}
            {def.uses.horizon && (
              <Select
                size="sm"
                aria-label="Horizon"
                className="w-44"
                value={String(horizon)}
                onChange={(e) => setHorizon(Number(e.target.value))}
                options={[30, 60, 90, 180].map((d) => ({ value: String(d), label: `Next ${d} days` }))}
              />
            )}
          </CardBody>
          {q.error ? (
            <ErrorState message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
          ) : !report ? (
            <div className="px-5 pb-5">
              <Skeleton className="h-64 w-full" />
            </div>
          ) : (
            <Preview key={`${report.id}-${report.generatedAt}`} r={report} />
          )}
        </Card>
      </div>
    </div>
  );
}
