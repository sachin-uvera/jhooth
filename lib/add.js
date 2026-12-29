// Turns a book the player found into a playable tale: text in, 6 to 12 short lines and their lies out.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { folder } from './store.js';
import { isCall, LIES_PER_ROUND, validLie, words } from './game.js';
import * as sarvam from './sarvam.js';

const dir = folder('data');
const ID = /^my-[0-9a-f-]{36}$/;
export class AddError extends Error {}

/** Lies that contradict the page and read naturally. Asks for two sets at a time, three times at most. */
export async function goodLies(story) {
  const good = [];
  const lines = () => new Set(good.map((l) => l.line)).size;
  for (let tries = 0; tries < 3 && lines() < LIES_PER_ROUND; tries++) {
    const sets = await Promise.allSettled([sarvam.writeLies(story), sarvam.writeLies(story)]);
    if (sets.every((s) => s.reason)) throw sets[0].reason;
    const ideas = sets.flatMap((s) => s.value ?? []).filter((l) => validLie(story, l));
    if (!ideas.length) continue;
    const state = Object.fromEntries(ideas.map((l, i) => [`PAIR_${i}`, { PAGE: story.lines[l.line].text, NARRATOR: l.text }]));
    const odds = await sarvam.decideAll(state, Object.fromEntries(ideas.flatMap((_, i) => [
      [`lie${i}`, `In PAIR_${i}, does the NARRATOR line clearly contradict the PAGE line on one fact, while staying suitable for all ages?`],
      [`good${i}`, `In PAIR_${i}, is the NARRATOR line grammatically correct and natural, as a native speaker would say it?`],
    ])));
    // Clumsy Hindi scored 0.80 to 0.86 in our checks, good Hindi 0.93 and up.
    good.push(...ideas.filter((_, i) => odds[`lie${i}`] >= 0.7 && odds[`good${i}`] >= 0.9).map(({ line, text }) => ({ line, text })));
  }
  if (lines() < LIES_PER_ROUND) throw new Error(`only ${lines()} usable new lies`);
  return good;
}

export function fileType(b) {
  if (b.subarray(0, 5).toString('latin1') === '%PDF-') return ['book.pdf', 'application/pdf'];
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return ['page.jpg', 'image/jpeg'];
  if (b.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return ['page.png', 'image/png'];
  return null;
}

/** Browsers record WebM, MP4 (iPhone) or Ogg. */
export function soundType(b) {
  if (b.subarray(0, 4).toString('hex') === '1a45dfa3') return 'audio/webm';
  if (b.subarray(4, 8).toString('latin1') === 'ftyp') return 'audio/mp4';
  return b.subarray(0, 4).toString('latin1') === 'OggS' ? 'audio/ogg' : null;
}

export const slugOf = (link) => {
  let u; try { u = new URL(link); } catch { return null; }
  return u.protocol === 'https:' && /^(www\.)?storyweaver\.org\.in$/.test(u.hostname)
    ? u.pathname.match(/\/stories\/(?:show\/)?(\d+-[\w-]{1,120})(?:\/|$)/)?.[1] ?? null : null;
};

/** Title, names and cover for the credit line. Only the book the player linked is looked up. */
async function credits(link) {
  const slug = slugOf(link);
  if (!slug) throw new AddError('That is not a StoryWeaver book link. Open the book there and copy the address, or leave this empty.');
  try {
    const get = (u) => fetch(u, { signal: AbortSignal.timeout(10_000), redirect: 'error' });
    const res = await get(`https://storyweaver.org.in/api/v1/stories/${slug}`);
    if (!res.ok) throw new Error(`StoryWeaver returned ${res.status}`);
    const { data } = await res.json();
    const names = (list) => (list ?? []).map((p) => String(p.name)).join(', ').slice(0, 200);
    const out = {
      title: String(data.name).slice(0, 120), author: names(data.authors), artist: names(data.illustrators),
      original: data.isTranslation && data.originalStory ? `${data.originalStory.name} by ${names(data.originalStory.authors)}`.slice(0, 300) : '',
      publisher: String(data.publisher?.name ?? '').slice(0, 120), link: `https://storyweaver.org.in/en/stories/${slug}`,
    };
    const cover = data.coverImage?.sizes?.at(-1)?.url;
    if (cover && new URL(cover).protocol === 'https:' && new URL(cover).hostname === 'static.storyweaver.org.in') {
      const img = await get(cover);
      const bytes = img.ok && Number(img.headers.get('content-length') ?? 0) < 3e6 && Buffer.from(await img.arrayBuffer());
      const type = bytes && bytes.length < 3e6 && fileType(bytes)?.[1];
      if (type?.startsWith('image/')) out.cover = { bytes, type };
    }
    return out;
  } catch (e) { console.warn('StoryWeaver lookup failed:', e.message); throw new AddError('That book could not be found on StoryWeaver. Check the link, or leave it empty.'); }
}

/** The model sometimes numbers its lines, and the narrator would read the numbers aloud. */
export const unnumbered = (t) => String(t).trim().replace(/^[\d०-९]{1,2}[.):]\s+/, '');

