import type { ReactNode } from 'react';

interface TooltipRow {
  label: string;
  value: ReactNode;
  color?: string;
}

/** Shared tooltip body for all Recharts charts. Text uses ink tokens; colour only marks identity. */
export function ChartTooltipContent({ title, rows }: { title?: string; rows: TooltipRow[] }) {
  return (
    <div className="rounded-md border border-line bg-white px-3 py-2 text-xs shadow-raised">
      {title && <p className="mb-1 font-medium text-ink">{title}</p>}
      {rows.map((r) => (
        <div key={r.label} className="flex items-center gap-2 py-0.5">
          {r.color && <span className="h-2 w-2 rounded-sm" style={{ background: r.color }} aria-hidden />}
          <span className="text-ink-secondary">{r.label}</span>
          <span className="ml-auto pl-3 font-medium tabular-nums text-ink">{r.value}</span>
        </div>
      ))}
    </div>
  );
}
