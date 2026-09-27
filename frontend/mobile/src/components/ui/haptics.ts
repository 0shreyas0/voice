// Tactile feedback. expo-haptics has no web implementation worth calling, so web is a no-op.
import { Platform } from 'react-native';
import * as Haptics from 'expo-haptics';

const enabled = Platform.OS === 'ios' || Platform.OS === 'android';

/** Every tap: immediate light impact. */
export function tapHaptic() {
  if (enabled) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
}

/** A completed long action (e.g. the hold control filled). */
export function doneHaptic() {
  if (enabled) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
}
