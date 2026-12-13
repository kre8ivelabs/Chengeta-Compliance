import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/Button';

/** Row of search and filter controls above a register table. */
export function FilterBar({ children, onClear, canClear, resultLabel }: { children: ReactNode; onClear: () => void; canClear: boolean; resultLabel: string }) {
  return (
    <div className="flex flex-col gap-3 border-b border-line px-5 py-3.5 lg:flex-row lg:items-center">
      <div className="flex flex-1 flex-wrap items-center gap-2">{children}</div>
      <div className="flex shrink-0 items-center gap-3">
        <span className="text-xs text-ink-secondary" aria-live="polite">
          {resultLabel}
        </span>
        {canClear && (
          <Button size="sm" variant="ghost" leadingIcon={<X className="h-3.5 w-3.5" />} onClick={onClear}>
            Clear filters
          </Button>
        )}
      </div>
    </div>
  );
}
