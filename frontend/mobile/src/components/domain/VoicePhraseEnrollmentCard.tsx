import React, { useState, useRef, useEffect } from 'react';
import { View, TextInput, Pressable } from 'react-native';
import { Card, CardSection, Row, Text, Button, Chip, Note } from '../ui';
import {
  Mic,
  MicOff,
  KeyRound,
  ShieldCheck,
  Sparkles,
  RotateCw,
  Check,
  AlertTriangle,
  Volume2,
} from '../ui/icons';
import { useMicSource } from '../../audio/useMicSource';
import { normalize, similarity } from '../../detection/phraseMatch';
import * as Haptics from 'expo-haptics';

export interface VoicePhraseEnrollmentProps {
  label: string;
  type: 'codeword' | 'cancelword';
  hint: string;
  masked: string | null | undefined;
  otherMasked?: string | null | undefined;
  onSave: (phrase: string) => Promise<void>;
}

export function VoicePhraseEnrollmentCard({
  label,
  type,
  hint,
  masked,
  otherMasked,
  onSave,
}: VoicePhraseEnrollmentProps) {
  const mic = useMicSource();
  const [phrase, setPhrase] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const isCodeword = type === 'codeword';
  const iconColor = isCodeword ? '#0D7377' : '#16a34a';

  // Real-time Phonetic Safety Analysis
  const collisionAnalysis = React.useMemo(() => {
    const text = normalize(phrase);
    if (!text) return null;
    const words = text.split(' ').filter(Boolean);

    // Check collision with the other word (codeword vs cancelword)
    if (otherMasked) {
      const otherNorm = normalize(otherMasked);
      const sim = similarity(text, otherNorm);
      if (sim > 0.6) {
        return {
          safe: false,
          warning: `Too phonetically similar to your ${isCodeword ? 'cancel' : 'code'} word (${Math.round(sim * 100)}% match). Choose a distinct phrase.`,
        };
      }
    }

    // Check against high-frequency everyday conversation phrases
    const commonPhrases = ['hello', 'hi', 'how are you', 'thank you', 'okay', 'yes', 'no', 'bye', 'see you'];
    for (const common of commonPhrases) {
      if (similarity(text, common) > 0.75) {
        return {
          safe: false,
          warning: `"${phrase}" is too close to common conversation ("${common}"). Pick an uncommon phrase to prevent accidental alerts.`,
        };
      }
    }

    if (words.length < 2) {
      return {
        safe: true,
        warning: 'Tip: 2-3 word phrases (e.g. "red umbrella", "safe harbor") are much more reliable than single words.',
      };
    }

    return { safe: true, warning: null };
  }, [phrase, otherMasked, isCodeword]);

  // Voice Recording & Live Speech Enrollment
  const startVoiceEnrollment = async () => {
    setError('');
    setSaved(false);
    setPhrase('');
    setIsListening(true);
    setRecordingSeconds(0);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});

    try {
      await mic.start();

      let elapsed = 0;
      timerRef.current = setInterval(async () => {
        elapsed += 1;
        setRecordingSeconds(elapsed);

        // Read speech transcript from the microphone engine
        const chunk = await mic.read();
        if (chunk?.transcript && chunk.transcript.trim()) {
          setPhrase(chunk.transcript.trim());
        }

        // Auto-stop after 6 seconds of voice enrollment
        if (elapsed >= 6) {
          stopVoiceEnrollment();
        }
      }, 500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not access microphone.');
      setIsListening(false);
    }
  };

  const stopVoiceEnrollment = async () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setIsListening(false);
    await mic.stop().catch(() => {});
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  };

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      mic.stop().catch(() => {});
    };
  }, [mic]);

  const handleSave = async () => {
    if (!phrase.trim()) return;
    setBusy(true);
    setError('');
    setSaved(false);
    try {
      await onSave(phrase.trim());
      setSaved(true);
      setPhrase('');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardSection className="gap-3.5">
        {/* Header */}
        <Row className="justify-between items-center">
          <Row className="items-center gap-2">
            <View
              className="h-8 w-8 rounded-full items-center justify-center"
              style={{ backgroundColor: `${iconColor}1A` }}
            >
              {isCodeword ? <KeyRound size={16} color={iconColor} /> : <ShieldCheck size={16} color={iconColor} />}
            </View>
            <View>
              <Text variant="h3">{label}</Text>
              <Text variant="small" className="text-ink-2">
                Voice speech enrollment + text editor
              </Text>
            </View>
          </Row>
          <Chip
            label={masked ? 'Configured' : 'Not Set'}
            tone={masked ? 'accent' : 'neutral'}
          />
        </Row>

        <Text variant="small" className="text-ink-2">
          {hint}
        </Text>

        {/* Current masked value display */}
        {masked && (
          <View className="p-2.5 rounded-lg border border-hairline bg-surface-muted flex-row justify-between items-center">
            <Text variant="label" className="text-xs">
              Active {label}:
            </Text>
            <Text variant="mono" className="text-sm font-bold text-ink">
              {masked}
            </Text>
          </View>
        )}

        {/* Voice Enrollment Button */}
        <View className="gap-2">
          <Button
            size="md"
            variant={isListening ? 'secondary' : 'primary'}
            title={
              isListening
                ? `Listening... (${recordingSeconds}s) · Speak now`
                : `Speak to Enroll ${label}`
            }
            onPress={isListening ? stopVoiceEnrollment : startVoiceEnrollment}
          />
        </View>

        {/* Text Input / Confirmation */}
        <View className="gap-1.5">
          <Text variant="label" className="text-xs">
            Spoken / Typed Phrase
          </Text>
          <TextInput
            className="w-full px-3.5 py-2.5 text-base rounded-lg border border-hairline bg-surface text-ink font-medium"
            placeholder={isListening ? 'Listening to speech...' : `Or type ${label.toLowerCase()} here...`}
            placeholderTextColor="#888"
            value={phrase}
            onChangeText={(t) => {
              setPhrase(t);
              setSaved(false);
            }}
          />
        </View>

        {/* Collision & Safety Advice */}
        {collisionAnalysis && phrase.trim() && (
          <View
            className={`p-2.5 rounded-lg border ${
              collisionAnalysis.safe
                ? 'border-emerald-500/30 bg-emerald-500/10'
                : 'border-amber-500/30 bg-amber-500/10'
            }`}
          >
            <Row className="items-center gap-1.5">
              {collisionAnalysis.safe ? (
                <Check size={14} color="#16a34a" />
              ) : (
                <AlertTriangle size={14} color="#d97706" />
              )}
              <Text variant="small" className="text-xs text-ink font-medium flex-1">
                {collisionAnalysis.warning || 'Acoustically safe phrase. Distinct from everyday chatter.'}
              </Text>
            </Row>
          </View>
        )}

        {error ? <Note tone="invalid">{error}</Note> : null}
        {saved ? <Note tone="accent">Saved and armed for live detection.</Note> : null}

        {/* Save Button */}
        <Button
          size="md"
          variant="secondary"
          title={`Save & Arm ${label}`}
          onPress={handleSave}
          disabled={!phrase.trim() || busy || (collisionAnalysis?.safe === false)}
          busy={busy}
        />
      </CardSection>
    </Card>
  );
}
