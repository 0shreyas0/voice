// Scrolling wave of the live microphone level (dBFS) while listening: every tick pushes one sample in on
// the right and the rest slide left, so you can see the shape of what you just said rather than one bar
// height shared by every bar. A timer copies samples into Reanimated shared values and each bar is an
// animated style on the UI thread — no React re-renders, no per-sample style objects on the JS thread.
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

const BARS = 40;
/** One sample per tick; 40 bars is then ~2.8 s of history on screen. */
const TICK_MS = 70;
/** Resting height, so an idle wave still reads as a line rather than nothing. */
const BASE = 0.05;
/** Oldest samples sit at this opacity so the left edge fades out instead of being cut off. */
const OLDEST_FADE = 0.35;
/** Room tone sits near here; at or below it a bar draws nothing. A raised voice is MAX_DB. */
const MIN_DB = -62;
const MAX_DB = -18;
/** <1 lifts quiet speech, so normal talking uses more of the range than the loudest peaks alone. */
const CURVE = 0.8;
/** Rise fast so a syllable shows the moment it lands, fall slowly so the wave trails off. */
const ATTACK = 0.55;
const RELEASE = 0.12;

/** Smooths a stream of dBFS readings into the 0..1 height of the newest bar. */
function createWaveEnvelope() {
  let value = 0;
  return (db: number | null) => {
    const loud =
      db == null || !Number.isFinite(db) ? 0 : Math.min(1, Math.max(0, (db - MIN_DB) / (MAX_DB - MIN_DB))) ** CURVE;
    value += (loud - value) * (loud > value ? ATTACK : RELEASE);
    return value < 0.001 ? 0 : value;
  };
}

const ZEROS: number[] = Array.from({ length: BARS }, () => 0);
/** index 0 = oldest sample (left), BARS - 1 = newest (right). */
const FADE = Array.from({ length: BARS }, (_, i) => OLDEST_FADE + (1 - OLDEST_FADE) * (i / (BARS - 1)));

function Bar({
  index,
  from,
  to,
  progress,
  presence,
  phase,
  active,
}: {
  index: number;
  from: SharedValue<number[]>;
  to: SharedValue<number[]>;
  progress: SharedValue<number>;
  presence: SharedValue<number>;
  phase: SharedValue<number>;
  active: boolean;
}) {
  const fade = FADE[index];
  const style = useAnimatedStyle(() => {
    // Cross-fade between the previous and current samples so the wave scrolls smoothly between ticks.
    const a = from.value[index] ?? 0;
    const level = a + ((to.value[index] ?? 0) - a) * progress.value;
    const idle = 0.035 * (0.5 + 0.5 * Math.sin(phase.value + index * 0.38));
    return {
      transform: [{ scaleY: BASE + presence.value * (idle + level * 0.95) }],
      opacity: fade * (0.3 + 0.7 * Math.min(1, level * 1.4) * presence.value),
    };
  });
  return <Animated.View className={cn('h-10 w-[3px] rounded-full', active ? 'bg-accent' : 'bg-hairline-strong')} style={style} />;
}

export function AmbientWave({ active, getLevel }: { active: boolean; getLevel: () => number | null }) {
  const from = useSharedValue<number[]>(ZEROS);
  const to = useSharedValue<number[]>(ZEROS);
  const progress = useSharedValue(1);
  const presence = useSharedValue(0);
  const phase = useSharedValue(0);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    presence.value = withTiming(active ? 1 : 0, { duration: active ? 320 : 600 });
    if (!active) {
      from.value = to.value;
      to.value = ZEROS;
      progress.value = 0;
      progress.value = withTiming(1, { duration: 600, easing: Easing.out(Easing.quad) });
      return;
    }
    if (!reduceMotion) {
      phase.value = 0;
      phase.value = withRepeat(withTiming(Math.PI * 2, { duration: 6000, easing: Easing.linear }), -1, false);
    }
    const envelope = createWaveEnvelope();
    let samples = ZEROS;
    const timer = setInterval(() => {
      samples = [...samples.slice(1), envelope(getLevel())];
      from.value = to.value;
      to.value = samples;
      progress.value = 0;
      progress.value = withTiming(1, { duration: TICK_MS, easing: Easing.linear });
    }, TICK_MS);
    return () => {
      clearInterval(timer);
      cancelAnimation(phase);
    };
  }, [active, getLevel, reduceMotion, from, to, progress, presence, phase]);

  return (
    <View
      className="h-10 flex-row items-center justify-between"
      accessibilityLabel={active ? 'Listening' : 'Not listening'}
      accessible
    >
      {FADE.map((_, i) => (
        <Bar key={i} index={i} from={from} to={to} progress={progress} presence={presence} phase={phase} active={active} />
      ))}
    </View>
  );
}
