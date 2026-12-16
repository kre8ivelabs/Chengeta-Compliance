import { useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Pencil, Plus } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { DemoDataBadge } from '@/components/ui/DemoDataBadge';
import { Tabs } from '@/components/ui/Tabs';
import { FormField } from '@/components/forms/FormField';
import { Input } from '@/components/forms/Input';
import { Checkbox } from '@/components/forms/Checkbox';
import { useToast } from '@/components/feedback/ToastProvider';
import { useRecordRows, useSavePermitCategory, useSettings } from '@/hooks/useOperationsQueries';
import { usePermission } from '@/hooks/usePermission';
import { useTabParam } from '@/hooks/useTabParam';
import type { RecordRow } from '@/services/operationsService';
import type { PermitCategory } from '@/types/settings';
import { errorMessage } from '@/services/api/errors';
import { RecordRegister } from '../components/RecordRegister';
import { RegulatoryNotice } from '../components/RegulatoryNotice';

const TABS = ['register', 'categories'] as const;

function CategoryModal({ category, onClose }: { category: PermitCategory | 'new' | null; onClose: () => void }) {
  const save = useSavePermitCategory();
  const { notify } = useToast();
  const existing = category && category !== 'new' ? category : null;
  const [name, setName] = useState(existing?.name ?? '');
  const [issuer, setIssuer] = useState(existing?.defaultIssuer ?? '');
  const [active, setActive] = useState(existing?.active ?? true);
  const [error, setError] = useState<string | null>(null);
  if (!category) return null;
  const submit = async () => {
    try {
      await save.mutateAsync({ id: existing?.id, name, defaultIssuer: issuer, active });
      notify({ tone: 'success', title: existing ? 'Permit category updated' : 'Permit category added', description: name });
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={existing ? 'Edit permit category' : 'Add permit category'}
      description="Categories organise your permit records. The issuing authority is a default you can change on each record."
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={save.isPending} onClick={() => void submit()}>
            Save category
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <FormField label="Category name" required error={error ?? undefined}>
          {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />}
        </FormField>
        <FormField label="Usual issuing authority">
          {(ids) => <Input id={ids.id} value={issuer} onChange={(e) => setIssuer(e.target.value)} maxLength={120} placeholder="e.g. Ministry of Transport (Zimbabwe)" />}
        </FormField>
        <Checkbox label="Available for new permit records" checked={active} onChange={(e) => setActive(e.target.checked)} />
      </div>
    </Modal>
  );
}

export default function PermitsPage() {
  const [tab, setTab] = useTabParam(TABS, 'register');
  const rows = useRecordRows(['permit']);
  const settings = useSettings();
  const canManage = usePermission('organisation.settings.manage');
  const [category, setCategory] = useState('');
  const [editing, setEditing] = useState<PermitCategory | 'new' | null>(null);
  const categories = settings.data?.permitCategories ?? [];
  const nameOf = (r: RecordRow) => categories.find((c) => c.id === r.details.permitCategoryId)?.name ?? r.details.permitType ?? 'Uncategorised';

  const extraColumns: ColumnDef<RecordRow>[] = [
    { id: 'permitCategory', header: 'Permit category', accessorFn: nameOf, cell: ({ getValue }) => <span className="min-w-[10rem]">{getValue<string>()}</span> },
  ];

  return (
    <div className="space-y-5">
      <PageHeader title="Permits & Regulatory" eyebrow={<DemoDataBadge />} description="Operator, cross-border, passenger, abnormal-load and your own permit categories, with expiry and verification." />
      <RegulatoryNotice>
        CHENGETA records the permits your organisation holds. It does not issue or approve permits. Apply to the issuing authority, then record the permit and upload the original for verification.
      </RegulatoryNotice>
      <Tabs label="Permits" value={tab} onChange={setTab} items={[{ value: 'register', label: 'Permit register', count: rows.data?.length }, { value: 'categories', label: 'Categories', count: categories.length }]} />
      <div id={`${tab}-panel`} role="tabpanel">
        {tab === 'register' ? (
          <RecordRegister
            rows={rows.data}
            loading={rows.isLoading}
            error={rows.error}
            onRetry={() => rows.refetch()}
            caption="Permit register"
            noun="permits"
            exportName="permits"
            extraColumns={extraColumns}
            exportExtra={[{ header: 'Permit category', value: nameOf }]}
            extraFilter={{ label: 'Permit categories', options: categories.map((c) => ({ value: c.id, label: c.name })), value: category, onChange: setCategory, test: (r, v) => r.details.permitCategoryId === v }}
          />
        ) : (
          <Card>
            <CardHeader
              title="Permit categories"
              subtitle="Configured for your organisation. Vehicle requirement rules decide which vehicles need a permit."
              actions={
                canManage && (
                  <Button size="sm" leadingIcon={<Plus className="h-3.5 w-3.5" />} onClick={() => setEditing('new')}>
                    Add category
                  </Button>
                )
              }
            />
            <CardBody>
              <ul className="divide-y divide-line">
                {categories.map((c) => {
                  const inUse = rows.data?.filter((r) => r.details.permitCategoryId === c.id).length ?? 0;
                  return (
                    <li key={c.id} className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-ink">{c.name}</p>
                        <p className="text-2xs text-ink-secondary">
                          {c.defaultIssuer || 'No default authority'} · {inUse} current permit{inUse === 1 ? '' : 's'}
                        </p>
                      </div>
                      {!c.active && <Badge tone="outline">Inactive</Badge>}
                      {canManage && (
                        <Button size="sm" variant="ghost" leadingIcon={<Pencil className="h-3.5 w-3.5" />} onClick={() => setEditing(c)} aria-label={`Edit ${c.name}`}>
                          Edit
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </CardBody>
          </Card>
        )}
      </div>
      <CategoryModal key={editing === 'new' ? 'new' : (editing?.id ?? 'none')} category={editing} onClose={() => setEditing(null)} />
    </div>
  );
}
