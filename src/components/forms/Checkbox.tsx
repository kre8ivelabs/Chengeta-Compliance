import { forwardRef, useId, type InputHTMLAttributes, type ReactNode } from 'react';
import { cn } from '@/utils/cn';

interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: ReactNode;
  appearance?: 'default' | 'onBrand';
}

export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(function Checkbox(
  { label, appearance = 'default', className, id, ...rest },
  ref,
) {
  const autoId = useId();
  const inputId = id ?? autoId;
  return (
    <label htmlFor={inputId} className={cn('inline-flex cursor-pointer select-none items-center gap-2 text-xs', className)}>
      <input
        ref={ref}
        id={inputId}
        type="checkbox"
        className={cn(
          'h-4 w-4 rounded border focus:outline-none focus-visible:ring-2',
          appearance === 'onBrand'
            ? 'border-white/40 bg-white/10 accent-white focus-visible:ring-white/50'
            : 'border-line-strong accent-brand focus-visible:ring-brand-secondary',
        )}
        {...rest}
      />
      <span className={appearance === 'onBrand' ? 'text-white/85' : 'text-ink-secondary'}>{label}</span>
    </label>
  );
});
