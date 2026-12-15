import { useEffect, useRef } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router';
import { ChevronsLeft, ChevronsRight, Lock, LogOut, Settings, UserRound, X } from 'lucide-react';
import { NAVIGATION } from '@/constants/navigation';
import { ROUTES } from '@/constants/routes';
import { ROLE_LABEL } from '@/constants/labels';
import { useAuth } from '@/app/contexts/AuthContext';
import { useShell } from '@/app/contexts/ShellContext';
import { useNavBadges } from '@/hooks/useNavBadges';
import { LogoMark } from '@/components/brand/Logo';
import { Avatar } from '@/components/ui/Avatar';
import { DropdownMenu } from '@/components/ui/DropdownMenu';
import { OrganisationSwitcher } from '@/components/navigation/OrganisationSwitcher';
import { cn } from '@/utils/cn';
import { useOrganisation } from '@/app/contexts/OrganisationContext';
import { useNavAccess } from '@/app/ModuleGate';

interface SidebarProps {
  /** Rendered inside the mobile drawer: always expanded, shows a close button. */
  variant?: 'desktop' | 'drawer';
}

/**
 * Two-tone navigation sidebar modelled on the reference: a deep-blue icon rail
 * with a primary-blue label column. The active item is a white tab that joins
 * the workspace.
 */
