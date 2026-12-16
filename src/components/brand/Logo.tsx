import { cn } from '@/utils/cn';

/** CHENGETA shield mark: a protective shield enclosing a "C". */
export function LogoMark({ className, inverted }: { className?: string; inverted?: boolean }) {
  const bg = inverted ? '#FFFFFF' : '#0756A5';
  const fg = inverted ? '#0756A5' : '#FFFFFF';
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden focusable="false">
      <rect width="32" height="32" rx="7" fill={bg} />
      <path d="M16 6.5 8.5 9.4v6.1c0 4.7 3.1 8.6 7.5 10 4.4-1.4 7.5-5.3 7.5-10V9.4L16 6.5Z" fill="none" stroke={fg} strokeWidth="2" strokeLinejoin="round" />
      <path d="M19.6 13.3a4.6 4.6 0 1 0 0 5.4" fill="none" stroke={fg} strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

interface LogoProps {
  className?: string;
  tone?: 'light' | 'dark';
  showProduct?: boolean;
}

export function Logo({ className, tone = 'dark', showProduct = true }: LogoProps) {
  const light = tone === 'light';
  return (
    <div className={cn('flex items-center gap-2.5', className)}>
      <LogoMark className="h-8 w-8 shrink-0" inverted={light} />
      <div className="leading-none">
        <p className={cn('text-[0.8125rem] font-semibold tracking-[0.08em]', light ? 'text-white' : 'text-brand-deep')}>
          CHENGETA<span className="sr-only"> </span>
        </p>
        {showProduct && (
          <p className={cn('mt-1 text-[0.625rem] font-medium uppercase tracking-[0.14em]', light ? 'text-white/70' : 'text-ink-secondary')}>
            Compliance
          </p>
        )}
      </div>
    </div>
  );
}
