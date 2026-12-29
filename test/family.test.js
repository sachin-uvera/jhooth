import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agreed, ask, FamilyError, wavSeconds } from '../lib/family.js';

const en = { word: 'mango', text: "I agree that Jhooth may copy my voice to tell stories at home. Today's word is mango. I know the narrator will tell lies, and I can delete my voice whenever I like." };
test('a voice is copied only after its owner has said the whole sentence with today’s word', () => {
  assert.ok(agreed(en, en.text));
  assert.ok(agreed(en, 'I agree that Jute may copy my voice to tell stories at home today’s word is mango I know the narrator will tell lies and I can delete my voice whenever I like'));
  assert.ok(!agreed(en, en.text.replace('mango', 'river')), 'an old recording');
  assert.ok(!agreed(en, 'mango'), 'only the word');
  assert.ok(!agreed(en, ''));
});
test('Hindi is heard with or without the dots', () => {
  const word = 'नारियल', text = `मैं सहमत हूँ कि झूठ मेरी आवाज़ की नकल करके घर में कहानियाँ सुनाए। आज का शब्द है ${word}।`;
  assert.ok(agreed({ word, text }, text.replace('आवाज़', 'आवाज')));
});
test('each request gets its own sentence, in Hindi or English only', () => {
  const a = ask('hi-IN'), b = ask('en-IN');
  assert.notEqual(a.ask, b.ask);
  assert.match(b.text, /^I agree/);
  assert.throws(() => ask('constructor'), FamilyError);
});
test('only the plain WAV our page makes is accepted', () => {
  const b = Buffer.alloc(44 + 48000 * 10);
  b.write('RIFF', 0, 'latin1'); b.write('WAVEfmt ', 8, 'latin1'); b.write('data', 36, 'latin1');
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(24000, 24); b.writeUInt16LE(16, 34);
  assert.equal(wavSeconds(b), 10);
  b.writeUInt32LE(8000, 24);
  assert.equal(wavSeconds(b), 0);
  assert.equal(wavSeconds(Buffer.from('<html>')), 0);
});
