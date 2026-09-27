'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { api, errorMessage } from '../../api';
import { useAuth } from '../../auth';

type Mode = 'login' | 'signup';

function WaveIcon() {
  return (
    <svg width="32" height="32" viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <rect width="32" height="32" rx="10" fill="#0D7377" />
      <path d="M6 18 Q9 10 13 16 Q17 22 21 14 Q25 8 26 14" stroke="white" strokeWidth="2.2" strokeLinecap="round" fill="none" />
    </svg>
  );
}

export default function LoginPage() {
  const { session, notice, signIn } = useAuth();
  const router = useRouter();
  const [mode, setMode] = useState<Mode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (session) {
    router.replace(mode === 'signup' ? '/contacts' : '/alerts');
    return null;
  }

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
      router.replace(mode === 'signup' ? '/contacts' : '/alerts');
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
        <div className="auth-header">
          <WaveIcon />
          <h1>{mode === 'login' ? 'Welcome back' : 'Create your account'}</h1>
          <p>
            {mode === 'login'
              ? 'Manage your trusted contacts, safety phrases, and alert history.'
              : 'Set up the people and phrases SilentSignal uses to keep you safe.'}
          </p>
        </div>

        {notice && !error && (
          <div className="notice" role="status">{notice}</div>
        )}

        <form onSubmit={onSubmit} className="stack" noValidate>
          {mode === 'signup' && (
            <div className="field">
              <label htmlFor="login-name">Your name</label>
              <input
                id="login-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="name"
                placeholder="Alex Johnson"
                required
              />
              <span className="hint">Shown to your trusted contacts in alert messages.</span>
            </div>
          )}
          <div className="field">
            <label htmlFor="login-email">Email</label>
            <input
              id="login-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              placeholder="you@example.com"
              required
            />
          </div>
          <div className="field">
            <label htmlFor="login-password">Password</label>
            <input
              id="login-password"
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
            <div className="notice notice-error" role="alert">{error}</div>
          )}

          <button type="submit" disabled={busy} style={{ marginTop: '0.25rem' }}>
            {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
          </button>
        </form>

        <p className="auth-footer">
          {mode === 'login' ? (
            <>
              New to SilentSignal?{' '}
              <button type="button" className="link-btn" onClick={() => switchMode('signup')}>
                Create an account
              </button>
            </>
          ) : (
            <>
              Already have an account?{' '}
              <button type="button" className="link-btn" onClick={() => switchMode('login')}>
                Sign in
              </button>
            </>
          )}
        </p>
      </div>
    </main>
  );
}
