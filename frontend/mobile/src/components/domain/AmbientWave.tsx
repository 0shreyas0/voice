// Gentle ambient wave driven by the live microphone level (dBFS) while listening.
// A 10 Hz timer copies the latest level into a Reanimated shared value; every bar is an animated style on
// the UI thread. No React re-renders and no style objects are created on the JS thread per sample.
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
  type SharedValue,
} from 'react-native-reanimated';
import { cn } from '../ui';

const BARS = 32;
/** Soft bell so the middle breathes more than the edges. */
const PROFILE = Array.from({ length: BARS }, (_, i) => {
  const x = (i - (BARS - 1) / 2) / ((BARS - 1) / 2);
  return 0.35 + 0.65 * Math.exp(-2.2 * x * x);
});

/** Quiet room ≈ -60 dBFS → 0, raised voice ≈ -15 dBFS → 1. */
const normalise = (db: number | null) => (db == null ? 0 : Math.min(1, Math.max(0, (db + 60) / 45)));

function Bar({ index, level, phase, active }: { index: number; level: SharedValue<number>; phase: SharedValue<number>; active: boolean }) {
  const envelope = PROFILE[index];
  const style = useAnimatedStyle(() => {
    const ripple = 0.55 + 0.45 * Math.sin(phase.value + index * 0.5);
    return { transform: [{ scaleY: 0.08 + 0.92 * level.value * envelope * ripple }] };
  });
  return <Animated.View className={cn('h-10 w-[3px] rounded-full', active ? 'bg-accent' : 'bg-hairline-strong')} style={style} />;
}

export function AmbientWave({ active, getLevel }: { active: boolean; getLevel: () => number | null }) {
  const level = useSharedValue(0);
  const phase = useSharedValue(0);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    if (!active) {
      level.value = withTiming(0, { duration: 600 });
      return;
    }
    if (!reduceMotion) {
      phase.value = 0;
      phase.value = withRepeat(withTiming(Math.PI * 2, { duration: 6000, easing: Easing.linear }), -1, false);
    }
    const timer = setInterval(() => {
      level.value = withTiming(normalise(getLevel()), { duration: 240, easing: Easing.out(Easing.quad) });
    }, 100);
    return () => {
      clearInterval(timer);
      cancelAnimation(phase);
    };
  }, [active, getLevel, reduceMotion, level, phase]);

  return (
    <View
      className="h-10 flex-row items-center justify-between"
      accessibilityLabel={active ? 'Listening' : 'Not listening'}
      accessible
    >
      {PROFILE.map((_, i) => (
        <Bar key={i} index={i} level={level} phase={phase} active={active} />
      ))}
    </View>
  );
}
