import { FlaskConical } from 'lucide-react';
import { isDemonstrationMode } from '@/config/env';
import { cn } from '@/utils/cn';

/** Marks views rendered from the in-browser demonstration service. Renders nothing against the live API. */
export function DemoDataBadge({ className, label = 'Demonstration data' }: { className?: string; label?: string }) {
  if (!isDemonstrationMode) return null;
  return (
    <span
      title="Figures on this view are generated sample data for demonstration. They do not reflect any real organisation."
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border border-warning/40 bg-warning-soft px-2.5 py-0.5 text-2xs font-medium text-warning-text',
        className,
      )}
    >
      <FlaskConical className="h-3 w-3" aria-hidden />
      {label}
    </span>
  );
}
