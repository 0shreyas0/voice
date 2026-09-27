'use client';
// Safe Havens plugin: Leaflet map. Browser-only (Leaflet touches `window` on import), so
// SafeHavenModule loads this file with next/dynamic({ ssr: false }).
import 'leaflet/dist/leaflet.css';
import './safe-havens.css';

import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { AttributionControl, MapContainer, Marker, Polyline, TileLayer, useMap } from 'react-leaflet';
import { Minus, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cx } from '@/components/ui/cx';
import { categoryGlyphSvg, formatMiles, formatMinutes } from './glyphs';
import type { LatLng, SafeHavenDestination, SafeHavenRoute } from './types';

export interface SafeHavenMapProps {
  origin: LatLng;
  /** True while a real device location hasn't arrived yet (origin is a placeholder center). */
  locationPending: boolean;
  places: SafeHavenDestination[];
  selectedId: string | null;
  route: SafeHavenRoute | null;
  onSelect: (id: string) => void;
  className?: string;
}

// OpenStreetMap tiles via OSM France mirror (real map data, zero keys, no referrer block). Its stock palette
// uses pink/red/orange roads, so the tile layer is rendered through a grayscale filter (inverted in dark mode)
// to stay calm.
const TILE_URL = 'https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png';
const TILE_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors';
const TILE_FILTER = {
  light: 'grayscale contrast-125 brightness-95', // street-level OSM is pale tan on white; keep it legible
  dark: 'grayscale invert brightness-90 contrast-90',
};
const LEAFLET_PREFIX = '<a href="https://leafletjs.com" target="_blank" rel="noopener noreferrer">Leaflet</a>';

/** Follows the host's resolved theme (the `dark` class on <html>). */
function useDarkClass(): boolean {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const root = document.documentElement;
    const read = () => setDark(root.classList.contains('dark'));
    read();
    const observer = new MutationObserver(read);
    observer.observe(root, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);
  return dark;
}

const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// divIcon markup uses the host's semantic Tailwind classes; `className` replaces Leaflet's default white box.
function userIcon(): L.DivIcon {
  return L.divIcon({
    className: 'ss-marker',
    iconSize: [32, 32],
    iconAnchor: [16, 16],
    html: '<span class="relative grid size-8 place-items-center"><span class="absolute inset-0 rounded-full bg-route/20"></span><span class="relative size-3.5 rounded-full border-2 border-surface bg-route shadow-small"></span></span>',
  });
}

function placeIcon(place: SafeHavenDestination, selected: boolean): L.DivIcon {
  const tone = selected
    ? 'bg-route text-on-route ring-2 ring-surface'
    : 'bg-surface text-ink-2 ring-1 ring-hairline-strong';
  return L.divIcon({
    className: 'ss-marker',
    iconSize: [32, 32],
    iconAnchor: [16, 16],
    html: `<span class="grid size-8 place-items-center rounded-full shadow-medium ${tone}">${categoryGlyphSvg(place.category, 16)}</span>`,
  });
}

/**
 * Keeps the view framed: all places when nothing is chosen, the route once one is.
 * Only a route selection animates. Leaflet drops a setView/fitBounds that arrives while a zoom
 * animation is running, so origin/place changes (e.g. the device location arriving) jump instead.
 */
