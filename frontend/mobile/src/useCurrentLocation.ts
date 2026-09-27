// Foreground location for the hub (Safe Havens map, manual trigger). null until permission is granted
// and a first fix arrives; stays null if the user declines.
import { useEffect, useState } from 'react';
import { startLocation } from './location';

export type CurrentLocation = { lat: number; lng: number } | null;

export function useCurrentLocation(): CurrentLocation {
  const [location, setLocation] = useState<CurrentLocation>(null);
  useEffect(() => {
    const provider = startLocation(setLocation);
    return () => provider.stop();
  }, []);
  return location;
}
