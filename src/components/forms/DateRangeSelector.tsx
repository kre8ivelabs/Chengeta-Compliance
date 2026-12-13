import { useRef, useState } from 'react';
import { CalendarDays, Check, ChevronDown } from 'lucide-react';
import { cn } from '@/utils/cn';
import { useClickOutside } from '@/hooks/useClickOutside';
import { useEscapeKey } from '@/hooks/useEscapeKey';

export interface DatePreset<T extends string> {
  value: T;
  label: string;
}

interface DateRangeSelectorProps<T extends string> {
  value: T;
  presets: DatePreset<T>[];
  onChange: (value: T) => void;
  /** Text shown beneath the preset label, e.g. the resolved date span. */
  caption?: string;
  className?: string;
}

/**
 * Pill-style period selector modelled on the reference design's
 * "Indicators for [date]" control.
 */
export function DateRangeSelector<T extends string>({ value, presets, onChange, caption, className }: DateRangeSelectorProps<T>) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const refs = useRef([wrapRef]).current;
  useClickOutside(refs, () => setOpen(false), open);
  useEscapeKey(() => setOpen(false), open);
  const current = presets.find((p) => p.value === value);

  return (
    <div ref={wrapRef} className={cn('relative', className)}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="flex h-9 items-center gap-2 rounded-full border border-line-strong bg-white pl-3 pr-2.5 text-xs text-ink shadow-card hover:border-brand-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-secondary"
      >
        <CalendarDays className="h-3.5 w-3.5 text-brand" aria-hidden />
        <span className="text-ink-secondary">Period</span>
        <span className="font-medium">{current?.label}</span>
        {caption && <span className="hidden text-ink-secondary md:inline">· {caption}</span>}
        <ChevronDown className="h-3.5 w-3.5 text-ink-muted" aria-hidden />
      </button>
      {open && (
        <ul
          role="listbox"
          aria-label="Reporting period"
          className="absolute right-0 z-30 mt-1.5 w-52 animate-fade-in rounded-lg border border-line bg-white p-1 shadow-raised"
        >
          {presets.map((p) => (
            <li key={p.value}>
              <button
                type="button"
                role="option"
                aria-selected={p.value === value}
                onClick={() => {
                  onChange(p.value);
                  setOpen(false);
                }}
                className={cn(
                  'flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-xs hover:bg-brand-light',
                  p.value === value ? 'font-medium text-brand' : 'text-ink',
                )}
              >
                {p.label}
                {p.value === value && <Check className="h-3.5 w-3.5" aria-hidden />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
