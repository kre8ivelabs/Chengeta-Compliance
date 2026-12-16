import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { AuthUser, LoginCredentials, LoginResult, MfaChallenge, Session } from '@/types/auth';
import { authService } from '@/services/auth/authService';
import { onUnauthorised } from '@/services/api/client';

type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated' | 'expired';

interface AuthContextValue {
  status: AuthStatus;
  user: AuthUser | null;
  /** Resolves with the result so the sign-in page can show the second-factor step. */
  login(credentials: LoginCredentials): Promise<LoginResult>;
  /** Second-factor step of the current sign-in, if one is in progress. */
  mfaChallenge: MfaChallenge | null;
  /** Finishes a sign-in after the second factor (verify or enrolment). */
  completeSignIn(session: Session): void;
  cancelMfa(): Promise<void>;
  logout(): Promise<void>;
  isPlatformAdmin: boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [mfaChallenge, setMfaChallenge] = useState<MfaChallenge | null>(null);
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
    const result = await authService.login(credentials);
    if (result.kind === 'mfa') {
      setMfaChallenge(result.challenge);
      setStatus('unauthenticated');
    } else {
      setMfaChallenge(null);
      setUser(result.session.user);
      setStatus('authenticated');
    }
    return result;
  }, []);

  const completeSignIn = useCallback((session: Session) => {
    setMfaChallenge(null);
    setUser(session.user);
    setStatus('authenticated');
  }, []);

  const cancelMfa = useCallback(async () => {
    setMfaChallenge(null);
    await authService.logout().catch(() => undefined);
  }, []);

  const logout = useCallback(async () => {
    await authService.logout();
    queryClient.clear();
    setUser(null);
    setStatus('unauthenticated');
  }, [queryClient]);

  const value = useMemo<AuthContextValue>(
    () => ({ status, user, login, mfaChallenge, completeSignIn, cancelMfa, logout, isPlatformAdmin: !!user?.platformRole && user.workspace === 'platform' }),
    [status, user, login, mfaChallenge, completeSignIn, cancelMfa, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
