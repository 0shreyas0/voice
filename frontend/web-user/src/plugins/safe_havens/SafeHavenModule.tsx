'use client';
// Safe Havens plugin: map + place picker + walking route. Imports only @/components/ui/*, its own
// files and npm packages. The host passes the device location (or null) and nothing else.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import { ArrowUp, CornerUpLeft, CornerUpRight, ExternalLink, Flag, Footprints, Info, LocateOff, Navigation } from 'lucide-react';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Chip } from '@/components/ui/chip';
import { cx } from '@/components/ui/cx';
import { Notice } from '@/components/ui/notice';
import { Select, SelectItem } from '@/components/ui/select';
import { Eyebrow, Heading, Mono } from '@/components/ui/text';
import { safeHavenProvider } from './config';
import { CATEGORY_LABELS, CategoryGlyph, formatMiles, formatMinutes } from './glyphs';
import { SAMPLE_ORIGIN } from './service';
import type { LatLng, RouteStep, SafeHavenDestination, SafeHavenRoute } from './types';

const SafeHavenMap = dynamic(() => import('./SafeHavenMap'), {
  ssr: false,
  loading: () => (
    <div aria-hidden="true" className="h-full w-full animate-pulse rounded-small bg-surface-muted motion-reduce:animate-none" />
  ),
});

export interface SafeHavenModuleProps {
  /** Device location, or null when unavailable / denied (the module then uses SAMPLE_ORIGIN and says so). */
  userLocation: LatLng | null;
  variant?: 'full' | 'compact';
}

function PlaceGlyph({ place, selected }: { place: SafeHavenDestination; selected?: boolean }) {
  return (
    <span
      className={cx(
        'grid size-8 shrink-0 place-items-center rounded-full',
        selected ? 'bg-route text-on-route' : 'bg-surface-muted text-ink-2',
      )}
    >
      <CategoryGlyph category={place.category} className="size-4" />
    </span>
  );
}

function PlaceOption({ place }: { place: SafeHavenDestination }) {
  return (
    <div className="flex items-center gap-3 py-1">
      <PlaceGlyph place={place} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="truncate text-medium text-ink">{place.name}</span>
        <span className="flex flex-wrap items-center gap-2">
          <Mono className="text-small text-ink-2">
            {formatMiles(place.distanceMiles)} · {formatMinutes(place.walkingMinutes)}
          </Mono>
          <Chip tone="accent">{place.availability}</Chip>
        </span>
      </div>
    </div>
  );
}

function stepIcon(step: RouteStep, isLast: boolean): ReactNode {
  const cls = 'size-4';
  if (isLast) return <Flag aria-hidden="true" className={cls} />;
  if (/^turn left/i.test(step.instruction)) return <CornerUpLeft aria-hidden="true" className={cls} />;
  if (/^turn right/i.test(step.instruction)) return <CornerUpRight aria-hidden="true" className={cls} />;
  return <ArrowUp aria-hidden="true" className={cls} />;
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-medium bg-surface-muted p-3">
      <span className="text-small text-ink-2">{label}</span>
      <Mono className="text-h2 text-ink">{value}</Mono>
    </div>
  );
}

