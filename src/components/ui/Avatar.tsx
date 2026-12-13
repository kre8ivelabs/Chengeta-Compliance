import { cn } from '@/utils/cn';
import { initials } from '@/utils/format';

const SIZES = { xs: 'h-6 w-6 text-[0.625rem]', sm: 'h-8 w-8 text-xs', md: 'h-9 w-9 text-sm', lg: 'h-12 w-12 text-base' };

export function Avatar({ name, size = 'sm', className }: { name: string; size?: keyof typeof SIZES; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'inline-flex shrink-0 select-none items-center justify-center rounded-full bg-brand-light font-medium text-brand',
        SIZES[size],
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}
