import { useId, type ReactElement, type ReactNode } from 'react';
import { cn } from '@/utils/cn';

interface FormFieldProps {
  label: string;
  error?: string;
  hint?: string;
  required?: boolean;
  className?: string;
  /** Visually hide the label but keep it for screen readers. */
  hideLabel?: boolean;
  labelClassName?: string;
  /** Render prop receives the ids to wire into the control. */
  children: (ids: { id: string; describedBy?: string; invalid: boolean }) => ReactElement;
  trailingLabel?: ReactNode;
  appearance?: 'default' | 'onBrand';
}

export function FormField({
  label,
  error,
  hint,
  required,
  className,
  hideLabel,
  labelClassName,
  children,
  trailingLabel,
  appearance = 'default',
}: FormFieldProps) {
  const onBrand = appearance === 'onBrand';
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [error ? errorId : null, hint ? hintId : null].filter(Boolean).join(' ') || undefined;

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <div className={cn('flex items-center justify-between', hideLabel && 'sr-only')}>
        <label htmlFor={id} className={cn('text-xs font-medium', onBrand ? 'text-white/90' : 'text-ink', labelClassName)}>
          {label}
          {required && (
            <span className={cn('ml-0.5', onBrand ? 'text-white/80' : 'text-danger')} aria-hidden>
              *
            </span>
          )}
        </label>
        {trailingLabel}
      </div>
      {children({ id, describedBy, invalid: !!error })}
      {hint && !error && (
        <p id={hintId} className={cn('text-2xs', onBrand ? 'text-white/70' : 'text-ink-secondary')}>
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} role="alert" className={cn('text-2xs font-medium', onBrand ? 'text-[#FFD9D9]' : 'text-danger-text')}>
          {error}
        </p>
      )}
    </div>
  );
}
