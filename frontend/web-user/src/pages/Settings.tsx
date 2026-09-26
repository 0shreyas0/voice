import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiError, errorMessage, type SafetyConfig, type SensitivityLevel } from '../api';

type PhraseKind = 'codeword' | 'cancelword';

const PHRASES: Record<
  PhraseKind,
  { title: string; help: string; save: (phrase: string) => Promise<SafetyConfig>; isSet: (c: SafetyConfig) => boolean; masked: (c: SafetyConfig) => string | null }
> = {
  codeword: {
    title: 'Code word',
    help: 'A phrase you can say naturally during a call to silently alert your trusted contacts. Saying it always triggers an alert, whatever your sensitivity setting.',
    save: api.setCodeword,
    isSet: (c) => c.codeword_set,
    masked: (c) => c.codeword_masked,
  },
  cancelword: {
    title: 'Cancel word',
    help: 'A phrase that stops a pending alert during the countdown, before anyone is contacted.',
    save: api.setCancelword,
    isSet: (c) => c.cancelword_set,
    masked: (c) => c.cancelword_masked,
  },
};

const LEVELS: { value: SensitivityLevel; label: string; description: string }[] = [
  { value: 'low', label: 'Low', description: 'Alerts only when several strong signals appear together. Fewest false alarms.' },
  {
    value: 'medium',
    label: 'Medium',
    description: 'A balance between noticing distress and avoiding false alarms. Recommended for most people.',
  },
  {
    value: 'high',
    label: 'High',
    description: 'Alerts on weaker combinations of signals. Notices more, but you may need to cancel more false alarms.',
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
      // 400 = the server's collision / generic-word check rejected it; show its reason verbatim.
      setError({ rejected: err instanceof ApiError && err.status === 400, message: errorMessage(err) });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="card" aria-labelledby={`${kind}-title`}>
      <h2 id={`${kind}-title`}>{copy.title}</h2>
      <p className="muted">{copy.help}</p>
      <p>
        Current {copy.title.toLowerCase()}:{' '}
        {copy.isSet(config) && masked ? (
          <code className="masked">{masked}</code>
        ) : (
          <span className="muted">not set yet</span>
        )}
      </p>
      <form onSubmit={onSubmit} className="inline-form">
        <div className="field grow">
          <label htmlFor={`${kind}-input`}>{copy.isSet(config) ? `New ${copy.title.toLowerCase()}` : copy.title}</label>
          <input
            id={`${kind}-input`}
            value={phrase}
            onChange={(e) => setPhrase(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${kind}-error` : undefined}
            required
          />
        </div>
        <button type="submit" disabled={saving || !phrase.trim()}>
          {saving ? 'Saving…' : 'Save'}
        </button>
      </form>
      {error && (
        <div id={`${kind}-error`} className="notice notice-error" role="alert">
          <strong>{error.rejected ? 'This phrase can’t be used' : 'Couldn’t save'}</strong>
          <p>{error.message}</p>
        </div>
      )}
      {saved && (
        <div className="notice notice-success" role="status">
          Saved. Your {copy.title.toLowerCase()} is now <code className="masked">{masked}</code>.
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
      <form onSubmit={onSubmit}>
        <fieldset className="radio-group">
          <legend>
            <h2 id="sensitivity-title">Sensitivity</h2>
          </legend>
          <p className="muted">How readily SilentSignal treats stress, irregular breathing and silence as distress.</p>
          {LEVELS.map((l) => (
            <label key={l.value} className={`radio-option${level === l.value ? ' is-selected' : ''}`}>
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
              <span>
                <strong>{l.label}</strong>
                {config.sensitivity_level === l.value && <span className="muted"> (current)</span>}
                <span className="radio-description">{l.description}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <button type="submit" disabled={saving || level === config.sensitivity_level}>
          {saving ? 'Saving…' : 'Save sensitivity'}
        </button>
      </form>
      {error && (
        <div className="notice notice-error" role="alert">
          {error}
        </div>
      )}
      {saved && (
        <div className="notice notice-success" role="status">
          Sensitivity saved.
        </div>
      )}
    </section>
  );
}

export default function SettingsPage() {
  const [config, setConfig] = useState<SafetyConfig | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getConfig()
      .then(setConfig)
      .catch((err) => setLoadError(errorMessage(err)));
  }, []);

  return (
    <>
      <h1>Safety settings</h1>
      <p className="lede">
        SilentSignal checks that your code word and cancel word can’t be mistaken for each other or for everyday words.
        If a phrase is rejected, the reason is shown so you can choose another.
      </p>
      {loadError && (
        <div className="notice notice-error" role="alert">
          {loadError}
        </div>
      )}
      {!config && !loadError && <p className="muted">Loading…</p>}
      {config && (
        <>
          <PhraseForm kind="codeword" config={config} onSaved={setConfig} />
          <PhraseForm kind="cancelword" config={config} onSaved={setConfig} />
          <SensitivityForm config={config} onSaved={setConfig} />
        </>
      )}
    </>
  );
}
