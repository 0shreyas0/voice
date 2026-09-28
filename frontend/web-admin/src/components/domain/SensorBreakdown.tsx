import type { ReactNode } from 'react';
import { Check, Hand, KeyRound, Mic, VolumeX, Wind, type LucideIcon } from 'lucide-react';
import type { ConfidenceBreakdown } from '../../api';
import { formatPercent, formatSeconds, humanize, isNum } from '../../format';
import { Chip } from '../ui/Chip';
import { Meter } from '../ui/Meter';
import { Caption, Mono } from '../ui/Text';

// Fields rendered explicitly below; anything else the backend sends is listed under "Other fields".
const KNOWN = new Set([
  'stress',
  'breathing',
  'silence_seconds',
  'codeword_used',
  'manual_trigger',
  'score',
  'threshold',
  'sensitivity_level',
  'indicators',
  'min_indicators',
  'reason',
  'source',
  'beacon',
]);

function SignalRow({
  icon: Icon,
  label,
  value,
  meter,
  fired,
}: {
  icon: LucideIcon;
  label: string;
  value: ReactNode;
  meter?: number;
  fired: boolean | null;
}) {
  return (
    <li className="grid grid-cols-[16px_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 py-3 first:pt-0 last:pb-0">
      <Icon size={16} strokeWidth={2} className="text-ink-2" aria-hidden />
      <span className="text-base text-ink">{label}</span>
      <span className="flex items-center gap-2 justify-self-end">
        {fired && (
          <Chip tone="route-soft" icon={<Check size={14} strokeWidth={2} aria-hidden />} title="Listed in the breakdown's indicators">
            Indicator
          </Chip>
        )}
        <span className="text-base text-ink">{value}</span>
      </span>
      {meter !== undefined && <Meter value={meter} className="col-span-2 col-start-2" />}
    </li>
  );
}

/** The fusion engine's confidence_breakdown for one alert, exactly as stored. */
export function SensorBreakdown({ breakdown }: { breakdown: ConfidenceBreakdown | null }) {
  if (!breakdown) return <Caption>No confidence breakdown was sent with this alert.</Caption>;
  const b = breakdown;
  const indicators = Array.isArray(b.indicators) ? b.indicators.filter((s): s is string => typeof s === 'string') : null;
  const fired = (name: string) => (indicators ? indicators.includes(name) : null);
  const extra = Object.entries(b).filter(([key]) => !KNOWN.has(key));
  const missing = <span className="text-ink-2">—</span>;

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-lg bg-surface-muted p-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-sm text-ink-2">Fusion score</span>
          <span className="flex items-baseline gap-2">
            <Mono className="text-xl font-medium text-ink">{isNum(b.score) ? b.score.toFixed(2) : '—'}</Mono>
            {isNum(b.threshold) && <Mono className="text-sm text-ink-2">threshold {b.threshold.toFixed(2)}</Mono>}
          </span>
        </div>
        {isNum(b.score) && <Meter value={b.score} marker={isNum(b.threshold) ? b.threshold : undefined} className="mt-2" />}
        <dl className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-2">
          {typeof b.reason === 'string' && (
            <div className="flex gap-1">
              <dt>Decision</dt>
              <dd className="text-ink">{humanize(b.reason)}</dd>
            </div>
          )}
          {typeof b.sensitivity_level === 'string' && (
            <div className="flex gap-1">
              <dt>Sensitivity</dt>
              <dd className="text-ink">{humanize(b.sensitivity_level)}</dd>
            </div>
          )}
          {indicators && (
            <div className="flex gap-1">
              <dt>Indicators</dt>
              <dd className="text-ink">
                <Mono>{indicators.length}</Mono>
                {isNum(b.min_indicators) && (
                  <>
                    {' '}
                    (minimum <Mono>{b.min_indicators}</Mono>)
                  </>
                )}
              </dd>
            </div>
          )}
        </dl>
        {isNum(b.threshold) && (
          <p className="mt-1 text-sm text-ink-2">The ink tick on the bar marks the threshold.</p>
        )}
      </div>

      <ul className="divide-y divide-hairline">
        <SignalRow
          icon={Mic}
          label="Vocal stress"
          value={isNum(b.stress) ? <Mono>{formatPercent(b.stress)}</Mono> : missing}
          meter={isNum(b.stress) ? b.stress : undefined}
          fired={fired('stress')}
        />
        <SignalRow
          icon={Wind}
          label="Breathing irregularity"
          value={isNum(b.breathing) ? <Mono>{formatPercent(b.breathing)}</Mono> : missing}
          meter={isNum(b.breathing) ? b.breathing : undefined}
          fired={fired('breathing')}
        />
        <SignalRow
          icon={VolumeX}
          label="Silence"
          value={isNum(b.silence_seconds) ? <Mono>{formatSeconds(b.silence_seconds)}</Mono> : missing}
          fired={fired('silence')}
        />
        <SignalRow
          icon={KeyRound}
          label="Code word"
          value={b.codeword_used === true ? 'Used' : b.codeword_used === false ? 'Not used' : missing}
          fired={fired('codeword')}
        />
        {typeof b.manual_trigger === 'boolean' && (
          <SignalRow
            icon={Hand}
            label="Manual hold"
            value={b.manual_trigger ? 'Held' : 'Not held'}
            fired={fired('manual')}
          />
        )}
      </ul>

      {extra.length > 0 && (
        <div>
          <Caption className="mb-1">Other fields</Caption>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 rounded-lg bg-surface-muted px-3 py-2 font-mono text-sm">
            {extra.map(([key, value]) => (
              <div key={key} className="contents">
                <dt className="text-ink-2">{key}</dt>
                <dd className="wrap-anywhere text-ink">{value !== null && typeof value === 'object' ? JSON.stringify(value) : String(value)}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </div>
  );
}
