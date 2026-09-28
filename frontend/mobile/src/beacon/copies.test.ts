/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

const COPIES: Array<[string, string]> = [
  ['packet.ts', '../web-user/src/beacon'],
  ['crypto.ts', '../web-user/src/beacon'],
  ['beaconSim.ts', '../web-user/src/beacon'],
  ['beaconSim.ts', '../web-admin/src/beacon'],
];

describe('beacon copies', () => {
  for (const [file, folder] of COPIES) {
    it(`${file} is identical in ${folder}`, () => {
      const mobile = readFileSync(path.resolve(process.cwd(), 'src/beacon', file), 'utf8');
      const copy = readFileSync(path.resolve(process.cwd(), folder, file), 'utf8');
      assert.equal(copy, mobile);
    });
  }
});
