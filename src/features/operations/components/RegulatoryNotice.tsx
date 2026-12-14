import type { ReactNode } from 'react';
import { Info } from 'lucide-react';
import { cn } from '@/utils/cn';

/**
 * States plainly what CHENGETA does and does not do for a module, e.g. that it
 * records licences but does not issue them.
 */
export function RegulatoryNotice({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p className={cn('flex items-start gap-2 rounded-lg border border-line bg-white px-3.5 py-2.5 text-xs text-ink-secondary', className)}>
      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand" aria-hidden />
      <span>{children}</span>
    </p>
  );
}
