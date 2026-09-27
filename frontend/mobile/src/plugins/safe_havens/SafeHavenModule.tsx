// Safe Havens: live map card with the destination dropdown directly beneath it. Selecting a place draws
// the walking route and shows minutes, street vs straight-line distance and the turn-by-turn steps.
// Imports only from ../../components/ui, this folder and npm packages.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { useUniwind } from 'uniwind';
import { Card, Chip, Hairline, Icon, Row, Select, Text, cn, useResponsive, useTokens, type SelectItem } from '../../components/ui';
import { safeHavenProvider } from './config';
import { CATEGORY } from './glyphs';
import { buildMapState } from './mapPage';
import { SafeHavenMap } from './SafeHavenMap';
import { SAMPLE_ORIGIN } from './service';
import type { LatLng, SafeHavenDestination, SafeHavenRoute } from './types';

const miles = (n: number) => `${n < 0.1 ? n.toFixed(2) : n.toFixed(1)} mi`;

export function SafeHavenModule({
  userLocation,
  mapHeight,
}: {
  userLocation: LatLng | null;
  mapHeight?: string;
}) {
  const { isDesktop } = useResponsive();
  const provider = safeHavenProvider;
  const t = useTokens();
  const { theme } = useUniwind();

  // Re-query only when the origin moves ~100 m, not on every GPS jitter.
  const originKey = userLocation ? `${userLocation.lat.toFixed(3)},${userLocation.lng.toFixed(3)}` : 'sample';
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const origin = useMemo<LatLng>(() => userLocation ?? SAMPLE_ORIGIN, [originKey]);

  const [places, setPlaces] = useState<SafeHavenDestination[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [route, setRoute] = useState<SafeHavenRoute | null>(null);
  const [error, setError] = useState('');
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    let live = true;
    provider
      .nearby(origin)
      .then((list) => live && (setPlaces(list), setError('')))
      .catch(() => live && setError("Couldn't load nearby places."));
    return () => {
      live = false;
    };
  }, [provider, origin]);

  const selected = places.find((p) => p.id === selectedId) ?? null;

  useEffect(() => {
    if (!selected) {
      setRoute(null);
      return;
    }
    let live = true;
    provider
      .route(origin, selected)
      .then((r) => live && setRoute(r))
      .catch(() => live && setError("Couldn't plan that walk."));
    return () => {
      live = false;
    };
  }, [provider, origin, selected]);

  const mapState = useMemo(
    () =>
      buildMapState({
        user: origin,
        places,
        selectedId,
        route: route?.path ?? null,
        dark: theme === 'dark',
        colors: { canvas: t['surface-muted'], surface: t.surface, route: t.route, hairline: t['hairline-strong'], glyph: t['ink-2'] },
      }),
    [origin, places, selectedId, route, theme, t],
  );

  const onOffline = useCallback(() => setOffline(true), []);

  const items: SelectItem[] = places.map((p) => ({
    value: p.id,
    label: p.name,
    description: p.availability,
    meta: `${miles(p.distanceMiles)} · ${p.walkingMinutes} min`,
    icon: <Icon as={CATEGORY[p.category].icon} tone="ink-2" size={18} />,
  }));

  return (
    <Card className="gap-1 p-1">
      <Row className="min-h-10 justify-between px-3 pt-1">
        <Text variant="eyebrow">Safe places nearby</Text>
        {provider.isSample ? <Chip label="Sample places" tone="sand" /> : null}
      </Row>

      <View
        className={cn(
          'overflow-hidden rounded-xl bg-surface-muted',
          mapHeight ?? (isDesktop ? 'h-[400px]' : 'h-44')
        )}
      >
        <SafeHavenMap state={mapState} onOffline={onOffline} />
        {offline ? (
          <View className="absolute inset-0 items-center justify-center">
            <Text variant="small">Map unavailable offline</Text>
          </View>
        ) : null}
        <View className="absolute bottom-1 right-1 rounded-sm bg-surface px-1.5">
          <Text variant="mono" className="text-xs text-ink-3">
            © OpenStreetMap contributors
          </Text>
        </View>
      </View>

      <Select
        items={items}
        value={selectedId}
        onChange={setSelectedId}
        placeholder="Choose a destination"
        disabled={places.length === 0}
        className="rounded-xl!"
      />

      {route && selected ? (
        <View className="gap-2 px-3 pb-2 pt-1">
          <View>
            <Text variant="monoStrong" className="text-lg">{`${route.walkingMinutes} min walk`}</Text>
            <Text variant="mono">{`${miles(route.streetMiles)} by street · ${miles(route.straightMiles)} direct`}</Text>
          </View>
          <Hairline />
          {route.steps.map((s, i) => (
            <Row key={i} className="justify-between">
              <Text variant="small" className="flex-1">
                {s.instruction}
              </Text>
              {s.distanceMiles > 0 ? <Text variant="mono">{miles(s.distanceMiles)}</Text> : null}
            </Row>
          ))}
        </View>
      ) : (
        <View className="px-3 pb-2 pt-1">
          <Text variant="small">Pick a place to see the walking route.</Text>
        </View>
      )}

      {!userLocation || error ? (
        <View className="gap-1 px-3 pb-2">
          {!userLocation ? (
            <Text variant="small" tone="ink-3">
              Sample location. Allow location to see places around you.
            </Text>
          ) : null}
          {error ? (
            <Text variant="small" tone="invalid">
              {error}
            </Text>
          ) : null}
        </View>
      ) : null}
    </Card>
  );
}
