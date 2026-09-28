import React, { useMemo, useState, useEffect } from 'react';
import { View, Pressable } from 'react-native';
import { Card, CardSection, Row, Text, Button, Chip } from '../ui';
import {
  KeyRound,
  ShieldAlert,
  ShieldCheck,
  Radio,
  Sparkles,
  Eye,
  EyeOff,
  Clock,
  Users,
  EyeOff as CovertIcon,
  SlidersHorizontal,
} from '../ui/icons';
import { normalize, phraseInTranscript, similarity } from '../../detection/phraseMatch';
import { loadProtocolConfig, type CodewordProtocolConfig } from './CodewordProtocolEditor';

export interface CodewordDetectionCardProps {
  codewordMasked: string | null;
  cancelwordMasked: string | null;
  activeTranscript: string;
  isGuarding: boolean;
  onOpenSetup?: () => void;
  ambientFloorDb?: number | null;
}

export function CodewordDetectionCard({
  codewordMasked,
  cancelwordMasked,
  activeTranscript,
  isGuarding,
  onOpenSetup,
  ambientFloorDb,
}: CodewordDetectionCardProps) {
  const [showCodewords, setShowCodewords] = useState(false);
  const [protocol, setProtocol] = useState<CodewordProtocolConfig | null>(null);

  useEffect(() => {
    loadProtocolConfig().then(setProtocol);
  }, []);

  const activeText = activeTranscript || '';
  const effectiveCodeTarget = codewordMasked ? normalize(codewordMasked) : '';
  const effectiveCancelTarget = cancelwordMasked ? normalize(cancelwordMasked) : '';

  const liveCodeMatch = useMemo(() => {
    if (!effectiveCodeTarget || !activeText) return { matched: false, score: 0 };
    const matched = phraseInTranscript(effectiveCodeTarget, activeText, 0.85);
    const score = Math.round(similarity(activeText, effectiveCodeTarget) * 100);
    return { matched, score };
  }, [effectiveCodeTarget, activeText]);

  return (
    <Card>
      <CardSection className="gap-3.5">
        {/* Header */}
        <Row className="justify-between items-center">
          <Row className="items-center gap-2">
            <View className="h-8 w-8 rounded-full bg-accent/15 items-center justify-center">
              <Sparkles size={18} color="#0D7377" />
            </View>
            <View>
              <Text variant="h3">Codeword & Action Protocol</Text>
              <Text variant="small" className="text-ink-2">
                Continuous hardware mic spotting · Real audio detection
              </Text>
            </View>
          </Row>
          <Chip
            label={isGuarding ? 'Live Mic Armed' : 'Spotter Ready'}
            tone={isGuarding ? 'accent' : 'neutral'}
          />
        </Row>

        {/* Codeword & Cancelword Configuration overview */}
        <View className="grid grid-cols-2 gap-2">
          {/* Codeword tile */}
          <View className="flex-1 p-3 rounded-xl border border-hairline bg-surface-muted gap-1.5">
            <Row className="justify-between items-center">
              <Row className="items-center gap-1.5">
                <KeyRound size={14} color="#0D7377" />
                <Text variant="label" className="text-xs">
                  Emergency Codeword
                </Text>
              </Row>
              <Pressable
                onPress={() => setShowCodewords((v) => !v)}
                hitSlop={8}
                className="p-1 rounded"
              >
                {showCodewords ? <EyeOff size={14} color="#666" /> : <Eye size={14} color="#666" />}
              </Pressable>
            </Row>
            <Text variant="mono" className="text-sm font-semibold text-ink">
              {codewordMasked
                ? showCodewords
                  ? codewordMasked
                  : '••••••••••••'
                : 'Not configured'}
            </Text>
            <Text variant="eyebrow" className="text-[10px] text-ink-3">
              Trigger threshold: ≥85% phonetic match
            </Text>
          </View>

          {/* Cancelword tile */}
          <View className="flex-1 p-3 rounded-xl border border-hairline bg-surface-muted gap-1.5">
            <Row className="justify-between items-center">
              <Row className="items-center gap-1.5">
                <ShieldCheck size={14} color="#16a34a" />
                <Text variant="label" className="text-xs">
                  Cancel Word
                </Text>
              </Row>
            </Row>
            <Text variant="mono" className="text-sm font-semibold text-ink">
              {cancelwordMasked
                ? showCodewords
                  ? cancelwordMasked
                  : '••••••••••••'
                : 'Not configured'}
            </Text>
            <Text variant="eyebrow" className="text-[10px] text-ink-3">
              Aborts countdown instantly
            </Text>
          </View>
        </View>

        {/* Live Audio & Speech Buffer */}
        <View className="p-3 rounded-xl border border-hairline bg-surface gap-2">
          <Row className="justify-between items-center">
            <Row className="items-center gap-2">
              <Radio size={14} color={isGuarding ? '#0D7377' : '#888'} />
              <Text variant="eyebrow">Real-Time Speech Buffer</Text>
            </Row>
            {ambientFloorDb !== undefined && ambientFloorDb !== null && (
              <Text variant="mono" className="text-xs text-ink-3">
                Floor: {Math.round(ambientFloorDb)} dBFS
              </Text>
            )}
          </Row>

          <View className="p-2.5 rounded-lg bg-surface-muted border border-hairline min-h-[44px] justify-center">
            <Text variant="small" className={activeText ? 'text-ink font-medium' : 'text-ink-3 italic'}>
              {activeText ? `"${activeText}"` : isGuarding ? 'Listening to speech from phone microphone...' : 'Start walk to arm continuous microphone listening.'}
            </Text>
          </View>

          {/* Match Meter */}
          <View className="gap-1 mt-1">
            <Row className="justify-between items-center">
              <Text variant="small" className="text-xs text-ink-2">
                Live Codeword Match
              </Text>
              <Text variant="mono" className="text-xs font-bold text-accent">
                {liveCodeMatch.score}%
              </Text>
            </Row>
            <View className="h-2 w-full rounded-full bg-hairline overflow-hidden">
              <View
                className="h-full rounded-full bg-accent transition-all duration-300"
                style={{
                  width: `${Math.min(100, liveCodeMatch.score)}%`,
                  backgroundColor: liveCodeMatch.score >= 85 ? '#e11d48' : liveCodeMatch.score >= 50 ? '#d97706' : '#0D7377',
                }}
              />
            </View>
          </View>
        </View>

        {/* Active Action Protocol Summary */}
        <View className="p-3 rounded-xl border border-hairline bg-surface-muted gap-2">
          <Row className="justify-between items-center">
            <Row className="items-center gap-1.5">
              <ShieldAlert size={15} color="#0D7377" />
              <Text variant="label">Codeword Action Protocol</Text>
            </Row>
            {onOpenSetup && (
              <Pressable onPress={onOpenSetup} className="flex-row items-center gap-1">
                <SlidersHorizontal size={12} color="#0D7377" />
                <Text variant="small" className="text-xs text-accent font-semibold">
                  Edit Protocol
                </Text>
              </Pressable>
            )}
          </Row>

          <Row className="gap-2 flex-wrap pt-0.5">
            <View className="flex-row items-center gap-1 px-2.5 py-1 rounded-md bg-surface border border-hairline">
              <Clock size={12} color="#666" />
              <Text variant="small" className="text-xs text-ink font-medium">
                {protocol ? `${protocol.countdownSeconds}s Countdown` : '30s Countdown'}
              </Text>
            </View>

            <View className="flex-row items-center gap-1 px-2.5 py-1 rounded-md bg-surface border border-hairline">
              <Users size={12} color="#666" />
              <Text variant="small" className="text-xs text-ink font-medium">
                {protocol?.recipientTier === 'primary' ? 'Primary Circle' : 'All Circle Contacts'}
              </Text>
            </View>

            <View className="flex-row items-center gap-1 px-2.5 py-1 rounded-md bg-surface border border-hairline">
              <CovertIcon size={12} color="#666" />
              <Text variant="small" className="text-xs text-ink font-medium">
                {protocol?.silentMode ? 'Silent Covert Alert' : 'Active Alert'}
              </Text>
            </View>
          </Row>

          {protocol?.customEmergencyMessage ? (
            <Text variant="small" className="text-xs text-ink-3 italic pt-0.5" numberOfLines={2}>
              "{protocol.customEmergencyMessage}"
            </Text>
          ) : null}
        </View>

        {/* Setup link button if keywords missing */}
        {(!codewordMasked || !cancelwordMasked) && onOpenSetup && (
          <Button
            size="md"
            variant="secondary"
            title="Enroll Voice Codeword & Cancelword in Setup"
            onPress={onOpenSetup}
          />
        )}
      </CardSection>
    </Card>
  );
}
