import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { AuthUser, LoginCredentials } from '@/types/auth';
import { authService } from '@/services/auth/authService';
import { onUnauthorised } from '@/services/api/client';

type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated' | 'expired';

interface AuthContextValue {
  status: AuthStatus;
  user: AuthUser | null;
  login(credentials: LoginCredentials): Promise<void>;
  logout(): Promise<void>;
  isPlatformAdmin: boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<AuthUser | null>(null);
  const queryClient = useQueryClient();

  useEffect(() => {
    let cancelled = false;
    authService.getSession().then((session) => {
      if (cancelled) return;
      setUser(session?.user ?? null);
      setStatus(session ? 'authenticated' : 'unauthenticated');
    });
    const off = onUnauthorised(() => {
      setUser(null);
      setStatus('expired');
      queryClient.clear();
    });
    return () => {
      cancelled = true;
      off();
    };
  }, [queryClient]);

  const login = useCallback(async (credentials: LoginCredentials) => {
    const session = await authService.login(credentials);
    setUser(session.user);
    setStatus('authenticated');
  }, []);

  const logout = useCallback(async () => {
    await authService.logout();
    queryClient.clear();
    setUser(null);
    setStatus('unauthenticated');
  }, [queryClient]);

  const value = useMemo<AuthContextValue>(
    () => ({ status, user, login, logout, isPlatformAdmin: user?.platformRole === 'platform_admin' }),
    [status, user, login, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
