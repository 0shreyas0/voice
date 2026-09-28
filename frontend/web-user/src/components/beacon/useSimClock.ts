'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export function useSimClock(duration: number) {
  const [time, setTime] = useState(0);
  const [running, setRunning] = useState(false);
  const frame = useRef<number | null>(null);
  const startedAt = useRef(0);
  const offset = useRef(0);
  const durationRef = useRef(duration);
  durationRef.current = duration;

  const cancel = () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
  };

  const tick = useCallback((now: number) => {
    const t = Math.min(durationRef.current, offset.current + now - startedAt.current);
    setTime(t);
    if (t >= durationRef.current) {
      frame.current = null;
      setRunning(false);
      return;
    }
    frame.current = requestAnimationFrame(tick);
  }, []);

  const play = useCallback((from = 0) => {
    cancel();
    offset.current = from;
    startedAt.current = performance.now();
    setTime(from);
    setRunning(true);
    frame.current = requestAnimationFrame(tick);
  }, [tick]);

  const stop = useCallback(() => {
    cancel();
    setRunning(false);
  }, []);

  const reset = useCallback(() => {
    cancel();
    setRunning(false);
    setTime(0);
  }, []);

  const jumpTo = useCallback((t: number) => {
    cancel();
    setRunning(false);
    setTime(t);
  }, []);

  useEffect(() => cancel, []);

  return { time, running, play, stop, reset, jumpTo };
}
