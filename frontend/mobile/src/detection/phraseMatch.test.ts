// On-device phrase spotting (offline fallback only). Run: npm test
/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { normalize, phraseInTranscript, similarity } from './phraseMatch';

describe('phrase match', () => {
  it('normalizes case, punctuation, apostrophes and spacing', () => {
    assert.equal(normalize('  Is dinner-ready?  '), 'is dinner ready');
    assert.equal(normalize("Don't   STOP, now!"), 'dont stop now');
    assert.equal(normalize('?!'), '');
  });

  it('normalized Levenshtein similarity', () => {
    assert.equal(similarity('blue', 'blue'), 1);
    assert.equal(similarity('kitten', 'sitting'), 1 - 3 / 7);
    assert.equal(similarity('', 'x'), 0);
  });

  it('finds the phrase inside a longer transcript', () => {
    assert.ok(phraseInTranscript('blue pineapple', 'anyway blue pineapple see you later'));
    assert.ok(phraseInTranscript('Blue Pineapple', 'Anyway, BLUE pineapple!'));
  });

  it('tolerates STT word splits/merges and a small misspelling', () => {
    assert.ok(phraseInTranscript('blue pineapple', 'oh blue pine apple ok'), 'split: phrase words + 1');
    assert.ok(phraseInTranscript('blue pineapple', 'oh bluepineapple ok'), 'merged: phrase words - 1');
    assert.ok(phraseInTranscript('blue pineapple', 'the blue pinapple'));
  });

  it('does not match different or partial phrases', () => {
    assert.ok(!phraseInTranscript('blue pineapple', 'a blue apple please'));
    assert.ok(!phraseInTranscript('blue pineapple', 'pineapple'));
    assert.ok(!phraseInTranscript('sos', 'so what'), 'short phrases need an exact word');
    assert.ok(phraseInTranscript('blue pineapple', 'a blue apple please', 0.7), 'threshold is configurable');
  });

  it('empty or blank inputs never match', () => {
    assert.ok(!phraseInTranscript('', 'anything'));
    assert.ok(!phraseInTranscript('   ', 'anything'));
    assert.ok(!phraseInTranscript(null, 'anything'));
    assert.ok(!phraseInTranscript('blue pineapple', ''));
  });
});
