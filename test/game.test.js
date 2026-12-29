import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { correctionIn, isCall, newRound, pickLies, repeatsLie, reveal, settle, targetOf, validLie, wordOnlyJudge } from '../lib/game.js';

const stories = JSON.parse(readFileSync(new URL('../content/stories.json', import.meta.url), 'utf8'));
const jackal = stories.find((s) => s.id === 'jackal');
const round = () => newRound(jackal, [0, 3, 6].map((n) => jackal.lies.find((l) => l.line === n)));

test('every prepared lie is a small real change, and no true line contains the call word', () => {
  for (const s of stories) {
    assert.ok(new Set(s.lies.map((l) => l.line)).size >= 3, s.id);
    for (const l of s.lies) assert.ok(validLie(s, l), l.text);
    for (const l of s.lines) assert.ok(!isCall(l.text), l.text);
  }
});
test('every language can call a lie in its own words, and the page hears the same words as the server', async () => {
  const { inScript } = await import('../lib/add.js');
  const page = new RegExp(readFileSync(new URL('../public/app.js', import.meta.url), 'utf8').match(/^const CALL = \/(.*)\/i;/m)[1], 'i');
  for (const s of ['ಸುಳ್ಳು!', 'ಜೂಟ್', 'అబద్ధం!', 'ఝూట్', 'खोटं!', 'खोटे', 'মিথ্যা!', 'মিথ্যে কথা', 'ঝুট', 'നുണ!', 'ജൂട്ട്', 'பொய்!', 'ஜூட்', 'ମିଛ!', 'ଝୁଟ', 'જૂઠું!', 'જૂઠ', 'ખોટું', 'ਝੂਠ!', 'ਝੂਠਾ', 'ਜੂਠ']) assert.ok(isCall(s) && page.test(s), s);
  for (const s of stories) for (const l of s.lines) assert.ok(!page.test(l.text) && inScript(l.text, s.lang), l.text);
});
test('unusable lies are refused', () => {
  assert.ok(!validLie(jackal, { line: 0, text: jackal.lines[0].text }));
  assert.ok(!validLie(jackal, { line: 99, text: 'x' }));
  assert.ok(!validLie(jackal, { line: 0, text: 'Something else entirely happened to somebody' }));
});
test('three different lines are picked', () => {
  for (let i = 0; i < 50; i++) assert.equal(new Set(pickLies(jackal.lies).map((l) => l.line)).size, 3);
});
test('hears the call and the correction, in either script', () => {
  for (const s of ['Jhooth!', 'झूठ!', 'jhoot', 'joot', 'यह झूठ है']) assert.ok(isCall(s), s);
  for (const s of ['the truth', 'जामुन', 'believe']) assert.ok(!isCall(s), s);
  assert.equal(correctionIn('झूठ! पक्का'), '');
  assert.equal(correctionIn('Jhooth! it was a village'), 'it was a village');
});
test('a late objection counts for the line before', () => {
  const r = round();
  assert.equal(targetOf(r, 1, 800), 0);
  assert.equal(targetOf(r, 1, 4000), 1);
  assert.equal(targetOf(r, 3, 100), 3);
  r.caught.add(0);
  assert.equal(targetOf(r, 1, 800), 1);
});
test('catching a lie scores, with or without the right correction', () => {
  const r = round();
  assert.equal(settle(r, 0, 'it was a village', wordOnlyJudge(r, 0, 'it was a village')).kind, 'caught');
  assert.equal(settle(r, 3, '', 0).kind, 'half');
  assert.deepEqual(r.score, { you: 3, narrator: 0 });
  assert.equal(settle(r, 0, 'it was a village', 1).kind, 'fair', 'no double points');
  assert.deepEqual(reveal(r).map((l) => l.caught), [true, true, false]);
});
test('a true line costs a point only when the page clearly contradicts the player', () => {
  const r = round();
  assert.equal(settle(r, 1, '', 0).kind, 'fair');
  assert.equal(settle(r, 1, 'blue dye', wordOnlyJudge(r, 1, 'blue dye')).kind, 'fair');
  assert.equal(settle(r, 1, 'it was red paint', wordOnlyJudge(r, 1, 'it was red paint')).kind, 'gloat');
  assert.deepEqual(r.score, { you: 0, narrator: 1 });
});
test('an unsure judge asks once before deciding, and costs nothing', () => {
  const r = round();
  assert.equal(settle(r, 1, 'mumble', 0.5).kind, 'unsure');
  assert.equal(settle(r, 1, 'mumble', 0.5).kind, 'fair');
  assert.deepEqual(r.score, { you: 0, narrator: 0 });
});
test('short stories keep their own words, long or unfinished ones do not', async () => {
  const { asWritten } = await import('../lib/add.js');
  const line = 'A monkey sat down. ';
  assert.equal(asWritten(line.repeat(7).trim()).length, 7);
  assert.equal(asWritten(line.repeat(13).trim()), null);
  assert.equal(asWritten(`${line.repeat(7)}and then`), null);
});
test('a late correction can match an earlier missed lie, but not a caught or unheard one', async () => {
  const { missedSoFar, newRound } = await import('../lib/game.js');
  const story = { lines: Array.from({ length: 8 }, (_, i) => ({ text: `line ${i}` })) };
  const round = newRound(story, [{ line: 1, text: 'a' }, { line: 2, text: 'b' }, { line: 6, text: 'c' }]);
  assert.deepEqual(missedSoFar(round, 3, 3), [2, 1]);
  round.caught.add(2);
  assert.deepEqual(missedSoFar(round, 3, 3), [1]);
});
test('line numbers are removed, numbers in the story stay', async () => {
  const { unnumbered } = await import('../lib/add.js');
  assert.equal(unnumbered('1. एक बंदर था।'), 'एक बंदर था।');
  assert.equal(unnumbered('१२) एक बंदर था।'), 'एक बंदर था।');
  assert.equal(unnumbered('3 monkeys sat down.'), '3 monkeys sat down.');
});
test('tells Hindi, English and other languages apart', async () => {
  const { langOf } = await import('../lib/add.js');
  assert.equal(langOf('एक बंदर था। OK'), 'hi-IN'); assert.equal(langOf('One monkey.'), 'en-IN'); assert.equal(langOf('એક વાંદરો હતો'), null); assert.equal(langOf('123'), null);
});
test('only real StoryWeaver book links are looked up', async () => {
  const { slugOf, fileType } = await import('../lib/add.js');
  assert.equal(slugOf('https://storyweaver.org.in/en/stories/99-skool-ka-pehla-din'), '99-skool-ka-pehla-din');
  assert.equal(slugOf('https://storyweaver.org.in/stories/99-skool-ka-pehla-din/?x=1'), '99-skool-ka-pehla-din');
  for (const bad of ['http://storyweaver.org.in/en/stories/99-a', 'https://storyweaver.org.in.evil.com/stories/99-a', 'https://evil.com/?storyweaver.org.in/stories/99-a', 'https://storyweaver.org.in/en/stories/../../admin', 'http://127.0.0.1/stories/9-a', 'x']) assert.equal(slugOf(bad), null, bad);
  assert.equal(fileType(Buffer.from('<html>')), null);
  assert.equal(fileType(Buffer.from('%PDF-1.7'))[1], 'application/pdf');
});

test('saying the lie back is not a right answer', () => {
  const page = 'भान हरपून त्यानेही कोल्हेकुई केली.', lie = 'भान हरपून तो जोरजोरात हसला.';
  const r = newRound({ lines: [{ text: page }, { text: 'It was blue.' }] }, [{ line: 0, text: lie }]);
  assert.ok(repeatsLie(r, 0, 'खोटं! तो जोरजोरात हसला'));
  for (const right of ['कोल्हेकुई केली', 'तो हसला नाही, कोल्हेकुई केली', 'भान हरपून']) assert.ok(!repeatsLie(r, 0, right), right);
  assert.ok(!repeatsLie(r, 1, 'It was red'), 'a true line has no lie to repeat');
});
