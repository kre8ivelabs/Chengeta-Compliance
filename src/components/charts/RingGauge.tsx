import type { ReactNode } from 'react';
import { COLORS } from '@/styles/tokens';

interface RingGaugeProps {
  value: number; // 0–100
  size?: number;
  stroke?: number;
  color?: string;
  label: string;
  children?: ReactNode;
}

/** Single-value ring, drawn in SVG so it stays crisp at small sizes. */
export function RingGauge({ value, size = 56, stroke = 5, color = COLORS.brand, label, children }: RingGaugeProps) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <div className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} role="img" aria-label={`${label}: ${Math.round(clamped)}%`} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={COLORS.track} strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${(clamped / 100) * c} ${c}`}
          style={{ transition: 'stroke-dasharray 500ms ease-out' }}
        />
      </svg>
      {children && <div className="absolute inset-0 flex items-center justify-center">{children}</div>}
    </div>
  );
}
