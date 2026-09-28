'use client';

import { motion, useReducedMotion } from 'framer-motion';
import { Cloud, Radio, Smartphone, Upload } from 'lucide-react';
import { chainFromBreakdown, type ChainStep } from '../../beacon/beaconSim';
import { Panel } from '../ui/Panel';

const ICONS: Record<ChainStep['kind'], typeof Smartphone> = { sender: Smartphone, relay: Radio, uploader: Upload, server: Cloud };
const TONES: Record<ChainStep['kind'], string> = {
  sender: 'bg-anchor text-anchor-ink',
  relay: 'bg-accent text-on-accent',
  uploader: 'bg-accent text-on-accent',
  server: 'bg-live text-white',
};

export function BeaconChain({ breakdown }: { breakdown: unknown }) {
  const reduce = useReducedMotion();
  const chain = chainFromBreakdown(breakdown);
  if (!chain) return null;
  return (
    <Panel title="Beacon Link hop path" titleId="beacon-chain-title">
      <p className="mb-3 text-sm text-ink-2">
        Passed phone to phone over Bluetooth in {Math.max(1, chain.steps.length - 2)} hop{chain.steps.length - 2 === 1 ? '' : 's'}, then uploaded by a phone with signal. Relay ids are anonymous and rotate daily.
      </p>
      <ol className="flex items-start overflow-x-auto pb-2">
        {chain.steps.map((step, i) => {
          const Icon = ICONS[step.kind];
          return (
            <motion.li
              key={step.key}
              initial={reduce ? false : { opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: reduce ? 0 : i * 0.15, duration: 0.3 }}
              className="flex shrink-0 items-start"
            >
              {i > 0 && (
                <div className="mt-4 flex w-12 flex-col items-center gap-1">
                  <span className="h-0 w-full border-t-2 border-dotted border-route" />
                  <span className="font-mono text-xs text-ink-3">{step.secondsFromPrevious !== null ? `+${step.secondsFromPrevious} s` : ''}</span>
                </div>
              )}
              <div className="flex w-20 flex-col items-center gap-1.5 text-center">
                <span className={`grid size-9 place-items-center rounded-full ${TONES[step.kind]}`}>
                  <Icon aria-hidden="true" className="size-4" />
                </span>
                <span className="text-sm font-medium text-ink">{step.label}</span>
                {step.relayId && <span className="font-mono text-xs text-ink-3">{step.relayId}</span>}
              </div>
            </motion.li>
          );
        })}
      </ol>
    </Panel>
  );
}