export function Sidebar({ variant = 'desktop' }: SidebarProps) {
  const { collapsed: storedCollapsed, toggleCollapsed, setMobileNavOpen } = useShell();
  const { user, isPlatformAdmin } = useAuth();
  const badges = useNavBadges();
  const navigate = useNavigate();
  const collapsed = variant === 'desktop' && storedCollapsed;
  const navRef = useRef<HTMLElement>(null);
  const { pathname } = useLocation();

  // Keep the active item visible when the list is taller than the viewport.
  useEffect(() => {
    navRef.current?.querySelector<HTMLElement>('a[aria-current="page"]')?.scrollIntoView({ block: 'nearest' });
  }, [pathname, collapsed]);
  const fullName = user ? `${user.firstName} ${user.lastName}` : '';

  const { current } = useOrganisation();
  const canOpen = useNavAccess();
  // Platform staff without a customer grant see only the platform pages and help.
  // Members see only the modules their plan, the subscription state and their permissions allow.
  const visible = (i: (typeof NAVIGATION)[number]['items'][number]) =>
    i.platformOnly ? isPlatformAdmin : current ? canOpen(i) !== 'hidden' : i.id === 'help';
  const groups = NAVIGATION.map((g) => ({ ...g, items: g.items.filter(visible) })).filter((g) => g.items.length > 0);
  const locked = (i: (typeof NAVIGATION)[number]['items'][number]) => canOpen(i) === 'read_only';

  return (
    <aside
      aria-label="Primary"
      className={cn(
        'flex h-full flex-col text-white',
        'bg-[linear-gradient(to_right,#073B70_64px,#0756A5_64px)]',
        collapsed ? 'w-16 bg-brand-deep' : 'w-[260px]',
      )}
    >
      {/* Brand */}
      <div className={cn('grid h-16 shrink-0 items-center', collapsed ? 'grid-cols-[64px]' : 'grid-cols-[64px_1fr]')}>
        <span className="flex justify-center">
          <LogoMark className="h-9 w-9" inverted />
        </span>
        {!collapsed && (
          <div className="flex items-center justify-between pr-3">
            <div className="leading-none">
              <p className="text-[0.8125rem] font-semibold tracking-[0.1em]">CHENGETA</p>
              <p className="mt-1 text-[0.625rem] uppercase tracking-[0.16em] text-white/65">Compliance</p>
            </div>
            {variant === 'drawer' && (
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close navigation"
                className="rounded-md p-1.5 text-white/80 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        )}
      </div>

      <div className="shrink-0 border-y border-white/10">
        {(current || !isPlatformAdmin) && <OrganisationSwitcher collapsed={collapsed} />}
      </div>

      {/* Navigation */}
      <nav ref={navRef} className="sidebar-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden py-2">
        {variant === 'desktop' && (
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label={collapsed ? 'Expand navigation' : 'Collapse navigation'}
            aria-expanded={!collapsed}
            className={cn(
              'mb-1 grid w-full items-center py-1.5 text-left text-white/70 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/60',
              collapsed ? 'grid-cols-[64px]' : 'grid-cols-[64px_1fr]',
            )}
          >
            <span className="flex justify-center">
              {collapsed ? <ChevronsRight className="h-4 w-4" /> : <ChevronsLeft className="h-4 w-4" />}
            </span>
            {!collapsed && <span className="text-[0.625rem] font-medium uppercase tracking-[0.14em]">Navigation</span>}
          </button>
        )}
        {groups.map((group) => (
          <div key={group.id} className="mb-1.5">
            {collapsed ? (
              <div className="mx-auto my-2 h-px w-6 bg-white/15" aria-hidden />
            ) : (
              <p className="pb-1 pl-[76px] pr-3 pt-2.5 text-[0.625rem] font-medium uppercase tracking-[0.12em] text-white/55">
                {group.label}
              </p>
            )}
            <ul>
              {group.items.map((item) => {
                const Icon = item.icon;
                const badge = badges[item.id];
                return (
                  <li key={item.id} className="relative">
                    <NavLink
                      to={item.path}
                      onClick={() => setMobileNavOpen(false)}
                      title={collapsed ? item.label : undefined}
                      aria-label={collapsed ? item.label : undefined}
                      className={({ isActive }) =>
                        cn(
                          'group grid items-center py-[7px] text-[0.8125rem] outline-none transition-colors',
                          'focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/70',
                          collapsed ? 'grid-cols-[64px]' : 'grid-cols-[64px_1fr]',
                          isActive
                            ? 'ml-2 rounded-l-lg bg-workspace font-medium text-brand-deep'
                            : 'text-white/85 hover:bg-white/[0.07] hover:text-white',
                        )
                      }
                    >
                      {({ isActive }) => (
                        <>
                          <span className={cn('flex justify-center', isActive && '-ml-2')}>
                            <span
                              className={cn(
                                'relative flex h-7 w-7 items-center justify-center rounded-md',
                                isActive ? 'bg-brand text-white' : 'text-white/80 group-hover:text-white',
                              )}
                            >
                              <Icon className="h-[17px] w-[17px]" strokeWidth={1.75} aria-hidden />
                              {collapsed && badge ? (
                                <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-danger ring-2 ring-brand-deep" aria-hidden />
                              ) : null}
                            </span>
                          </span>
                          {!collapsed && (
                            <span className="flex min-w-0 items-center gap-2 pr-3">
                              <span className="truncate">{item.label}</span>
                              {locked(item) && (
                                <Lock className="ml-auto h-3.5 w-3.5 shrink-0 text-white/60" aria-label="Read-only" />
                              )}
                              {badge ? (
                                <span
                                  className="ml-auto rounded-full bg-danger px-1.5 text-[0.625rem] font-semibold leading-[18px] text-white"
                                  aria-label={`${badge} overdue`}
                                >
                                  {badge > 99 ? '99+' : badge}
                                </span>
                              ) : null}
                            </span>
                          )}
                        </>
                      )}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      {/* User */}
      <div className="shrink-0 border-t border-white/10">
        <DropdownMenu
          label="Account"
          align="left"
          placement="top"
          menuClassName="w-60"
          header={
            <div>
              <p className="text-xs font-medium text-ink">{fullName}</p>
              <p className="truncate text-2xs text-ink-secondary">{user?.email}</p>
            </div>
          }
          items={[
            { id: 'profile', label: 'My profile', icon: <UserRound className="h-3.5 w-3.5" />, onSelect: () => navigate(ROUTES.profile) },
            {
              id: 'settings',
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
              aria-label="Account menu"
              className={cn(
                'grid w-full items-center py-3 text-left hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/60',
                collapsed ? 'grid-cols-[64px]' : 'grid-cols-[64px_1fr]',
              )}
            >
              <span className="flex justify-center">
                <Avatar name={fullName || 'User'} className="bg-white/15 text-white" />
              </span>
              {!collapsed && (
                <span className="flex min-w-0 items-center gap-2 pr-3">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-medium">{fullName}</span>
                    <span className="block truncate text-[0.625rem] text-white/65">{user ? (isPlatformAdmin && !current ? 'CHENGETA platform staff' : ROLE_LABEL[user.role]) : ''}</span>
                  </span>
                  <Settings className="h-4 w-4 shrink-0 text-white/70" aria-hidden />
                </span>
              )}
            </button>
          )}
        />
      </div>
    </aside>
  );
}
