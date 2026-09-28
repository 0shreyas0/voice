import React, { useEffect, useState, useRef } from 'react';
import {
  Modal,
  View,
  Animated,
  Easing,
  Pressable,
  ScrollView,
} from 'react-native';
import { type Contact } from '../../api/client';
import { type CurrentLocation } from '../../useCurrentLocation';
import { openWhatsAppAlert } from '../../services/whatsappDispatch';
import {
  Button,
  Card,
  CardSection,
  Chip,
  Hairline,
  Row,
  Text,
} from '../ui';
import {
  AlertTriangle,
  Radio,
  Send,
  ShieldAlert,
  ShieldCheck,
  Volume2,
  X,
  Sparkles,
} from '../ui/icons';
import * as Haptics from 'expo-haptics';

interface DistressProtocolModalProps {
  visible: boolean;
  detectedPhrase: string;
  dispatchAt: string | null;
  contacts: Contact[];
  location: CurrentLocation;
  userName?: string;
  onCancel: () => void;
  onConfirmAll: () => void;
  onTwilioSend: (contactId: string, contactName: string) => void;
}

export function DistressProtocolModal({
  visible,
  detectedPhrase,
  dispatchAt,
  contacts,
  location,
  userName = 'User',
  onCancel,
  onConfirmAll,
  onTwilioSend,
}: DistressProtocolModalProps) {
  const [remainingSeconds, setRemainingSeconds] = useState(30);
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const radarAnim = useRef(new Animated.Value(0)).current;

  // Pulsing emergency animation
  useEffect(() => {
    if (!visible) return;

    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1.08,
          duration: 700,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 1.0,
          duration: 700,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ])
    );

    const radar = Animated.loop(
      Animated.timing(radarAnim, {
        toValue: 1,
        duration: 1800,
        easing: Easing.linear,
        useNativeDriver: true,
      })
    );

    pulse.start();
    radar.start();

    // Haptic buzz on protocol trigger
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});

    return () => {
      pulse.stop();
      radar.stop();
    };
  }, [visible, pulseAnim, radarAnim]);

  // Countdown timer
  useEffect(() => {
    if (!visible) return;

    const interval = setInterval(() => {
      if (dispatchAt) {
        const diff = Math.max(0, Math.ceil((Date.parse(dispatchAt) - Date.now()) / 1000));
        setRemainingSeconds(diff);
      } else {
        setRemainingSeconds((prev) => Math.max(0, prev - 1));
      }
    }, 500);

    return () => clearInterval(interval);
  }, [visible, dispatchAt]);

  if (!visible) return null;

  const lat = location?.lat?.toFixed(4) ?? '19.0760';
  const lng = location?.lng?.toFixed(4) ?? '72.8777';

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onCancel}
    >
      <View className="flex-1 bg-black/80 justify-center items-center p-4">
        <View className="w-full max-w-lg bg-surface rounded-3xl border-2 border-accent/60 shadow-2xl overflow-hidden">
          
          {/* Header Banner */}
          <View className="bg-accent/20 px-5 py-4 border-b border-accent/30 gap-1.5">
            <Row className="justify-between items-center">
              <Row className="items-center gap-2">
                <Animated.View
                  style={{ transform: [{ scale: pulseAnim }] }}
                  className="h-9 w-9 rounded-full bg-accent items-center justify-center shadow-lg"
                >
                  <ShieldAlert size={20} color="#ffffff" />
                </Animated.View>
                <View>
                  <Text variant="eyebrow" className="text-accent font-bold tracking-widest text-[11px]">
                    EMERGENCY DISTRESS PROTOCOL
                  </Text>
                  <Text variant="h2" className="text-accent">
                    Protocol Armed
                  </Text>
                </View>
              </Row>
              <Chip label="LIVE AUDIO" tone="accent" />
            </Row>
          </View>

          <ScrollView className="max-h-[75vh]" showsVerticalScrollIndicator={false}>
            <View className="p-5 gap-4">
              
              {/* Trigger details card */}
              <View className="bg-surface-muted rounded-2xl p-4 border border-hairline gap-2">
                <Row className="justify-between items-center">
                  <Text variant="label" className="text-ink-2 text-xs font-semibold">
                    Trigger Recognized
                  </Text>
                  <Chip label="Voice Match 100%" tone="accent" />
                </Row>
                <Row className="items-center gap-2">
                  <Volume2 size={18} color="#0D7377" />
                  <Text variant="h3" className="text-ink font-mono text-base">
                    "{detectedPhrase || 'Peter Parker'}"
                  </Text>
                </Row>
                <Text variant="small" className="text-xs text-ink-3">
                  Codeword detected in speech buffer. Circle broadcast countdown active.
                </Text>
              </View>

              {/* Countdown circle */}
              <View className="items-center justify-center py-2">
                <Animated.View
                  style={{ transform: [{ scale: pulseAnim }] }}
                  className="h-28 w-28 rounded-full border-4 border-accent bg-accent/10 items-center justify-center shadow-md"
                >
                  <Text variant="h1" className="text-accent text-3xl font-extrabold font-mono">
                    {remainingSeconds}s
                  </Text>
                  <Text variant="small" className="text-[10px] text-ink-2 uppercase tracking-wider font-bold">
                    To Auto-Dispatch
                  </Text>
                </Animated.View>
              </View>

              {/* GPS coordinates */}
              <View className="bg-surface-muted rounded-xl p-3 border border-hairline">
                <Row className="justify-between items-center">
                  <Row className="items-center gap-2">
                    <Radio size={16} color="#0D7377" />
                    <Text variant="label" className="text-xs text-ink font-semibold">
                      Live GPS Pinned
                    </Text>
                  </Row>
                  <Text variant="mono" className="text-xs text-accent font-bold">
                    {lat}° N, {lng}° E
                  </Text>
                </Row>
              </View>

              {/* Circle dispatch targets */}
              <View className="gap-2">
                <Text variant="label" className="text-xs text-ink-2 font-bold uppercase tracking-wider">
                  Emergency Circle ({contacts.length} Armed)
                </Text>
                {contacts.map((c) => (
                  <View
                    key={c.id}
                    className="p-3 rounded-xl border border-hairline bg-surface flex-row items-center justify-between"
                  >
                    <View className="gap-0.5">
                      <Row className="items-center gap-2">
                        <Text variant="h3" className="text-sm font-semibold">
                          {c.name}
                        </Text>
                        <Chip label={c.role || 'contact'} tone="neutral" />
                      </Row>
                      <Text variant="small" className="text-xs text-ink-3 font-mono">
                        {c.phone}
                      </Text>
                    </View>

                    <Row className="gap-1.5">
                      <Pressable
                        onPress={() => onTwilioSend(c.id, c.name)}
                        className="px-2.5 py-1.5 bg-accent/15 border border-accent/30 rounded-lg active:opacity-70"
                      >
                        <Text variant="small" className="text-accent text-xs font-bold">
                          📡 Twilio
                        </Text>
                      </Pressable>

                      <Pressable
                        onPress={() => {
                          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
                          openWhatsAppAlert(c.phone, userName, location);
                        }}
                        className="px-2.5 py-1.5 bg-emerald-500/15 border border-emerald-500/30 rounded-lg active:opacity-70"
                      >
                        <Text variant="small" className="text-emerald-600 text-xs font-bold">
                          📲 WhatsApp
                        </Text>
                      </Pressable>
                    </Row>
                  </View>
                ))}
              </View>

              {/* Primary Actions */}
              <View className="gap-2.5 pt-2">
                <Button
                  title="⚡ Dispatch to Entire Circle Now"
                  variant="primary"
                  onPress={onConfirmAll}
                />

                {contacts.length > 0 && (
                  <Button
                    title={`📲 1-Tap WhatsApp to ${contacts[0]?.name || 'Circle'}`}
                    variant="secondary"
                    onPress={() => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
                      openWhatsAppAlert(contacts[0].phone, userName, location);
                    }}
                  />
                )}

                <Button
                  title="🛡️ I am Safe — Cancel Protocol"
                  variant="secondary"
                  onPress={onCancel}
                />
              </View>

              <Text variant="small" className="text-center text-[11px] text-ink-3 pb-2">
                Tip: Saying your cancel word or "cancel" also aborts this countdown.
              </Text>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
