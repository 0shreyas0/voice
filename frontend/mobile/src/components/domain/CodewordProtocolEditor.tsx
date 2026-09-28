import React, { useState, useEffect } from 'react';
import { View, TextInput, Pressable } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Card, CardSection, Row, Text, Button, Chip, Note } from '../ui';
import {
  ShieldAlert,
  Clock,
  Users,
  Send,
  Lock,
  Sparkles,
  Check,
  EyeOff,
} from '../ui/icons';
import * as Haptics from 'expo-haptics';

const PROTOCOL_STORAGE_KEY = 'silentsignal:codeword_protocol_v1';

export interface CodewordProtocolConfig {
  countdownSeconds: number;
  recipientTier: 'all' | 'primary' | 'verified';
  includeGps: boolean;
  silentMode: boolean;
  customEmergencyMessage: string;
}

const DEFAULT_PROTOCOL: CodewordProtocolConfig = {
  countdownSeconds: 30,
  recipientTier: 'all',
  includeGps: true,
  silentMode: true,
  customEmergencyMessage: 'Emergency distress codeword detected. Please check my live location and dispatch assistance.',
};

export async function loadProtocolConfig(): Promise<CodewordProtocolConfig> {
  try {
    const raw = await AsyncStorage.getItem(PROTOCOL_STORAGE_KEY);
    if (!raw) return DEFAULT_PROTOCOL;
    return { ...DEFAULT_PROTOCOL, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_PROTOCOL;
  }
}

export async function saveProtocolConfig(config: CodewordProtocolConfig): Promise<void> {
  try {
    await AsyncStorage.setItem(PROTOCOL_STORAGE_KEY, JSON.stringify(config));
  } catch (err) {
    console.warn('Could not save protocol config:', err);
  }
}

export function CodewordProtocolEditor() {
  const [config, setConfig] = useState<CodewordProtocolConfig>(DEFAULT_PROTOCOL);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    loadProtocolConfig().then(setConfig);
  }, []);

  const handleSave = async () => {
    setBusy(true);
    await saveProtocolConfig(config);
    setSaved(true);
    setBusy(false);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    setTimeout(() => setSaved(false), 3000);
  };

  return (
    <Card>
      <CardSection className="gap-4">
        {/* Header */}
        <Row className="justify-between items-center">
          <Row className="items-center gap-2">
            <View className="h-8 w-8 rounded-full bg-accent/15 items-center justify-center">
              <ShieldAlert size={16} color="#0D7377" />
            </View>
            <View>
              <Text variant="h3">Codeword Action Protocol</Text>
              <Text variant="small" className="text-ink-2">
                Configure what happens when your codeword is heard
              </Text>
            </View>
          </Row>
          <Chip label="Protocol Armed" tone="accent" />
        </Row>

        {/* Cancel Window Countdown Options */}
        <View className="gap-2">
          <Row className="justify-between items-center">
            <Text variant="label" className="text-xs">
              Cancel Window Before Dispatch
            </Text>
            <Text variant="mono" className="text-xs font-bold text-accent">
              {config.countdownSeconds === 0 ? 'Instant (0s)' : `${config.countdownSeconds} seconds`}
            </Text>
          </Row>
          <Text variant="small" className="text-xs text-ink-3">
            Time window to say your cancelword before SMS alerts fire to your circle.
          </Text>
          <Row className="gap-2">
            {[0, 10, 30, 60].map((sec) => (
              <Pressable
                key={sec}
                onPress={() => {
                  setConfig((prev) => ({ ...prev, countdownSeconds: sec }));
                  Haptics.selectionAsync().catch(() => {});
                }}
                className={`flex-1 py-2 rounded-lg border items-center justify-center ${
                  config.countdownSeconds === sec
                    ? 'border-accent bg-accent/10'
                    : 'border-hairline bg-surface-muted'
                }`}
              >
                <Text
                  variant="small"
                  className={`font-semibold ${config.countdownSeconds === sec ? 'text-accent' : 'text-ink'}`}
                >
                  {sec === 0 ? 'Instant' : `${sec}s`}
                </Text>
              </Pressable>
            ))}
          </Row>
        </View>

        {/* Recipients Selection */}
        <View className="gap-2">
          <Text variant="label" className="text-xs">
            Emergency Alert Recipients
          </Text>
          <Row className="gap-2">
            {[
              { key: 'all', label: 'All Contacts' },
              { key: 'primary', label: 'Primary Only' },
              { key: 'verified', label: 'Verified Only' },
            ].map((r) => (
              <Pressable
                key={r.key}
                onPress={() => {
                  setConfig((prev) => ({ ...prev, recipientTier: r.key as any }));
                  Haptics.selectionAsync().catch(() => {});
                }}
                className={`flex-1 py-2 px-1 rounded-lg border items-center justify-center ${
                  config.recipientTier === r.key
                    ? 'border-accent bg-accent/10'
                    : 'border-hairline bg-surface-muted'
                }`}
              >
                <Text
                  variant="small"
                  className={`text-xs font-semibold ${config.recipientTier === r.key ? 'text-accent' : 'text-ink'}`}
                >
                  {r.label}
                </Text>
              </Pressable>
            ))}
          </Row>
        </View>

        {/* Covert Silent Mode Toggle */}
        <Pressable
          onPress={() => {
            setConfig((prev) => ({ ...prev, silentMode: !prev.silentMode }));
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
          }}
          className={`p-3 rounded-xl border flex-row items-center justify-between ${
            config.silentMode ? 'border-accent/30 bg-accent/5' : 'border-hairline bg-surface-muted'
          }`}
        >
          <View className="flex-1 pr-3 gap-0.5">
            <Row className="items-center gap-1.5">
              <EyeOff size={14} color="#0D7377" />
              <Text variant="label" className="text-sm font-semibold">
                Covert Silent Alert Mode
              </Text>
            </Row>
            <Text variant="small" className="text-xs text-ink-2">
              Keeps phone screen discreet without loud siren cues so aggressors are unaware.
            </Text>
          </View>
          <View
            className={`w-6 h-6 rounded-full border items-center justify-center ${
              config.silentMode ? 'border-accent bg-accent' : 'border-hairline bg-surface'
            }`}
          >
            {config.silentMode && <Check size={14} color="#fff" />}
          </View>
        </Pressable>

        {/* Live GPS Tracking Toggle */}
        <Pressable
          onPress={() => {
            setConfig((prev) => ({ ...prev, includeGps: !prev.includeGps }));
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
          }}
          className={`p-3 rounded-xl border flex-row items-center justify-between ${
            config.includeGps ? 'border-accent/30 bg-accent/5' : 'border-hairline bg-surface-muted'
          }`}
        >
          <View className="flex-1 pr-3 gap-0.5">
            <Text variant="label" className="text-sm font-semibold">
              Attach Live GPS Coordinates
            </Text>
            <Text variant="small" className="text-xs text-ink-2">
              Includes Google Maps navigation link in SMS alert sent to trusted contacts.
            </Text>
          </View>
          <View
            className={`w-6 h-6 rounded-full border items-center justify-center ${
              config.includeGps ? 'border-accent bg-accent' : 'border-hairline bg-surface'
            }`}
          >
            {config.includeGps && <Check size={14} color="#fff" />}
          </View>
        </Pressable>

        {/* Custom Distress Message Template */}
        <View className="gap-1.5">
          <Text variant="label" className="text-xs">
            Custom Emergency SMS Note
          </Text>
          <TextInput
            multiline
            numberOfLines={3}
            className="w-full p-3 text-sm rounded-lg border border-hairline bg-surface text-ink min-h-[70px]"
            value={config.customEmergencyMessage}
            onChangeText={(t) => setConfig((prev) => ({ ...prev, customEmergencyMessage: t }))}
            placeholder="Enter custom emergency message dispatched to circle..."
            placeholderTextColor="#888"
          />
        </View>

        {saved ? <Note tone="accent">Protocol rules updated and applied.</Note> : null}

        <Button
          size="md"
          variant="secondary"
          title="Save Action Protocol"
          onPress={handleSave}
          busy={busy}
        />
      </CardSection>
    </Card>
  );
}
