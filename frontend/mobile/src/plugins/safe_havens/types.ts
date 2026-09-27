// Safe Havens plugin — pure type contracts. No imports from the host app.
// Identical copy lives in frontend/web-user/src/plugins/safe_havens/types.ts.

export interface LatLng {
  lat: number;
  lng: number;
}

export type SafeHavenCategory = 'police' | 'hospital' | 'transit' | 'shelter';

export interface SafeHavenDestination {
  id: string;
  name: string;
  category: SafeHavenCategory;
  address: string;
  /** Short availability note, e.g. "Open 24/7". */
  availability: string;
  /** Walking (street) distance from the origin. */
  distanceMiles: number;
  walkingMinutes: number;
  coordinates: LatLng;
}

export interface RouteStep {
  instruction: string;
  distanceMiles: number;
}

export interface SafeHavenRoute {
  destinationId: string;
  /** Polyline from origin to destination, inclusive. */
  path: LatLng[];
  streetMiles: number;
  straightMiles: number;
  walkingMinutes: number;
  steps: RouteStep[];
}

/** A data source for nearby places and walking routes. Swap it in `config.ts`. */
export interface SafeHavenProvider {
  id: string;
  label: string;
  /** True when places and routes are generated, not real. The UI must say so. */
  isSample: boolean;
  nearby(origin: LatLng): Promise<SafeHavenDestination[]>;
  route(origin: LatLng, destination: SafeHavenDestination): Promise<SafeHavenRoute>;
}
