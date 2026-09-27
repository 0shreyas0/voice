// Collapsed "Developer" tools: audio source (microphone or mock fixtures used by demos/tests),
// the phrases a mock replays, and the last fusion-engine check.
import { micTranscriptSupported } from '../../audio/useMicSource';
import type { Phrases } from '../../detection/fixtureSource';
import { FIXTURES } from '../../detection/fixtures';
import { Disclosure, Field, Segmented, Text } from '../ui';

export const SOURCE_OPTIONS = [
  { value: 'mic', label: 'Microphone' },
  ...FIXTURES.map((f) => ({ value: f.fixture.name, label: `Mock: ${f.label}` })),
];

export type LastCheck = { at: number; breakdown: Record<string, unknown> | null };

export function DeveloperPanel({
  source,
  onSourceChange,
  phrases,
  onPhrasesChange,
  listening,
  lastCheck,
}: {
  source: string;
  onSourceChange: (source: string) => void;
  phrases: Phrases;
  onPhrasesChange: (phrases: Phrases) => void;
  listening: boolean;
  lastCheck: LastCheck | null;
}) {
  const mock = FIXTURES.find((f) => f.fixture.name === source);
  const mockUsesPhrases = !!mock?.fixture.transcripts.some((t) => /\{(codeword|cancelword)\}/.test(t.text));
  const b = lastCheck?.breakdown as { score?: number; threshold?: number; indicators?: string[] } | null | undefined;

  return (
    <Disclosure title="Developer" meta={SOURCE_OPTIONS.find((o) => o.value === source)?.label}>
      <Text variant="eyebrow">Audio source</Text>
      <Segmented options={SOURCE_OPTIONS} value={source} onChange={onSourceChange} disabled={listening} />
      {!mock ? (
        <Text variant="small">
          {micTranscriptSupported
            ? 'Listens to sound levels and spoken words on-device to notice code words and vocal stress.'
            : 'Microphone level analysis only. Make sure microphone permission is granted.'}
        </Text>
      ) : (
        <>
          <Text variant="small">{mock.fixture.description}</Text>
          {mockUsesPhrases && (
            <>
              <Text variant="small">Enter the words you configured (the app only ever sees them masked).</Text>
              <Field
                label="Code word to replay"
                value={phrases.codeword}
                editable={!listening}
                onChangeText={(codeword) => onPhrasesChange({ ...phrases, codeword })}
              />
              <Field
                label="Cancel word to replay"
                value={phrases.cancelword}
                editable={!listening}
                onChangeText={(cancelword) => onPhrasesChange({ ...phrases, cancelword })}
              />
            </>
          )}
        </>
      )}
      {lastCheck ? (
        <Text variant="mono">
          {`Last check ${new Date(lastCheck.at).toLocaleTimeString()} · score ${b?.score ?? '–'} / ${b?.threshold ?? '–'} · ${b?.indicators?.length ? b.indicators.join(', ') : 'no indicators'}`}
        </Text>
      ) : null}
    </Disclosure>
  );
}
