import React, { useState, useEffect, useRef, useCallback } from 'react';
import { View, Switch, Pressable, Linking } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ApiError, type ApiClient, type Config, type Status, type Contact, type User } from '../api/client';
import { useMicSource } from '../audio/useMicSource';
import {
  AmbientWave,
  CheckInCard,
  CodewordProtocolEditor,
  DistressProtocolModal,
  VoicePhraseEnrollmentCard,
} from '../components/domain';
import { showOngoingProtectionNotification, dismissProtectionNotification } from '../notifications';
import { openWhatsAppAlert, buildWhatsAppEmergencyUrl } from '../services/whatsappDispatch';
import { useCurrentLocation } from '../useCurrentLocation';
import {
  Button,
  Card,
  CardSection,
  Chip,
  Hairline,
  Note,
  Row,
  Screen,
  Text,
  ThemeToggle,
} from '../components/ui';
import {
  KeyRound,
  ShieldAlert,
  ShieldCheck,
  Radio,
  Sparkles,
  EyeOff,
  Activity,
  Volume2,
  Lock,
  Send,
} from '../components/ui/icons';
import { normalize, phraseInTranscript, similarity } from '../detection/phraseMatch';
import * as Haptics from 'expo-haptics';

const BG_PROTECTION_KEY = 'silentsignal:bg_protection_247';
const PROTOCOL_MODE_KEY = 'silentsignal:protocol_activation_mode';
export type ProtocolActivationMode = 'modal_first' | 'instant_dispatch';

