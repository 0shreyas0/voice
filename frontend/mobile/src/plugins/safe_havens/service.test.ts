// Pure geometry helpers + OSM provider parsing for the Safe Havens plugin. Run: npm test
/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { compassDirection, haversineMiles, offset, pathMiles, round2, walkingMinutes } from './service';
import { osmProvider, parseOsrmResponse, parseOverpassResponse } from './osmProvider';
import type { OsrmResponse, OverpassResponse } from './osmProvider';
import type { LatLng, SafeHavenDestination } from './types';

const ORIGIN: LatLng = { lat: 40.7527, lng: -73.9772 };

describe('haversineMiles / pathMiles / walkingMinutes', () => {
  it('is zero for the same point and grows with real-world distance', () => {
    assert.equal(haversineMiles(ORIGIN, ORIGIN), 0);
    const near = offset(ORIGIN, 0, 1);
    assert.ok(Math.abs(haversineMiles(ORIGIN, near) - 1) < 0.01);
  });

  it('sums consecutive legs of a path', () => {
    const a = offset(ORIGIN, 0, 1);
    const b = offset(a, 1, 0);
    assert.ok(Math.abs(pathMiles([ORIGIN, a, b]) - 2) < 0.02);
  });

  it('walking time is 20 minutes a mile, at least 1', () => {
    assert.equal(walkingMinutes(0.3), 6);
    assert.equal(walkingMinutes(0.01), 1);
  });

  it('round2 rounds to two decimal places', () => {
    assert.equal(round2(1.2345), 1.23);
    assert.equal(round2(1.005), 1);
  });

  it('compassDirection names the eight ordinal directions', () => {
    assert.equal(compassDirection(ORIGIN, offset(ORIGIN, 0, 1)), 'north');
    assert.equal(compassDirection(ORIGIN, offset(ORIGIN, 1, 0)), 'east');
    assert.equal(compassDirection(ORIGIN, offset(ORIGIN, 0, -1)), 'south');
    assert.equal(compassDirection(ORIGIN, offset(ORIGIN, -1, 0)), 'west');
  });
});

describe('parseOverpassResponse', () => {
  it('maps tagged elements to categorized, sorted safe havens and skips unnamed ones', () => {
    const data: OverpassResponse = {
      elements: [
        {
          type: 'node' as const,
          id: 1,
          lat: ORIGIN.lat + 0.01,
          lon: ORIGIN.lng,
          tags: { amenity: 'police', name: 'Central Precinct', opening_hours: '24/7' },
        },
        {
          type: 'way' as const,
          id: 2,
          center: { lat: ORIGIN.lat + 0.003, lon: ORIGIN.lng + 0.003 },
          tags: {
            amenity: 'hospital',
            name: 'St. Mary Hospital',
            emergency: 'yes',
            'addr:housenumber': '10',
            'addr:street': 'Main St',
            'addr:city': 'Springfield',
          },
        },
        {
          // No name tag — must never be shown as a real place.
          type: 'node' as const,
          id: 3,
          lat: ORIGIN.lat + 0.001,
          lon: ORIGIN.lng,
          tags: { amenity: 'police' },
        },
        {
          // Unrelated amenity — must be skipped.
          type: 'node' as const,
          id: 4,
          lat: ORIGIN.lat,
          lon: ORIGIN.lng + 0.001,
          tags: { amenity: 'cafe', name: 'Unrelated Cafe' },
        },
        {
          type: 'node' as const,
          id: 5,
          lat: ORIGIN.lat,
          lon: ORIGIN.lng - 0.002,
          tags: { railway: 'station', name: 'Downtown Station' },
        },
      ],
    };

    const places = parseOverpassResponse(data, ORIGIN);
    assert.deepEqual(
      places.map((p) => p.name),
      ['Downtown Station', 'St. Mary Hospital', 'Central Precinct'],
    );

    const police = places.find((p) => p.name === 'Central Precinct')!;
    assert.equal(police.category, 'police');
    assert.equal(police.availability, 'Open 24/7');
    assert.equal(police.address, 'Address not listed');

    const hospital = places.find((p) => p.name === 'St. Mary Hospital')!;
    assert.equal(hospital.category, 'hospital');
    assert.equal(hospital.availability, 'Emergency department');
    assert.equal(hospital.address, '10 Main St, Springfield');

    const transit = places.find((p) => p.name === 'Downtown Station')!;
    assert.equal(transit.category, 'transit');
    assert.equal(transit.availability, 'Hours not listed');
  });

  it('caps results at 8, nearest first', () => {
    const elements = Array.from({ length: 12 }, (_, i) => ({
      type: 'node' as const,
      id: i,
      lat: ORIGIN.lat + i * 0.001,
      lon: ORIGIN.lng,
      tags: { amenity: 'police', name: `Station ${i}` },
    }));
    const places = parseOverpassResponse({ elements }, ORIGIN);
    assert.equal(places.length, 8);
    assert.equal(places[0].name, 'Station 0');
  });
});