function RouteDetails({ place, route, isSample }: { place: SafeHavenDestination; route: SafeHavenRoute; isSample: boolean }) {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-start gap-3">
        <PlaceGlyph place={place} selected />
        <div className="flex min-w-0 flex-col gap-1">
          <Heading level="h3">{place.name}</Heading>
          <span className="text-small text-ink-2">
            {CATEGORY_LABELS[place.category]} · {place.address}
          </span>
          <span className="pt-1">
            <Chip tone="accent">{place.availability}</Chip>
          </span>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <Metric label="Walk" value={formatMinutes(route.walkingMinutes)} />
        <Metric label="By street" value={formatMiles(route.streetMiles, 2)} />
        <Metric label="Straight line" value={formatMiles(route.straightMiles, 2)} />
      </div>

      <div className="flex flex-col gap-3">
        <Eyebrow>Turn by turn</Eyebrow>
        <ol className="flex flex-col">
          {route.steps.map((step, i) => {
            const isLast = i === route.steps.length - 1;
            return (
              <li key={`${i}-${step.instruction}`} className="flex items-center gap-3 border-b border-hairline py-3 last:border-b-0">
                <span className={cx('grid size-8 shrink-0 place-items-center rounded-full', isLast ? 'bg-route-soft text-route' : 'bg-surface-muted text-ink-2')}>
                  {stepIcon(step, isLast)}
                </span>
                <span className="min-w-0 flex-1 text-medium text-ink">{step.instruction}</span>
                {step.distanceMiles > 0 && <Mono className="text-small text-ink-2">{formatMiles(step.distanceMiles, 2)}</Mono>}
              </li>
            );
          })}
        </ol>
      </div>

      {isSample && (
        <p className="flex items-start gap-2 text-small text-ink-2">
          <Info aria-hidden="true" className="mt-0.5 size-4 text-ink-3" />
          Sample route along a simple street grid, not real walking directions.
        </p>
      )}

      <a
        href={`https://www.google.com/maps/dir/?api=1&destination=${place.coordinates.lat},${place.coordinates.lng}&travelmode=walking`}
        target="_blank"
        rel="noopener noreferrer"
        className="flex items-center justify-center gap-2 rounded-medium bg-route px-4 py-2.5 text-medium font-medium text-on-route shadow-xs hover:bg-route/90 transition-colors"
      >
        <Navigation aria-hidden="true" className="size-4" />
        <span>Open in Google Maps</span>
        <ExternalLink aria-hidden="true" className="size-3.5 opacity-80" />
      </a>
    </div>
  );
}

