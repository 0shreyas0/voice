'use client';

import { useEffect, useState, type ComponentType, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Ear, MessageSquareText, ShieldCheck, Timer } from 'lucide-react';
import { api, errorMessage } from '@/api';
import { useAuth } from '@/auth';
import BrandMark from '@/components/domain/BrandMark';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Notice } from '@/components/ui/notice';
import { Tab, Tabs } from '@/components/ui/tabs';
import { Eyebrow, Heading, Mono } from '@/components/ui/text';
import { ThemeToggle } from '@/components/ui/theme-toggle';

type Mode = 'login' | 'signup';

function HowTile({ icon: Icon, title, body }: { icon: ComponentType<{ className?: string; 'aria-hidden'?: 'true' }>; title: string; body: string }) {
  return (
    <div className="flex min-h-32 flex-col justify-between gap-4 rounded-medium border border-hairline bg-surface p-3 sm:aspect-square sm:p-4">
      <Icon aria-hidden="true" className="size-5 text-accent" />
      <span className="flex flex-col gap-1">
        <span className="text-h3 text-ink">{title}</span>
        <span className="text-small text-ink-2">{body}</span>
      </span>
    </div>
  );
}

/** What a protected session is: multi-device safety companion with deterministic fusion and zero attacker alerts. */
function HowItWorks() {
  return (
    <section aria-labelledby="how-title" className="flex flex-col gap-4">
      <Card className="border-hairline bg-surface">
        <div className="flex flex-col gap-2 p-5 sm:p-7">
          <Eyebrow>Non-Verbal Distress Protection</Eyebrow>
          <Heading level="h2" id="how-title">
            Quiet reassurance for every journey
          </Heading>
          <p className="text-medium text-ink-2 leading-relaxed">
            SilentSignal provides continuous acoustic monitoring for commutes and walks. If vocal distress, irregular breathing, or your secret phrase is detected, your trusted circle receives an automated, discreet message with your live location.
          </p>
        </div>
      </Card>

      <div className="grid grid-cols-3 gap-3">
        <HowTile icon={Ear} title="Listens" body="Stress, breathing, silence" />
        <HowTile icon={ShieldCheck} title="Decides" body="Fixed math rules, zero LLMs" />
        <HowTile icon={MessageSquareText} title="Dispatches" body="Quiet text to your circle" />
      </div>

      <div className="flex items-center gap-4 rounded-large border border-hairline bg-surface p-5">
        <span className="grid size-11 shrink-0 place-items-center rounded-full bg-surface-muted text-ink-2">
          <Timer aria-hidden="true" className="size-5" />
        </span>
        <div className="min-w-0 flex-1 flex-col">
          <span className="text-medium font-medium text-ink">30-Second Countdown Guard</span>
          <p className="text-small text-ink-2">
            Changed your mind or false trigger? Say your cancel word or click cancel on desktop/mobile before anyone is contacted.
          </p>
        </div>
        <Mono className="text-h2 font-semibold text-ink">30 s</Mono>
      </div>
    </section>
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

  useEffect(() => {
    if (session) {
      router.replace(mode === 'signup' ? '/contacts' : '/');
    }
  }, [session, mode, router]);

  if (session) {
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
      router.replace(mode === 'signup' ? '/contacts' : '/');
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
    <main id="main" className="relative min-h-dvh bg-canvas">
      <div className="absolute top-4 right-4 z-20 sm:top-6 sm:right-6">
        <ThemeToggle />
      </div>
      <div className="mx-auto grid min-h-dvh w-full max-w-7xl content-center items-center gap-12 px-4 py-12 sm:px-6 lg:grid-cols-2 lg:gap-16 lg:px-8">
        <div className="flex w-full max-w-md flex-col gap-8 justify-self-center lg:justify-self-start">
          <BrandMark size="lg" />
          <div className="flex flex-col gap-2">
            <Heading level="display">{mode === 'login' ? 'Welcome back' : 'Create your account'}</Heading>
            <p className="text-medium text-ink-2">
              {mode === 'login'
                ? 'Manage your trusted contacts, safety phrases, and alert history.'
                : 'Set up the people and phrases SilentSignal uses to keep you safe.'}
            </p>
          </div>

          <Card>
            <div className="flex flex-col gap-6 p-4 sm:p-6">
              <Tabs
                aria-label="Sign in or create an account"
                selectedKey={mode}
                onSelectionChange={(key) => switchMode(key as Mode)}
              >
                <Tab key="login" title="Sign in" />
                <Tab key="signup" title="Create account" />
              </Tabs>

              {notice && !error && <Notice tone="neutral">{notice}</Notice>}

              <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
                {mode === 'signup' && (
                  <Input
                    label="Your name"
                    value={name}
                    onValueChange={setName}
                    autoComplete="name"
                    placeholder="Alex Johnson"
                    description="Shown to your trusted contacts in alert messages."
                    isRequired
                  />
                )}
                <Input
                  label="Email"
                  type="email"
                  value={email}
                  onValueChange={setEmail}
                  autoComplete="email"
                  placeholder="you@example.com"
                  isRequired
                />
                <Input
                  label="Password"
                  type="password"
                  value={password}
                  onValueChange={setPassword}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  minLength={mode === 'signup' ? 8 : undefined}
                  description={mode === 'signup' ? 'At least 8 characters.' : undefined}
                  isRequired
                />

                {error && <Notice tone="sand" title={mode === 'login' ? "Couldn't sign you in" : "Couldn't create your account"}>{error}</Notice>}

                <Button type="submit" tone="primary" size="lg" fullWidth isLoading={busy} className="mt-2">
                  {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
                </Button>
              </form>
            </div>
          </Card>
        </div>

        <div className="w-full max-w-md justify-self-center lg:max-w-lg lg:justify-self-end">
          <HowItWorks />
        </div>
      </div>
    </main>
  );
}