export function CodewordScreen({ api, user }: { api: ApiClient; user?: User | null }) {
  const mic = useMicSource();
  const location = useCurrentLocation();
  const [config, setConfig] = useState<Config | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [plainKeywords, setPlainKeywords] = useState<{ codeword: string | null; cancelword: string | null }>({
    codeword: null,
    cancelword: null,
  });
  const [bg247, setBg247] = useState(false);
  const [activationMode, setActivationMode] = useState<ProtocolActivationMode>('modal_first');
  const [listening, setListening] = useState(false);
  const [recentTranscript, setRecentTranscript] = useState('');
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState('');
  const [lastEvent, setLastEvent] = useState<string | null>(null);
  const [pendingAlert, setPendingAlert] = useState<{ alertId: string; dispatchAt: string | null } | null>(null);
  const [distressModalVisible, setDistressModalVisible] = useState(false);
  const [detectedCodeword, setDetectedCodeword] = useState('Peter Parker');

  const fetchConfig = useCallback(async () => {
    try {
      const [c, s, cl] = await Promise.all([
        api.getConfig(),
        api.getStatus(),
        api.listContacts().catch(() => []),
      ]);
      setConfig(c);
      setStatus(s);
      setContacts(cl);
      // Ensure backend session is active and fetch plaintext keywords for on-device matching
      const session = await api.startSession().catch(() => null);
      if (session?.keywords) {
        setPlainKeywords(session.keywords);
      }
    } catch (e) {
      setLoadError(e instanceof ApiError ? e.detail : String(e));
    }
  }, [api]);

  useEffect(() => {
    fetchConfig();
    AsyncStorage.getItem(BG_PROTECTION_KEY).then((v) => {
      const isEnabled = v === 'true';
      setBg247(isEnabled);
      // Start listening immediately on screen visit / 24/7 mode
      startListeningService(isEnabled);
    });

    AsyncStorage.getItem(PROTOCOL_MODE_KEY).then((v) => {
      if (v === 'instant_dispatch' || v === 'modal_first') {
        setActivationMode(v);
      }
    });

    return () => {
      // If 24/7 is not enabled, clean up mic when unmounting
      AsyncStorage.getItem(BG_PROTECTION_KEY).then((v) => {
        if (v !== 'true') {
          mic.stop().catch(() => {});
          dismissProtectionNotification().catch(() => {});
        }
      });
    };
  }, [fetchConfig]);

  const startListeningService = async (is247 = bg247) => {
    try {
      await api.startSession().catch(() => {});
      await mic.start();
      setListening(true);
      if (is247) {
        await showOngoingProtectionNotification(plainKeywords.codeword ?? undefined);
      }
    } catch (err) {
      console.warn('Could not start continuous audio mic:', err);
    }
  };

  const stopListeningService = async () => {
    setListening(false);
    await mic.stop().catch(() => {});
    await dismissProtectionNotification();
  };

  const handleToggle247 = async (val: boolean) => {
    setBg247(val);
    await AsyncStorage.setItem(BG_PROTECTION_KEY, val ? 'true' : 'false');
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});

    if (val) {
      setNotice('24/7 Continuous Background Protection Armed. App will detect codewords even when closed or locked.');
      await startListeningService(true);
    } else {
      setNotice('24/7 Background Protection Disarmed.');
      await dismissProtectionNotification();
    }
    setTimeout(() => setNotice(''), 4000);
  };

  const handleSetActivationMode = async (mode: ProtocolActivationMode) => {
    setActivationMode(mode);
    await AsyncStorage.setItem(PROTOCOL_MODE_KEY, mode);
    Haptics.selectionAsync().catch(() => {});
    setNotice(
      mode === 'instant_dispatch'
        ? 'Activation Mode: ⚡ Instant Direct Dispatch (Fires alerts to circle immediately on codeword detection).'
        : 'Activation Mode: 🛡️ Modal First (Shows 30s countdown confirmation HUD modal first).'
    );
    setTimeout(() => setNotice(''), 5000);
  };

  // Poll transcript from hardware microphone and send to backend evaluate pipeline
  useEffect(() => {
    if (!listening && !bg247 && !status?.protection_active) return;
    const interval = setInterval(async () => {
      const chunk = await mic.read();
      if (chunk?.transcript && chunk.transcript.trim()) {
        const text = chunk.transcript.trim();
        setRecentTranscript(text);

        // 1. Check on-device phrase match
        const codeTarget = plainKeywords.codeword;
        const cancelTarget = plainKeywords.cancelword;
        const matchedCode = codeTarget ? phraseInTranscript(codeTarget, text, 0.85) : false;
        const matchedCancel = cancelTarget ? phraseInTranscript(cancelTarget, text, 0.85) : false;

        if (matchedCode) {
          setDetectedCodeword(text);
          if (activationMode === 'instant_dispatch') {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
            setLastEvent(`EMERGENCY: Codeword recognized in speech ("${text}") · INSTANT PROTOCOL DISPATCHED!`);
            setNotice(`🚨 EMERGENCY: Codeword "${text}" detected! Fired instant emergency dispatch to circle.`);
            for (const c of contacts) {
              api.sendTestAlert(c.id).catch(() => {});
            }
          } else {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
            setDistressModalVisible(true);
            setPendingAlert((prev) => prev || { alertId: 'pending', dispatchAt: new Date(Date.now() + 30000).toISOString() });
            setLastEvent(`EMERGENCY: Codeword recognized in speech ("${text}") · Initializing distress protocol.`);
          }
        } else if (matchedCancel) {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          setDistressModalVisible(false);
          setPendingAlert(null);
          setLastEvent(`CANCELLED: Cancelword recognized in speech ("${text}") · Countdown aborted.`);
        }

        // 2. Dispatch to backend evaluate pipeline to trigger deterministic fusion & alert sequence
        try {
          const res = await api.evaluate({
            transcript: text,
            manual_trigger: matchedCode,
          });

          if (res.trigger && res.alert_event_id) {
            if (activationMode === 'instant_dispatch') {
              api.confirmAlert(res.alert_event_id).catch(() => {});
              setLastEvent(`EMERGENCY TRIGGERED: Instant dispatch confirmed on backend.`);
            } else {
              setPendingAlert({ alertId: res.alert_event_id, dispatchAt: res.dispatch_at });
              setDistressModalVisible(true);
              setLastEvent(`EMERGENCY TRIGGERED: Alert armed. Dispatching to circle in ${res.cancel_window_seconds ?? 30}s.`);
            }
          } else if (res.cancelled_alert_id) {
            setDistressModalVisible(false);
            setPendingAlert(null);
            setLastEvent(`CHECK-IN CANCELLED: Alert aborted via voice.`);
          }
        } catch (err) {
          console.warn('[Evaluate error]', err);
        }
      }
    }, 500);

    return () => clearInterval(interval);
  }, [listening, bg247, status, mic, plainKeywords, api, activationMode, contacts]);

  const getLevel = useCallback(() => mic.level?.() ?? null, [mic]);

  const effectiveCode = plainKeywords.codeword ? normalize(plainKeywords.codeword) : '';
  const codeMatch = effectiveCode && recentTranscript
    ? Math.round(similarity(recentTranscript, effectiveCode) * 100)
    : 0;

  const handleCancelProtocol = async () => {
    setDistressModalVisible(false);
    if (pendingAlert?.alertId && pendingAlert.alertId !== 'pending') {
      await api.cancelAlert(pendingAlert.alertId).catch(() => {});
    }
    setPendingAlert(null);
    setLastEvent('Distress protocol cancelled by user.');
    setNotice('Distress protocol aborted. Safe state restored.');
    setTimeout(() => setNotice(''), 4000);
  };

  const handleConfirmAllProtocol = async () => {
    setDistressModalVisible(false);
    setNotice('Emergency confirmed — dispatching alerts to entire circle...');
    if (pendingAlert?.alertId && pendingAlert.alertId !== 'pending') {
      await api.confirmAlert(pendingAlert.alertId).catch(() => {});
    }
    for (const c of contacts) {
      api.sendTestAlert(c.id).catch(() => {});
    }
    setPendingAlert(null);
    setLastEvent('Emergency confirmed — dispatched alerts to circle.');
    setTimeout(() => setNotice(''), 6000);
  };

  const handleServerTwilioDispatch = async (contactId: string, contactName: string) => {
    try {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      setNotice(`Triggering Twilio server dispatch to ${contactName}...`);
      const res = await api.sendTestAlert(contactId);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setNotice(`Twilio Server Dispatch sent to ${contactName}! Status: ${res.delivery_status}`);
      setLastEvent(`Twilio Server Alert sent to ${contactName} (ID: ${res.dispatch_id})`);
    } catch (err) {
      const errMsg = err instanceof ApiError ? err.detail : String(err);
      setLoadError(`Twilio Server Error: ${errMsg}`);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
    }
    setTimeout(() => setNotice(''), 6000);
  };

  return (
    <Screen>
      {/* Emergency Distress Protocol Full-Screen Modal */}
      <DistressProtocolModal
        visible={distressModalVisible}
        detectedPhrase={detectedCodeword}
        dispatchAt={pendingAlert?.dispatchAt ?? null}
        contacts={contacts}
        location={location}
        userName={user?.name ?? 'Shreyas'}
        onCancel={handleCancelProtocol}
        onConfirmAll={handleConfirmAllProtocol}
        onTwilioSend={handleServerTwilioDispatch}
      />
      {/* Top Header */}
      <Row className="justify-between items-start pt-2">
        <View className="gap-1">
          <Text variant="eyebrow">Detection & Protocol</Text>
          <Text variant="h1">Codeword Engine</Text>
        </View>
        <ThemeToggle />
      </Row>

      {notice ? <Note tone="accent">{notice}</Note> : null}
      {loadError ? <Note tone="invalid">{loadError}</Note> : null}

      {/* Active Check-In Countdown Card */}
      {pendingAlert && (
        <View className="gap-2">
          <CheckInCard
            dispatchAt={pendingAlert.dispatchAt}
            resolving={false}
            onCancel={async () => {
              await api.cancelAlert(pendingAlert.alertId).catch(() => {});
              setPendingAlert(null);
              setLastEvent('Check-in alert cancelled by user.');
            }}
            onSendNow={async () => {
              await api.confirmAlert(pendingAlert.alertId).catch(() => {});
              setPendingAlert(null);
              setLastEvent('Emergency confirmed — dispatched immediately via Twilio server.');
            }}
          />

          {/* Instant Emergency Actions during alert */}
          <Card>
            <CardSection className="gap-2.5 bg-accent/10 border border-accent/30 rounded-xl">
              <Row className="items-center justify-between">
                <Text variant="label" className="text-accent font-bold">
                  ⚡ Trigger Twilio Server Dispatch Now
                </Text>
                <Chip label="Backend Twilio" tone="accent" />
              </Row>
              <Text variant="small" className="text-xs text-ink-2">
                Immediately forces the backend Twilio server to transmit emergency alerts across the telecom/messaging network:
              </Text>
              <View className="gap-2 pt-1">
                {contacts.map((c) => (
                  <Button
                    key={c.id}
                    title={`📡 Fire Twilio Server Dispatch to ${c.name}`}
                    variant="primary"
                    onPress={() => handleServerTwilioDispatch(c.id, c.name)}
                  />
                ))}
              </View>
            </CardSection>
          </Card>
        </View>
      )}

      {/* Twilio Server Dispatch & WhatsApp Circle Card */}
      {contacts.length > 0 && (
        <Card>
          <CardSection className="gap-3">
            <Row className="justify-between items-center">
              <Row className="items-center gap-2">
                <View className="h-7 w-7 rounded-full bg-accent/20 items-center justify-center">
                  <Send size={15} color="#0D7377" />
                </View>
                <Text variant="h3">Emergency Circle Dispatch</Text>
              </Row>
              <Chip label="Twilio + WhatsApp" tone="neutral" />
            </Row>
            <Text variant="small" className="text-xs text-ink-2">
              Dispatch distress alerts to your circle via Twilio server backend or launch direct WhatsApp:
            </Text>
            <View className="gap-2.5 pt-1">
              {contacts.map((c) => (
                <View key={c.id} className="p-3 rounded-xl bg-surface-muted border border-hairline gap-2">
                  <Row className="justify-between items-center">
                    <View className="flex-1 pr-2">
                      <Text variant="label" className="text-sm font-semibold">{c.name}</Text>
                      <Text variant="small" className="text-xs text-ink-2">{c.phone} · {c.role ?? 'contact'}</Text>
                    </View>
                    <Chip label={c.is_verified ? 'Verified' : 'Pending OTP'} tone={c.is_verified ? 'accent' : 'neutral'} />
                  </Row>
                  <Row className="gap-2 pt-1">
                    <View className="flex-1">
                      <Button
                        title="📡 Twilio Server Send"
                        variant="primary"
                        onPress={() => handleServerTwilioDispatch(c.id, c.name)}
                      />
                    </View>
                    <View className="flex-1">
                      <Button
                        title="📲 WhatsApp App"
                        variant="secondary"
                        onPress={() => {
                          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
                          openWhatsAppAlert(c.phone, user?.name, location);
                        }}
                      />
                    </View>
                  </Row>
                </View>
              ))}
            </View>
          </CardSection>
        </Card>
      )}

      {/* 24/7 Continuous Background Protection Master Card */}
      <Card>
        <CardSection className="gap-3.5">
          <Row className="justify-between items-center">
            <Row className="items-center gap-2.5">
              <View className="h-10 w-10 rounded-full bg-accent/15 items-center justify-center">
                <Radio size={20} color="#0D7377" />
              </View>
              <View>
                <Text variant="h3">24/7 Background Detection</Text>
                <Text variant="small" className="text-ink-2">
                  Continuous on-device listening
                </Text>
              </View>
            </Row>
            <Switch
              value={bg247}
              onValueChange={handleToggle247}
              trackColor={{ false: '#e2e8f0', true: '#0D7377' }}
              thumbColor={bg247 ? '#ffffff' : '#f8fafc'}
            />
          </Row>

          <View className="p-3 rounded-xl border border-hairline bg-surface-muted gap-1.5">
            <Row className="items-center justify-between">
              <Row className="items-center gap-2">
                <View className={`h-2.5 w-2.5 rounded-full ${bg247 ? 'bg-emerald-500' : 'bg-ink-3'}`} />
                <Text variant="label" className="text-xs">
                  {bg247 ? 'Armed 24/7 (App Closed & Locked)' : 'Session Guarding Mode (Active on Walk)'}
                </Text>
              </Row>
              <Chip
                label={bg247 ? '24/7 Active' : 'Standby'}
                tone={bg247 ? 'accent' : 'neutral'}
              />
            </Row>
            <Text variant="small" className="text-xs text-ink-2 leading-relaxed">
              When 24/7 Background Listening is active, the app runs an on-device foreground audio monitor. Saying your emergency codeword immediately initiates the distress action protocol and alerts your circle.
            </Text>
          </View>
        </CardSection>
      </Card>

      {/* Live Hardware Audio Monitor */}
      <Card>
        <CardSection className="gap-3">
          <Row className="justify-between items-center">
            <Row className="items-center gap-2">
              <Volume2 size={16} color="#0D7377" />
              <Text variant="h3">Live Audio & Speech Buffer</Text>
            </Row>
            <Chip
              label={listening || bg247 ? 'Mic Active' : 'Mic Idle'}
              tone={listening || bg247 ? 'accent' : 'neutral'}
            />
          </Row>

          <AmbientWave active={listening || bg247} getLevel={getLevel} />

          <View className="p-3 rounded-lg bg-surface-muted border border-hairline min-h-[44px] justify-center">
            <Text variant="small" className={recentTranscript ? 'text-ink font-medium' : 'text-ink-3 italic'}>
              {recentTranscript
                ? `"${recentTranscript}"`
                : listening || bg247
                ? 'Listening to speech from microphone... Say your codeword.'
                : 'Turn on 24/7 background mode or start a walk to arm microphone.'}
            </Text>
          </View>

          {/* Real-time Match Indicator */}
          <View className="gap-1">
            <Row className="justify-between items-center">
              <Text variant="small" className="text-xs text-ink-2">
                Real-Time Codeword Match Score
              </Text>
              <Text variant="mono" className="text-xs font-bold text-accent">
                {codeMatch}%
              </Text>
            </Row>
            <View className="h-2 w-full rounded-full bg-hairline overflow-hidden">
              <View
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${Math.min(100, codeMatch)}%`,
                  backgroundColor: codeMatch >= 85 ? '#e11d48' : codeMatch >= 50 ? '#d97706' : '#0D7377',
                }}
              />
            </View>
          </View>

          {lastEvent && (
            <View className="p-2.5 rounded-lg bg-accent/10 border border-accent/30 mt-1">
              <Text variant="small" className="font-semibold text-accent text-xs">
                {lastEvent}
              </Text>
            </View>
          )}
        </CardSection>
      </Card>

      {/* Persistent Codeword Activation Behavior Setting */}
      <Card>
        <CardSection className="gap-3">
          <Row className="justify-between items-center">
            <Row className="items-center gap-2">
              <View className="h-7 w-7 rounded-full bg-accent/20 items-center justify-center">
                <ShieldAlert size={15} color="#0D7377" />
              </View>
              <Text variant="h3">Protocol Trigger Behavior</Text>
            </Row>
            <Chip
              label={activationMode === 'instant_dispatch' ? '⚡ Instant Stealth' : '🛡️ Modal Countdown'}
              tone={activationMode === 'instant_dispatch' ? 'accent' : 'neutral'}
            />
          </Row>

          <Text variant="small" className="text-xs text-ink-2">
            Choose what happens immediately when your codeword is recognized in conversation:
          </Text>

          <Row className="gap-2 pt-1">
            {/* Option 1: Modal First */}
            <Pressable
              onPress={() => handleSetActivationMode('modal_first')}
              className={`flex-1 p-3 rounded-xl border ${
                activationMode === 'modal_first'
                  ? 'border-accent bg-accent/10'
                  : 'border-hairline bg-surface-muted opacity-70'
              }`}
            >
              <Row className="items-center gap-1.5 pb-1">
                <ShieldCheck size={14} color={activationMode === 'modal_first' ? '#0D7377' : '#64748b'} />
                <Text
                  variant="label"
                  className={`text-xs font-bold ${
                    activationMode === 'modal_first' ? 'text-accent' : 'text-ink-2'
                  }`}
                >
                  Modal First
                </Text>
              </Row>
              <Text variant="small" className="text-[11px] text-ink-3 leading-tight">
                Pops up 30s HUD countdown modal before firing alerts.
              </Text>
            </Pressable>

            {/* Option 2: Instant Dispatch */}
            <Pressable
              onPress={() => handleSetActivationMode('instant_dispatch')}
              className={`flex-1 p-3 rounded-xl border ${
                activationMode === 'instant_dispatch'
                  ? 'border-accent bg-accent/10'
                  : 'border-hairline bg-surface-muted opacity-70'
              }`}
            >
              <Row className="items-center gap-1.5 pb-1">
                <Sparkles size={14} color={activationMode === 'instant_dispatch' ? '#0D7377' : '#64748b'} />
                <Text
                  variant="label"
                  className={`text-xs font-bold ${
                    activationMode === 'instant_dispatch' ? 'text-accent' : 'text-ink-2'
                  }`}
                >
                  Instant Direct
                </Text>
              </Row>
              <Text variant="small" className="text-[11px] text-ink-3 leading-tight">
                Immediately transmits dispatch across circle with 0s delay.
              </Text>
            </Pressable>
          </Row>
        </CardSection>
      </Card>

      {/* Voice & Text Codeword Enrollment */}
      <VoicePhraseEnrollmentCard
        label="Emergency Code Word"
        type="codeword"
        hint="Say it out loud on speaker or in conversation to trigger distress protocol quietly."
        masked={config?.codeword_masked}
        otherMasked={config?.cancelword_masked}
        onSave={async (p) => {
          const res = await api.setCodeword(p);
          setConfig(res);
        }}
      />

      {/* Voice & Text Cancelword Enrollment */}
      <VoicePhraseEnrollmentCard
        label="Cancel Word"
        type="cancelword"
        hint="Say it out loud during a check-in countdown to abort the alert immediately."
        masked={config?.cancelword_masked}
        otherMasked={config?.codeword_masked}
        onSave={async (p) => {
          const res = await api.setCancelword(p);
          setConfig(res);
        }}
      />

      {/* Codeword Action Protocol & Dispatch Rules Editor */}
      <CodewordProtocolEditor />
    </Screen>
  );
}
