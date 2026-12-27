import assert from 'node:assert/strict';
import { test } from 'node:test';
import { soundType } from '../lib/add.js';

test('only real browser recordings are sent on', () => {
  assert.equal(soundType(Buffer.from('1a45dfa3a1', 'hex')), 'audio/webm');
  assert.equal(soundType(Buffer.from('\0\0\0\x20ftypisom', 'latin1')), 'audio/mp4');
  assert.equal(soundType(Buffer.from('OggS\0')), 'audio/ogg');
  assert.equal(soundType(Buffer.from('<html>')), null);
  assert.equal(soundType(Buffer.alloc(0)), null);
});
