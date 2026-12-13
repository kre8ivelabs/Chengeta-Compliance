import type { ReactNode } from 'react';
import { cn } from '@/utils/cn';

export type BadgeTone = 'success' | 'warning' | 'danger' | 'neutral' | 'brand' | 'outline';

const TONES: Record<BadgeTone, { wrap: string; dot: string }> = {
  success: { wrap: 'bg-success-soft text-success-text', dot: 'bg-success' },
  warning: { wrap: 'bg-warning-soft text-warning-text', dot: 'bg-warning' },
  danger: { wrap: 'bg-danger-soft text-danger-text', dot: 'bg-danger' },
  neutral: { wrap: 'bg-neutral-soft text-neutral-text', dot: 'bg-neutral' },
  brand: { wrap: 'bg-brand-light text-brand', dot: 'bg-brand-secondary' },
  outline: { wrap: 'border border-line-strong text-ink-secondary', dot: 'bg-ink-muted' },
};

interface BadgeProps {
  tone?: BadgeTone;
  dot?: boolean;
  icon?: ReactNode;
  children: ReactNode;
  className?: string;
}

export function Badge({ tone = 'neutral', dot, icon, children, className }: BadgeProps) {
  const t = TONES[tone];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-2xs font-medium',
        t.wrap,
        className,
      )}
    >
      {dot && <span className={cn('h-1.5 w-1.5 rounded-full', t.dot)} aria-hidden />}
      {icon}
      {children}
    </span>
  );
}
