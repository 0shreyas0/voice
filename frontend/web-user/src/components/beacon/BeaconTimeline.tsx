'use client';

import { motion, useReducedMotion } from 'framer-motion';
import { timelineAt, type SimRun } from '@/beacon/beaconSim';
import { cx } from '@/components/ui/cx';

export type DeliveryOutcome =
  | { kind: 'delivered'; alertId: string; texted: number }
  | { kind: 'busy' }
  | { kind: 'rejected'; detail: string }
  | { kind: 'simulated'; detail: string }
  | { kind: 'cancelled'; detail: string }
  | { kind: 'replay' };

interface BeaconTimelineProps {
  run: SimRun;
  time: number;
  startedAt: number | null;
  outcome: DeliveryOutcome | null;
  cancelled: boolean;
  hopSeconds?: (number | null)[];
}

type StepState = 'done' | 'active' | 'waiting';

function clockLabel(startedAt: number | null, offset: number | null): string {
  if (startedAt === null || offset === null) return '';
  const d = new Date(startedAt + offset);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${Math.floor(d.getMilliseconds() / 100)}`;
}

function deliveredDetail(outcome: DeliveryOutcome | null): string {
  if (!outcome) return "Waiting for SilentSignal's server";
  switch (outcome.kind) {
    case 'delivered':
      return outcome.texted > 0
        ? `Test SMS sent to ${outcome.texted} verified contact${outcome.texted === 1 ? '' : 's'}`
        : 'No verified contacts yet, so nobody was texted. Verify a contact to see a real SMS.';
    case 'busy':
      return 'You already have an alert in progress. The demo left it untouched.';
    case 'rejected':
      return `The server refused the packet: ${outcome.detail}`;
    case 'simulated':
      return `Simulation only. ${outcome.detail}`;
    case 'cancelled':
      return outcome.detail;
    case 'replay':
      return 'SilentSignal texted your verified contacts';
  }
}

export default function BeaconTimeline({ run, time, startedAt, outcome, cancelled, hopSeconds }: BeaconTimelineProps) {
  const reduce = useReducedMotion();
  const state = timelineAt(run, time);
  const hops = state.relayed?.hops ?? 0;
  const realGaps = hopSeconds?.filter((s): s is number => s !== null);
  const steps: { key: string; title: string; detail: string; at: number | null; state: StepState }[] = [
    {
      key: 'broadcast',
      title: 'Broadcasting',
      detail: cancelled ? 'Stopped' : 'Your phone sends an encrypted SOS over Bluetooth',
      at: 0,
      state: state.relayed || cancelled ? 'done' : 'active',
    },
    {
      key: 'relayed',
      title: hops ? `Relayed, ${hops} hop${hops === 1 ? '' : 's'}` : 'Relayed',
      detail: realGaps && realGaps.length
        ? `Real hop times: ${realGaps.map((s) => `${s} s`).join(', ')}`
        : 'Nearby SilentSignal phones pass it on without being able to read it',
      at: state.relayed?.at ?? null,
      state: state.internetAt !== null ? 'done' : state.relayed ? 'active' : 'waiting',
    },
    {
      key: 'internet',
      title: 'Reached internet',
      detail: 'A phone with signal uploaded it; the server decrypted and verified it',
      at: state.internetAt,
      state: state.deliveredAt !== null ? 'done' : state.internetAt !== null ? 'active' : 'waiting',
    },
    {
      key: 'delivered',
      title: outcome?.kind === 'delivered' || outcome?.kind === 'replay' ? 'Delivered to your circle' : 'Delivery',
      detail: deliveredDetail(outcome),
      at: state.deliveredAt,
      state: state.deliveredAt !== null ? 'done' : 'waiting',
    },
  ];
  const visible = cancelled ? steps.slice(0, 1) : steps;

  return (
    <ol className="flex flex-col" aria-live="polite">
      {visible.map((step, i) => (
        <motion.li
          key={step.key}
          initial={false}
          animate={{ opacity: step.state === 'waiting' ? 0.45 : 1, y: 0 }}
          transition={{ duration: reduce ? 0 : 0.35 }}
          className="relative flex gap-3 pb-5 last:pb-0"
        >
          {i < visible.length - 1 && <span aria-hidden="true" className="absolute top-5 left-[9px] h-full w-px bg-hairline-strong" />}
          <span
            aria-hidden="true"
            className={cx(
              'relative mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border-2',
              step.state === 'done' && 'border-live bg-live',
              step.state === 'active' && 'border-route bg-surface',
              step.state === 'waiting' && 'border-hairline-strong bg-surface',
            )}
          >
            {step.state === 'active' && <span className="size-2 rounded-full bg-route" />}
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-medium font-medium text-ink">{step.title}</span>
              <span className="font-mono text-small text-ink-3">{step.state !== 'waiting' ? clockLabel(startedAt, step.at) : ''}</span>
            </div>
            <span className="text-small text-ink-2">{step.detail}</span>
          </div>
        </motion.li>
      ))}
      {cancelled && outcome?.kind === 'cancelled' && (
        <li className="mt-3 text-small text-ink-2">{outcome.detail}</li>
      )}
    </ol>
  );
}
