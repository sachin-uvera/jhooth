import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const dir = process.env.RAILWAY_VOLUME_MOUNT_PATH = mkdtempSync(join(tmpdir(), 'jhooth-'));
const { tidy, dare, countPlay } = await import('../lib/dare.js');
const jackal = JSON.parse(readFileSync(new URL('../content/stories.json', import.meta.url), 'utf8')).find((s) => s.id === 'jackal');
const good = jackal.lies.slice(0, 3);

test('a challenge needs three small changes on three different lines', () => {
  assert.deepEqual(tidy(jackal, good), good);
  for (const bad of [null, [], good.slice(0, 2), [good[0], good[0], good[1]], [null, good[1], good[2]], [{ line: 99, text: 'x' }, good[1], good[2]], [{ line: '__proto__', text: 'x' }, good[1], good[2]]]) assert.throws(() => tidy(jackal, bad), /three lines/);
  const first = (text) => () => tidy(jackal, [{ line: 0, text }, good[1], good[2]]);
  assert.throws(first(jackal.lines[0].text.toUpperCase()), (e) => e.line === 0 && /still says/.test(e.message));
  assert.throws(first('Buy cheap watches today'), /too much/);
  assert.throws(first('एक रात सियार गाँव में आया।'), /English/);
});
test('the voice never receives acting tags from a player', () => {
  const lies = [{ line: 0, text: '<shout> One night,  a hungry jackal crept into a palace to find food.' }, good[1], good[2]];
  assert.equal(tidy(jackal, lies)[0].text, 'shout One night, a hungry jackal crept into a palace to find food.');
});
test('plays are counted, and odd ids are refused', () => {
  mkdirSync(join(dir, 'data'), { recursive: true });
  writeFileSync(join(dir, 'data', 'dare-abcdefghijkl.json'), JSON.stringify({ storyId: 'jackal', lies: good, plays: 0, fooled: 0 }));
  countPlay('abcdefghijkl', true); countPlay('abcdefghijkl', false);
  assert.equal(dare('abcdefghijkl').plays, 2); assert.equal(dare('abcdefghijkl').fooled, 1);
  for (const id of ['', '../spent', 'abcdefghijk/', 'aaaaaaaaaaaa']) assert.equal(dare(id), null);
});