/** A text that is already 6 to 12 short sentences is played in the author's own words. */
export function asWritten(source) {
  const lines = source.match(/[^।.!?]+[।.!?]+["'”’]*/gu)?.map((s) => s.trim()) ?? [];
  const whole = lines.join('').replace(/\s/g, '').length === source.replace(/\s/g, '').length;
  return whole && lines.length >= 6 && lines.length <= 12 && lines.every((s) => s.length >= 8 && s.length <= 180 && !isCall(s)) ? lines : null;
}

/** Hindi and English only. Marathi also uses this script, so it is not told apart from Hindi. */
export function langOf(s) {
  const all = s.match(/\p{L}/gu)?.length ?? 0;
  if ((s.match(/\p{Script=Devanagari}/gu)?.length ?? 0) > all * 0.6) return 'hi-IN';
  return (s.match(/[a-z]/gi)?.length ?? 0) > all * 0.9 ? 'en-IN' : null;
}

const SCRIPTS = { 'mr-IN': 'Devanagari', 'kn-IN': 'Kannada', 'te-IN': 'Telugu', 'bn-IN': 'Bengali', 'ta-IN': 'Tamil', 'ml-IN': 'Malayalam', 'or-IN': 'Oriya', 'gu-IN': 'Gujarati', 'pa-IN': 'Gurmukhi' };
/** Is this line written in the letters of that language? */
export function inScript(s, lang) {
  if (!SCRIPTS[lang]) return langOf(s) === lang;
  const all = s.match(/\p{L}/gu)?.length ?? 0;
  return (s.match(new RegExp(`\\p{Script=${SCRIPTS[lang]}}`, 'gu'))?.length ?? 0) > all * 0.6;
}

const library = JSON.parse(readFileSync(new URL('../content/library.json', import.meta.url), 'utf8'));
/** The two books on our list closest in meaning to a tale. */
export async function nextBooks({ lang, lines }, not) {
  const list = library[lang].filter(([slug]) => slug !== not);
  const near = await sarvam.closeness(lines.map((l) => l.text).join(' '), list.map(([, title, , about]) => `${title}. ${about}`));
  return list.map((book, i) => [near[i], book.slice(0, 3)]).sort((a, b) => b[0] - a[0]).slice(0, 2).map(([, book]) => book);
}

export async function addStory({ link, text, file }) {
  const credit = link ? await credits(link) : null;
  let source = text;
  if (file) {
    const type = fileType(file);
    if (!type) throw new AddError('Use a PDF, JPG or PNG file.');
    source = await sarvam.readPages(file, type);
  }
  source = String(source ?? '').replace(/\s+/g, ' ').trim().slice(0, 12_000);
  if (words(source).length < 40) throw new AddError('There is too little text here for a tale. Add a longer passage.');
  const lang = langOf(source);
  if (!lang) throw new AddError('For now, Jhooth can read Hindi and English stories only.');
  const fiction = await sarvam.decide(source, 'Is this text a fictional story or folk tale suitable for all ages, as opposed to news, history, biography or information about real people?');
  if (fiction < 0.6) throw new AddError('Jhooth only plays with made-up stories for all ages, because it changes the facts.');
  // About half the short versions lose the ending or drift, so make three at a time and keep one that passes.
  const draft = async () => {
    const { title, lines: raw } = await sarvam.shorten(source);
    const lines = raw.map(unnumbered).filter((t) => t.length >= 8 && t.length <= 180 && !isCall(t)).map((t) => ({ text: t }));
    if (lines.length < 6 || lines.length > 12) return null;
    const told = lines.map((l) => l.text).join(' ');
    if (langOf(told) !== lang) return null;
    const odds = Object.values(await sarvam.decideAll({ SOURCE: source, SUMMARY: told }, {
      faithful: 'Is everything in the SUMMARY supported by the SOURCE?',
      ends: 'Does the SUMMARY tell how the SOURCE story ends?',
      safe: 'Is the SUMMARY suitable for all ages?',
      natural: 'Is every sentence of the SUMMARY grammatically correct and natural, with no stray words?',
    }));
    return Math.min(...odds) >= 0.6 ? { title, lines, told } : null;
  };
  const own = asWritten(source);
  let tale = own && { title: `${own[0].split(' ').slice(0, 4).join(' ')}…`, lines: own.map((text) => ({ text })) }, problem;
  for (let round = 0; round < 3 && !tale; round++) {
    const drafts = await Promise.allSettled([draft(), draft(), draft()]);
    tale = drafts.find((d) => d.value)?.value;
    problem = drafts.find((d) => d.reason)?.reason ?? problem;
  }
  if (!tale && problem) throw problem;
  if (!tale) throw new AddError('This text could not be turned into a short tale. Try again, or choose a story with a clear ending.');
  const { lines } = tale;
  const story = {
    id: `my-${randomUUID()}`, lang, title: credit?.title || String(tale.title).slice(0, 80),
    about: credit ? `By ${credit.author}, from StoryWeaver` : 'Added by you', lines,
  };
  try { story.lies = await goodLies(story); }
  catch (e) { console.warn('Lies for added story:', e.message); throw new AddError('The narrator could not find three good lies in this one. Try again, or pick another story.'); }
  try { story.next = await nextBooks(story, slugOf(link ?? '')); } catch (e) { console.warn('Next books:', e.message); }
  await mkdir(dir, { recursive: true });
  if (credit) {
    const { cover, ...rest } = credit;
    rest.shortened = !own;
    story.credit = rest;
    if (cover) { story.cover = cover.type; await writeFile(new URL(story.id, dir), cover.bytes); }
  }
  await writeFile(new URL(`${story.id}.json`, dir), JSON.stringify(story));
  return story;
}

export async function added(id) {
  if (!ID.test(id)) return null;
  try { return JSON.parse(await readFile(new URL(`${id}.json`, dir), 'utf8')); } catch { return null; }
}
export const coverOf = (story) => readFile(new URL(story.id, dir));
