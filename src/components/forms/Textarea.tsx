import { forwardRef, type TextareaHTMLAttributes } from 'react';
import { cn } from '@/utils/cn';

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }>(
  function Textarea({ invalid, className, ...rest }, ref) {
    return (
      <textarea
        ref={ref}
        aria-invalid={invalid || undefined}
        className={cn(
          'min-h-[84px] w-full rounded-md border bg-white px-3 py-2 text-sm text-ink placeholder:text-ink-muted',
          'hover:border-brand-300 focus:border-brand-secondary focus:outline-none focus:ring-2 focus:ring-brand-secondary/20',
          invalid ? 'border-danger' : 'border-line-strong',
          className,
        )}
        {...rest}
      />
    );
  },
);
