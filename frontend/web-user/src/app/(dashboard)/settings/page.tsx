'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Activity, Check, CheckCircle2, Eye, Info, KeyRound, Lock, Mic, Shield, Sliders, Volume2 } from 'lucide-react';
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
    subtitle: 'Discreet Trigger Phrase',
    help: 'Say this naturally during a phone conversation or walk to silently dispatch an alert to your circle. It always triggers an alert regardless of background noise.',
    save: api.setCodeword,
    isSet: (c) => c.codeword_set,
    masked: (c) => c.codeword_masked,
  },
  cancelword: {
    title: 'Cancel word',
    subtitle: 'Countdown Stop Phrase',
    help: 'Stops a pending alert during the 30-second countdown window, before any SMS is dispatched to your trusted contacts.',
    save: api.setCancelword,
    isSet: (c) => c.cancelword_set,
    masked: (c) => c.cancelword_masked,
  },
};

const LEVELS: { value: SensitivityLevel; label: string; description: string }[] = [
  {
    value: 'low',
    label: 'Low Sensitivity',
    description: 'Requires combined high stress, irregular breathing, and long silence. Minimizes false positives in noisy public transit.',
  },
  {
    value: 'medium',
    label: 'Medium Sensitivity (Recommended)',
    description: 'Balanced detection curve suited for urban walks and evening commutes. Catches subtle distress while tolerating casual speech.',
  },
  {
    value: 'high',
    label: 'High Sensitivity',
    description: 'High readiness on weaker signal combinations or brief silence spikes. Ideal for isolated walking routes at night.',
  },
];

