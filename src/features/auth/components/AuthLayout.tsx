import type { ReactNode } from 'react';
import { ShieldCheck } from 'lucide-react';
import { env, isDemonstrationMode } from '@/config/env';
import { Logo } from '@/components/brand/Logo';
import { ProductIllustration } from './ProductIllustration';

interface AuthLayoutProps {
  title: string;
  subtitle?: string;
  children: ReactNode;
}

/** Decorative tonal waves for the blue panel, after the reference's login card. */
function PanelWaves() {
  return (
    <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 400 640" preserveAspectRatio="none" aria-hidden>
      <path d="M0 70C90 30 170 120 260 90s110-60 140-50V0H0Z" fill="#073B70" opacity="0.45" />
      <path d="M0 140c80-40 150 40 240 10s120-70 160-50V0H0Z" fill="#073B70" opacity="0.25" />
      <path d="M0 520c90-40 160 40 250 10s110-60 150-40v150H0Z" fill="#1678C8" opacity="0.35" />
      <path d="M0 580c100-30 170 30 260 0s100-40 140-30v90H0Z" fill="#1678C8" opacity="0.4" />
    </svg>
  );
}

export function AuthLayout({ title, subtitle, children }: AuthLayoutProps) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#EEF3F9] p-0 sm:p-6 lg:p-10">
      <div className="flex w-full max-w-6xl flex-col overflow-hidden bg-white shadow-raised sm:rounded-2xl lg:min-h-[640px] lg:flex-row">
        {/* LEFT — blue form panel */}
        <div className="relative flex flex-col overflow-hidden bg-brand px-6 py-10 text-white sm:px-10 lg:w-[44%] lg:px-12">
          <PanelWaves />
          <div className="relative z-10 flex flex-1 flex-col">
            <div className="lg:hidden">
              <Logo tone="light" />
            </div>
            <div className="my-auto w-full max-w-sm self-center pt-8 lg:pt-0">
              <h1 className="text-[1.625rem] font-semibold leading-tight">{title}</h1>
              {subtitle && <p className="mt-2 text-sm text-white/80">{subtitle}</p>}
              <div className="mt-8">{children}</div>
            </div>
            <p className="mt-10 text-center text-[0.6875rem] text-white/60">
              © {new Date().getFullYear()} {env.companyName}. All rights reserved.
            </p>
          </div>
        </div>

        {/* RIGHT — brand panel */}
        <div className="relative hidden flex-1 flex-col items-center justify-between px-10 py-10 lg:flex">
          <div className="flex w-full justify-end">
            <div className="flex items-center gap-2.5">
              <Logo showProduct={false} />
              <span className="border-l border-line pl-2.5 text-[0.625rem] font-medium uppercase tracking-[0.18em] text-ink-secondary">
                Technologies
              </span>
            </div>
          </div>

          <ProductIllustration className="w-full max-w-[460px]" />

          <div className="text-center">
            <p className="text-[2.125rem] font-semibold leading-none tracking-[0.02em] text-brand">
              CHENGETA <span className="font-normal text-brand-deep">Compliance</span>
            </p>
            <div className="mx-auto mt-3 flex max-w-sm items-center gap-3">
              <span className="h-px flex-1 bg-brand-200" />
              <span className="text-[0.6875rem] font-semibold tracking-[0.28em] text-brand-deep">{env.tagline}</span>
              <span className="h-px flex-1 bg-brand-200" />
            </div>
            <p className="mx-auto mt-4 max-w-md text-xs leading-relaxed text-ink-secondary">
              One workspace for your fleet’s licences, insurance, roadworthiness, permits, tolls and documents — with expiry
              monitoring, renewal reminders and auditable compliance histories.
            </p>
          </div>

          <p className="flex items-center gap-1.5 text-[0.6875rem] text-ink-muted">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
            Compliance record management. Not a government registration service.
            {isDemonstrationMode && <span className="ml-1 font-medium text-warning-text">· Demonstration environment</span>}
          </p>
        </div>
      </div>
    </div>
  );
}

/** Inline alert used on the blue panel. */
export function AuthAlert({ tone, children }: { tone: 'error' | 'info' | 'success'; children: ReactNode }) {
  const styles = {
    error: 'border-[#FFB4B4]/60 bg-[#DC5252]/25',
    info: 'border-white/25 bg-white/10',
    success: 'border-[#7FDDB5]/60 bg-[#16A36A]/25',
  } as const;
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`rounded-md border px-3 py-2.5 text-xs text-white ${styles[tone]}`}>
      {children}
    </div>
  );
}
