'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { api, errorMessage, type SafetyConfig, type SensitivityLevel } from '@/api';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Chip } from '@/components/ui/chip';
import { Input } from '@/components/ui/input';
import { Loading } from '@/components/ui/loading';
import { Notice } from '@/components/ui/notice';
import { PageHeader } from '@/components/ui/page-header';
import { RadioCard, RadioGroup } from '@/components/ui/radio';
import { Mono } from '@/components/ui/text';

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
  // The server's reason, verbatim (collision check lives in the backend only).
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const masked = copy.masked(config);
  const isSet = copy.isSet(config);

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
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card as="section" aria-labelledby={`${kind}-title`}>
      <CardHeader
        titleId={`${kind}-title`}
        eyebrow={copy.subtitle}
        title={copy.title}
        description={copy.help}
        actions={<Chip tone={isSet ? 'accent' : 'neutral'}>{isSet ? 'Set' : 'Not set'}</Chip>}
      />
      <CardBody className="flex flex-col gap-4">
        {isSet && (
          <p className="text-small text-ink-2">
            {masked ? (
              <>
                Current: <Mono className="text-ink">{masked}</Mono>
              </>
            ) : (
              'Currently set · phrase hidden for privacy'
            )}
          </p>
        )}

        <form onSubmit={onSubmit} className="flex flex-col gap-4 sm:flex-row sm:items-start">
          <Input
            className="flex-1"
            label={isSet ? `New ${copy.title.toLowerCase()}` : copy.title}
            value={phrase}
            onValueChange={(v) => {
              setPhrase(v);
              setError(null);
              setSaved(false);
            }}
            autoComplete="off"
            spellCheck="false"
            placeholder={kind === 'codeword' ? 'e.g. blue pineapple' : 'e.g. all clear'}
            validationBehavior="aria"
            isInvalid={error !== null}
            errorMessage={error ?? undefined}
          />
          <Button type="submit" tone="primary" isLoading={saving} isDisabled={!phrase.trim()} className="sm:mt-7">
            {saving ? 'Saving…' : 'Save'}
          </Button>
        </form>

        {saved && (
          <Notice tone="accent">
            Saved.{' '}
            {masked && (
              <>
                Your {copy.title.toLowerCase()} is now <Mono>{masked}</Mono>.
              </>
            )}
          </Notice>
        )}
      </CardBody>
    </Card>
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
    <Card as="section" aria-labelledby="sensitivity-title">
      <CardHeader
        titleId="sensitivity-title"
        eyebrow="Detection"
        title="Detection sensitivity"
        description="How readily SilentSignal treats vocal stress, irregular breathing, and silence as distress signals."
      />
      <CardBody>
        <form onSubmit={onSubmit} className="flex flex-col gap-6">
          <RadioGroup
            aria-label="Detection sensitivity level"
            value={level}
            onValueChange={(v) => {
              setLevel(v as SensitivityLevel);
              setSaved(false);
            }}
            classNames={{ wrapper: 'grid gap-3 sm:grid-cols-3' }}
          >
            {LEVELS.map((l) => (
              <RadioCard key={l.value} value={l.value} description={l.description}>
                <span className="flex items-center gap-2">
                  {l.label}
                  {config.sensitivity_level === l.value && <Chip tone="outline">Current</Chip>}
                </span>
              </RadioCard>
            ))}
          </RadioGroup>

          <div className="flex flex-col items-start gap-4">
            <Button type="submit" tone="primary" isLoading={saving} isDisabled={level === config.sensitivity_level}>
              {saving ? 'Saving…' : 'Save sensitivity'}
            </Button>
            {error && <Notice tone="sand" title="Couldn't save sensitivity">{error}</Notice>}
            {saved && <Notice tone="accent">Sensitivity updated to {level}.</Notice>}
          </div>
        </form>
      </CardBody>
    </Card>
  );
}

export default function SettingsPage() {
  const [config, setConfig] = useState<SafetyConfig | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    api.getConfig().then(setConfig).catch((err) => setLoadError(errorMessage(err)));
  }, []);

  return (
    <div className="flex flex-col gap-6 lg:gap-8">
      <PageHeader
        eyebrow="Safety"
        title="Safety settings"
        description="Configure the phrases and detection sensitivity SilentSignal uses to keep you safe. Phrases are checked by the server so they don't collide with each other or with common words."
      />

      {loadError && <Notice tone="sand" title="Couldn't load your settings">{loadError}</Notice>}
      {!config && !loadError && <Loading label="Loading settings" rows={3} />}
      {config && (
        <>
          <div className="grid gap-6 lg:grid-cols-2 lg:gap-8">
            <PhraseForm kind="codeword" config={config} onSaved={setConfig} />
            <PhraseForm kind="cancelword" config={config} onSaved={setConfig} />
          </div>
          <SensitivityForm config={config} onSaved={setConfig} />
        </>
      )}
    </div>
  );
}
