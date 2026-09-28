import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

const PROTECTION_NOTIFICATION_ID = 'silentsignal_protection_active';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
    shouldShowBanner: true,
    priority: Notifications.AndroidNotificationPriority.HIGH,
  }),
});

export async function requestNotificationPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  try {
    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;
    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }
    return finalStatus === 'granted';
  } catch (err) {
    console.warn('Could not request notification permissions:', err);
    return false;
  }
}

export async function showOngoingProtectionNotification(phraseLabel?: string): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    await requestNotificationPermission();

    // Configure notification channel for Android foreground service
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('protection_service', {
        name: 'Active Protection Monitor',
        importance: Notifications.AndroidImportance.HIGH,
        sound: undefined,
        enableVibrate: false,
        showBadge: false,
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      });
    }

    const bodyText = phraseLabel
      ? `Actively listening for codeword "${phraseLabel}". Microphones & distress fusion armed.`
      : 'Actively listening 24/7 for emergency codewords & distress signatures.';

    await Notifications.scheduleNotificationAsync({
      identifier: PROTECTION_NOTIFICATION_ID,
      content: {
        title: '🛡️ SilentSignal · 24/7 Protection Active',
        body: bodyText,
        sticky: true,
        autoDismiss: false,
        data: { type: 'protection_active' },
        ...(Platform.OS === 'android' && {
          channelId: 'protection_service',
          color: '#0D7377',
        }),
      },
      trigger: null, // show immediately
    });
  } catch (err) {
    console.warn('Could not post protection notification:', err);
  }
}

export async function dismissProtectionNotification(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    await Notifications.dismissNotificationAsync(PROTECTION_NOTIFICATION_ID);
  } catch (err) {
    console.warn('Could not dismiss notification:', err);
  }
}
