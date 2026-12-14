import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { Tabs } from '@/components/ui/Tabs';
import { ErrorState } from '@/components/ui/ErrorState';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import { FormField } from '@/components/forms/FormField';
import { Input } from '@/components/forms/Input';
import { Select } from '@/components/forms/Select';
import { Textarea } from '@/components/forms/Textarea';
import { SearchInput } from '@/components/forms/SearchInput';
import { useToast } from '@/components/feedback/ToastProvider';
import { useAuth } from '@/app/contexts/AuthContext';
import { useOrganisation } from '@/app/contexts/OrganisationContext';
import { usePermission } from '@/hooks/usePermission';
import { useTabParam } from '@/hooks/useTabParam';
import { useCloseTicket, useReopenTicket, useCommentTicket, useCreateTicket, useKnowledgeBase, useTickets } from '@/hooks/useCommercialQueries';
import { ApiError, errorMessage } from '@/services/api/errors';
import { TICKET_CATEGORY_LABEL, TICKET_PRIORITY_LABEL, TICKET_PRIORITY_TONE, TICKET_STATUS_LABEL, TICKET_STATUS_TONE } from '@/constants/commercialLabels';
import { ROUTES } from '@/constants/routes';
import type { KnowledgeArticle, SupportTicket, TicketAttachment, TicketCategory, TicketPriority } from '@/types/commercial';
import { TICKET_REOPEN_DAYS } from '@/types/commercial';
import { formatDateTime } from '@/utils/format';

const TABS = ['articles', 'tickets'] as const;
const MAX_FILES = 5;
const MAX_BYTES = 10 * 1024 * 1024;

/** Only file metadata is recorded with a ticket in demonstration mode; the API server stores the file itself. */
function toAttachments(files: File[]): { list: TicketAttachment[]; problems: string[] } {
  const problems: string[] = [];
  const list: TicketAttachment[] = [];
  for (const f of files) {
    if (f.size > MAX_BYTES) problems.push(`${f.name} is larger than 10 MB.`);
    else list.push({ id: '', name: f.name, sizeBytes: f.size, mimeType: f.type || 'application/octet-stream' });
  }
  if (list.length > MAX_FILES) problems.push(`Attach at most ${MAX_FILES} files.`);
  return { list: list.slice(0, MAX_FILES), problems };
}

