'use client';

import { useEffect, useState } from 'react';

export interface Coordinates {
  lat: number;
  lng: number;
}

/** One-shot browser geolocation. Null until known, and stays null if denied or unavailable. */
export function useCurrentLocation(): Coordinates | null {
  const [location, setLocation] = useState<Coordinates | null>(null);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;
    let cancelled = false;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (!cancelled) setLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      },
      () => undefined,
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  return location;
}
