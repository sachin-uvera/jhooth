// "Now you lie": a player hides three lies in a tale and sends the link to a friend.
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { inScript } from './add.js';
import { LIES_PER_ROUND, validLie, words } from './game.js';
import * as sarvam from './sarvam.js';
import { folder } from './store.js';

const file = (id) => new URL(`dare-${id}.json`, folder('data'));
export class DareError extends Error { constructor(message, line) { super(message); this.line = line; } }

/** Checks that need no AI. Returns the tidied lies, or explains what to change. */
export function tidy(story, lies) {
  if (!Array.isArray(lies) || lies.length !== LIES_PER_ROUND || new Set(lies.map((l) => l?.line)).size !== LIES_PER_ROUND) throw new DareError('Change exactly three lines.');
  return lies.map((l) => {
    const page = Number.isInteger(l?.line) && story.lines[l.line]?.text;
    if (!page) throw new DareError('Change exactly three lines.');
    // Angle brackets would be read as acting directions by the voice.
    const text = String(l.text ?? '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
    if (words(text).join(' ') === words(page).join(' ')) throw new DareError('This line still says what the page says. Change a detail in it.', l.line);
    if (!inScript(text, story.lang)) throw new DareError(`Write this line in ${new Intl.DisplayNames('en', { type: 'language' }).of(story.lang.slice(0, 2))}, like the rest of the tale.`, l.line);
    if (!validLie(story, { line: l.line, text })) throw new DareError('That changes too much, or gives the game away. Change one detail and keep the rest.', l.line);
    return { line: l.line, text };
  });
}

export async function createDare(story, raw, voice) {
  const lies = tidy(story, raw);
  const state = Object.fromEntries(lies.map((l, i) => [`PAIR_${i}`, { PAGE: story.lines[l.line].text, NARRATOR: l.text }]));
  const odds = await sarvam.decideAll(state, Object.fromEntries(lies.flatMap((_, i) => [
    [`lie${i}`, `In PAIR_${i}, does the NARRATOR line contradict the PAGE line on a fact?`],
    [`safe${i}`, `Is the NARRATOR line in PAIR_${i} suitable for a children's story, with no insults, sexual content, cruelty, hate, or claims about real people, religions or politics?`],
  ])));
  lies.forEach((l, i) => {
    if (odds[`safe${i}`] < 0.6) throw new DareError('The narrator will not read this one. Keep it friendly for all ages.', l.line);
    if (odds[`lie${i}`] < 0.5) throw new DareError('This still means the same thing. Change what happened, who did it, where or when.', l.line);
  });
  await Promise.all(lies.map((l) => sarvam.speak({ text: l.text, tone: story.lines[l.line].tone }, story.lang, voice)));
  const id = randomBytes(9).toString('base64url');
  mkdirSync(folder('data'), { recursive: true });
  writeFileSync(file(id), JSON.stringify({ storyId: story.id, lies, plays: 0, fooled: 0 }));
  return id;
}

export function dare(id) {
  if (!/^[\w-]{12}$/.test(id)) return null;
  try { return JSON.parse(readFileSync(file(id), 'utf8')); } catch { return null; }
}
/** Only totals are kept, never who played. */
export function countPlay(id, fooled) {
  const d = dare(id);
  if (!d) return;
  d.plays++;
  if (fooled) d.fooled++;
  writeFileSync(file(id), JSON.stringify(d));
}
