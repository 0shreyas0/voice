import type { ReactNode } from 'react';
import { Tile } from '../ui/Panel';

interface KpiTileProps {
  label: string;
  value: number | null;
  /** One line under the number: what it counts, or its scope. */
  hint?: ReactNode;
}

/** Stat tile: sentence-case label, DM Mono number (never coloured by value). */
export function KpiTile({ label, value, hint }: KpiTileProps) {
  return (
    <Tile className="gap-1">
      <p className="text-sm text-ink-2">{label}</p>
      <p className="font-mono text-3xl font-medium tracking-normal text-ink">{value === null ? '—' : value.toLocaleString()}</p>
      {hint && <p className="text-sm text-ink-2">{hint}</p>}
    </Tile>
  );
}

export function KpiRow({ children, label }: { children: ReactNode; label: string }) {
  return (
    <section aria-label={label} className="grid grid-cols-[repeat(auto-fit,minmax(10rem,1fr))] gap-4">
      {children}
    </section>
  );
}
