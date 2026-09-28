import React from 'react';
import { View } from 'react-native';
import { Card, CardSection, Row, Text, Chip } from '../ui';
import { Activity, AlertTriangle, HeartPulse, Clock, KeyRound, ShieldAlert } from '../ui/icons';

export interface ConfidenceBreakdownData {
  stress?: number;
  breathing?: number;
  silence_seconds?: number;
  codeword_used?: boolean;
  manual_trigger?: boolean;
  score?: number;
  threshold?: number;
  indicators?: string[];
}

export function ConfidenceBreakdownCard({
  breakdown,
  title = 'Distress Fusion Telemetry',
  compact = false,
}: {
  breakdown?: ConfidenceBreakdownData | null;
  title?: string;
  compact?: boolean;
}) {
  if (!breakdown) return null;

  const stressPct = typeof breakdown.stress === 'number' ? Math.round(breakdown.stress * 100) : null;
  const breathingPct = typeof breakdown.breathing === 'number' ? Math.round(breakdown.breathing * 100) : null;
  const silenceSec = typeof breakdown.silence_seconds === 'number' ? Math.round(breakdown.silence_seconds) : null;
  const scorePct = typeof breakdown.score === 'number' ? Math.round(breakdown.score * 100) : null;
  const thresholdPct = typeof breakdown.threshold === 'number' ? Math.round(breakdown.threshold * 100) : 65;

  return (
    <Card>
      <CardSection className="gap-3">
        <Row className="justify-between items-center">
          <Row className="items-center gap-2">
            <Activity size={16} color="#0D7377" />
            <Text variant="h3">{title}</Text>
          </Row>
          {breakdown.manual_trigger ? (
            <Chip label="Manual SOS" tone="accent" />
          ) : breakdown.codeword_used ? (
            <Chip label="Codeword Triggered" tone="accent" />
          ) : scorePct !== null ? (
            <Chip
              label={`Score: ${scorePct}%`}
              tone={scorePct >= thresholdPct ? 'accent' : 'neutral'}
            />
          ) : null}
        </Row>

        {/* Combined Distress Score Meter */}
        {scorePct !== null && (
          <View className="p-3 rounded-xl border border-hairline bg-surface-muted gap-1.5">
            <Row className="justify-between items-center">
              <Text variant="label" className="text-xs">
                Combined Distress Score vs Threshold
              </Text>
              <Text variant="mono" className="text-xs font-bold text-accent">
                {scorePct}% (Threshold: {thresholdPct}%)
              </Text>
            </Row>
            <View className="h-2.5 w-full rounded-full bg-hairline overflow-hidden relative">
              <View
                className="h-full rounded-full bg-accent"
                style={{
                  width: `${Math.min(100, scorePct)}%`,
                  backgroundColor: scorePct >= thresholdPct ? '#e11d48' : '#0D7377',
                }}
              />
              <View
                className="absolute top-0 bottom-0 w-0.5 bg-ink"
                style={{ left: `${thresholdPct}%` }}
              />
            </View>
          </View>
        )}

        {/* Signal Breakdowns */}
        <View className="gap-2.5">
          {/* Vocal Stress */}
          {stressPct !== null && (
            <View className="gap-1">
              <Row className="justify-between items-center">
                <Row className="items-center gap-1.5">
                  <HeartPulse size={14} color="#0D7377" />
                  <Text variant="small" className="text-ink-2">
                    Vocal Stress
                  </Text>
                </Row>
                <Text variant="mono" className="text-xs font-semibold text-ink">
                  {stressPct}%
                </Text>
              </Row>
              <View className="h-2 w-full rounded-full bg-hairline overflow-hidden">
                <View
                  className="h-full rounded-full"
                  style={{
                    width: `${stressPct}%`,
                    backgroundColor: stressPct >= 60 ? '#e11d48' : '#0D7377',
                  }}
                />
              </View>
            </View>
          )}

          {/* Breathing Irregularity */}
          {breathingPct !== null && (
            <View className="gap-1">
              <Row className="justify-between items-center">
                <Row className="items-center gap-1.5">
                  <Activity size={14} color="#0D7377" />
                  <Text variant="small" className="text-ink-2">
                    Breathing Irregularity
                  </Text>
                </Row>
                <Text variant="mono" className="text-xs font-semibold text-ink">
                  {breathingPct}%
                </Text>
              </Row>
              <View className="h-2 w-full rounded-full bg-hairline overflow-hidden">
                <View
                  className="h-full rounded-full"
                  style={{
                    width: `${breathingPct}%`,
                    backgroundColor: breathingPct >= 60 ? '#e11d48' : '#0D7377',
                  }}
                />
              </View>
            </View>
          )}

          {/* Silence & Keyword Stat Tiles */}
          <Row className="gap-2 pt-1">
            {silenceSec !== null && (
              <View className="flex-1 p-2.5 rounded-lg border border-hairline bg-surface-muted gap-0.5">
                <Row className="items-center gap-1">
                  <Clock size={12} color="#666" />
                  <Text variant="eyebrow" className="text-[10px]">
                    Silence Duration
                  </Text>
                </Row>
                <Text variant="mono" className="text-sm font-semibold text-ink">
                  {silenceSec}s
                </Text>
              </View>
            )}

            <View className="flex-1 p-2.5 rounded-lg border border-hairline bg-surface-muted gap-0.5">
              <Row className="items-center gap-1">
                <KeyRound size={12} color="#666" />
                <Text variant="eyebrow" className="text-[10px]">
                  Codeword
                </Text>
              </Row>
              <Text variant="mono" className="text-sm font-semibold text-ink">
                {breakdown.codeword_used ? 'Detected (Yes)' : 'Not spoken'}
              </Text>
            </View>
          </Row>
        </View>
      </CardSection>
    </Card>
  );
}
