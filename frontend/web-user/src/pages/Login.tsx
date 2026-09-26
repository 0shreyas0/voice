import { useState, type FormEvent } from 'react';
import { Navigate } from 'react-router-dom';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';

type Mode = 'login' | 'signup';

export default function LoginPage() {
  const { session, notice, signIn } = useAuth();

  const [mode, setMode] = useState<Mode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Signing in sets the session, which re-renders this redirect: new accounts start with
  // contacts, returning users land on their history.
  if (session) return <Navigate to={mode === 'signup' ? '/contacts' : '/alerts'} replace />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res =
        mode === 'login'
          ? await api.login({ email: email.trim(), password })
          : await api.signup({ email: email.trim(), password, name: name.trim() });
      signIn(res);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  function switchMode(next: Mode) {
    setMode(next);
    setError(null);
  }

  return (
    <main className="auth-page" id="main">
      <div className="auth-card card">
        <div className="brand auth-brand">
          <span className="brand-mark" aria-hidden="true" />
          SilentSignal
        </div>
        <h1>{mode === 'login' ? 'Sign in' : 'Create your account'}</h1>
        <p className="muted">
          {mode === 'login'
            ? 'Manage your trusted contacts, safety phrases and alert history.'
            : 'Set up the people and phrases SilentSignal uses to keep you safe.'}
        </p>

        {notice && !error && (
          <div className="notice" role="status">
            {notice}
          </div>
        )}

        <form onSubmit={onSubmit} className="stack">
          {mode === 'signup' && (
            <div className="field">
              <label htmlFor="name">Your name</label>
              <input id="name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required />
              <span className="hint">Shown to your trusted contacts in alert messages.</span>
            </div>
          )}
          <div className="field">
            <label htmlFor="email">Email</label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              required
            />
          </div>
          <div className="field">
            <label htmlFor="password">Password</label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              minLength={mode === 'signup' ? 8 : undefined}
              required
            />
            {mode === 'signup' && <span className="hint">At least 8 characters.</span>}
          </div>

          {error && (
            <div className="notice notice-error" role="alert">
              {error}
            </div>
          )}

          <button type="submit" disabled={busy}>
            {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
          </button>
        </form>

        <p className="auth-switch">
          {mode === 'login' ? (
            <>
              New to SilentSignal?{' '}
              <button type="button" className="link-button" onClick={() => switchMode('signup')}>
                Create an account
              </button>
            </>
          ) : (
            <>
              Already have an account?{' '}
              <button type="button" className="link-button" onClick={() => switchMode('login')}>
                Sign in
              </button>
            </>
          )}
        </p>
      </div>
    </main>
  );
}
