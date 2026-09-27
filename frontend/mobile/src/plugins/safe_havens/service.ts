// Safe Havens plugin — pure data layer: geometry helpers shared by every provider.
// No I/O and no imports from the host app. Identical copy in frontend/web-user/src/plugins/safe_havens/service.ts.
//
// The real data source (osmProvider.ts) queries OpenStreetMap; these helpers stay pure so they can be
// unit tested without a network.
import type { LatLng } from './types';

const EARTH_RADIUS_MILES = 3958.8;
const MILES_PER_DEGREE_LAT = 69.0;
export const WALKING_MPH = 3;

const rad = (deg: number) => (deg * Math.PI) / 180;

export function haversineMiles(a: LatLng, b: LatLng): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_MILES * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function pathMiles(path: LatLng[]): number {
  let total = 0;
  for (let i = 1; i < path.length; i++) total += haversineMiles(path[i - 1], path[i]);
  return total;
}

export function walkingMinutes(miles: number): number {
  return Math.max(1, Math.round((miles / WALKING_MPH) * 60));
}

/** Moves `origin` by the given miles east (+) and north (+). Used to build test fixtures. */
export function offset(origin: LatLng, eastMiles: number, northMiles: number): LatLng {
  return {
    lat: origin.lat + northMiles / MILES_PER_DEGREE_LAT,
    lng: origin.lng + eastMiles / (MILES_PER_DEGREE_LAT * Math.cos(rad(origin.lat))),
  };
}

/** Rounds to two decimal places (miles precision used throughout this plugin). */
export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];

/** Compass direction from `a` to `b`, for the fallback "Head north toward X" instruction. */
export function compassDirection(a: LatLng, b: LatLng): string {
  const dLat = b.lat - a.lat;
  const dLng = (b.lng - a.lng) * Math.cos(rad(a.lat));
  const angle = (Math.atan2(dLng, dLat) * 180) / Math.PI;
  const idx = Math.round((((angle % 360) + 360) % 360) / 45) % 8;
  return COMPASS[idx];
}
