import type { ReactNode } from 'react';
import { cn } from '@/utils/cn';

export interface DescriptionItem {
  label: string;
  value: ReactNode;
}

export function DescriptionList({ items, columns = 2, className }: { items: DescriptionItem[]; columns?: 1 | 2 | 3; className?: string }) {
  return (
    <dl
      className={cn(
        'grid grid-cols-1 gap-x-6 gap-y-3.5',
        columns >= 2 && 'sm:grid-cols-2',
        columns === 3 && 'xl:grid-cols-3',
        className,
      )}
    >
      {items.map((it) => (
        <div key={it.label} className="min-w-0">
          <dt className="text-2xs uppercase tracking-[0.05em] text-ink-secondary">{it.label}</dt>
          <dd className="mt-0.5 break-words text-sm text-ink">{it.value === '' || it.value == null ? <span className="text-ink-muted">—</span> : it.value}</dd>
        </div>
      ))}
    </dl>
  );
}
