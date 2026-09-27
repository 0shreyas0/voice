/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { text } from './textVariants';

describe('text variants', () => {
  it('uses the app sans-serif family for numeric labels instead of monospace', () => {
    const mono = text({ variant: 'mono' });
    const monoStrong = text({ variant: 'monoStrong' });

    assert.match(mono, /font-sans-medium/);
    assert.doesNotMatch(mono, /font-mono/);
    assert.match(monoStrong, /font-sans-semibold/);
    assert.doesNotMatch(monoStrong, /font-mono/);
  });
});
