'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiError, errorMessage, type SafetyConfig, type SensitivityLevel } from '../../../api';

type PhraseKind = 'codeword' | 'cancelword';

const PHRASES: Record<
  PhraseKind,
  {
    title: string;
    subtitle: string;
    help: string;
    save: (phrase: string) => Promise<SafetyConfig>;
    isSet: (c: SafetyConfig) => boolean;
    masked: (c: SafetyConfig) => string | null;
  }
> = {
  codeword: {
    title: 'Code word',
    subtitle: 'Trigger phrase',
    help: 'Say this naturally during a call to silently alert your trusted contacts. It always triggers an alert — whatever your sensitivity setting.',
    save: api.setCodeword,
    isSet: (c) => c.codeword_set,
    masked: (c) => c.codeword_masked,
  },
  cancelword: {
    title: 'Cancel word',
    subtitle: 'Stop phrase',
    help: 'Stops a pending alert during the 30-second countdown, before anyone is contacted.',
    save: api.setCancelword,
    isSet: (c) => c.cancelword_set,
    masked: (c) => c.cancelword_masked,
  },
};

const LEVELS: { value: SensitivityLevel; label: string; description: string }[] = [
  {
    value: 'low',
    label: 'Low',
    description: 'Alerts only when several strong signals appear together. Fewest false alarms.',
  },
  {
    value: 'medium',
    label: 'Medium',
    description: 'Balanced between catching distress and avoiding false alarms. Recommended for most people.',
  },
  {
    value: 'high',
    label: 'High',
    description: 'Alerts on weaker signal combinations. More sensitive, but you may need to cancel more false alarms.',
  },
];

