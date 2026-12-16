import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { Menu, X } from 'lucide-react';
import { Logo } from '@/components/brand/Logo';
import { ButtonLink } from '@/components/ui/ButtonLink';
import { useAuth } from '@/app/contexts/AuthContext';
import { homeFor } from '@/app/workspace';
import { ROUTES } from '@/constants/routes';
import { cn } from '@/utils/cn';
import { COMPANY, TAGLINE } from '../../../site/src/content';
import { FINAL_CTA, LIMITS } from './content';
import { siteConfig } from './siteConfig';
import { CookieNotice } from './CookieNotice';

export const NAV_LINKS = [
  { to: ROUTES.home, label: 'Home', end: true },
  { to: ROUTES.product, label: 'Platform' },
  { to: ROUTES.solutions, label: 'Solutions' },
  { to: ROUTES.payMyFines, label: 'PayMyFines' },
  { to: ROUTES.pricing, label: 'Pricing' },
  { to: ROUTES.about, label: 'About' },
  { to: ROUTES.contact, label: 'Contact' },
];

/** The public website frame: header, footer and the trial call to action. Same origin as the application. */
export function MarketingLayout() {
  const [open, setOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  // Escape closes the mobile menu and returns focus to its button.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      menuButton.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);
  const { pathname } = useLocation();
  const { status, user } = useAuth();
  useEffect(() => {
    setOpen(false);
    window.scrollTo(0, 0);
  }, [pathname]);

  return (
    <div className="flex min-h-screen flex-col bg-white text-ink">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-white focus:px-3 focus:py-2 focus:text-sm focus:shadow-raised">
        Skip to content
      </a>
      <header className="sticky top-0 z-40 border-b border-line/70 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-6 px-5">
          <Link to={ROUTES.home} className="rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-secondary">
            <Logo />
            <span className="sr-only"> home</span>
          </Link>
          <nav aria-label="Main" className="hidden lg:block">
            <ul className="flex items-center gap-1">
              {NAV_LINKS.map((l) => (
                <li key={l.to}>
                  <NavLink to={l.to} end={'end' in l} className={({ isActive }) => cn('rounded-md px-3 py-2 text-sm transition-colors hover:text-brand', isActive ? 'font-medium text-brand' : 'text-ink-subtle')}>
                    {l.label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
          <div className="hidden items-center gap-2 lg:flex">
            {status === 'authenticated' && user ? (
              <ButtonLink to={homeFor(user)} variant="secondary">
                Go to your workspace
              </ButtonLink>
            ) : (
              <>
                <ButtonLink to={ROUTES.login} variant="ghost">
                  Sign In
                </ButtonLink>
                <ButtonLink to={ROUTES.register}>Start Free Trial</ButtonLink>
              </>
            )}
          </div>
          <button ref={menuButton} type="button" className="rounded-md p-2 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-secondary lg:hidden" aria-expanded={open} aria-controls="mobile-nav" onClick={() => setOpen((o) => !o)}>
            {open ? <X className="h-5 w-5" aria-hidden /> : <Menu className="h-5 w-5" aria-hidden />}
            <span className="sr-only">{open ? 'Close menu' : 'Open menu'}</span>
          </button>
        </div>
        {open && (
          <nav id="mobile-nav" aria-label="Main" className="border-t border-line bg-white px-5 pb-5 lg:hidden">
            <ul className="py-2">
              {NAV_LINKS.map((l) => (
                <li key={l.to}>
                  <NavLink to={l.to} end={'end' in l} className={({ isActive }) => cn('block rounded-md px-2 py-2.5 text-base', isActive ? 'font-medium text-brand' : 'text-ink')}>
                    {l.label}
                  </NavLink>
                </li>
              ))}
            </ul>
            <div className="grid gap-2">
              {status === 'authenticated' && user ? (
                <ButtonLink to={homeFor(user)} variant="secondary" size="lg">
                  Go to your workspace
                </ButtonLink>
              ) : (
                <>
                  <ButtonLink to={ROUTES.register} size="lg">
                    Start your 14-day free trial
                  </ButtonLink>
                  <ButtonLink to={ROUTES.login} variant="secondary" size="lg">
                    Sign In
                  </ButtonLink>
                </>
              )}
            </div>
          </nav>
        )}
      </header>

      <main id="main" tabIndex={-1} className="flex-1 focus:outline-none">
        <Outlet />
      </main>

      <footer className="bg-brand-deeper text-white/80">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 py-14 sm:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr_1fr_1fr]">
          <div className="sm:col-span-2 lg:col-span-1">
            <Logo tone="light" />
            <p className="mt-4 text-xs font-medium tracking-[0.2em] text-white">{TAGLINE}</p>
            <p className="mt-3 max-w-xs text-sm leading-relaxed">{COMPANY} builds CHENGETA Compliance, the enterprise fleet compliance and financial management platform for organisations that run vehicles and drivers.</p>
          </div>
          <FooterColumn title="Product" links={[{ to: ROUTES.product, label: 'Platform overview' }, { to: ROUTES.payMyFines, label: 'PayMyFines' }, { to: ROUTES.features, label: 'Features' }, { to: ROUTES.pricing, label: 'Pricing' }]} />
          <FooterColumn title="Solutions" links={[{ to: ROUTES.solutions, label: 'By team and industry' }, { to: `${ROUTES.contact}?type=demonstration`, label: 'Request a demonstration' }, { to: `${ROUTES.contact}?type=enterprise_sales&plan=enterprise`, label: 'Enterprise quotation' }]} />
          <FooterColumn title="Company" links={[{ to: ROUTES.about, label: 'About' }, { to: ROUTES.contact, label: 'Contact' }, { to: ROUTES.faq, label: 'FAQ' }]} />
          <FooterColumn title="Account and legal" links={[{ to: ROUTES.register, label: 'Start free trial' }, { to: ROUTES.login, label: 'Sign in' }, { to: ROUTES.privacy, label: 'Privacy Policy' }, { to: ROUTES.terms, label: 'Terms and Conditions' }]} />
        </div>
        <div className="border-t border-white/10">
          <div className="mx-auto max-w-6xl space-y-3 px-5 py-6 text-xs leading-relaxed text-white/60">
            <p>{LIMITS[0]}</p>
            <p>
              © {new Date().getFullYear()} {COMPANY}. {siteConfig.contactEmail ? <a className="underline-offset-2 hover:underline" href={`mailto:${siteConfig.contactEmail}`}>{siteConfig.contactEmail}</a> : null}
            </p>
          </div>
        </div>
      </footer>
      <CookieNotice />
    </div>
  );
}

function FooterColumn({ title, links }: { title: string; links: { to: string; label: string }[] }) {
  return (
    <div>
      <p className="text-xs font-medium uppercase tracking-[0.14em] text-white">{title}</p>
      <ul className="mt-4 space-y-2.5 text-sm">
        {links.map((l) => (
          <li key={l.to}>
            <Link to={l.to} className="hover:text-white">
              {l.label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Section wrapper with consistent spacing. */
export function Section({ id, tone = 'white', className, children }: { id?: string; tone?: 'white' | 'tint' | 'deep'; className?: string; children: ReactNode }) {
  return (
    <section id={id} className={cn(tone === 'tint' && 'bg-workspace', tone === 'deep' && 'bg-brand-deep text-white', className)}>
      <div className="mx-auto max-w-6xl px-5 py-16 md:py-24">{children}</div>
    </section>
  );
}

export function SectionHeading({ eyebrow, title, body, align = 'left', tone = 'dark' }: { eyebrow?: string; title: string; body?: string; align?: 'left' | 'center'; tone?: 'dark' | 'light' }) {
  return (
    <div className={cn('max-w-2xl', align === 'center' && 'mx-auto text-center')}>
      {eyebrow && <p className={cn('text-xs font-medium uppercase tracking-[0.16em]', tone === 'light' ? 'text-white/70' : 'text-brand')}>{eyebrow}</p>}
      <h2 className={cn('mt-3 text-3xl font-semibold tracking-tight md:text-[2.125rem] md:leading-tight', tone === 'light' ? 'text-white' : 'text-ink')}>{title}</h2>
      {body && <p className={cn('mt-4 text-base leading-relaxed', tone === 'light' ? 'text-white/80' : 'text-ink-subtle')}>{body}</p>}
    </div>
  );
}

/** Closing call to action used on every page. */
export function FinalCta() {
  return (
    <section className="bg-brand-deep">
      <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-5 py-14 md:flex-row md:items-center">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-white md:text-3xl">{FINAL_CTA.title}</h2>
          <p className="mt-2 text-white/75">14 days free, no credit card required. Your trial starts when you confirm your email address.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <ButtonLink to={ROUTES.register} variant="inverse" size="lg">
            {FINAL_CTA.primary}
          </ButtonLink>
          <Link to={ROUTES.contact} className="rounded-md px-3 py-2 text-sm font-medium text-white underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white">
            {FINAL_CTA.secondary}
          </Link>
        </div>
      </div>
    </section>
  );
}

/** Kept for existing pages: the same closing call to action. */
export const TrialBand = FinalCta;
