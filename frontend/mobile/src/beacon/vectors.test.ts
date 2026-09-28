/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { buildEnvelopeVectors, buildVectors } from './testVectors';

describe('beacon test vectors', () => {
  it('fixtures/beacon_vectors.json matches the current packet code', () => {
    const committed = JSON.parse(readFileSync(path.resolve(process.cwd(), '../../fixtures/beacon_vectors.json'), 'utf8'));
    assert.deepEqual(committed, buildVectors());
  });

  it('fixtures/beacon_envelope_vectors.json matches the current envelope code', () => {
    const committed = JSON.parse(readFileSync(path.resolve(process.cwd(), '../../fixtures/beacon_envelope_vectors.json'), 'utf8'));
    assert.deepEqual(committed, buildEnvelopeVectors());
  });
});
