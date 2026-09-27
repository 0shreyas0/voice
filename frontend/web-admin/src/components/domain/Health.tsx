'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { CircleAlert, CircleCheck, CircleDashed } from 'lucide-react';
import { api, errorMessage, type ComponentHealth, type HealthReport, type HealthState } from '../../api';
import { formatDateTime, humanize } from '../../format';
import { Chip } from '../ui/Chip';
import { TextLink } from '../ui/Link';
import { LiveDot } from '../ui/LiveDot';
import { Notice } from '../ui/Notice';
import { Panel } from '../ui/Panel';
import { Caption, Eyebrow, Mono } from '../ui/Text';

const POLL_MS = 10000;

// ---------- One poller for the whole signed-in app (command bar + Health page) ----------

interface HealthSnapshot {
  report: HealthReport | null;
  /** Error from the latest poll; `report` then holds the last successful result (if any). */
  error: string | null;
  updatedAt: Date | null;
}

const HealthContext = createContext<HealthSnapshot>({ report: null, error: null, updatedAt: null });

/** Polls GET /health every 10 s; the next poll is scheduled only after the previous one settles. */
export function HealthProvider({ children }: { children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<HealthSnapshot>({ report: null, error: null, updatedAt: null });

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    const load = async () => {
      try {
        const report = await api.health();
        if (!cancelled) setSnapshot({ report, error: null, updatedAt: new Date() });
      } catch (err) {
        if (!cancelled) setSnapshot((prev) => ({ ...prev, error: errorMessage(err) }));
      } finally {
        if (!cancelled) timer = window.setTimeout(load, POLL_MS);
      }
    };
    load();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  return <HealthContext.Provider value={snapshot}>{children}</HealthContext.Provider>;
}

const useHealth = () => useContext(HealthContext);

// ---------- Labels ----------

const COMPONENT_LABELS: Record<string, string> = {
  postgres: 'Postgres',
  redis: 'Redis',
  queue: 'Alert queue',
  twilio: 'Twilio',
};

const COMPONENT_DESCRIPTIONS: Record<string, string> = {
  postgres: 'Admin database.',
  redis: 'Admin cache.',
  queue: 'Redis stream the alerts arrive on from the user side.',
  twilio: 'Credentials check only (TWILIO_* variables set). No call is made to Twilio.',
};

function componentLabel(name: string): string {
  return COMPONENT_LABELS[name] ?? humanize(name);
}

/** Twilio's "healthy" only means its credentials are configured, so it is worded that way. */
function stateLabel(name: string, state: HealthState): string {
  if (name === 'twilio') {
    return state === 'healthy' ? 'Configured' : state === 'unconfigured' ? 'Not configured' : 'Check failed';
  }
  return state === 'healthy' ? 'Healthy' : state === 'unconfigured' ? 'Not configured' : state === 'unhealthy' ? 'Unhealthy' : state;
}

/** healthy = teal soft; not configured = outline; unhealthy = solid ink + sand icon + words (never red). */
function HealthChip({ name, state, title }: { name: string; state: HealthState; title?: string }) {
  const label = stateLabel(name, state);
  if (state === 'healthy') {
    return (
      <Chip tone="accent-soft" icon={<CircleCheck size={14} strokeWidth={2} aria-hidden />} title={title}>
        {label}
      </Chip>
    );
  }
  if (state === 'unconfigured') {
    return (
      <Chip tone="outline" icon={<CircleDashed size={14} strokeWidth={2} aria-hidden />} title={title}>
        {label}
      </Chip>
    );
  }
  return (
    <Chip tone="ink" icon={<CircleAlert size={14} strokeWidth={2} className="text-sand-400 dark:text-sand-700" aria-hidden />} title={title}>
      {label}
    </Chip>
  );
}

// ---------- Command bar strip ----------

export function HealthCommandBar() {
  const { report, error, updatedAt } = useHealth();
  const components = Object.entries(report?.components ?? {});

  return (
    <section aria-label="Dependency health" className="flex min-w-0 items-center gap-3 overflow-x-auto">
      <span className="flex shrink-0 items-center gap-2">
        <LiveDot active={!!report && !error} />
        <Eyebrow className="hidden 2xl:block">Dependencies</Eyebrow>
      </span>
      {!report && !error && <Caption>Checking…</Caption>}
      {components.map(([name, c]) => (
        <span key={name} className="flex shrink-0 items-center gap-2">
          <span className="text-sm text-ink-2">{componentLabel(name)}</span>
          <HealthChip name={name} state={c.status} title={c.detail ?? undefined} />
        </span>
      ))}
      {error && (
        <Chip tone="ink" icon={<CircleAlert size={14} strokeWidth={2} className="text-sand-400 dark:text-sand-700" aria-hidden />} title={error}>
          {report ? 'Health check failing, last result shown' : 'Health endpoint unreachable'}
        </Chip>
      )}
      {updatedAt && (
        <span className="shrink-0 text-sm text-ink-2">
          Checked <Mono>{updatedAt.toLocaleTimeString()}</Mono>
        </span>
      )}
      <TextLink href="/health" className="shrink-0 text-sm">
        Details
      </TextLink>
    </section>
  );
}

// ---------- Health page body ----------

function DependencyCard({ name, c }: { name: string; c: ComponentHealth }) {
  const id = `health-${name}`;
  return (
    <Panel title={componentLabel(name)} titleId={id} eyebrow={name} actions={<HealthChip name={name} state={c.status} />}>
      <div className="flex flex-col gap-3">
        <Caption>{COMPONENT_DESCRIPTIONS[name] ?? 'Reported by the admin backend.'}</Caption>
        {c.detail && (
          <p className="rounded-lg bg-surface-muted px-3 py-2 font-mono text-sm break-words text-ink">{c.detail}</p>
        )}
        <p className="text-sm text-ink-2">
          Checked <Mono>{formatDateTime(c.checked_at)}</Mono>
        </p>
      </div>
    </Panel>
  );
}

export function DependencyGrid() {
  const { report, error, updatedAt } = useHealth();
  const components = Object.entries(report?.components ?? {});

  return (
    <div className="flex flex-col gap-4">
      <Panel title="Overall" titleId="health-overall" actions={report && <HealthChip name="overall" state={report.status} />}>
        <div className="flex flex-col gap-1">
          <Caption>
            The backend reports unhealthy if any dependency is unhealthy. &ldquo;Not configured&rdquo; does not count as a
            failure.
          </Caption>
          {updatedAt && (
            <p className="text-sm text-ink-2">
              Last poll <Mono>{updatedAt.toLocaleTimeString()}</Mono>, every 10 s
            </p>
          )}
        </div>
      </Panel>
      {error && (
        <Notice tone="caution">
          Couldn&rsquo;t read health: {error}
          {report ? ' Showing the last successful result.' : ''}
        </Notice>
      )}
      {!report && !error && <Caption>Checking…</Caption>}
      {components.length > 0 && (
        <div className="grid gap-4 md:grid-cols-2">
          {components.map(([name, c]) => (
            <DependencyCard key={name} name={name} c={c} />
          ))}
        </div>
      )}
    </div>
  );
}
