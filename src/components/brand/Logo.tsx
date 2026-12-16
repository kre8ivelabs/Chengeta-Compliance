import { cn } from '@/utils/cn';

/** CHENGETA mark: an open shield around a "C", sealed by a green check. */
export function LogoMark({ className, inverted }: { className?: string; inverted?: boolean }) {
  const blue = inverted ? '#FFFFFF' : '#0E64A8';
  const green = '#5BDD0C';
  return (
    <svg viewBox="205 225 610 610" className={className} aria-hidden focusable="false">
      <path
        d="M354 625Q272 480 263 318Q400 312 500 277Q600 312 740 318Q738 400 725 462"
        fill="none"
        stroke={blue}
        strokeWidth="64"
        strokeMiterlimit="8"
      />
      <path d="M607 430A120 120 0 1 0 607 580" fill="none" stroke={blue} strokeWidth="62" />
      <path d="M392 668 500 774 697 586" fill="none" stroke={green} strokeWidth="70" strokeMiterlimit="8" />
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
        <p className={cn('text-[0.8125rem] font-semibold tracking-[0.08em]', light ? 'text-white' : 'text-brand-deep')}>CHENGETA</p>
        {showProduct && (
          <p className={cn('mt-1 text-[0.625rem] font-medium uppercase tracking-[0.14em]', light ? 'text-white/70' : 'text-ink-secondary')}>
            Compliance
          </p>
        )}
      </div>
    </div>
  );
}
