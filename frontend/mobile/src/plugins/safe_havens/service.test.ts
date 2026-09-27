// Sample provider + route geometry for the Safe Havens plugin. Run: npm test
/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { gridRoute, haversineMiles, offset, sampleProvider, SAMPLE_ORIGIN, walkingMinutes } from './service';

describe('safe havens sample provider', () => {
  it('lists the four sample places nearest first, with distances matching their routes', async () => {
    const places = await sampleProvider.nearby(SAMPLE_ORIGIN);
    assert.deepEqual(
      places.map((p) => [p.name, p.distanceMiles]),
      [
        ['Central Police Station', 0.3],
        ['Grand Central Metro Station', 0.4],
        ['St. Jude Emergency Medical Center', 0.6],
        ['City Hall Guard Post', 0.8],
      ],
    );
    for (const p of places) {
      const route = await sampleProvider.route(SAMPLE_ORIGIN, p);
      assert.equal(route.streetMiles, p.distanceMiles);
      assert.equal(route.walkingMinutes, p.walkingMinutes);
      assert.ok(route.straightMiles < route.streetMiles, 'straight line is shorter than the street path');
    }
    assert.ok(sampleProvider.isSample);
  });

  it('places are generated around any origin', async () => {
    const origin = { lat: -33.8688, lng: 151.2093 };
    const [nearest] = await sampleProvider.nearby(origin);
    assert.ok(haversineMiles(origin, nearest.coordinates) < 1);
  });
});

describe('gridRoute', () => {
  const dest = (east: number, north: number) => ({
    id: 'x',
    name: 'Somewhere',
    category: 'police' as const,
    address: '',
    availability: '',
    distanceMiles: 0,
    walkingMinutes: 0,
    coordinates: offset(SAMPLE_ORIGIN, east, north),
  });

  it('walks north, turns right to go east, then left to go north again', () => {
    const route = gridRoute(SAMPLE_ORIGIN, dest(0.12, 0.18));
    assert.deepEqual(
      route.steps.map((s) => s.instruction),
      ['Head north', 'Turn right and head east', 'Turn left and head north', 'Arrive at Somewhere'],
    );
    assert.deepEqual(route.path[0], SAMPLE_ORIGIN);
    assert.deepEqual(route.path[route.path.length - 1], dest(0.12, 0.18).coordinates);
    assert.equal(route.streetMiles, 0.3);
  });

  it('turns the right way when heading south-west', () => {
    const route = gridRoute(SAMPLE_ORIGIN, dest(-0.35, -0.45));
    assert.deepEqual(
      route.steps.map((s) => s.instruction),
      ['Head south', 'Turn right and head west', 'Turn left and head south', 'Arrive at Somewhere'],
    );
  });

  it('a destination due north is a single leg', () => {
    const route = gridRoute(SAMPLE_ORIGIN, dest(0, 0.5));
    assert.deepEqual(route.steps.map((s) => s.instruction), ['Head north', 'Arrive at Somewhere']);
    assert.equal(route.straightMiles, route.streetMiles);
  });

  it('walking time is 20 minutes a mile, at least 1', () => {
    assert.equal(walkingMinutes(0.3), 6);
    assert.equal(walkingMinutes(0.01), 1);
  });
});