function AttachmentPicker({ files, onChange }: { files: File[]; onChange: (f: File[]) => void }) {
  const { problems } = toAttachments(files);
  return (
    <div className="space-y-1">
      <label className="text-sm font-medium text-ink" htmlFor="ticket-files">
        Attachments <span className="font-normal text-ink-muted">(optional, up to 5 files of 10 MB)</span>
      </label>
      <input id="ticket-files" type="file" multiple className="block w-full text-sm text-ink-secondary file:mr-3 file:rounded-md file:border file:border-line file:bg-white file:px-3 file:py-1.5 file:text-sm" onChange={(e) => onChange([...files, ...Array.from(e.target.files ?? [])])} />
      {files.length > 0 && (
        <ul className="space-y-1 text-xs text-ink-secondary">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="flex items-center justify-between gap-2">
              <span className="truncate">
                {f.name} · {Math.ceil(f.size / 1024)} KB
              </span>
              <button type="button" className="text-danger-text hover:underline" onClick={() => onChange(files.filter((_, j) => j !== i))}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      {problems.map((p) => (
        <p key={p} role="alert" className="text-xs font-medium text-danger-text">
          {p}
        </p>
      ))}
    </div>
  );
}

function ArticleBody({ a }: { a: KnowledgeArticle }) {
  const blocks: (string | string[])[] = [];
  for (const line of a.body) {
    if (line.startsWith('- ')) {
      const last = blocks[blocks.length - 1];
      if (Array.isArray(last)) last.push(line.slice(2));
      else blocks.push([line.slice(2)]);
    } else blocks.push(line);
  }
  return (
    <div className="space-y-3 text-sm leading-relaxed text-ink-secondary">
      {blocks.map((b, i) =>
        Array.isArray(b) ? (
          <ul key={i} className="list-disc space-y-1 pl-5">
            {b.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        ) : (
          <p key={i}>{b}</p>
        ),
      )}
    </div>
  );
}

function Articles({ onAsk }: { onAsk: () => void }) {
  const kb = useKnowledgeBase();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<KnowledgeArticle | null>(null);
  const list = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (kb.data ?? []).filter((a) => !term || [a.title, a.summary, a.category, ...a.body].join(' ').toLowerCase().includes(term));
  }, [kb.data, q]);
  if (kb.isError) return <ErrorState message={errorMessage(kb.error)} onRetry={() => void kb.refetch()} />;
  if (!kb.data) return <PageSkeleton />;
  return (
    <div className="space-y-4">
      <SearchInput label="Search help articles" placeholder="Search help articles…" value={q} onChange={setQ} className="max-w-md" />
      {list.length === 0 ? (
        <Card>
          <CardBody>
            <p className="text-sm text-ink-secondary">No article matches “{q}”.</p>
            <Button className="mt-3" size="sm" onClick={onAsk}>
              Ask CHENGETA support
            </Button>
          </CardBody>
        </Card>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {list.map((a) => (
            <li key={a.id}>
              <button type="button" onClick={() => setOpen(a)} className="h-full w-full rounded-card border border-line bg-white p-4 text-left shadow-sm transition hover:border-brand-secondary focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-secondary">
                <span className="text-xs font-medium uppercase tracking-wide text-ink-muted">{a.category}</span>
                <span className="mt-1 block font-semibold text-ink">{a.title}</span>
                <span className="mt-1 block text-sm text-ink-secondary">{a.summary}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && (
        <Modal open onClose={() => setOpen(null)} size="lg" title={open.title} description={`${open.category} · updated ${formatDateTime(open.updatedAt)}`}>
          <ArticleBody a={open} />
        </Modal>
      )}
    </div>
  );
}

function NewTicketModal({ initial, onClose, onCreated }: { initial: { category: TicketCategory; subject: string }; onClose: () => void; onCreated: (t: SupportTicket) => void }) {
  const create = useCreateTicket();
  const { notify } = useToast();
  const [subject, setSubject] = useState(initial.subject);
  const [category, setCategory] = useState<TicketCategory>(initial.category);
  const [priority, setPriority] = useState<TicketPriority>('normal');
  const [description, setDescription] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const att = toAttachments(files);
  const submit = async () => {
    setError(null);
    setErrors({});
    try {
      const t = await create.mutateAsync({ subject, category, priority, description, attachments: att.list });
      notify({ tone: 'success', title: `Ticket ${t.number} opened`, description: 'CHENGETA support replies on this ticket.' });
      onCreated(t);
    } catch (e) {
      const fe: Record<string, string[]> = e instanceof ApiError ? (e.details ?? {}) : {};
      setErrors(Object.fromEntries(Object.entries(fe).map(([k, v]) => [k, v[0] ?? ''])));
      setError(errorMessage(e));
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Contact CHENGETA support"
      description="Describe what happened and what you expected. Do not include passwords or payment card details."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={create.isPending} disabled={att.problems.length > 0} onClick={() => void submit()}>
            Open ticket
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label="Subject" required className="sm:col-span-2" error={errors.subject}>
          {(ids) => <Input id={ids.id} invalid={ids.invalid} aria-describedby={ids.describedBy} value={subject} maxLength={160} onChange={(e) => setSubject(e.target.value)} />}
        </FormField>
        <FormField label="Category">{(ids) => <Select id={ids.id} value={category} onChange={(e) => setCategory(e.target.value as TicketCategory)} options={Object.entries(TICKET_CATEGORY_LABEL).map(([value, label]) => ({ value, label }))} />}</FormField>
        <FormField label="Priority" hint="Urgent: you cannot work at all.">
          {(ids) => <Select id={ids.id} aria-describedby={ids.describedBy} value={priority} onChange={(e) => setPriority(e.target.value as TicketPriority)} options={Object.entries(TICKET_PRIORITY_LABEL).map(([value, label]) => ({ value, label }))} />}
        </FormField>
        <FormField label="Description" required className="sm:col-span-2" error={errors.description}>
          {(ids) => <Textarea id={ids.id} invalid={ids.invalid} aria-describedby={ids.describedBy} rows={5} value={description} onChange={(e) => setDescription(e.target.value)} />}
        </FormField>
        <div className="sm:col-span-2">
          <AttachmentPicker files={files} onChange={setFiles} />
        </div>
      </div>
      {error && !Object.keys(errors).length && (
        <p role="alert" className="mt-3 text-sm font-medium text-danger-text">
          {error}
        </p>
      )}
    </Modal>
  );
}

function TicketModal({ t, onClose }: { t: SupportTicket; onClose: () => void }) {
  const comment = useCommentTicket();
  const close = useCloseTicket();
  const reopen = useReopenTicket();
  const canWrite = usePermission('support:write');
  const [reopenReason, setReopenReason] = useState('');
  const { notify } = useToast();
  const [text, setText] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const att = toAttachments(files);
  const run = async (fn: () => Promise<unknown>, title: string) => {
    setError(null);
    try {
      await fn();
      notify({ tone: 'success', title });
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <Modal open onClose={onClose} size="lg" title={`${t.number} — ${t.subject}`} description={`${TICKET_CATEGORY_LABEL[t.category]} · opened by ${t.createdBy} on ${formatDateTime(t.createdAt)}`}>
      <div className="space-y-4 text-sm">
        <div className="flex flex-wrap gap-2">
          <Badge tone={TICKET_STATUS_TONE[t.status]}>{TICKET_STATUS_LABEL[t.status]}</Badge>
          <Badge tone={TICKET_PRIORITY_TONE[t.priority]}>{TICKET_PRIORITY_LABEL[t.priority]}</Badge>
          {t.assignee && <span className="text-xs text-ink-secondary">Handled by {t.assignee}</span>}
        </div>
        {t.resolution && (
          <p className="rounded-md border border-success-soft bg-success-soft px-3 py-2 text-success-text">
            <span className="font-medium">Resolution:</span> {t.resolution}
          </p>
        )}
        <ol className="max-h-72 space-y-2 overflow-y-auto" aria-label="Conversation">
          {t.comments.map((c) => (
            <li key={c.id} className={`rounded-md border px-3 py-2 ${c.side === 'support' ? 'border-brand-200 bg-brand-light' : 'border-line'}`}>
              <p className="text-xs text-ink-muted">
                {c.side === 'support' ? `CHENGETA support · ${c.author}` : c.author} · {formatDateTime(c.at)}
              </p>
              <p className="whitespace-pre-line text-ink">{c.text}</p>
              {c.attachments.length > 0 && <p className="mt-1 text-xs text-ink-secondary">Attached: {c.attachments.map((a) => a.name).join(', ')}</p>}
            </li>
          ))}
        </ol>
        {t.canReopen && canWrite && (
          <div className="space-y-2 border-t border-line pt-3">
            <FormField label="Not resolved? Reopen the ticket" hint={`Resolved tickets can be reopened for ${TICKET_REOPEN_DAYS} days. After that, open a new ticket and mention ${t.number}.`}>
              {(ids) => <Textarea id={ids.id} aria-describedby={ids.describedBy} rows={2} value={reopenReason} onChange={(e) => setReopenReason(e.target.value)} placeholder="What is still not working?" />}
            </FormField>
            <Button
              size="sm"
              variant="secondary"
              loading={reopen.isPending}
              disabled={reopenReason.trim().length < 5}
              onClick={() =>
                void run(async () => {
                  await reopen.mutateAsync({ ticketId: t.id, reason: reopenReason });
                  setReopenReason('');
                }, 'Ticket reopened')
              }
            >
              Reopen ticket
            </Button>
          </div>
        )}
        {!['closed', 'resolved'].includes(t.status) && canWrite && (
          <div className="space-y-2 border-t border-line pt-3">
            <FormField label="Add a reply">{(ids) => <Textarea id={ids.id} rows={3} value={text} onChange={(e) => setText(e.target.value)} />}</FormField>
            <AttachmentPicker files={files} onChange={setFiles} />
            <div className="flex flex-wrap justify-between gap-2">
              <Button size="sm" variant="ghost" loading={close.isPending} onClick={() => void run(() => close.mutateAsync(t.id), 'Ticket closed')}>
                Close ticket
              </Button>
              <Button
                size="sm"
                loading={comment.isPending}
                disabled={!text.trim() || att.problems.length > 0}
                onClick={() =>
                  void run(async () => {
                    await comment.mutateAsync({ ticketId: t.id, text, attachments: att.list });
                    setText('');
                    setFiles([]);
                  }, 'Reply sent')
                }
              >
                Send reply
              </Button>
            </div>
          </div>
        )}
        {t.history.length > 0 && (
          <details className="text-xs text-ink-secondary">
            <summary className="cursor-pointer">History ({t.history.length})</summary>
            <ul className="mt-2 space-y-1">
              {t.history.map((h) => (
                <li key={h.id}>
                  {formatDateTime(h.at)} · {h.actor} {h.summary}
                </li>
              ))}
            </ul>
          </details>
        )}
        {error && (
          <p role="alert" className="font-medium text-danger-text">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}

function Tickets({ onNew, openId, setOpenId }: { onNew: () => void; openId: string | null; setOpenId: (id: string | null) => void }) {
  const tickets = useTickets();
  const canWrite = usePermission('support:write');
  if (tickets.isError) return <ErrorState message={errorMessage(tickets.error)} onRetry={() => void tickets.refetch()} />;
  if (!tickets.data) return <PageSkeleton />;
  const selected = openId ? tickets.data.find((t) => t.id === openId) : null;
  return (
    <Card>
      <CardHeader
        title="Your organisation’s tickets"
        actions={
          canWrite && (
            <Button size="sm" onClick={onNew}>
              New ticket
            </Button>
          )
        }
      />
      <CardBody className="p-0">
        {tickets.data.length === 0 ? (
          <p className="px-5 py-6 text-sm text-ink-secondary">No tickets yet.</p>
        ) : (
          <ul className="divide-y divide-line">
            {tickets.data.map((t) => (
              <li key={t.id}>
                <button type="button" onClick={() => setOpenId(t.id)} className="flex w-full flex-wrap items-center justify-between gap-2 px-5 py-3 text-left hover:bg-workspace focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-secondary">
                  <span>
                    <span className="font-medium text-ink">{t.number}</span> <span className="text-ink-secondary">{t.subject}</span>
                    <span className="block text-xs text-ink-muted">
                      {TICKET_CATEGORY_LABEL[t.category]} · updated {formatDateTime(t.updatedAt)}
                    </span>
                  </span>
                  <span className="flex gap-2">
                    <Badge tone={TICKET_PRIORITY_TONE[t.priority]}>{TICKET_PRIORITY_LABEL[t.priority]}</Badge>
                    <Badge tone={TICKET_STATUS_TONE[t.status]}>{TICKET_STATUS_LABEL[t.status]}</Badge>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </CardBody>
      {selected && <TicketModal t={selected} onClose={() => setOpenId(null)} />}
    </Card>
  );
}

export default function HelpPage() {
  const [tab, setTab] = useTabParam(TABS, 'articles');
  const [params, setParams] = useSearchParams();
  const { user } = useAuth();
  const { current } = useOrganisation();
  const canWrite = usePermission('support:write');
  const [creating, setCreating] = useState<{ category: TicketCategory; subject: string } | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  // Deep link from elsewhere in the app, e.g. /help?new=billing&subject=…
  useEffect(() => {
    const cat = params.get('new');
    if (!cat) return;
    if (canWrite && current) setCreating({ category: cat in TICKET_CATEGORY_LABEL ? (cat as TicketCategory) : 'other', subject: params.get('subject') ?? '' });
    const next = new URLSearchParams(params);
    next.delete('new');
    next.delete('subject');
    setParams(next, { replace: true });
  }, [params, setParams, canWrite, current]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Help & Support"
        description="Guides for using CHENGETA Compliance, and tickets with the CHENGETA support team."
        actions={
          canWrite && current ? (
            <Button onClick={() => setCreating({ category: 'technical', subject: '' })}>Contact support</Button>
          ) : undefined
        }
      />
      {current && user?.role === 'organisation_admin' && (
        <p className="text-sm text-ink-secondary">
          CHENGETA staff cannot see your records or documents unless you grant time-limited access.{' '}
          <Link className="font-medium text-brand-secondary hover:underline" to={`${ROUTES.organisation}?tab=support-access`}>
            Review support access
          </Link>
        </p>
      )}
      {current ? (
        <Tabs
          label="Help sections"
          value={tab}
          onChange={setTab}
          items={[
            { value: 'articles', label: 'Help articles' },
            { value: 'tickets', label: 'Support tickets' },
          ]}
        />
      ) : null}
      <div id={`${tab}-panel`} role="tabpanel">
        {(tab === 'articles' || !current) && <Articles onAsk={() => (canWrite && current ? setCreating({ category: 'other', subject: '' }) : setTab('tickets'))} />}
        {tab === 'tickets' && current && <Tickets onNew={() => setCreating({ category: 'technical', subject: '' })} openId={openId} setOpenId={setOpenId} />}
      </div>
      {creating && (
        <NewTicketModal
          initial={creating}
          onClose={() => setCreating(null)}
          onCreated={(t) => {
            setCreating(null);
            setTab('tickets');
            setOpenId(t.id);
          }}
        />
      )}
    </div>
  );
}
