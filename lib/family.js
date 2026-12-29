// A family member lends the narrator their voice. They must say yes out loud, and it is deleted after two days.
import { randomInt, randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { words } from './game.js';
import * as sarvam from './sarvam.js';
import { folder } from './store.js';

export const KEEP_MS = 48 * 3600_000;
const MAX_VOICES = 40; // Sarvam keeps 50 for the whole account
const dir = (id = '') => folder(`data/voices${id && `/${id}`}`);
export class FamilyError extends Error {}

// A fresh word each time, so an old recording of someone can't be used without them.
const WORDS = {
  'en-IN': ['mango', 'river', 'button', 'candle', 'monkey', 'yellow', 'window', 'pocket'],
  'hi-IN': ['नारियल', 'बादल', 'चम्मच', 'तितली', 'मछली', 'बारिश', 'समोसा', 'गुलाब'],
};
const SENTENCE = {
  'en-IN': (w) => `I agree that Jhooth may copy my voice to tell stories at home. Today's word is ${w}. I know the narrator will tell lies, and I can delete my voice whenever I like.`,
  'hi-IN': (w) => `मैं सहमत हूँ कि झूठ नाम का यह खेल घर में कहानियाँ सुनाने के लिए मेरी आवाज़ की नकल करे। आज का शब्द है ${w}। मुझे पता है कि कहानी में झूठ होंगे, और मैं अपनी आवाज़ कभी भी मिटा सकती या सकता हूँ।`,
};
const asked = new Map();
export function ask(lang) {
  if (!Object.hasOwn(SENTENCE, lang)) throw new FamilyError('Choose Hindi or English.');
  const now = Date.now(), id = randomUUID(), word = WORDS[lang][randomInt(WORDS[lang].length)];
  for (const [k, a] of asked) if (now > a.until) asked.delete(k);
  asked.set(id, { lang, word, text: SENTENCE[lang](word), until: now + 15 * 60_000 });
  return { ask: id, text: asked.get(id).text };
}

const plain = (s) => words(s.normalize('NFD').replace(/़/g, '')); // आवाज़ is often written without its dot
/** Did they really say the sentence, with today's word in it? A few misheard words are fine. */
export function agreed({ text, word }, heard) {
  const said = new Set(plain(heard)), wanted = plain(text);
  return said.has(plain(word)[0]) && wanted.filter((w) => said.has(w)).length / wanted.length >= 0.7;
}

/** Seconds of sound in the plain WAV our page makes, or 0 if it is anything else. */
export function wavSeconds(b) {
  if (b.length < 45 || b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 16) !== 'WAVEfmt ' || b.toString('latin1', 36, 40) !== 'data') return 0;
  if (b.readUInt16LE(20) !== 1 || b.readUInt16LE(22) !== 1 || b.readUInt32LE(24) !== 24000 || b.readUInt16LE(34) !== 16) return 0;
  return (b.length - 44) / 48000;
}

const voices = new Map(); // id -> { voice, until, gone }
const load = (async () => {
  for (const id of await readdir(dir()).catch(() => [])) {
    try { voices.set(id, JSON.parse(await readFile(new URL('voice.json', dir(id)), 'utf8'))); }
    catch (e) { console.warn(`Family voice ${id}: ${e.message}`); }
  }
})();
const save = (id, v) => writeFile(new URL('voice.json', dir(id)), JSON.stringify(v));

export async function lend(askId, sound) {
  await load;
  const a = asked.get(askId);
  if (!a || Date.now() > a.until) throw new FamilyError('That sentence is too old. Here is a new one.');
  const long = wavSeconds(sound);
  if (!long || long > 29) throw new FamilyError('That recording could not be used. Try again.');
  if (long < 7) throw new FamilyError('That was too short. Read the whole sentence, slowly.');
  if (voices.size >= MAX_VOICES) throw new FamilyError('Too many families are using this right now. Try again tomorrow.');
  if (!agreed(a, await sarvam.transcribe(sound, a.lang))) throw new FamilyError('We could not hear the whole sentence. Read it again as it is written, in a quiet place.');
  asked.delete(askId);
  const id = randomUUID();
  // The folder comes first: if the disk is full, no voice is made that we could not delete later.
  await mkdir(dir(id), { recursive: true });
  let made;
  try {
    made = { voice: await sarvam.copyVoice(sound, a.lang, `jhooth-${id.slice(0, 8)}`), until: Date.now() + KEEP_MS };
    voices.set(id, made);
    await save(id, made);
  } catch (e) {
    if (made) await forget(id); else await rm(dir(id), { recursive: true, force: true });
    if (e.status === 422) throw new FamilyError('The recording was too noisy or too quiet to copy. Try again in a quiet place, close to the phone.');
    throw e;
  }
  return { id, until: made.until };
}

export async function lent(id) {
  await load;
  const v = voices.get(id);
  return v && !v.gone && v.until > Date.now() ? v : null;
}

/** The clips go at once. The copy at Sarvam goes too, and if that fails the sweep tries again. True when all is gone. */
export async function forget(id) {
  await load;
  const v = voices.get(id);
  if (!v) return true;
  v.gone = true;
  try {
    for (const f of await readdir(dir(id))) if (f !== 'voice.json') await rm(new URL(f, dir(id)), { force: true });
    await save(id, v);
    await sarvam.deleteVoice(v.voice);
    await rm(dir(id), { recursive: true, force: true });
    voices.delete(id);
    return true;
  } catch (e) { console.warn(`Deleting a family voice failed, will try again: ${e.message}`); return false; }
}
export async function sweep() {
  await load;
  for (const [id, v] of voices) if (v.gone || v.until <= Date.now()) await forget(id);
}

const making = new Map(); // the same line is asked for early and again when it is played
/** One line in the family voice. Null when the voice is not there any more. */
export async function speakAs(id, line, lang) {
  const v = await lent(id);
  if (!v) return null;
  const file = new URL(sarvam.clipName({ text: line.text }, lang), dir(id)), k = file.href;
  if (!making.has(k)) making.set(k, (async () => {
    try { return await readFile(file); } catch { /* not made yet */ }
    if (!sarvam.hasKey()) return null;
    const audio = await sarvam.sayAs(v.voice, line.text, lang);
    if (!v.gone) await writeFile(file, audio);
    return audio;
  })().finally(() => making.delete(k)));
  return making.get(k);
}
