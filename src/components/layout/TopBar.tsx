import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Bell, CircleHelp, LogOut, Menu, Search, Settings, UserRound } from 'lucide-react';
import { findNavItem } from '@/constants/navigation';
import { ROUTES } from '@/constants/routes';
import { ROLE_LABEL } from '@/constants/labels';
import { useAuth } from '@/app/contexts/AuthContext';
import { useOrganisation } from '@/app/contexts/OrganisationContext';
import { useShell } from '@/app/contexts/ShellContext';
import { useClock } from '@/hooks/useClock';
import { notificationsKey } from '@/hooks/useNotifications';
import { notificationService } from '@/services/notificationService';
import { Avatar } from '@/components/ui/Avatar';
import { DropdownMenu } from '@/components/ui/DropdownMenu';
import { APP_TIME_ZONE } from '@/utils/format';
import { Breadcrumbs, type Crumb } from './Breadcrumbs';

const PAGE_TITLES: Record<string, string> = {
  [ROUTES.notifications]: 'Notifications',
  [ROUTES.profile]: 'My profile',
  [ROUTES.onboarding]: 'Organisation set-up',
  [ROUTES.paymentCheckout]: 'Payment checkout (simulator)',
};

const timeFmt = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: APP_TIME_ZONE });
const dayFmt = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: APP_TIME_ZONE });

export function TopBar() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { current } = useOrganisation();
  const { setMobileNavOpen, setSearchOpen, setNotificationsOpen, setHelpOpen, pageCrumb } = useShell();
  const now = useClock();
  const { data: notifications } = useQuery({ queryKey: notificationsKey(current?.id), queryFn: () => notificationService.list(), enabled: !!current });
  const unread = notifications?.filter((n) => !n.read).length ?? 0;

  const match = findNavItem(pathname);
  const isDetail = !!match && pathname !== match.item.path;
  const title = (isDetail && pageCrumb) || match?.item.label || PAGE_TITLES[pathname] || 'CHENGETA Compliance';
  const crumbs: Crumb[] = [{ label: current?.shortName ?? 'Home', to: ROUTES.dashboard }];
  if (match) {
    crumbs.push({ label: match.group.label }, { label: match.item.shortLabel ?? match.item.label, to: match.item.path });
    if (isDetail) crumbs.push({ label: pageCrumb ?? 'Details' });
  } else crumbs.push({ label: title });

  useEffect(() => {
    document.title = `${title} · CHENGETA Compliance`;
  }, [title]);

  // Global shortcut: Ctrl/⌘ + K opens search.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setSearchOpen]);

  const fullName = user ? `${user.firstName} ${user.lastName}` : '';
  const iconBtn =
    'relative inline-flex h-9 w-9 items-center justify-center rounded-md text-ink-secondary hover:bg-white hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-secondary';

  return (
    <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center gap-3 border-b border-line/80 bg-workspace/95 px-4 backdrop-blur sm:px-6">
      <button type="button" className={`${iconBtn} lg:hidden`} onClick={() => setMobileNavOpen(true)} aria-label="Open navigation">
        <Menu className="h-5 w-5" />
      </button>

      <div className="min-w-0 flex-1">
        <div className="hidden sm:block">
          <Breadcrumbs items={crumbs} />
        </div>
        <p className="truncate text-sm font-medium text-ink sm:hidden">{title}</p>
      </div>

      <button
        type="button"
        onClick={() => setSearchOpen(true)}
        className="hidden h-9 w-[min(320px,30vw)] items-center gap-2 rounded-full border border-line-strong bg-white px-3.5 text-xs text-ink-muted shadow-card hover:border-brand-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-secondary md:flex"
        aria-label="Search vehicles, drivers, documents and records"
      >
        <Search className="h-3.5 w-3.5" aria-hidden />
        <span className="flex-1 text-left">Search fleet, drivers, records…</span>
        <kbd className="rounded border border-line bg-workspace px-1.5 font-sans text-[0.625rem] text-ink-secondary">Ctrl K</kbd>
      </button>
      <button type="button" className={`${iconBtn} md:hidden`} onClick={() => setSearchOpen(true)} aria-label="Search">
        <Search className="h-[18px] w-[18px]" />
      </button>

      <div className="hidden items-baseline gap-1.5 border-l border-line pl-4 xl:flex" aria-label="Local time, Harare">
        <span className="text-xl font-medium tabular-nums tracking-tight text-brand-deep">{timeFmt.format(now)}</span>
        <span className="text-2xs text-ink-secondary">{dayFmt.format(now)} · CAT</span>
      </div>

      <div className="flex items-center gap-0.5">
        <button type="button" className={iconBtn} onClick={() => setHelpOpen(true)} aria-label="Help and support">
          <CircleHelp className="h-[18px] w-[18px]" />
        </button>
        <button
          type="button"
          className={iconBtn}
          onClick={() => setNotificationsOpen(true)}
          aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
        >
          <Bell className="h-[18px] w-[18px]" />
          {unread > 0 && (
            <span className="absolute right-1 top-1 min-w-[16px] rounded-full bg-danger px-1 text-center text-[0.5625rem] font-semibold leading-4 text-white ring-2 ring-workspace">
              {unread}
            </span>
          )}
        </button>
        <DropdownMenu
          label="User menu"
          menuClassName="w-64"
          header={
            <div>
              <p className="text-xs font-medium text-ink">{fullName}</p>
              <p className="truncate text-2xs text-ink-secondary">{user?.email}</p>
              <p className="mt-1 text-2xs text-ink-secondary">
                {user ? ROLE_LABEL[user.role] : ''} · {current?.name}
              </p>
            </div>
          }
          items={[
            { id: 'profile', label: 'My profile', icon: <UserRound className="h-3.5 w-3.5" />, onSelect: () => navigate(ROUTES.profile) },
            {
              id: 'org',
              label: 'Organisation settings',
              icon: <Settings className="h-3.5 w-3.5" />,
              onSelect: () => navigate(ROUTES.organisation),
            },
            { id: 'logout', label: 'Sign out', tone: 'danger', icon: <LogOut className="h-3.5 w-3.5" />, onSelect: () => navigate(ROUTES.logout) },
          ]}
          trigger={({ toggle, ariaProps }) => (
            <button
              type="button"
              onClick={toggle}
              {...ariaProps}
              aria-label="User menu"
              className="ml-1 flex items-center gap-2 rounded-full p-0.5 pr-0.5 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-secondary sm:pr-3"
            >
              <Avatar name={fullName || 'User'} />
              <span className="hidden text-left leading-tight sm:block">
                <span className="block text-xs font-medium text-ink">{user?.firstName}</span>
                <span className="block max-w-[9rem] truncate text-[0.625rem] text-ink-secondary">{current?.shortName}</span>
              </span>
            </button>
          )}
        />
      </div>
    </header>
  );
}
