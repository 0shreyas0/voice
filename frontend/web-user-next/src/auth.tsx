import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  clearSession,
  loadSession,
  saveSession,
  setUnauthorizedHandler,
  type AuthResponse,
  type Session,
  type User,
} from './api';

interface AuthContextValue {
  session: Session | null;
  /** Message for the login screen after an involuntary sign-out (e.g. expired session). */
  notice: string | null;
  signIn: (res: AuthResponse) => void;
  signOut: (notice?: string) => void;
  updateUser: (user: User) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(loadSession);
  const [notice, setNotice] = useState<string | null>(null);

  // Clearing the session is enough: <RequireAuth> redirects to /login.
  const signOut = useCallback((message?: string) => {
    clearSession();
    setSession(null);
    setNotice(message ?? null);
  }, []);

  const signIn = useCallback((res: AuthResponse) => {
    const next = { token: res.access_token, user: res.user };
    saveSession(next);
    setSession(next);
    setNotice(null);
  }, []);

  const updateUser = useCallback((user: User) => {
    setSession((prev) => {
      if (!prev) return prev;
      const next = { ...prev, user };
      saveSession(next);
      return next;
    });
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => signOut('Your session has ended. Please sign in again.'));
    return () => setUnauthorizedHandler(null);
  }, [signOut]);

  const value = useMemo(
    () => ({ session, notice, signIn, signOut, updateUser }),
    [session, notice, signIn, signOut, updateUser],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