describe('parseOsrmResponse', () => {
  it('builds a path, distance and turn-by-turn steps from an OSRM route', () => {
    const destination = {
      id: 'node/1',
      name: 'Central Precinct',
      category: 'police' as const,
      address: '1 Main St',
      availability: 'Open 24/7',
      distanceMiles: 0,
      walkingMinutes: 0,
      coordinates: offset(ORIGIN, 0.2, 0.2),
    };
    const osrm: OsrmResponse = {
      code: 'Ok',
      routes: [
        {
          geometry: {
            coordinates: [
              [ORIGIN.lng, ORIGIN.lat],
              [destination.coordinates.lng, destination.coordinates.lat],
            ] as [number, number][],
          },
          distance: 482.8, // meters
          duration: 360, // seconds
          legs: [
            {
              steps: [
                { distance: 200, maneuver: { type: 'depart' }, name: 'Main St' },
                { distance: 282.8, maneuver: { type: 'turn', modifier: 'left' }, name: '5th Ave' },
                { distance: 0, maneuver: { type: 'arrive' }, name: '' },
              ],
            },
          ],
        },
      ],
    };

    const route = parseOsrmResponse(osrm, ORIGIN, destination);
    assert.equal(route.destinationId, destination.id);
    assert.equal(route.path.length, 2);
    assert.deepEqual(route.path[0], ORIGIN);
    assert.equal(route.streetMiles, round2(482.8 / 1609.34));
    assert.equal(route.walkingMinutes, 6);
    assert.deepEqual(
      route.steps.map((s) => s.instruction),
      ['Head out onto Main St', 'Turn left onto 5th Ave', 'Arrive at Central Precinct'],
    );
  });
});

describe('osmProvider.route straight-line fallback', () => {
  const destination: SafeHavenDestination = {
    id: 'node/1',
    name: 'Central Precinct',
    category: 'police',
    address: '1 Main St',
    availability: 'Open 24/7',
    distanceMiles: 0,
    walkingMinutes: 0,
    coordinates: offset(ORIGIN, 0.2, 0.2),
  };

  function assertFallback(route: Awaited<ReturnType<typeof osmProvider.route>>) {
    assert.equal(route.destinationId, destination.id);
    assert.equal(route.path.length, 2);
    assert.deepEqual(route.path[0], ORIGIN);
    assert.deepEqual(route.path[1], destination.coordinates);
    assert.equal(route.steps.length, 1);
    assert.match(route.steps[0].instruction, /walking directions unavailable/);
  }

  it('falls back to a straight line when the OSRM fetch rejects', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      throw new Error('network down');
    }) as typeof fetch;
    try {
      const route = await osmProvider.route(ORIGIN, destination);
      assertFallback(route);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('falls back to a straight line when the OSRM fetch returns a non-OK response', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response('', { status: 503 })) as typeof fetch;
    try {
      const route = await osmProvider.route(ORIGIN, destination);
      assertFallback(route);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