function FitView({ origin, places, route }: { origin: LatLng; places: SafeHavenDestination[]; route: SafeHavenRoute | null }) {
  const map = useMap();
  const frame = useRef<(animate: boolean) => void>(() => undefined);

  useEffect(() => {
    const points = route ? route.path : [origin, ...places.map((p) => p.coordinates)];
    frame.current = (animate) => {
      if (points.length < 2) {
        map.setView([origin.lat, origin.lng], 16, { animate: false });
        return;
      }
      const bounds = L.latLngBounds(points.map((p) => [p.lat, p.lng] as [number, number]));
      map.fitBounds(bounds, { padding: [40, 40], maxZoom: 17, animate });
    };
    frame.current(route !== null && !prefersReducedMotion());
  }, [map, origin, places, route]);

  // Leaflet measures its box once; re-measure and re-frame whenever the layout resizes it.
  useEffect(() => {
    const observer = new ResizeObserver(() => {
      map.invalidateSize({ pan: false });
      frame.current(false);
    });
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);
  return null;
}

export default function SafeHavenMap({ origin, locationPending, places, selectedId, route, onSelect, className }: SafeHavenMapProps) {
  const dark = useDarkClass();
  const [map, setMap] = useState<L.Map | null>(null);
  const me = useMemo(() => userIcon(), []);
  // One icon pair per place, so a selection change only swaps the two markers involved.
  const icons = useMemo(
    () => new Map(places.map((p) => [p.id, { normal: placeIcon(p, false), selected: placeIcon(p, true) }])),
    [places],
  );
  const path = useMemo(() => route?.path.map((p) => [p.lat, p.lng] as [number, number]) ?? [], [route]);

  return (
    <div className={cx('relative isolate h-full overflow-hidden rounded-small bg-surface-muted', className)}>
      <div role="region" aria-label="Map of nearby safe places" className="absolute inset-0 z-0">
        <MapContainer
          ref={setMap}
          center={[origin.lat, origin.lng]}
          zoom={16}
          zoomControl={false}
          attributionControl={false}
          scrollWheelZoom={false}
          className="ss-map h-full w-full"
        >
          <TileLayer
            key={dark ? 'dark' : 'light'}
            url={TILE_URL}
            attribution={TILE_ATTRIBUTION}
            maxZoom={20}
            subdomains="abc"
            className={dark ? TILE_FILTER.dark : TILE_FILTER.light}
          />
          <AttributionControl position="bottomright" prefix={LEAFLET_PREFIX} />
          <FitView origin={origin} places={places} route={route} />

          {path.length > 1 && (
            <>
              {/* Casing in the surface colour keeps the cobalt line legible on any street. The colour comes from
                  the token classes; `className` must be a top-level prop (Leaflet reads it only when the path is created). */}
              <Polyline positions={path} interactive={false} className="stroke-surface" pathOptions={{ weight: 8, opacity: 1, lineCap: 'round', lineJoin: 'round' }} />
              <Polyline positions={path} interactive={false} className="stroke-route" pathOptions={{ weight: 4, opacity: 1, lineCap: 'round', lineJoin: 'round' }} />
            </>
          )}

          {places.map((place) => (
            <Marker
              key={place.id}
              position={[place.coordinates.lat, place.coordinates.lng]}
              icon={place.id === selectedId ? icons.get(place.id)!.selected : icons.get(place.id)!.normal}
              title={`${place.name} · ${formatMiles(place.distanceMiles)} · ${formatMinutes(place.walkingMinutes)} walk`}
              zIndexOffset={place.id === selectedId ? 500 : 0}
              eventHandlers={{
                click: () => onSelect(place.id),
                keydown: (e) => {
                  const key = (e.originalEvent as KeyboardEvent).key;
                  if (key === 'Enter' || key === ' ') onSelect(place.id);
                },
              }}
            />
          ))}

          {!locationPending && (
            <Marker
              position={[origin.lat, origin.lng]}
              icon={me}
              keyboard={false}
              interactive={false}
              zIndexOffset={1000}
              title="You are here"
            />
          )}
        </MapContainer>
      </div>

      <div className="absolute top-2 right-2 z-10 flex flex-col gap-2">
        <Button
          tone="secondary"
          isIconOnly
          aria-label="Zoom in"
          className="shadow-small"
          isDisabled={!map}
          onPress={() => map?.zoomIn(1, { animate: !prefersReducedMotion() })}
        >
          <Plus aria-hidden="true" className="size-4" />
        </Button>
        <Button
          tone="secondary"
          isIconOnly
          aria-label="Zoom out"
          className="shadow-small"
          isDisabled={!map}
          onPress={() => map?.zoomOut(1, { animate: !prefersReducedMotion() })}
        >
          <Minus aria-hidden="true" className="size-4" />
        </Button>
      </div>
    </div>
  );
}
