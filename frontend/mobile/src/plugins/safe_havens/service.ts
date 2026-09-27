// Safe Havens plugin — pure data layer: geometry helpers and the zero-key sample provider.
// No I/O and no imports from the host app. Identical copy in frontend/web-user/src/plugins/safe_havens/service.ts.
//
// The sample provider invents four places around whatever origin it is given and walks a simple
// street-grid path to each. Nothing here is real: the UI must label it (provider.isSample).
import type { LatLng, RouteStep, SafeHavenCategory, SafeHavenDestination, SafeHavenProvider, SafeHavenRoute } from './types';

const EARTH_RADIUS_MILES = 3958.8;
const MILES_PER_DEGREE_LAT = 69.0;
export const WALKING_MPH = 3;

/** Used when the device location is unavailable (Midtown Manhattan). */
export const SAMPLE_ORIGIN: LatLng = { lat: 40.7527, lng: -73.9772 };

const round2 = (n: number) => Math.round(n * 100) / 100;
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

/** Moves `origin` by the given miles east (+) and north (+). */
export function offset(origin: LatLng, eastMiles: number, northMiles: number): LatLng {
  return {
    lat: origin.lat + northMiles / MILES_PER_DEGREE_LAT,
    lng: origin.lng + eastMiles / (MILES_PER_DEGREE_LAT * Math.cos(rad(origin.lat))),
  };
}

function milesEastNorth(from: LatLng, to: LatLng): { east: number; north: number } {
  return {
    east: (to.lng - from.lng) * MILES_PER_DEGREE_LAT * Math.cos(rad(from.lat)),
    north: (to.lat - from.lat) * MILES_PER_DEGREE_LAT,
  };
}

const COMPASS = ['East', 'Northeast', 'North', 'Northwest', 'West', 'Southwest', 'South', 'Southeast'];

function compass(east: number, north: number): string {
  const sector = Math.round(Math.atan2(north, east) / (Math.PI / 4));
  return COMPASS[(sector + 8) % 8];
}

type Heading = { x: number; y: number; name: string };

function heading(east: number, north: number): Heading {
  if (Math.abs(north) >= Math.abs(east)) return north >= 0 ? { x: 0, y: 1, name: 'north' } : { x: 0, y: -1, name: 'south' };
  return east >= 0 ? { x: 1, y: 0, name: 'east' } : { x: -1, y: 0, name: 'west' };
}

/**
 * Street-grid walk: half the north/south leg, the full east/west leg, then the rest of north/south.
 * Zero-length legs are dropped, so a destination due north is a single straight leg.
 */
export function gridRoute(origin: LatLng, destination: SafeHavenDestination): SafeHavenRoute {
  const { east, north } = milesEastNorth(origin, destination.coordinates);
  const corners = [
    origin,
    offset(origin, 0, north / 2),
    offset(origin, east, north / 2),
    destination.coordinates,
  ];
  const path = corners.filter((p, i) => i === 0 || haversineMiles(corners[i - 1], p) > 1e-6);

  const steps: RouteStep[] = [];
  let previous: Heading | null = null;
  for (let i = 1; i < path.length; i++) {
    const leg = milesEastNorth(path[i - 1], path[i]);
    const h = heading(leg.east, leg.north);
    const distanceMiles = round2(haversineMiles(path[i - 1], path[i]));
    if (previous && previous.name === h.name) {
      steps[steps.length - 1].distanceMiles = round2(steps[steps.length - 1].distanceMiles + distanceMiles);
      continue;
    }
    let instruction = `Head ${h.name}`;
    if (previous) {
      const cross = previous.x * h.y - previous.y * h.x; // > 0: counter-clockwise
      instruction = `Turn ${cross > 0 ? 'left' : 'right'} and head ${h.name}`;
    }
    steps.push({ instruction, distanceMiles });
    previous = h;
  }
  steps.push({ instruction: `Arrive at ${destination.name}`, distanceMiles: 0 });

  const streetMiles = round2(pathMiles(path));
  return {
    destinationId: destination.id,
    path,
    streetMiles,
    straightMiles: round2(haversineMiles(origin, destination.coordinates)),
    walkingMinutes: walkingMinutes(streetMiles),
    steps,
  };
}

const SAMPLE_PLACES: {
  id: string;
  name: string;
  category: SafeHavenCategory;
  availability: string;
  east: number;
  north: number;
}[] = [
  { id: 'central-police', name: 'Central Police Station', category: 'police', availability: 'Open 24/7', east: 0.12, north: 0.18 },
  { id: 'st-jude', name: 'St. Jude Emergency Medical Center', category: 'hospital', availability: '24/7 ER', east: -0.25, north: 0.35 },
  { id: 'grand-central', name: 'Grand Central Metro Station', category: 'transit', availability: 'Staffed transit hub', east: 0.28, north: -0.12 },
  { id: 'city-hall', name: 'City Hall Guard Post', category: 'shelter', availability: 'Guard on duty', east: -0.35, north: -0.45 },
];

export const sampleProvider: SafeHavenProvider = {
  id: 'sample',
  label: 'Sample places',
  isSample: true,
  async nearby(origin) {
    return SAMPLE_PLACES.map((p) => {
      const base: SafeHavenDestination = {
        id: p.id,
        name: p.name,
        category: p.category,
        address: `Sample location · ${compass(p.east, p.north).toLowerCase()} of you`,
        availability: p.availability,
        distanceMiles: 0,
        walkingMinutes: 0,
        coordinates: offset(origin, p.east, p.north),
      };
      const route = gridRoute(origin, base);
      return { ...base, distanceMiles: route.streetMiles, walkingMinutes: route.walkingMinutes };
    }).sort((a, b) => a.distanceMiles - b.distanceMiles);
  },
  async route(origin, destination) {
    return gridRoute(origin, destination);
  },
};
