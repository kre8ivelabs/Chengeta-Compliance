import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

interface ShellContextValue {
  collapsed: boolean;
  toggleCollapsed(): void;
  mobileNavOpen: boolean;
  setMobileNavOpen(open: boolean): void;
  searchOpen: boolean;
  setSearchOpen(open: boolean): void;
  notificationsOpen: boolean;
  setNotificationsOpen(open: boolean): void;
  helpOpen: boolean;
  setHelpOpen(open: boolean): void;
  /** Label for the last breadcrumb on detail pages (e.g. a fleet number). */
  pageCrumb: string | null;
  setPageCrumb(label: string | null): void;
}

const ShellContext = createContext<ShellContextValue | null>(null);
const COLLAPSE_KEY = 'chengeta.sidebarCollapsed';

export function ShellProvider({ children }: { children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(() => window.localStorage.getItem(COLLAPSE_KEY) === '1');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [pageCrumb, setPageCrumb] = useState<string | null>(null);

  const toggleCollapsed = useCallback(() => {
    setCollapsed((c) => {
      window.localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1');
      return !c;
    });
  }, []);

  const value = useMemo(
    () => ({
      collapsed,
      toggleCollapsed,
      mobileNavOpen,
      setMobileNavOpen,
      searchOpen,
      setSearchOpen,
      notificationsOpen,
      setNotificationsOpen,
      helpOpen,
      setHelpOpen,
      pageCrumb,
      setPageCrumb,
    }),
    [collapsed, toggleCollapsed, mobileNavOpen, searchOpen, notificationsOpen, helpOpen, pageCrumb],
  );
  return <ShellContext.Provider value={value}>{children}</ShellContext.Provider>;
}

export function useShell(): ShellContextValue {
  const ctx = useContext(ShellContext);
  if (!ctx) throw new Error('useShell must be used inside <ShellProvider>');
  return ctx;
}
