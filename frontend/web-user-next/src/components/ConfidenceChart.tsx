import { useState } from 'react';
import type { ConfidenceBreakdown } from '../api';
import { formatSeconds, humanize, percent } from '../format';

/**
 * Confidence breakdown for one alert.
 * Form (dataviz skill): stress + breathing share a 0–1 scale -> one single-series bar chart;
 * silence (seconds) and codeword (yes/no) are different units -> stat tiles, never a second axis.
 * Every value is also available in the table view.
 */

interface Bar {
  key: string;
  label: string;
  value: number;
  help: string;
}

const TICKS = [0, 0.25, 0.5, 0.75, 1];

const INDICATOR_LABELS: Record<string, string> = {
  stress: 'Vocal stress',
  breathing: 'Breathing irregularity',
  silence: 'Silence',
  silence_seconds: 'Silence',
  codeword: 'Code word',
  codeword_used: 'Code word',
};

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export default function ConfidenceChart({ breakdown }: { breakdown: ConfidenceBreakdown | null }) {
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const [active, setActive] = useState<string | null>(null);

  if (!breakdown) {
    return (
      <section className="card viz" aria-labelledby="signals-title">
        <h2 id="signals-title">What was detected</h2>
        <p className="muted">No signal details were recorded for this alert.</p>
      </section>
    );
  }

  const bars: Bar[] = [];
  if (isNum(breakdown.stress)) {
    bars.push({ key: 'stress', label: 'Vocal stress', value: clamp01(breakdown.stress), help: '0% calm · 100% highly strained' });
  }
  if (isNum(breakdown.breathing)) {
    bars.push({
      key: 'breathing',
      label: 'Breathing irregularity',
      value: clamp01(breakdown.breathing),
      help: '0% steady · 100% very irregular',
    });
  }
  const silence = isNum(breakdown.silence_seconds) ? breakdown.silence_seconds : null;
  const codeword = typeof breakdown.codeword_used === 'boolean' ? breakdown.codeword_used : null;
  const indicators = Array.isArray(breakdown.indicators)
    ? breakdown.indicators.filter((s): s is string => typeof s === 'string')
    : [];
  const score = isNum(breakdown.score) ? breakdown.score : null;
  const threshold = isNum(breakdown.threshold) ? breakdown.threshold : null;
  const sensitivity = typeof breakdown.sensitivity_level === 'string' ? breakdown.sensitivity_level : null;

  return (
    <section className="card viz" aria-labelledby="signals-title">
      <div className="viz-head">
        <h2 id="signals-title">What was detected</h2>
        <button
          type="button"
          className="link-button"
          aria-pressed={view === 'table'}
          onClick={() => setView(view === 'chart' ? 'table' : 'chart')}
        >
          {view === 'chart' ? 'View as table' : 'View as chart'}
        </button>
      </div>

      {view === 'chart' ? (
        <>
          {bars.length > 0 && (
            <div className="bars" role="list" aria-label="Signal levels from 0 to 100 percent">
              {bars.map((b) => (
                <div
                  key={b.key}
                  role="listitem"
                  tabIndex={0}
                  aria-label={`${b.label}: ${percent(b.value)}`}
                  className={`bar-row${active === b.key ? ' is-active' : ''}`}
                  onPointerEnter={() => setActive(b.key)}
                  onPointerLeave={() => setActive(null)}
                  onFocus={() => setActive(b.key)}
                  onBlur={() => setActive(null)}
                >
                  <span className="bar-label" aria-hidden="true">
                    {b.label}
                  </span>
                  <div className="bar-plot" aria-hidden="true">
                    {TICKS.map((t) => (
                      <span key={t} className={t === 0 ? 'bar-baseline' : 'bar-grid'} style={{ left: `${t * 100}%` }} />
                    ))}
                    <span className="bar" style={{ width: `${b.value * 100}%` }} />
                    <span className="bar-value" style={{ left: `${b.value * 100}%` }}>
                      {percent(b.value)}
                    </span>
                    {active === b.key && (
                      <span
                        className="viz-tooltip"
                        style={{
                          left: `${b.value * 100}%`,
                          transform: `translateX(${b.value > 0.6 ? '-100%' : '-12%'})`,
                        }}
                      >
                        <span className="tt-value">{percent(b.value)}</span>
                        <span className="tt-label">
                          <span className="tt-key" />
                          {b.label}
                        </span>
                        <span className="tt-help">{b.help}</span>
                      </span>
                    )}
                  </div>
                </div>
              ))}
              <div className="bar-row bar-axis" aria-hidden="true">
                <span />
                <div className="bar-plot">
                  {TICKS.map((t) => (
                    <span key={t} className="tick" style={{ left: `${t * 100}%` }}>
                      {t * 100}%
                    </span>
                  ))}
                </div>
              </div>
            </div>
          )}

          {(silence !== null || codeword !== null) && (
            <div className="tiles">
              {silence !== null && (
                <div className="tile">
                  <span className="tile-label">Silence</span>
                  <span className="tile-value">{formatSeconds(silence)}</span>
                </div>
              )}
              {codeword !== null && (
                <div className="tile">
                  <span className="tile-label">Code word</span>
                  <span className="tile-value">{codeword ? 'Used' : 'Not used'}</span>
                </div>
              )}
            </div>
          )}
        </>
      ) : (
        <div className="table-wrap">
          <table>
            <caption className="visually-hidden">Signals recorded for this alert</caption>
            <thead>
              <tr>
                <th scope="col">Signal</th>
                <th scope="col" className="num">
                  Value
                </th>
              </tr>
            </thead>
            <tbody>
              {bars.map((b) => (
                <tr key={b.key}>
                  <th scope="row">{b.label}</th>
                  <td className="num">{percent(b.value)}</td>
                </tr>
              ))}
              {silence !== null && (
                <tr>
                  <th scope="row">Silence</th>
                  <td className="num">{formatSeconds(silence)}</td>
                </tr>
              )}
              {codeword !== null && (
                <tr>
                  <th scope="row">Code word</th>
                  <td className="num">{codeword ? 'Used' : 'Not used'}</td>
                </tr>
              )}
              {score !== null && (
                <tr>
                  <th scope="row">Combined score</th>
                  <td className="num">
                    {score.toFixed(2)}
                    {threshold !== null ? ` (threshold ${threshold.toFixed(2)})` : ''}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {(score !== null || indicators.length > 0) && (
        <div className="viz-foot">
          {score !== null && (
            <p>
              Combined score <strong>{score.toFixed(2)}</strong>
              {threshold !== null && <> against a threshold of {threshold.toFixed(2)}</>}
              {sensitivity && <> ({sensitivity} sensitivity)</>}.
            </p>
          )}
          {indicators.length > 0 && (
            <p>Signals that counted: {indicators.map((s) => INDICATOR_LABELS[s] ?? humanize(s)).join(', ')}.</p>
          )}
        </div>
      )}
    </section>
  );
}
