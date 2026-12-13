import { cn } from '@/utils/cn';

const TONES = { brand: 'bg-brand', success: 'bg-success', warning: 'bg-warning', danger: 'bg-danger' };

interface ProgressBarProps {
  value: number;
  label: string;
  tone?: keyof typeof TONES;
  className?: string;
  size?: 'sm' | 'md';
}

export function ProgressBar({ value, label, tone = 'brand', className, size = 'md' }: ProgressBarProps) {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(clamped)}
      aria-valuemin={0}
      aria-valuemax={100}
      className={cn('w-full overflow-hidden rounded-full bg-[#E6EDF5]', size === 'sm' ? 'h-1.5' : 'h-2', className)}
    >
      <div className={cn('h-full rounded-full transition-[width] duration-500', TONES[tone])} style={{ width: `${clamped}%` }} />
    </div>
  );
}
