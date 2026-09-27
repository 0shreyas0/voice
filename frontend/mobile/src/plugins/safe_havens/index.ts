// To remove this plugin: delete this folder and the lines in src/screens/SessionScreen.tsx:
//   1. import { SafeHavenModule } from '../plugins/safe_havens';
//   2. <SafeHavenModule userLocation={currentLocation} />
// (The hub's useCurrentLocation() hook stays useful for the manual trigger's location.)
//
// Self-contained: imports only src/components/ui/*, files in this folder and npm packages.
// Swap the data source in config.ts.
export { SafeHavenModule } from './SafeHavenModule';
export type { LatLng, RouteStep, SafeHavenCategory, SafeHavenDestination, SafeHavenProvider, SafeHavenRoute } from './types';