function PhraseForm({ kind, config, onSaved }: { kind: PhraseKind; config: SafetyConfig; onSaved: (c: SafetyConfig) => void }) {
  const copy = PHRASES[kind];
  const [phrase, setPhrase] = useState('');
  const [error, setError] = useState<{ rejected: boolean; message: string } | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const masked = copy.masked(config);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSaved(false);
    setSaving(true);
    try {
      onSaved(await copy.save(phrase));
      setPhrase('');
      setSaved(true);
    } catch (err) {
      setError({
        rejected: err instanceof ApiError && err.status === 400,
        message: errorMessage(err),
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="card" aria-labelledby={`${kind}-title`}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.25rem', marginBottom: '0.125rem' }}>
        <h2 id={`${kind}-title`}>{copy.title}</h2>
        <span className="eyebrow">{copy.subtitle}</span>
      </div>
      <p className="card-body" style={{ marginBottom: '0.875rem' }}>{copy.help}</p>

      {copy.isSet(config) && masked && (
        <div style={{ marginBottom: '0.875rem', fontSize: '0.85rem', color: 'var(--text-2)' }}>
          Current: <code className="masked">{masked}</code>
        </div>
      )}
      {copy.isSet(config) && !masked && (
        <div style={{ marginBottom: '0.875rem', fontSize: '0.85rem', color: 'var(--text-3)' }}>
          Currently set · phrase hidden for privacy
        </div>
      )}
      {!copy.isSet(config) && (
        <div style={{ marginBottom: '0.875rem', fontSize: '0.85rem', color: 'var(--text-3)' }}>
          Not configured yet
        </div>
      )}

      <form onSubmit={onSubmit}>
        <div className="form-row" style={{ alignItems: 'flex-end' }}>
          <div className="field" style={{ flex: '1 1 200px' }}>
            <label htmlFor={`${kind}-input`}>
              {copy.isSet(config) ? `New ${copy.title.toLowerCase()}` : copy.title}
            </label>
            <input
              id={`${kind}-input`}
              value={phrase}
              onChange={(e) => setPhrase(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              placeholder={kind === 'codeword' ? 'e.g. blue pineapple' : 'e.g. all clear'}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${kind}-error` : undefined}
              required
            />
          </div>
          <button type="submit" disabled={saving || !phrase.trim()} style={{ flexShrink: 0 }}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>

      {error && (
        <div id={`${kind}-error`} className="notice notice-error" role="alert" style={{ marginTop: '0.75rem' }}>
          <div>
            <strong>{error.rejected ? "This phrase can't be used" : "Couldn't save"}</strong>
            {error.message}
          </div>
        </div>
      )}
      {saved && (
        <div className="notice notice-ok" role="status" style={{ marginTop: '0.75rem' }}>
          Saved. {masked && <>Your {copy.title.toLowerCase()} is now <code className="masked">{masked}</code>.</>}
        </div>
      )}
    </section>
  );
}

function SensitivityForm({ config, onSaved }: { config: SafetyConfig; onSaved: (c: SafetyConfig) => void }) {
  const [level, setLevel] = useState<SensitivityLevel>(config.sensitivity_level);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSaved(false);
    setSaving(true);
    try {
      const next = await api.setSensitivity(level);
      onSaved(next);
      setLevel(next.sensitivity_level);
      setSaved(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="card" aria-labelledby="sensitivity-title">
      <h2 id="sensitivity-title" style={{ marginBottom: '0.3rem' }}>Detection sensitivity</h2>
      <p className="card-body" style={{ marginBottom: '1rem' }}>
        How readily SilentSignal treats vocal stress, irregular breathing, and silence as distress signals.
      </p>

      <form onSubmit={onSubmit}>
        <fieldset style={{ border: 'none', padding: 0, margin: 0 }}>
          <legend className="visually-hidden">Detection sensitivity level</legend>
          <div className="stack" style={{ gap: '0.5rem', marginBottom: '1rem' }}>
            {LEVELS.map((l) => (
              <label
                key={l.value}
                className={`radio-card${level === l.value ? ' selected' : ''}`}
              >
                <input
                  type="radio"
                  name="sensitivity"
                  value={l.value}
                  checked={level === l.value}
                  onChange={() => {
                    setLevel(l.value);
                    setSaved(false);
                  }}
                />
                <div className="radio-card-body">
                  <span className="radio-card-label">
                    {l.label}
                    {config.sensitivity_level === l.value && (
                      <span style={{ color: 'var(--text-3)', fontWeight: 400, marginLeft: '0.4rem', fontSize: '0.78rem' }}>current</span>
                    )}
                  </span>
                  <span className="radio-card-desc">{l.description}</span>
                </div>
              </label>
            ))}
          </div>
        </fieldset>

        <button type="submit" disabled={saving || level === config.sensitivity_level}>
          {saving ? 'Saving…' : 'Save sensitivity'}
        </button>

        {error && (
          <div className="notice notice-error" role="alert" style={{ marginTop: '0.75rem' }}>{error}</div>
        )}
        {saved && (
          <div className="notice notice-ok" role="status" style={{ marginTop: '0.75rem' }}>
            Sensitivity updated to <strong>{level}</strong>.
          </div>
        )}
      </form>
    </section>
  );
}

export default function SettingsPage() {
  const [config, setConfig] = useState<SafetyConfig | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    api.getConfig().then(setConfig).catch((err) => setLoadError(errorMessage(err)));
  }, []);

  return (
    <>
      <div className="page-header">
        <h1>Safety settings</h1>
        <p>
          Configure the phrases and detection sensitivity SilentSignal uses to keep you safe.
          Phrases are validated to avoid collisions with each other and with common words.
        </p>
      </div>

      {loadError && (
        <div className="notice notice-error" role="alert">{loadError}</div>
      )}
      {!config && !loadError && (
        <div style={{ color: 'var(--text-3)', fontSize: '0.9rem' }}>Loading…</div>
      )}
      {config && (
        <div className="stack">
          <PhraseForm kind="codeword" config={config} onSaved={setConfig} />
          <PhraseForm kind="cancelword" config={config} onSaved={setConfig} />
          <SensitivityForm config={config} onSaved={setConfig} />
        </div>
      )}
    </>
  );
}
