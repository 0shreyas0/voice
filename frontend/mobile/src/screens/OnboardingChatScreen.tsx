// G.11 — onboarding via the Onboarding Agent (POST /agents/onboarding/chat).
// If the agents service is unreachable / 503, the parent switches to the plain form.
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ApiError, isUnavailable, type ApiClient, type ChatMessage, type Config } from '../api/client';
import { Button, Card, colors, ErrorText, Field, Muted, Row, Screen, Title } from '../ui';

type Bubble = { from: 'you' | 'assistant'; text: string };

export function OnboardingChatScreen({
  api,
  onDone,
  onUseForm,
}: {
  api: ApiClient;
  onDone: () => void;
  onUseForm: (notice?: string) => void;
}) {
  const [history, setHistory] = useState<ChatMessage[]>([]);
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [config, setConfig] = useState<Config | null>(null);
  const [contactCount, setContactCount] = useState<number | null>(null);

  // What is actually saved on the backend (never trust the chat text alone).
  const refreshSaved = useCallback(async () => {
    try {
      const [cfg, contacts] = await Promise.all([api.getConfig(), api.listContacts()]);
      setConfig(cfg);
      setContactCount(contacts.length);
    } catch {
      /* summary is informational */
    }
  }, [api]);

  useEffect(() => {
    refreshSaved();
  }, [refreshSaved]);

  async function send() {
    const text = input.trim();
    if (!text || busy) return;
    const next: ChatMessage[] = [...history, { role: 'user', content: text }];
    setBubbles((b) => [...b, { from: 'you', text }]);
    setInput('');
    setBusy(true);
    setError('');
    try {
      const res = await api.onboardingChat(next);
      setHistory(res.messages ?? [...next, { role: 'assistant', content: res.reply }]);
      setBubbles((b) => [...b, { from: 'assistant', text: res.reply }]);
      refreshSaved();
    } catch (e) {
      if (isUnavailable(e)) {
        onUseForm('The setup assistant is unavailable right now, so here is the form instead.');
        return;
      }
      setError(e instanceof ApiError ? e.detail : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Title>Set up SilentSignal</Title>
      <Muted>
        Chat with the setup assistant to choose a code word, a cancel word, your trusted contacts and a sensitivity level.
        For example: “My code word is blue pineapple.”
      </Muted>

      <Card>
        {bubbles.length === 0 && <Muted>Say hello to get started.</Muted>}
        {bubbles.map((b, i) => (
          <View key={i} style={[local.bubble, b.from === 'you' ? local.you : local.assistant]}>
            <Text style={local.bubbleText}>{b.text}</Text>
          </View>
        ))}
        <ErrorText>{error}</ErrorText>
        <Field label="Message" value={input} onChangeText={setInput} onSubmitEditing={send} autoCapitalize="sentences" />
        <Button title="Send" onPress={send} busy={busy} disabled={!input.trim()} />
      </Card>

      <Card>
        <Muted>
          Saved so far — code word: {config?.codeword_masked ?? 'not set'} · cancel word: {config?.cancelword_masked ?? 'not set'} ·
          contacts: {contactCount ?? '…'} · sensitivity: {config?.sensitivity_level ?? '…'}
        </Muted>
        <Row>
          <Button title="Done" onPress={onDone} />
          <Button variant="secondary" title="Use the form instead" onPress={() => onUseForm()} />
        </Row>
      </Card>
    </Screen>
  );
}

const local = StyleSheet.create({
  bubble: { borderRadius: 10, paddingVertical: 8, paddingHorizontal: 12, maxWidth: '90%' },
  you: { alignSelf: 'flex-end', backgroundColor: colors.accentSoft },
  assistant: { alignSelf: 'flex-start', backgroundColor: colors.bg },
  bubbleText: { fontSize: 15, color: colors.text, lineHeight: 21 },
});
