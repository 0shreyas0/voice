'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  clearSession,
  loadSession,
  saveSession,
  setUnauthorizedHandler,
  type Admin,
  type LoginResponse,
  type Session,
} from './api';

interface AuthContextValue {
  session: Session | null;
  /** Message for the login screen after an involuntary sign-out (e.g. expired token). */
  notice: string | null;
  signIn: (res: LoginResponse) => void;
  signOut: (notice?: string) => void;
  updateAdmin: (admin: Admin) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  // Read after mount: the server has no localStorage, so reading it in the first render would make the
  // server HTML and the client's first render disagree (hydration error).
  const [session, setSession] = useState<Session | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setSession(loadSession());
    setLoaded(true);
  }, []);

  // Clearing the session is enough: the dashboard layout redirects to /login.
  const signOut = useCallback((message?: string) => {
    clearSession();
    setSession(null);
    setNotice(message ?? null);
  }, []);

  const signIn = useCallback((res: LoginResponse) => {
    const next = { token: res.access_token, admin: res.admin };
    saveSession(next);
    setSession(next);
    setNotice(null);
  }, []);

  const updateAdmin = useCallback((admin: Admin) => {
    setSession((prev) => {
      if (!prev) return prev;
      const next = { ...prev, admin };
      saveSession(next);
      return next;
    });
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => signOut('Your session has expired. Please sign in again.'));
    return () => setUnauthorizedHandler(null);
  }, [signOut]);

  const value = useMemo(
    () => ({ session, notice, signIn, signOut, updateAdmin }),
    [session, notice, signIn, signOut, updateAdmin],
  );
  // Render nothing until the stored session is known, so no page redirects on a session that isn't loaded yet.
  return <AuthContext.Provider value={value}>{loaded ? children : null}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