export default function SafeHavenModule({ userLocation, variant = 'full' }: SafeHavenModuleProps) {
  const provider = safeHavenProvider;
  const compact = variant === 'compact';
  const originIsSample = userLocation === null;
  const lat = userLocation?.lat ?? SAMPLE_ORIGIN.lat;
  const lng = userLocation?.lng ?? SAMPLE_ORIGIN.lng;
  const origin = useMemo<LatLng>(() => ({ lat, lng }), [lat, lng]);

  const [places, setPlaces] = useState<SafeHavenDestination[] | null>(null);
  const [placesError, setPlacesError] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [route, setRoute] = useState<SafeHavenRoute | null>(null);
  const [routeError, setRouteError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    provider
      .nearby(origin)
      .then((list) => {
        if (cancelled) return;
        setPlaces(list);
        setPlacesError(false);
      })
      .catch(() => {
        if (!cancelled) setPlacesError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [provider, origin]);

  const selected = places?.find((p) => p.id === selectedId) ?? null;

  useEffect(() => {
    if (!selected) return;
    let cancelled = false;
    provider
      .route(origin, selected)
      .then((r) => {
        if (cancelled) return;
        setRoute(r);
        setRouteError(false);
      })
      .catch(() => {
        if (!cancelled) setRouteError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [provider, origin, selected]);

  // A route for a previous selection or origin is never shown.
  const activeRoute = selected && route && route.destinationId === selected.id ? route : null;

  const sampleChip = provider.isSample ? (
    <Chip tone="sand" icon={<Info aria-hidden="true" />} title="These places and routes are generated. They are not real.">
      Sample places
    </Chip>
  ) : null;

  const map = (
    <div className={compact ? 'h-56' : 'h-[480px] 2xl:h-[580px] w-full'}>
      <SafeHavenMap
        origin={origin}
        originIsSample={originIsSample}
        places={places ?? []}
        selectedId={selected?.id ?? null}
        route={activeRoute}
        onSelect={setSelectedId}
      />
    </div>
  );

  const picker = (
    <Select
      label="Walk to"
      placeholder={placesError ? 'Places unavailable' : 'Choose a safe place'}
      items={places ?? []}
      isLoading={!places && !placesError}
      isDisabled={placesError}
      selectedKeys={selected ? [selected.id] : []}
      disallowEmptySelection={!!selected}
      onSelectionChange={(keys) => {
        const key = keys === 'all' ? undefined : Array.from(keys)[0];
        setSelectedId(key === undefined ? null : String(key));
      }}
      classNames={{ trigger: 'min-h-12' }}
      renderValue={(items) =>
        items.map((item) =>
          item.data ? (
            <span key={item.key} className="flex min-w-0 items-center gap-2">
              <CategoryGlyph category={item.data.category} className="size-4 text-ink-2" />
              <span className="truncate text-medium text-ink">{item.data.name}</span>
              <Mono className="shrink-0 text-small text-ink-2">
                {formatMiles(item.data.distanceMiles)} · {formatMinutes(item.data.walkingMinutes)}
              </Mono>
            </span>
          ) : null,
        )
      }
    >
      {(place) => (
        <SelectItem key={place.id} textValue={`${place.name}, ${formatMiles(place.distanceMiles)}, ${formatMinutes(place.walkingMinutes)}`}>
          <PlaceOption place={place} />
        </SelectItem>
      )}
    </Select>
  );

  const sampleLocationNote = originIsSample ? (
    <p className="flex items-start gap-2 text-small text-ink-2">
      <LocateOff aria-hidden="true" className="mt-0.5 size-4 text-ink-3" />
      <span>
        <span className="font-medium text-ink">Sample location.</span> Your device location isn&apos;t available, so
        this starts from Midtown Manhattan.
      </span>
    </p>
  ) : null;

  const errors = (
    <>
      {placesError && <Notice tone="sand" title="Couldn't load nearby places">Try again in a moment.</Notice>}
      {routeError && selected && !activeRoute && <Notice tone="sand" title="Couldn't plan a walking route to this place" />}
    </>
  );

  const description = provider.isSample ? 'Invented places for demonstration. None of them are real.' : undefined;

  if (compact) {
    return (
      <Card as="section" aria-labelledby="safe-havens-compact-title">
        <CardHeader
          titleId="safe-havens-compact-title"
          eyebrow="Safe havens"
          title="Nearest safe places"
          description={description}
          actions={sampleChip}
        />
        <div className="flex flex-col gap-4 px-2 pt-4">{map}</div>
        <CardBody className="flex flex-col gap-4">
          {picker}
          {activeRoute && selected && (
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-ink-2">
              <Footprints aria-hidden="true" className="size-4 text-route" />
              <Mono className="text-medium text-ink">{formatMinutes(activeRoute.walkingMinutes)}</Mono>
              walk ·<Mono>{formatMiles(activeRoute.streetMiles, 2)}</Mono> by street ·
              <Mono>{formatMiles(activeRoute.straightMiles, 2)}</Mono> straight line
            </p>
          )}
          {sampleLocationNote}
          {errors}
        </CardBody>
      </Card>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-5 lg:gap-8">
      <Card as="section" aria-labelledby="safe-havens-title" className="lg:col-span-3">
        <CardHeader titleId="safe-havens-title" eyebrow="Safe havens" title="Nearby safe places" description={description} actions={sampleChip} />
        <div className="px-2 pt-4">{map}</div>
        <CardBody className="flex flex-col gap-4">
          {picker}
          {sampleLocationNote}
          {errors}
        </CardBody>
      </Card>

      <Card as="section" aria-labelledby="safe-havens-route-title" className="lg:col-span-2">
        <CardHeader titleId="safe-havens-route-title" eyebrow="Walking route" title={selected ? 'Your way there' : 'Pick a place'} />
        <CardBody>
          {activeRoute && selected ? (
            <RouteDetails place={selected} route={activeRoute} isSample={provider.isSample} />
          ) : (
            <p className="text-medium text-ink-2">
              Choose a place from the list under the map, or select a marker, to see the walking time, distance and
              turn-by-turn steps.
            </p>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
