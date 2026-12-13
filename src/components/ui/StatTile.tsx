import type { ReactNode } from 'react';
import { cn } from '@/utils/cn';

const ACCENT = {
  brand: 'bg-brand',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  neutral: 'bg-neutral',
} as const;

interface StatTileProps {
  label: string;
  value: ReactNode;
  caption?: ReactNode;
  tone?: keyof typeof ACCENT;
  /** When provided, the tile acts as a filter toggle. */
  onClick?: () => void;
  active?: boolean;
}

/** Compact figure used in summary rows above registers. */
export function StatTile({ label, value, caption, tone = 'brand', onClick, active }: StatTileProps) {
  const body = (
    <>
      <span className={cn('absolute inset-y-3 left-0 w-1 rounded-r-full', ACCENT[tone])} aria-hidden />
      <span className="block text-2xs font-medium uppercase tracking-[0.05em] text-ink-secondary">{label}</span>
      <span className="mt-1 block text-xl font-semibold tabular-nums text-ink">{value}</span>
      {caption && <span className="mt-0.5 block truncate text-2xs text-ink-secondary">{caption}</span>}
    </>
  );
  const base = 'relative block w-full overflow-hidden rounded-card border bg-white py-3 pl-4 pr-3 text-left shadow-card';
  if (!onClick) return <div className={cn(base, 'border-line')}>{body}</div>;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(base, 'transition-colors hover:border-brand-300', active ? 'border-brand-secondary ring-2 ring-brand-secondary/20' : 'border-line')}
    >
      {body}
    </button>
  );
}
