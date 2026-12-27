import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { newRound, pickRecall } from '../lib/game.js';
import { checked, missing, morning, played } from '../public/shelf.js';

const json = (f) => JSON.parse(readFileSync(new URL(`../content/${f}`, import.meta.url), 'utf8'));
const now = new Date(2026, 11, 28, 22, 30).getTime(), DAY = 86_400_000;

test('pieces fall out the next morning, then after 3 and 7 days if everything is remembered', () => {
  let item = played(undefined, now), t = now;
  assert.equal(missing(item, now), 0);
  for (const days of [1, 3, 7, 7]) {
    assert.equal(item.due, morning(t, days));
    assert.equal(missing(item, item.due - 1), 0);
    t = item.due + 9 * 3_600_000;
    assert.equal(missing(item, t), 3);
    item = checked(item, 3, t);
  }
});
test('forgotten pieces stay out until they are won back', () => {
  const t = now + DAY, item = checked({ step: 2, out: 0, due: morning(t, 0) }, 1, t);
  assert.deepEqual(item, { step: 0, out: 2, due: morning(t, 1) });
  assert.equal(missing(item, t), 2);
  assert.deepEqual(checked(item, 3, t), { step: 0, out: 0, due: morning(t, 1) });
});
test('practice changes nothing', () => {
  const item = played(undefined, now);
  assert.equal(checked(item, 0, now), item);
  assert.equal(checked(item, 3, now), item);
});
test('a memory check has three lines in tale order, with at least one lie and one true line', () => {
  for (const s of json('stories.json')) for (let i = 0; i < 40; i++) {
    const { at, lies } = pickRecall(s);
    assert.ok(at.length === 3 && at[0] < at[1] && at[1] < at[2] && lies.length >= 1 && lies.length <= 2, s.id);
    const round = newRound({ ...s, lines: at.map((n) => s.lines[n]) }, lies);
    assert.equal(at.filter((n, k) => round.spoken(k) !== s.lines[n].text).length, lies.length);
  }
});
test('every released tale leads to a StoryWeaver book', () => {
  const books = json('books.json');
  for (const s of json('stories.json')) if (!s.draft) for (const [slug, title, by] of books[s.id]) assert.ok(/^\d+-[a-z0-9-]+$/.test(slug) && title && by, s.id);
});
