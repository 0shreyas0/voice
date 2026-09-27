// Optional location for alerts (expo-location; uses navigator.geolocation on web).
// Starts in the background so an unanswered permission prompt never delays protection.
// If permission is refused or unavailable, the detection loop simply sends no coordinates.
import * as Location from 'expo-location';
import type { LocationProvider } from './detection/loop';

export function startLocation(onUpdate?: (loc: { lat: number; lng: number }) => void): LocationProvider & { stop(): void } {
  let latest: { lat: number; lng: number } | null = null;
  let subscription: { remove(): void } | null = null;
  let stopped = false;

  (async () => {
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted || stopped) return;
      const sub = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.Balanced, timeInterval: 10000, distanceInterval: 10 },
        (pos) => {
          latest = { lat: pos.coords.latitude, lng: pos.coords.longitude };
          if (!stopped) onUpdate?.(latest);
        },
      );
      if (stopped) sub.remove();
      else subscription = sub;
    } catch {
      // location is optional
    }
  })();

  return {
    current: () => latest,
    stop: () => {
      stopped = true;
      subscription?.remove();
      subscription = null;
    },
  };
}
