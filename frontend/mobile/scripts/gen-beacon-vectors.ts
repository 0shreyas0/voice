import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { buildEnvelopeVectors, buildVectors } from '../src/beacon/testVectors';

const out = path.resolve(process.cwd(), '../../fixtures/beacon_vectors.json');
writeFileSync(out, JSON.stringify(buildVectors(), null, 2) + '\n');
console.log(`wrote ${out}`);

const envelopeOut = path.resolve(process.cwd(), '../../fixtures/beacon_envelope_vectors.json');
writeFileSync(envelopeOut, JSON.stringify(buildEnvelopeVectors(), null, 2) + '\n');
console.log(`wrote ${envelopeOut}`);
