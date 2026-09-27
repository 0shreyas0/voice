// Safe Havens plugin: public surface. The host imports only from here.
//
// To remove this plugin: delete this folder and the lines in …
//   src/app/(dashboard)/safe-places/page.tsx   the whole file (the /safe-places page)
//   src/app/(dashboard)/page.tsx               the imports of `SafeHavenModule`, `useCurrentLocation` and the
//                                              `Navigation` icon, the `useCurrentLocation()` call, and the block
//                                              between {/* Safe Havens plugin widget */} and {/* End … */}
//   src/app/(dashboard)/shell.tsx              the "Safe places" entry in NAV (and the `MapPinned` icon import)
//   src/hooks/useCurrentLocation.ts            the whole file (only the two mount points above use it)
// Then `npm uninstall leaflet react-leaflet @types/leaflet` if nothing else uses them.
//
// The plugin imports only @/components/ui/*, its own files and npm packages, and styles Leaflet with
// the host's shared --ss-* design tokens (safe-havens.css). Data source switch: config.ts.
export { default as SafeHavenModule } from './SafeHavenModule';
export type { SafeHavenModuleProps } from './SafeHavenModule';
export type {
  LatLng,
  RouteStep,
  SafeHavenCategory,
  SafeHavenDestination,
  SafeHavenProvider,
  SafeHavenRoute,
} from './types';
