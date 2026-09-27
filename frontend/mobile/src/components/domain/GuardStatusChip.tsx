// Ambient status: "Guard active" with a 6px emerald dot and a slow (1.8 s) halo pulse, or "Guard idle".
// The pulse runs on the UI thread (Reanimated), so it costs the JS thread nothing.
import { useEffect } from 'react';
import { View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { Chip, cn } from '../ui';

function LiveDot({ active }: { active: boolean }) {
  const pulse = useSharedValue(0);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    if (active && !reduceMotion) {
      pulse.value = withRepeat(withTiming(1, { duration: 1800, easing: Easing.out(Easing.quad) }), -1, false);
    } else {
      cancelAnimation(pulse);
      pulse.value = 0;
    }
    return () => cancelAnimation(pulse);
  }, [active, reduceMotion, pulse]);

  const halo = useAnimatedStyle(() => ({
    opacity: 0.45 * (1 - pulse.value),
    transform: [{ scale: 1 + 1.5 * pulse.value }],
  }));

  return (
    <View className="h-3 w-3 items-center justify-center">
      {active ? <Animated.View className="absolute h-1.5 w-1.5 rounded-full bg-live" style={halo} /> : null}
      <View className={cn('h-1.5 w-1.5 rounded-full', active ? 'bg-live' : 'bg-ink-3')} />
    </View>
  );
}

export function GuardStatusChip({ active }: { active: boolean }) {
  return (
    <View accessible accessibilityLabel={active ? 'Guard active' : 'Guard idle'}>
      <Chip label={active ? 'Guard active' : 'Guard idle'} tone="neutral" icon={<LiveDot active={active} />} />
    </View>
  );
}
