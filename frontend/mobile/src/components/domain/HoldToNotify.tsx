// Full-width slate anchor: "Press & hold to notify circle". Hold ~1.5 s while a teal fill grows
// (Reanimated, UI thread); haptic on press-in and on completion. Releasing early does nothing.
// Screen-reader users get the same action via the "activate" accessibility action.
import { useEffect, useRef } from 'react';
import { Pressable, View } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { cn, doneHaptic, tapHaptic, Text } from '../ui';

export const HOLD_MS = 1500;

export function HoldToNotify({
  onComplete,
  busy,
  label = 'Press & hold to notify circle',
}: {
  onComplete: () => void;
  busy?: boolean;
  label?: string;
}) {
  const progress = useSharedValue(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const fill = useAnimatedStyle(() => ({ width: `${progress.value * 100}%` }));

  function pressIn() {
    if (busy || timer.current) return;
    tapHaptic();
    progress.value = withTiming(1, { duration: HOLD_MS, easing: Easing.linear });
    timer.current = setTimeout(() => {
      timer.current = null;
      doneHaptic();
      progress.value = withTiming(0, { duration: 500 });
      onComplete();
    }, HOLD_MS);
  }

  function pressOut() {
    if (!timer.current) return; // completed (or never started)
    clearTimeout(timer.current);
    timer.current = null;
    cancelAnimation(progress);
    progress.value = withTiming(0, { duration: 220 });
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint="Press and hold"
      accessibilityState={{ busy: !!busy }}
      accessibilityActions={[{ name: 'activate' }]}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === 'activate' && !busy) onComplete();
      }}
      disabled={busy}
      onPressIn={pressIn}
      onPressOut={pressOut}
      className={cn(
        'h-16 overflow-hidden rounded-xl border-t border-t-anchor-highlight bg-anchor active:bg-anchor-pressed',
        busy && 'opacity-80',
      )}
    >
      <Animated.View className="absolute bottom-0 left-0 top-0 bg-accent" style={fill} />
      <View className="flex-1 items-center justify-center px-4">
        <Text variant="label" tone="anchor-ink" className="text-base">
          {busy ? 'Sending…' : label}
        </Text>
      </View>
    </Pressable>
  );
}
