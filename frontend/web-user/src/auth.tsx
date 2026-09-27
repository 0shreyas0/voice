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
  // Read after mount: the server has no localStorage, so reading it in the first render would make the
  // server HTML and the client's first render disagree (hydration error).
  const [session, setSession] = useState<Session | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setSession(loadSession());
    setLoaded(true);
  }, []);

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
  // Render nothing until the stored session is known, so no page redirects on a session that isn't loaded yet.
  return <AuthContext.Provider value={value}>{loaded ? children : null}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
