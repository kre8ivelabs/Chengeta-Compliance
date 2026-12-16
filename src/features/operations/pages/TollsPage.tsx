import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { ColumnDef } from '@tanstack/react-table';
import { Ban, Check, Download, FileUp, Flag, Plus } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { StatTile } from '@/components/ui/StatTile';
import { Tabs } from '@/components/ui/Tabs';
import { ErrorState } from '@/components/ui/ErrorState';
import { DemoDataBadge } from '@/components/ui/DemoDataBadge';
import { MoneyTotals } from '@/components/ui/MoneyTotals';
import { DataTable } from '@/components/tables/DataTable';
import { FilterBar } from '@/components/tables/FilterBar';
import { SearchInput } from '@/components/forms/SearchInput';
import { Select } from '@/components/forms/Select';
import { FormField } from '@/components/forms/FormField';
import { Textarea } from '@/components/forms/Textarea';
import { useToast } from '@/components/feedback/ToastProvider';
import { useVehicles } from '@/hooks/useFleetQueries';
import { useImportTolls, useReconcileTolls, useRecordRows, useTollAccounts, useTollTransactions } from '@/hooks/useOperationsQueries';
import { usePermission } from '@/hooks/usePermission';
import { useTabParam } from '@/hooks/useTabParam';
import { INTEGRATION_STATUS_LABEL, RECONCILIATION_LABEL, RECONCILIATION_TONE, TRANSACTION_CATEGORY_LABEL, TRANSACTION_SOURCE_LABEL } from '@/constants/operationsLabels';
import { ROUTES } from '@/constants/routes';
import { formatMoney } from '@/domain/money';
import { TOLL_IMPORT_COLUMNS } from '@/domain/tolls';
import { toCsv } from '@/domain/csv';
import type { ImportResult, TollTransactionView } from '@/types/operations';
import { errorMessage } from '@/services/api/errors';
import { downloadCsv } from '@/utils/csv';
import { formatDate } from '@/utils/format';
import { addDays, toIsoDate } from '@/utils/dates';
import { RegulatoryNotice } from '../components/RegulatoryNotice';
import { NewAccountModal, NewTransactionModal, ReconcileNoteModal } from '../components/TollModals';

