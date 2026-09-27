// Safe Havens plugin — real data source: OpenStreetMap via the public Overpass API (places) and the
// public OSRM foot-routing server (walking directions). No API key. No invented places: an unnamed
// OSM element is skipped rather than shown, and a place's availability line is built only from tags
// that are actually present — never guessed. Identical copy in
// frontend/web-user/src/plugins/safe_havens/osmProvider.ts.
import { compassDirection, haversineMiles, round2, walkingMinutes } from './service';
import type { LatLng, RouteStep, SafeHavenCategory, SafeHavenDestination, SafeHavenProvider, SafeHavenRoute } from './types';

const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
const OSRM_FOOT_URL = 'https://routing.openstreetmap.de/routed-foot/route/v1/foot';
const SEARCH_RADIUS_METERS = 3000;
const MAX_RESULTS = 8;
const FETCH_TIMEOUT_MS = 12000;

async function fetchWithTimeout(input: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

// --- Overpass (nearby places) ------------------------------------------------------------------

export type OverpassElement = {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
};

export type OverpassResponse = { elements: OverpassElement[] };

export const CATEGORY_LABEL: Record<SafeHavenCategory, string> = {
  police: 'Police station',
  hospital: 'Hospital',
  shelter: 'Fire station',
  transit: 'Transit station',
};

function overpassQuery(origin: LatLng): string {
  const { lat, lng } = origin;
  const r = SEARCH_RADIUS_METERS;
  return `[out:json][timeout:15];
(
  nwr(around:${r},${lat},${lng})[amenity=police];
  nwr(around:${r},${lat},${lng})[amenity=hospital];
  nwr(around:${r},${lat},${lng})[amenity=fire_station];
  nwr(around:${r},${lat},${lng})[railway=station];
  nwr(around:${r},${lat},${lng})[public_transport=station];
);
out center tags;`;
}

function categoryFor(tags: Record<string, string>): SafeHavenCategory | null {
  if (tags.amenity === 'police') return 'police';
  if (tags.amenity === 'hospital') return 'hospital';
  if (tags.amenity === 'fire_station') return 'shelter';
  if (tags.railway === 'station' || tags.public_transport === 'station') return 'transit';
  return null;
}

function elementLatLng(el: OverpassElement): LatLng | null {
  if (typeof el.lat === 'number' && typeof el.lon === 'number') return { lat: el.lat, lng: el.lon };
  if (el.center) return { lat: el.center.lat, lng: el.center.lon };
  return null;
}

function addressFrom(tags: Record<string, string>): string {
  const streetLine = [tags['addr:housenumber'], tags['addr:street']].filter(Boolean).join(' ');
  const parts = [streetLine, tags['addr:city']].filter((p) => p && p.length > 0);
  return parts.length ? parts.join(', ') : 'Address not listed';
}

/** Availability text built only from tags that are actually present on the OSM element. */
function availabilityFrom(tags: Record<string, string>, category: SafeHavenCategory): string {
  if (tags.opening_hours === '24/7') return 'Open 24/7';
  if (category === 'hospital' && tags.emergency === 'yes') return 'Emergency department';
  if (tags.opening_hours) return tags.opening_hours;
  return 'Hours not listed';
}

/** Parses an Overpass `out center tags` response into sorted, capped safe havens. Exported for tests. */
export function parseOverpassResponse(data: OverpassResponse, origin: LatLng): SafeHavenDestination[] {
  const seen = new Set<string>();
  const places: SafeHavenDestination[] = [];
  for (const el of data.elements ?? []) {
    const tags = el.tags ?? {};
    const name = tags.name;
    if (!name) continue; // never label an unnamed OSM element as a real, addressable place
    const category = categoryFor(tags);
    if (!category) continue;
    const coordinates = elementLatLng(el);
    if (!coordinates) continue;
    const id = `${el.type}/${el.id}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const distanceMiles = round2(haversineMiles(origin, coordinates));
    places.push({
      id,
      name,
      category,
      address: addressFrom(tags),
      availability: availabilityFrom(tags, category),
      distanceMiles,
      walkingMinutes: walkingMinutes(distanceMiles),
      coordinates,
    });
  }
  return places.sort((a, b) => a.distanceMiles - b.distanceMiles).slice(0, MAX_RESULTS);
}

// --- OSRM (walking route) ------------------------------------------------------------------------

type OsrmManeuver = { type: string; modifier?: string };
type OsrmStep = { distance: number; maneuver: OsrmManeuver; name: string };
type OsrmRoute = {
  geometry: { coordinates: [number, number][] };
  distance: number;
  duration: number;
  legs: { steps: OsrmStep[] }[];
};
export type OsrmResponse = { code: string; routes: OsrmRoute[] };

const MODIFIER_TEXT: Record<string, string> = {
  left: 'left',
  right: 'right',
  'slight left': 'slightly left',
  'slight right': 'slightly right',
  'sharp left': 'sharply left',
  'sharp right': 'sharply right',
  uturn: 'around',
  straight: 'ahead',
};

function instructionFor(step: OsrmStep, isLast: boolean, destinationName: string): string {
  if (isLast || step.maneuver.type === 'arrive') return `Arrive at ${destinationName}`;
  const onStreet = step.name ? ` onto ${step.name}` : '';
  switch (step.maneuver.type) {
    case 'depart':
      return step.name ? `Head out onto ${step.name}` : 'Head out';
    case 'turn':
    case 'end of road':
    case 'fork':
    case 'merge':
    case 'ramp': {
      const dir = step.maneuver.modifier ? MODIFIER_TEXT[step.maneuver.modifier] ?? step.maneuver.modifier : 'ahead';
      return `Turn ${dir}${onStreet}`;
    }
    case 'roundabout':
    case 'rotary':
      return `Take the roundabout${onStreet}`;
    case 'continue':
    default:
      return `Continue${onStreet}`;
  }
}

/** Parses an OSRM `/route/v1/foot` response into a SafeHavenRoute. Exported for tests. */
export function parseOsrmResponse(data: OsrmResponse, origin: LatLng, destination: SafeHavenDestination): SafeHavenRoute {
  const route = data.routes[0];
  const path: LatLng[] = route.geometry.coordinates.map(([lng, lat]) => ({ lat, lng }));
  const legSteps = route.legs.flatMap((leg) => leg.steps);
  const steps: RouteStep[] = legSteps.map((step, i) => ({
    instruction: instructionFor(step, i === legSteps.length - 1, destination.name),
    distanceMiles: round2(step.distance / 1609.34),
  }));
  return {
    destinationId: destination.id,
    path,
    streetMiles: round2(route.distance / 1609.34),
    straightMiles: round2(haversineMiles(origin, destination.coordinates)),
    walkingMinutes: Math.max(1, Math.round(route.duration / 60)),
    steps,
  };
}

/** Straight-line fallback when OSRM is unreachable. Clearly labelled — never a fake street grid. */
function fallbackRoute(origin: LatLng, destination: SafeHavenDestination): SafeHavenRoute {
  const straightMiles = round2(haversineMiles(origin, destination.coordinates));
  return {
    destinationId: destination.id,
    path: [origin, destination.coordinates],
    streetMiles: straightMiles,
    straightMiles,
    walkingMinutes: walkingMinutes(straightMiles),
    steps: [
      {
        instruction: `Head ${compassDirection(origin, destination.coordinates)} toward ${destination.name} (walking directions unavailable)`,
        distanceMiles: straightMiles,
      },
    ],
  };
}

export const osmProvider: SafeHavenProvider = {
  id: 'osm',
  label: 'OpenStreetMap',
  isSample: false,
  async nearby(origin) {
    const res = await fetchWithTimeout(OVERPASS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `data=${encodeURIComponent(overpassQuery(origin))}`,
    });
    if (!res.ok) throw new Error(`Overpass request failed: ${res.status}`);
    const data = (await res.json()) as OverpassResponse;
    return parseOverpassResponse(data, origin);
  },
  async route(origin, destination) {
    try {
      const url = `${OSRM_FOOT_URL}/${origin.lng},${origin.lat};${destination.coordinates.lng},${destination.coordinates.lat}?overview=full&geometries=geojson&steps=true`;
      const res = await fetchWithTimeout(url, { method: 'GET' });
      if (!res.ok) throw new Error(`OSRM request failed: ${res.status}`);
      const data = (await res.json()) as OsrmResponse;
      if (!data.routes || data.routes.length === 0) throw new Error('OSRM returned no route');
      return parseOsrmResponse(data, origin, destination);
    } catch {
      return fallbackRoute(origin, destination);
    }
  },
};
