'use client';

import { useState, type FormEvent } from 'react';
import { redirect } from 'next/navigation';
import { Activity } from 'lucide-react';
import { api, ApiError, errorMessage } from '../../api';
import { useAuth } from '../../auth';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Field';
import { Notice } from '../../components/ui/Notice';
import { Tile } from '../../components/ui/Panel';
import { Caption, Eyebrow } from '../../components/ui/Text';
import { ThemeToggle } from '../../components/ui/ThemeToggle';

export default function LoginPage() {
  const { session, notice, signIn } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  // 401 = bad credentials: both fields are marked invalid; the backend's message is shown once, below them.
  const [rejected, setRejected] = useState(false);
  const [busy, setBusy] = useState(false);

  // Signing in sets the session, which re-renders this redirect to the triage board.
  if (session) redirect('/');

  // Backend errors mark the fields invalid; under native form validation that also blocks the next submit,
  // so editing a field clears them.
  function edit(setter: (v: string) => void) {
    return (v: string) => {
      setter(v);
      setRejected(false);
      setFieldErrors({});
    };
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    setRejected(false);
    setBusy(true);
    try {
      signIn(await api.login(email.trim(), password));
    } catch (err) {
      // 422 validation errors name their field; everything else (401 "invalid email or password", network) is form-level.
      const fields = err instanceof ApiError ? err.fields : {};
      if (fields.email || fields.password) setFieldErrors(fields);
      else setError(errorMessage(err));
      setRejected(err instanceof ApiError && err.status === 401);
      setBusy(false);
    }
  }

  return (
    <main id="main" className="relative grid min-h-dvh place-items-center bg-canvas px-4 py-12">
      <div className="absolute top-4 right-4 z-20">
        <ThemeToggle />
      </div>
      <div className="flex w-full max-w-sm flex-col gap-6">
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-lg bg-anchor text-anchor-ink shadow-anchor" aria-hidden>
            <Activity size={20} strokeWidth={2} />
          </span>
          <div>
            <p className="text-lg text-ink">SilentSignal</p>
            <Eyebrow>Operations console</Eyebrow>
          </div>
        </div>

        <Tile className="gap-6 p-6">
          <div>
            <h1 className="text-2xl text-ink">Sign in</h1>
            <Caption className="mt-1">For operators, admins and super admins.</Caption>
          </div>

          {notice && !error && <Notice tone="info">{notice}</Notice>}

          <form onSubmit={onSubmit} className="flex flex-col gap-4">
            <Input
              label="Email"
              type="email"
              value={email}
              onValueChange={edit(setEmail)}
              autoComplete="username"
              isRequired
              isInvalid={!!fieldErrors.email || rejected}
              errorMessage={fieldErrors.email}
            />
            <Input
              label="Password"
              type="password"
              value={password}
              onValueChange={edit(setPassword)}
              autoComplete="current-password"
              isRequired
              isInvalid={!!fieldErrors.password || rejected}
              errorMessage={fieldErrors.password}
            />
            {error && <Notice tone="caution">{error}</Notice>}
            <Button type="submit" tone="primary" isLoading={busy} className="w-full">
              {busy ? 'Signing in…' : 'Sign in'}
            </Button>
          </form>
        </Tile>
      </div>
    </main>
  );
}