const TABS = ['transactions', 'reconciliation', 'accounts', 'import'] as const;
const PERIODS = [
  { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 90 days' },
  { value: '365', label: 'Last 12 months' },
];

function txColumns(extra: ColumnDef<TollTransactionView>[] = []): ColumnDef<TollTransactionView>[] {
  return [
    { accessorKey: 'date', header: 'Date', cell: ({ getValue }) => <span className="whitespace-nowrap">{formatDate(getValue<string>())}</span> },
    {
      accessorKey: 'reference',
      header: 'Reference',
      cell: ({ row }) => (
        <div>
          <span className="font-mono text-xs">{row.original.reference}</span>
          <span className="block text-2xs text-ink-secondary">{TRANSACTION_SOURCE_LABEL[row.original.source]}</span>
        </div>
      ),
    },
    { accessorKey: 'location', header: 'Location', meta: { className: 'hidden lg:table-cell' }, cell: ({ row }) => <div className="min-w-[9rem]">{row.original.location}<span className="block text-2xs text-ink-secondary">{TRANSACTION_CATEGORY_LABEL[row.original.category]}</span></div> },
    {
      id: 'vehicle',
      header: 'Vehicle',
      accessorFn: (t) => t.vehicleLabel ?? '',
      cell: ({ row }) => {
        const t = row.original;
        return (
          <div className="min-w-[8rem]">
            {t.vehicleLabel ? (
              <Link to={`${ROUTES.vehicles}/${t.vehicleId}`} className="text-brand hover:underline">
                {t.vehicleLabel}
              </Link>
            ) : (
              <span className="text-ink-muted">No match</span>
            )}
            <span className="block font-mono text-2xs text-ink-secondary">{t.cardNumber ? `Card ${t.cardNumber}` : (t.registration ?? '')}</span>
          </div>
        );
      },
    },
    { id: 'amount', header: 'Amount', accessorFn: (t) => t.amount.amount, meta: { align: 'right' }, cell: ({ row }) => <span className="whitespace-nowrap tabular-nums">{formatMoney(row.original.amount)}</span> },
    ...extra,
  ];
}

function TransactionsTab() {
  const tx = useTollTransactions();
  const accounts = useTollAccounts();
  const canWrite = usePermission('tolls.manage');
  const canExport = usePermission('reports.export');
  const [search, setSearch] = useState('');
  const [account, setAccount] = useState('');
  const [category, setCategory] = useState('');
  const [rec, setRec] = useState('');
  const [period, setPeriod] = useState('90');
  const [creating, setCreating] = useState(false);
  const from = toIsoDate(addDays(new Date(), -Number(period)));
  const rows = useMemo(
    () =>
      (tx.data ?? []).filter(
        (t) =>
          t.date >= from &&
          (!account || t.accountId === account) &&
          (!category || t.category === category) &&
          (!rec || t.reconciliation === rec) &&
          (!search || [t.reference, t.location, t.vehicleLabel ?? '', t.registration ?? '', t.cardNumber ?? ''].some((s) => s.toLowerCase().includes(search.toLowerCase()))),
      ),
    [tx.data, from, account, category, rec, search],
  );
  const spend = rows.filter((t) => t.reconciliation !== 'excluded');
  const columns = useMemo(() => txColumns([{ accessorKey: 'reconciliation', header: 'Reconciliation', cell: ({ row }) => <Badge tone={RECONCILIATION_TONE[row.original.reconciliation]}>{RECONCILIATION_LABEL[row.original.reconciliation]}</Badge> }]), []);
  if (tx.error) return <ErrorState message={errorMessage(tx.error)} onRetry={() => tx.refetch()} />;
  return (
    <div className="space-y-4">
      <div className="grid gap-3 lg:grid-cols-3">
        <StatTile label="Recorded expenditure" value={<MoneyTotals items={spend.map((t) => t.amount)} className="[&>span]:text-xl" />} caption={`${PERIODS.find((p) => p.value === period)?.label}, excluding excluded items`} />
        <StatTile label="Transactions" value={rows.length} caption="Matching the filters" />
        <StatTile label="Awaiting reconciliation" value={rows.filter((t) => t.reconciliation === 'unmatched').length} tone="warning" caption="Confirm or resolve each one" onClick={() => setRec(rec === 'unmatched' ? '' : 'unmatched')} active={rec === 'unmatched'} />
      </div>
      <Card>
        <FilterBar
          canClear={!!(search || account || category || rec || period !== '90')}
          onClear={() => {
            setSearch('');
            setAccount('');
            setCategory('');
            setRec('');
            setPeriod('90');
          }}
          resultLabel={`${rows.length} transactions`}
        >
          <SearchInput value={search} onChange={setSearch} label="Search transactions" placeholder="Reference, plaza, vehicle…" className="w-full sm:w-60" />
          <Select size="sm" aria-label="Period" value={period} onChange={(e) => setPeriod(e.target.value)} options={PERIODS} />
          <Select size="sm" aria-label="Filter by account" value={account} onChange={(e) => setAccount(e.target.value)} placeholder="All accounts" options={(accounts.data ?? []).map((a) => ({ value: a.id, label: a.label }))} />
          <Select size="sm" aria-label="Filter by category" value={category} onChange={(e) => setCategory(e.target.value)} placeholder="All categories" options={Object.entries(TRANSACTION_CATEGORY_LABEL).map(([value, label]) => ({ value, label }))} />
          <Select size="sm" aria-label="Filter by reconciliation" value={rec} onChange={(e) => setRec(e.target.value)} placeholder="Any reconciliation" options={Object.entries(RECONCILIATION_LABEL).map(([value, label]) => ({ value, label }))} />
          {canExport && (
            <Button
              size="sm"
              variant="secondary"
              leadingIcon={<Download className="h-3.5 w-3.5" />}
              disabled={rows.length === 0}
              onClick={() =>
                downloadCsv(
                  `toll-transactions-${toIsoDate(new Date())}.csv`,
                  ['Date', 'Reference', 'Account', 'Location', 'Category', 'Vehicle', 'Registration', 'Card', 'Amount', 'Currency', 'Reconciliation', 'Source'],
                  rows.map((t) => [t.date, t.reference, t.accountLabel, t.location, TRANSACTION_CATEGORY_LABEL[t.category], t.vehicleLabel ?? '', t.registration ?? '', t.cardNumber ?? '', t.amount.amount, t.amount.currency, RECONCILIATION_LABEL[t.reconciliation], TRANSACTION_SOURCE_LABEL[t.source]]),
                )
              }
            >
              Export CSV
            </Button>
          )}
          {canWrite && (
            <Button size="sm" leadingIcon={<Plus className="h-3.5 w-3.5" />} onClick={() => setCreating(true)}>
              Record transaction
            </Button>
          )}
        </FilterBar>
        <DataTable data={rows} columns={columns} loading={tx.isLoading} caption="Toll transactions" getRowId={(t) => t.id} initialSorting={[{ id: 'date', desc: true }]} pageSize={12} emptyTitle="No transactions match these filters" />
      </Card>
      <NewTransactionModal open={creating} onClose={() => setCreating(false)} />
    </div>
  );
}

function ReconciliationTab() {
  const tx = useTollTransactions();
  const vehicles = useVehicles();
  const reconcile = useReconcileTolls();
  const canWrite = usePermission('tolls.manage');
  const { notify } = useToast();
  const [selected, setSelected] = useState<string[]>([]);
  const [noteFor, setNoteFor] = useState<'disputed' | 'excluded' | null>(null);
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const rows = useMemo(() => (tx.data ?? []).filter((t) => t.reconciliation === 'unmatched'), [tx.data]);
  const resolved = (tx.data ?? []).filter((t) => t.reconciliation === 'disputed');

  const match = async (ids: string[], vehicleId?: string) => {
    setError(null);
    try {
      const n = await reconcile.mutateAsync({ ids, status: 'matched', vehicleId });
      notify({ tone: 'success', title: `${n} transaction${n === 1 ? '' : 's'} matched` });
      setSelected([]);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const columns = useMemo(
    () =>
      txColumns([
        {
          id: 'resolve',
          header: 'Resolve',
          enableSorting: false,
          cell: ({ row }) => {
            const t = row.original;
            if (!canWrite) return null;
            if (t.vehicleId)
              return (
                <Button size="sm" variant="secondary" leadingIcon={<Check className="h-3.5 w-3.5" />} onClick={() => void match([t.id])} aria-label={`Confirm match for ${t.reference}`}>
                  Confirm
                </Button>
              );
            return (
              <div className="flex min-w-[14rem] items-center gap-1.5">
                <Select size="sm" aria-label={`Vehicle for ${t.reference}`} value={choice[t.id] ?? ''} onChange={(e) => setChoice((c) => ({ ...c, [t.id]: e.target.value }))} placeholder="Choose vehicle" options={(vehicles.data ?? []).map((v) => ({ value: v.id, label: `${v.fleetNumber} · ${v.registration}` }))} />
                <Button size="sm" variant="secondary" disabled={!choice[t.id]} onClick={() => void match([t.id], choice[t.id])}>
                  Match
                </Button>
              </div>
            );
          },
        },
      ]),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canWrite, choice, vehicles.data],
  );
  if (tx.error) return <ErrorState message={errorMessage(tx.error)} onRetry={() => tx.refetch()} />;
  const selectedWithMatch = rows.filter((t) => selected.includes(t.id) && t.vehicleId).map((t) => t.id);
  return (
    <div className="space-y-4">
      <RegulatoryNotice>
        CHENGETA suggests a vehicle from the toll card number, then the registration on the transaction. A person confirms each match. Transactions with no suggestion need a vehicle chosen, or can be disputed with the provider or excluded.
      </RegulatoryNotice>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Unmatched" value={rows.length} tone="warning" />
        <StatTile label="With a suggested vehicle" value={rows.filter((t) => t.vehicleId).length} tone="brand" />
        <StatTile label="No suggestion" value={rows.filter((t) => !t.vehicleId).length} tone="danger" />
        <StatTile label="Disputed" value={resolved.length} tone="neutral" />
      </div>
      <Card>
        {canWrite && (
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-3">
            <span className="text-xs text-ink-secondary">{selected.length} selected</span>
            <Button size="sm" variant="secondary" leadingIcon={<Check className="h-3.5 w-3.5" />} disabled={selectedWithMatch.length === 0} loading={reconcile.isPending} onClick={() => void match(selectedWithMatch)}>
              Confirm suggested matches ({selectedWithMatch.length})
            </Button>
            <Button size="sm" variant="secondary" leadingIcon={<Flag className="h-3.5 w-3.5" />} disabled={selected.length === 0} onClick={() => setNoteFor('disputed')}>
              Dispute
            </Button>
            <Button size="sm" variant="secondary" leadingIcon={<Ban className="h-3.5 w-3.5" />} disabled={selected.length === 0} onClick={() => setNoteFor('excluded')}>
              Exclude
            </Button>
            {error && (
              <span role="alert" className="text-xs text-danger-text">
                {error}
              </span>
            )}
          </div>
        )}
        <DataTable data={rows} columns={columns} loading={tx.isLoading} caption="Unmatched toll transactions" getRowId={(t) => t.id} selectedIds={canWrite ? selected : undefined} onSelectedIdsChange={canWrite ? setSelected : undefined} initialSorting={[{ id: 'date', desc: true }]} pageSize={12} emptyTitle="Everything is reconciled" emptyDescription="New and imported transactions appear here until a person confirms them." />
      </Card>
      <ReconcileNoteModal
        key={noteFor ?? 'none'}
        ids={selected}
        status={noteFor}
        onClose={() => {
          setNoteFor(null);
          setSelected([]);
        }}
      />
    </div>
  );
}

function AccountsTab() {
  const accounts = useTollAccounts();
  const tx = useTollTransactions();
  const cards = useRecordRows(['toll_card']);
  const canWrite = usePermission('tolls.manage');
  const [creating, setCreating] = useState(false);
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title="Accounts"
          subtitle="Balances are not shown: CHENGETA has no connection to these accounts, and never estimates a balance."
          actions={
            canWrite && (
              <Button size="sm" leadingIcon={<Plus className="h-3.5 w-3.5" />} onClick={() => setCreating(true)}>
                Add account
              </Button>
            )
          }
        />
        <CardBody>
          <ul className="grid gap-3 md:grid-cols-2">
            {(accounts.data ?? []).map((a) => {
              const rows = (tx.data ?? []).filter((t) => t.accountId === a.id);
              return (
                <li key={a.id} className="rounded-lg border border-line p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-ink">{a.label}</p>
                      <p className="font-mono text-2xs text-ink-secondary">
                        {a.provider} · {a.accountReference}
                      </p>
                    </div>
                    <Badge tone={a.connection === 'connected' ? 'success' : a.connection === 'demonstration' ? 'warning' : 'outline'}>{a.connection === 'not_connected' ? 'Not connected' : INTEGRATION_STATUS_LABEL[a.connection === 'connected' ? 'connected' : 'demonstration']}</Badge>
                  </div>
                  <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <dt className="text-ink-secondary">Balance</dt>
                      <dd className="text-ink-muted">Not available</dd>
                    </div>
                    <div>
                      <dt className="text-ink-secondary">Transactions on record</dt>
                      <dd className="text-ink">{rows.length}</dd>
                    </div>
                  </dl>
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-2xs text-ink-secondary">
            To import transactions automatically, the provider must authorise access. See{' '}
            <Link to={ROUTES.integrations} className="text-brand hover:underline">
              Integrations
            </Link>
            .
          </p>
        </CardBody>
      </Card>
      <Card>
        <CardHeader
          title="Toll cards by vehicle"
          subtitle="Card numbers are used to match transactions."
          actions={
            <Link to={`${ROUTES.zinara}?tab=toll_cards`} className="text-xs font-medium text-brand hover:underline">
              Manage toll cards
            </Link>
          }
        />
        <DataTable
          data={cards.data ?? []}
          loading={cards.isLoading}
          caption="Toll cards"
          getRowId={(r) => r.id}
          columns={[
            { accessorKey: 'subjectLabel', header: 'Vehicle' },
            { accessorKey: 'reference', header: 'Card number', cell: ({ getValue }) => <span className="font-mono text-xs">{getValue<string>()}</span> },
            { accessorKey: 'expiryDate', header: 'Valid to', cell: ({ getValue }) => formatDate(getValue<string>()) },
          ]}
        />
      </Card>
      <NewAccountModal open={creating} onClose={() => setCreating(false)} />
    </div>
  );
}

function ImportTab() {
  const accounts = useTollAccounts();
  const importer = useImportTolls();
  const canWrite = usePermission('tolls.manage');
  const { notify } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [accountId, setAccountId] = useState('');
  const [csv, setCsv] = useState('');
  const [fileName, setFileName] = useState('');
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<'validate' | 'import' | null>(null);

  if (!canWrite) return <ErrorState title="Import is not available for your role" message="Ask a fleet, operations or finance user to import toll statements." />;

  const run = async (dryRun: boolean) => {
    setError(null);
    setPending(dryRun ? 'validate' : 'import');
    try {
      const r = await importer.mutateAsync({ accountId, csv, dryRun });
      setResult(r);
      if (!dryRun) {
        notify({ tone: 'success', title: `${r.imported} transaction${r.imported === 1 ? '' : 's'} imported`, description: `${r.duplicates} duplicate and ${r.invalid} invalid row(s) skipped.` });
        setCsv('');
        setFileName('');
      }
    } catch (e) {
      setError(errorMessage(e));
      setResult(null);
    } finally {
      setPending(null);
    }
  };
  const template = () => {
    const blob = new Blob([toCsv([...TOLL_IMPORT_COLUMNS], [['ICX12345678', toIsoDate(new Date()), 'Norton toll plaza', 'AAB 1234', '', 'toll', '10.00', 'USD']])], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'toll-transactions-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="grid items-start gap-4 xl:grid-cols-3">
      <Card className="xl:col-span-1">
        <CardHeader title="Import a statement" subtitle="CSV with one transaction per row. Validate first; nothing is saved until you import." />
        <CardBody className="space-y-4">
          <FormField label="Account" required>
            {(ids) => <Select id={ids.id} value={accountId} onChange={(e) => { setAccountId(e.target.value); setResult(null); }} placeholder="Choose the account" options={(accounts.data ?? []).map((a) => ({ value: a.id, label: a.label }))} />}
          </FormField>
          <div>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              aria-label="Choose a CSV file"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                if (f.size > 2_000_000) {
                  setError('The file is larger than 2 MB. Split it into smaller files.');
                  return;
                }
                setFileName(f.name);
                setCsv(await f.text());
                setResult(null);
                e.target.value = '';
              }}
            />
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" leadingIcon={<FileUp className="h-3.5 w-3.5" />} onClick={() => fileRef.current?.click()}>
                Choose CSV file
              </Button>
              <Button size="sm" variant="ghost" leadingIcon={<Download className="h-3.5 w-3.5" />} onClick={template}>
                Download template
              </Button>
            </div>
            {fileName && <p className="mt-1.5 text-2xs text-ink-secondary">{fileName}</p>}
          </div>
          <FormField label="Or paste CSV" hint={`Columns: ${TOLL_IMPORT_COLUMNS.join(', ')}. Dates as YYYY-MM-DD; currency USD or ZWG.`}>
            {(ids) => <Textarea id={ids.id} value={csv} onChange={(e) => { setCsv(e.target.value); setResult(null); }} className="min-h-[120px] font-mono text-2xs" />}
          </FormField>
          {error && (
            <p role="alert" className="text-xs text-danger-text">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" disabled={!accountId || !csv.trim()} loading={pending === 'validate'} onClick={() => void run(true)}>
              Validate
            </Button>
            <Button size="sm" disabled={!result || !result.dryRun || result.imported === 0} loading={pending === 'import'} onClick={() => void run(false)}>
              Import {result?.dryRun ? result.imported : ''} row{result?.imported === 1 ? '' : 's'}
            </Button>
          </div>
        </CardBody>
      </Card>
      <Card className="xl:col-span-2">
        <CardHeader title={result ? (result.dryRun ? 'Validation result' : 'Import result') : 'Validation result'} subtitle={result ? `${result.imported} ${result.dryRun ? 'ready' : 'imported'} · ${result.duplicates} duplicate · ${result.invalid} invalid` : 'Validate a file to see each row checked here.'} />
        {result && (
          <DataTable
            data={result.rows}
            caption="Import rows"
            getRowId={(r) => String(r.row)}
            pageSize={12}
            columns={[
              { accessorKey: 'row', header: 'Row' },
              { accessorKey: 'reference', header: 'Reference', cell: ({ getValue }) => <span className="font-mono text-xs">{getValue<string>() ?? '—'}</span> },
              { accessorKey: 'status', header: 'Result', cell: ({ row }) => <Badge tone={row.original.status === 'imported' ? 'success' : row.original.status === 'duplicate' ? 'outline' : 'danger'}>{row.original.status === 'imported' ? (result.dryRun ? 'Ready' : 'Imported') : row.original.status === 'duplicate' ? 'Duplicate' : 'Invalid'}</Badge> },
              { id: 'messages', header: 'Detail', accessorFn: (r) => r.messages.join(' '), cell: ({ getValue }) => <span className="text-ink-secondary">{getValue<string>()}</span> },
            ]}
          />
        )}
      </Card>
    </div>
  );
}

export default function TollsPage() {
  const [tab, setTab] = useTabParam(TABS, 'transactions');
  const tx = useTollTransactions();
  const unmatched = (tx.data ?? []).filter((t) => t.reconciliation === 'unmatched').length;
  return (
    <div className="space-y-5">
      <PageHeader title="ICEcash & Toll Management" eyebrow={<DemoDataBadge label="Demonstration transactions" />} description="Toll and fleet-card transactions by vehicle, with receipts, imports and reconciliation." />
      <RegulatoryNotice>
        No account is connected. Transactions here are entered by hand, imported from statements or, in this demonstration, generated sample data. CHENGETA never shows a balance it has not received from the provider, and it does not hold or move funds.
      </RegulatoryNotice>
      <Tabs
        label="Tolls"
        value={tab}
        onChange={setTab}
        items={[
          { value: 'transactions', label: 'Transactions' },
          { value: 'reconciliation', label: 'Reconciliation', count: unmatched || undefined },
          { value: 'accounts', label: 'Accounts and cards' },
          { value: 'import', label: 'Import' },
        ]}
      />
      <div id={`${tab}-panel`} role="tabpanel">
        {tab === 'transactions' && <TransactionsTab />}
        {tab === 'reconciliation' && <ReconciliationTab />}
        {tab === 'accounts' && <AccountsTab />}
        {tab === 'import' && <ImportTab />}
      </div>
    </div>
  );
}
