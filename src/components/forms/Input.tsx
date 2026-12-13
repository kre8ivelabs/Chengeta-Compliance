import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react';
import { cn } from '@/utils/cn';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  invalid?: boolean;
  leadingIcon?: ReactNode;
  trailing?: ReactNode;
  /** "onBrand" renders the translucent style used on blue authentication panels. */
  appearance?: 'default' | 'onBrand';
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { invalid, leadingIcon, trailing, appearance = 'default', className, ...rest },
  ref,
) {
  const onBrand = appearance === 'onBrand';
  return (
    <div className="relative flex items-center">
      {leadingIcon && (
        <span
          className={cn(
            'pointer-events-none absolute left-3 flex h-4 w-4 items-center',
            onBrand ? 'text-white/70' : 'text-ink-muted',
          )}
        >
          {leadingIcon}
        </span>
      )}
      <input
        ref={ref}
        aria-invalid={invalid || undefined}
        className={cn(
          'h-10 w-full rounded-md text-sm transition-colors focus:outline-none',
          leadingIcon ? 'pl-9' : 'pl-3',
          trailing ? 'pr-10' : 'pr-3',
          onBrand
            ? 'border border-white/25 bg-white/10 text-white placeholder:text-white/60 hover:border-white/40 focus:border-white focus:bg-white/15 focus:ring-2 focus:ring-white/30'
            : 'border border-line-strong bg-white text-ink placeholder:text-ink-muted hover:border-brand-300 focus:border-brand-secondary focus:ring-2 focus:ring-brand-secondary/20',
          invalid && (onBrand ? 'border-[#FFB4B4] focus:border-[#FFB4B4]' : 'border-danger focus:border-danger focus:ring-danger/15'),
          'disabled:cursor-not-allowed disabled:opacity-60',
          className,
        )}
        {...rest}
      />
      {trailing && <span className="absolute right-1.5 flex items-center">{trailing}</span>}
    </div>
  );
});
