import type { ReactNode } from 'react';
import { formatMinorAmount } from '@/domain/entitlements';
import type { Currency } from '@/types/compliance';

/** A plain, accessible table with the workspace styling. */
export function SimpleTable({ caption, headers, children, minWidth = 760, empty }: { caption: string; headers: (string | { label: string; right?: boolean; srOnly?: boolean })[]; children: ReactNode; minWidth?: number; empty?: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm" style={{ minWidth }}>
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-line bg-workspace text-left text-xs text-ink-secondary">
            {headers.map((h, i) => {
              const o = typeof h === 'string' ? { label: h } : h;
              return (
                <th key={`${o.label}-${i}`} scope="col" className={`px-3 py-2.5 font-medium ${o.right ? 'text-right' : ''}`}>
                  {o.srOnly ? <span className="sr-only">{o.label}</span> : o.label}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">{children}</tbody>
      </table>
      {empty}
    </div>
  );
}

export const money = (minor: number, currency: string) => formatMinorAmount(minor, currency);

/** Amounts per currency, never summed across currencies. */
export function CurrencyAmounts({ amounts, empty = '—', className = '' }: { amounts: Partial<Record<Currency, number>>; empty?: string; className?: string }) {
  const rows = Object.entries(amounts).filter(([, v]) => (v ?? 0) !== 0);
  if (!rows.length) return <span className={className}>{empty}</span>;
  return (
    <span className={`flex flex-col ${className}`}>
      {rows.map(([c, v]) => (
        <span key={c} className="tabular-nums">
          {money(v ?? 0, c)}
        </span>
      ))}
    </span>
  );
}

export function Notice({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'warning' }) {
  return (
    <p role="note" className={`rounded-card border px-4 py-3 text-sm ${tone === 'warning' ? 'border-warning/40 bg-warning-soft text-warning-text' : 'border-brand-200 bg-brand-light text-brand-deep'}`}>
      {children}
    </p>
  );
}

/** Parses a decimal amount typed by a person into minor units; NaN when invalid. */
export function parseAmount(v: string): number {
  if (!/^\d+(\.\d{1,2})?$/.test(v.trim())) return Number.NaN;
  return Math.round(Number(v) * 100);
}
