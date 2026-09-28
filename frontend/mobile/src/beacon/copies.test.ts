/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

describe('beacon web-user copy', () => {
  for (const file of ['packet.ts', 'crypto.ts']) {
    it(`${file} is identical in web-user`, () => {
      const mobile = readFileSync(path.resolve(process.cwd(), 'src/beacon', file), 'utf8');
      const web = readFileSync(path.resolve(process.cwd(), '../web-user/src/beacon', file), 'utf8');
      assert.equal(web, mobile);
    });
  }
});
