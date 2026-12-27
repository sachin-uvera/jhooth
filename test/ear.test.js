import assert from 'node:assert/strict';
import test from 'node:test';
import { newEar } from '../public/ear.js';

const play = (ear, levels, playing = true) => levels.findIndex((l) => ear.hears(l, playing) > 0);
const voice = (n, top) => Array.from({ length: n }, (_, i) => top * [0.4, 1, 0.7, 0.1, 0.9][i % 5]);

test('the narrator, heard through the phone speaker, does not stop the tale', () => {
  for (const top of [0.02, 0.08, 0.2]) assert.equal(play(newEar(), voice(300, top)), -1, `level ${top}`);
});
test('a shout over the narrator stops it, a knock does not', () => {
  const ear = newEar();
  play(ear, voice(40, 0.08));
  assert.equal(play(ear, [0.4, 0.3, 0.05, 0.05, 0.05, 0.05]), -1, 'knock');
  assert.equal(play(ear, [0.13, 0.14, 0.07, 0.12, 0.12]), 4, 'a shout with a dip in it');
});
test('false alarms make it harder to stop, but never impossible', () => {
  const ear = newEar();
  play(ear, voice(40, 0.05));
  for (let i = 0; i < 9; i++) ear.wrong();
  assert.equal(play(ear, [0.2, 0.2, 0.2]), -1);
  assert.equal(play(ear, [0.4, 0.4, 0.4]), 2);
});
