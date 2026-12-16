import type { ReactNode } from 'react';
import { AlertTriangle, CalendarClock, Car, CheckCircle2, FileWarning, ShieldCheck, Ticket } from 'lucide-react';
import { cn } from '@/utils/cn';
import { PREVIEW_CLAIMS, PREVIEW_DRIVERS, PREVIEW_EXPOSURE, PREVIEW_KPIS, PREVIEW_NOTICES, PREVIEW_ORG, PREVIEW_RENEWALS, type PreviewTone } from './previewData';

/**
 * Interface previews for the website, drawn in HTML with the application's own
 * colours and type so they stay sharp, light and consistent with the product.
 * Every preview carries a visible "Demonstration data" label.
 */

const money = (currency: string, minor: number) => `${currency === 'USD' ? 'US$' : currency} ${(minor / 100).toLocaleString('en-ZW', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const TONE: Record<PreviewTone, string> = {
  success: 'bg-success-soft text-success-text',
  warning: 'bg-[#FEF4E6] text-[#9A5B00]',
  danger: 'bg-[#FDECEC] text-[#B42318]',
  neutral: 'bg-workspace text-ink-subtle',
};

export function DemoLabel({ className }: { className?: string }) {
  return <span className={cn('inline-flex items-center rounded-full bg-[#D1FF42] px-2 py-0.5 text-[0.6875rem] font-medium text-brand-deeper', className)}>Demonstration data</span>;
}

function Pill({ tone, children }: { tone: PreviewTone; children: ReactNode }) {
  return <span className={cn('inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[0.6875rem] font-medium', TONE[tone])}>{children}</span>;
}

/** Browser-style frame around a preview. */
export function PreviewFrame({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn('overflow-hidden rounded-xl bg-white shadow-overlay ring-1 ring-brand-deep/10', className)}>
      <div className="flex items-center justify-between gap-3 border-b border-line bg-workspace px-4 py-2.5">
        <div className="flex items-center gap-1.5" aria-hidden>
          <span className="h-2.5 w-2.5 rounded-full bg-line-strong" />
          <span className="h-2.5 w-2.5 rounded-full bg-line-strong" />
          <span className="h-2.5 w-2.5 rounded-full bg-line-strong" />
        </div>
        <p className="truncate text-[0.6875rem] text-ink-subtle">{title}</p>
        <DemoLabel />
      </div>
      {children}
    </div>
  );
}

function Kpi({ icon: Icon, label, value, note, tone = 'neutral' }: { icon: typeof Car; label: string; value: ReactNode; note?: string; tone?: PreviewTone }) {
  return (
    <div className="rounded-lg bg-white p-3 ring-1 ring-line">
      <div className="flex items-center gap-1.5 text-[0.6875rem] text-ink-subtle">
        <Icon className={cn('h-3.5 w-3.5', tone === 'success' ? 'text-success' : tone === 'warning' ? 'text-[#C27803]' : tone === 'danger' ? 'text-[#D92D20]' : 'text-brand-secondary')} aria-hidden />
        {label}
      </div>
      <div className="mt-1 text-lg font-semibold tabular-nums text-ink">{value}</div>
      {note && <p className="text-[0.6875rem] text-ink-subtle">{note}</p>}
    </div>
  );
}

/** Home page hero: the executive dashboard, with demonstration figures. */
export function DashboardPreview() {
  const k = PREVIEW_KPIS;
  const pct = Math.round((k.compliant / k.vehicles) * 100);
  return (
    <figure className="min-w-0">
      <PreviewFrame title={`Executive dashboard · ${PREVIEW_ORG}`}>
        <div className="space-y-3 bg-workspace p-3 sm:p-4" aria-hidden>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Kpi icon={Car} label="Registered vehicles" value={k.vehicles} />
            <Kpi icon={CheckCircle2} label="Compliant" value={k.compliant} note={`${pct}% of fleet`} tone="success" />
            <Kpi icon={AlertTriangle} label="Need attention" value={k.attention} tone="warning" />
            <Kpi
              icon={Ticket}
              label="Verified fines owed"
              tone="danger"
              value={<span className="text-sm">{money(k.outstandingFines[0]!.currency, k.outstandingFines[0]!.amountMinor)}</span>}
              note={`+ ${money(k.outstandingFines[1]!.currency, k.outstandingFines[1]!.amountMinor)}, kept separate`}
            />
          </div>
          <div className="rounded-lg bg-white p-3 ring-1 ring-line">
            <div className="flex items-baseline justify-between text-[0.6875rem] text-ink-subtle">
              <span>Fleet compliance</span>
              <span className="tabular-nums">
                {k.compliant} compliant · {k.attention} need attention
              </span>
            </div>
            <div className="mt-2 flex h-2 gap-0.5 overflow-hidden rounded-full">
              <span className="rounded-l-full bg-success" style={{ width: `${pct}%` }} />
              <span className="rounded-r-full bg-[#F5A524]" style={{ width: `${100 - pct}%` }} />
            </div>
          </div>
          <div className="grid gap-2 lg:grid-cols-[1.25fr_1fr]">
            <div className="rounded-lg bg-white p-3 ring-1 ring-line">
              <p className="text-[0.6875rem] font-medium text-ink">Driver compliance</p>
              <ul className="mt-2 divide-y divide-line/70">
                {PREVIEW_DRIVERS.map((d) => (
                  <li key={d.name} className="flex items-center justify-between gap-2 py-1.5 text-[0.6875rem]">
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-ink">{d.name}</span>
                      <span className="block truncate text-ink-subtle">{d.licence}</span>
                    </span>
                    <Pill tone={d.tone}>{d.status}</Pill>
                  </li>
                ))}
              </ul>
            </div>
            <div className="space-y-2">
              <div className="rounded-lg bg-white p-3 ring-1 ring-line">
                <p className="flex items-center gap-1.5 text-[0.6875rem] font-medium text-ink">
                  <CalendarClock className="h-3.5 w-3.5 text-brand-secondary" aria-hidden />
                  Upcoming renewals · {k.renewalsDue30} in 30 days
                </p>
                <ul className="mt-1.5 space-y-1 text-[0.6875rem]">
                  {PREVIEW_RENEWALS.map((r) => (
                    <li key={r.vehicle} className="flex justify-between gap-2">
                      <span className="truncate text-ink-subtle">
                        {r.item} · {r.vehicle}
                      </span>
                      <span className="whitespace-nowrap text-ink">{r.due}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rounded-lg bg-white p-3 ring-1 ring-line">
                <p className="flex items-center gap-1.5 text-[0.6875rem] font-medium text-ink">
                  <ShieldCheck className="h-3.5 w-3.5 text-brand-secondary" aria-hidden />
                  Claims
                </p>
                <dl className="mt-1.5 grid grid-cols-3 gap-1 text-center">
                  {PREVIEW_CLAIMS.map((c) => (
                    <div key={c.label}>
                      <dd className="text-base font-semibold tabular-nums text-ink">{c.value}</dd>
                      <dt className="text-[0.625rem] text-ink-subtle">{c.label}</dt>
                    </div>
                  ))}
                </dl>
              </div>
            </div>
          </div>
          <div className="rounded-lg bg-white p-3 ring-1 ring-line">
            <p className="flex items-center gap-1.5 text-[0.6875rem] font-medium text-ink">
              <FileWarning className="h-3.5 w-3.5 text-brand-secondary" aria-hidden />
              Compliance exposure, by currency
            </p>
            <ul className="mt-1.5 grid gap-x-4 gap-y-1 text-[0.6875rem] sm:grid-cols-2">
              {PREVIEW_EXPOSURE.map((e) => (
                <li key={e.category} className="flex justify-between gap-2">
                  <span className="truncate text-ink-subtle">{e.category}</span>
                  <span className="whitespace-nowrap tabular-nums text-ink">{money(e.currency, e.amountMinor)}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </PreviewFrame>
      <figcaption className="mt-3 text-xs text-ink-subtle">
        Interface preview with demonstration data: {k.vehicles} vehicles, {k.compliant} compliant, {k.attention} needing attention, {k.renewalsDue30} renewals due in 30 days and verified unpaid fines kept separately in USD and ZWG. No customer data is shown.
      </figcaption>
    </figure>
  );
}

/** PayMyFines Management Centre preview: notices with their driver attribution. */
export function FinesPreview() {
  return (
    <figure className="min-w-0">
      <PreviewFrame title="Traffic fines · attribution review">
        <div className="overflow-x-auto bg-white" aria-hidden>
          <table className="w-full min-w-[36rem] text-left text-[0.75rem]">
            <thead>
              <tr className="border-b border-line bg-workspace text-ink-subtle">
                <th className="px-3 py-2 font-medium">Notice</th>
                <th className="px-3 py-2 font-medium">Offence</th>
                <th className="px-3 py-2 font-medium">Driver at the time</th>
                <th className="px-3 py-2 font-medium">Attribution</th>
                <th className="px-3 py-2 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody>
              {PREVIEW_NOTICES.map((n) => (
                <tr key={n.notice} className="border-b border-line/70 last:border-0">
                  <td className="px-3 py-2">
                    <span className="block font-medium text-ink">{n.notice}</span>
                    <span className="text-ink-subtle">{n.vehicle}</span>
                  </td>
                  <td className="px-3 py-2 text-ink-subtle">{n.offence}</td>
                  <td className="px-3 py-2 text-ink">{n.driver}</td>
                  <td className="px-3 py-2">
                    <Pill tone={n.tone}>{n.attribution}</Pill>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-ink">{n.amount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </PreviewFrame>
      <figcaption className="mt-3 text-xs text-ink-subtle">Interface preview with demonstration data: four notices, one matched to the assigned driver, one ambiguous, one unassigned and one needing review.</figcaption>
    </figure>
  );
}

/** A numbered workflow, drawn as a connected sequence. */
export function WorkflowSteps({ steps, columns = 4 }: { steps: { title: string; body: string }[]; columns?: 3 | 4 }) {
  return (
    <ol className={cn('mt-12 grid gap-x-6 gap-y-10 sm:grid-cols-2', columns === 4 ? 'lg:grid-cols-4' : 'lg:grid-cols-3')}>
      {steps.map((s, i) => (
        <li key={s.title} className="relative pl-12">
          <span className="absolute left-0 top-0 flex h-8 w-8 items-center justify-center rounded-full bg-brand text-sm font-medium text-white" aria-hidden>
            {i + 1}
          </span>
          {i < steps.length - 1 && <span className="absolute left-4 top-9 hidden h-[calc(100%-1rem)] w-px bg-line-strong sm:block lg:hidden" aria-hidden />}
          <h3 className="text-base font-medium text-ink">
            <span className="sr-only">Step {i + 1}: </span>
            {s.title}
          </h3>
          <p className="mt-1.5 text-sm leading-relaxed text-ink-subtle">{s.body}</p>
        </li>
      ))}
    </ol>
  );
}