function PhraseForm({ kind, config, onSaved }: { kind: PhraseKind; config: SafetyConfig; onSaved: (c: SafetyConfig) => void }) {
  const copy = PHRASES[kind];
  const [phrase, setPhrase] = useState('');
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
    <Card as="section" aria-labelledby={`${kind}-title`} className="border-hairline bg-surface">
      <CardHeader
        titleId={`${kind}-title`}
        eyebrow={copy.subtitle}
        title={copy.title}
        description={copy.help}
        actions={
          <Chip tone={isSet ? 'accent' : 'neutral'} icon={isSet ? <Check className="size-3.5" /> : undefined}>
            {isSet ? 'Armed & Saved' : 'Not Configured'}
          </Chip>
        }
      />
      <CardBody className="flex flex-col gap-4">
        {isSet && (
          <div className="flex items-center justify-between rounded-medium bg-surface-muted px-3 py-2 text-small">
            <span className="text-ink-2">Current Active Mask:</span>
            <Mono className="font-semibold text-ink">{masked ?? '••••••••'}</Mono>
          </div>
        )}

        <form onSubmit={onSubmit} className="flex flex-col gap-4 sm:flex-row sm:items-start">
          <Input
            className="flex-1"
            label={isSet ? `Change ${copy.title.toLowerCase()}` : copy.title}
            value={phrase}
            onValueChange={(v) => {
              setPhrase(v);
              setError(null);
              setSaved(false);
            }}
            autoComplete="off"
            spellCheck="false"
            placeholder={kind === 'codeword' ? 'e.g. blue pineapple' : 'e.g. safe harbor'}
            validationBehavior="aria"
            isInvalid={error !== null}
            errorMessage={error ?? undefined}
          />
          <Button type="submit" tone="primary" isLoading={saving} isDisabled={!phrase.trim()} className="sm:mt-7">
            {saving ? 'Saving…' : 'Save Phrase'}
          </Button>
        </form>

        {saved && (
          <Notice tone="accent">
            Saved successfully. Your {copy.title.toLowerCase()} is now updated and active across all sessions.
          </Notice>
        )}

        <div className="flex items-center gap-2 text-2xs text-ink-3">
          <Lock className="size-3 shrink-0" />
          <span>Validated by backend collision engine to avoid accidental common words.</span>
        </div>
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
    <Card as="section" aria-labelledby="sensitivity-title" className="border-hairline bg-surface">
      <CardHeader
        titleId="sensitivity-title"
        eyebrow="Calibration"
        title="Detection Sensitivity Level"
        description="How readily SilentSignal treats audio stress, irregular breathing patterns, and silence as distress."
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
            classNames={{ wrapper: 'grid gap-3' }}
          >
            {LEVELS.map((l) => (
              <RadioCard key={l.value} value={l.value} description={l.description}>
                <span className="flex items-center gap-2">
                  <span className="font-semibold text-ink">{l.label}</span>
                  {config.sensitivity_level === l.value && <Chip tone="accent">Current Setting</Chip>}
                </span>
              </RadioCard>
            ))}
          </RadioGroup>

          <div className="flex flex-col items-start gap-4">
            <Button type="submit" tone="primary" isLoading={saving} isDisabled={level === config.sensitivity_level}>
              {saving ? 'Saving…' : 'Apply Sensitivity Setting'}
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
      <div className="flex flex-col justify-between gap-4 border-b border-hairline pb-6 lg:flex-row lg:items-end">
        <PageHeader
          eyebrow="Safety Calibration"
          title="Security & Phrase Settings"
          description="Configure your secret trigger phrases and calibrate the deterministic fusion engine for quiet commute safety."
        />
        {config && (
          <div className="flex items-center gap-2">
            <Chip tone="neutral">
              {config.codeword_set && config.cancelword_set ? 'All Phrases Armed' : 'Setup Incomplete'}
            </Chip>
          </div>
        )}
      </div>

      {loadError && <Notice tone="sand" title="Couldn't load your settings">{loadError}</Notice>}
      {!config && !loadError && <Loading label="Loading safety settings" rows={3} />}

      {config && (
        <div className="grid gap-6 lg:grid-cols-12 lg:gap-8">
          {/* Left Column: Passphrase Suite (7 cols) */}
          <div className="flex flex-col gap-6 lg:col-span-7">
            <PhraseForm kind="codeword" config={config} onSaved={setConfig} />
            <PhraseForm kind="cancelword" config={config} onSaved={setConfig} />

            {/* Secret Phrase Guidance */}
            <div className="flex flex-col gap-2 rounded-large border border-hairline bg-surface p-5 text-small">
              <div className="flex items-center gap-2 font-medium text-ink">
                <Info className="size-4 text-route" />
                <span>Tips for Choosing Secret Words</span>
              </div>
              <ul className="list-disc pl-5 space-y-1 text-ink-2">
                <li>Choose a 2–3 word combination (e.g., &ldquo;blue pineapple&rdquo;, &ldquo;quiet harbor&rdquo;) that won&apos;t occur accidentally in daily conversation.</li>
                <li>Your phrase works over handsfree calls: you can say &ldquo;I&apos;m picking up the blue pineapple&rdquo; to alert your circle without alerting an attacker.</li>
                <li>The cancel word provides an immediate 30-second window to abort false triggers before any SMS is dispatched.</li>
              </ul>
            </div>
          </div>

          {/* Right Column: Sensitivity Tuning & Engine Architecture (5 cols) */}
          <div className="flex flex-col gap-6 lg:col-span-5">
            <SensitivityForm config={config} onSaved={setConfig} />

            {/* Fusion Engine Signals Breakdown Card */}
            <Card className="border-hairline bg-surface">
              <CardHeader
                eyebrow="Architecture"
                title="Deterministic Fusion Engine"
                description="Zero LLMs decide triggers. Decisions rely purely on mathematical feature extraction."
              />
              <CardBody className="flex flex-col gap-3 text-small">
                <div className="flex items-start gap-3 rounded-medium bg-surface-muted/60 p-3">
                  <Activity className="size-4 shrink-0 text-accent mt-0.5" />
                  <div>
                    <span className="font-semibold text-ink">Acoustic Stress Analysis:</span>
                    <p className="text-ink-2">Extracts voice pitch jitter, vocal instability, and elevated amplitude above normal speech.</p>
                  </div>
                </div>

                <div className="flex items-start gap-3 rounded-medium bg-surface-muted/60 p-3">
                  <Volume2 className="size-4 shrink-0 text-route mt-0.5" />
                  <div>
                    <span className="font-semibold text-ink">Breathing & Gasp Detection:</span>
                    <p className="text-ink-2">Identifies sudden inhalation spasms or rapid irregular respiration frequency.</p>
                  </div>
                </div>

                <div className="flex items-start gap-3 rounded-medium bg-surface-muted/60 p-3">
                  <Shield className="size-4 shrink-0 text-sand-500 mt-0.5" />
                  <div>
                    <span className="font-semibold text-ink">Sudden Silence Tracking:</span>
                    <p className="text-ink-2">Detects abrupt audio cessation following agitation (phone dropped or speech forcibly muffled).</p>
                  </div>
                </div>
              </CardBody>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
