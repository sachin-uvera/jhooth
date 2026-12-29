import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { gzip } from 'node:zlib';
import { promisify } from 'node:util';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { added, addStory, AddError, coverOf, goodLies, soundType } from './lib/add.js';
import { countPlay, createDare, dare, DareError } from './lib/dare.js';
import { ask, FamilyError, forget, lend, lent, speakAs, sweep } from './lib/family.js';
import { claimQuestion, correctionIn, missedSoFar, newRound, pickLies, pickRecall, repeatsLie, reveal, settle, targetOf, wordOnlyJudge, LIES_PER_ROUND } from './lib/game.js';
import * as sarvam from './lib/sarvam.js';
import { spend } from './lib/store.js';

const root = fileURLToPath(new URL('.', import.meta.url));
if (existsSync(join(root, '.env'))) process.loadEnvFile(join(root, '.env'));
const json = (f) => JSON.parse(readFileSync(join(root, 'content', f), 'utf8'));
// A draft waits until a native speaker has checked it.
const stories = json('stories.json').filter((s) => !s.draft), reactions = json('reactions.json'), books = json('books.json');

// ponytail: rounds and limits live in memory, so run one server process. Use Redis if it must scale.
const rounds = new Map();
const ROUND_MS = 20 * 60_000, MIC_MS = 8 * 60_000, MAX_OBJECTIONS = 15;
const hits = new Map();
setInterval(() => {
  const now = Date.now();
  for (const [id, r] of rounds) if (now - r.born > ROUND_MS) rounds.delete(id);
  for (const [k, v] of hits) if (now > v.until) hits.delete(k);
}, 60_000).unref();

function allow(name, who, max, ms) {
  const k = `${name}|${who}`, now = Date.now();
  let h = hits.get(k);
  if (!h || now > h.until) hits.set(k, h = { n: 0, until: now + ms });
  return ++h.n <= max;
}
const ipOf = (req) => (process.env.TRUST_PROXY === '1' && (req.headers['x-real-ip'] ?? req.headers['x-forwarded-for']?.split(',').pop().trim())) || req.socket.remoteAddress;
const warn = (what, e) => console.warn(`${what}: ${e.message}${e.detail ? ` ${e.detail}` : ''}`);
class Bad extends Error { constructor(status, msg) { super(msg); this.status = status; } }

async function body(req) {
  req.setEncoding('utf8'); // a Hindi letter can be split between two chunks
  let s = '';
  for await (const c of req) { s += c; if (s.length > 4000) throw new Bad(413, 'Too much text'); }
  try { return JSON.parse(s || '{}') ?? {}; } catch { throw new Bad(400, 'Not valid JSON'); }
}

/** New lies are written while the player reads. Falls back to the prepared ones on any problem. */
async function chooseLies(story, fresh, family) {
  const prepared = pickLies(story.lies);
  if (!fresh || !sarvam.hasKey()) return { lies: prepared, source: 'prepared' };
  try {
    const lies = pickLies(await goodLies(story));
    const voice = reactions[story.lang].voice;
    if (!family) await Promise.all(lies.map((l) => sarvam.speak({ text: l.text, tone: story.lines[l.line].tone }, story.lang, voice)));
    return { lies, source: 'fresh' };
  } catch (e) { warn('Fresh lies failed, using prepared ones', e); return { lies: prepared, source: 'prepared' }; }
}

const find = async (id) => stories.find((s) => s.id === id) ?? await added(String(id));

/** The ten-second taste: one line, from the Hindi and English tales. The first is always a lie in English, later ones may be true. */
function quickRound(first) {
  const any = (list) => list[Math.floor(Math.random() * list.length)];
  const story = any(first ? stories.filter((s) => s.lang === 'en-IN') : stories.filter((s) => /^(hi|en)-/.test(s.lang)));
  const lie = any(story.lies);
  const one = { ...story, lines: [story.lines[lie.line]] };
  const id = randomUUID();
  rounds.set(id, { born: Date.now(), story: one, round: newRound(one, first || Math.random() < 0.6 ? [{ line: 0, text: lie.text }] : []) });
  return { id, lang: story.lang, page: [one.lines[0].text], story: card(story) };
}

/** The memory check. The page is not sent: the player must remember it. */
function recallRound(story, family) {
  const { at, lies } = pickRecall(story), id = randomUUID();
  const part = { ...story, lines: at.map((i) => story.lines[i]) };
  const entry = { born: Date.now(), story: part, round: newRound(part, lies), family };
  rounds.set(id, entry);
  if (family) rehearse(entry);
  return { id, lang: story.lang, title: story.title, count: at.length, story: card(story) };
}

/** Make the whole tale in the family voice while the player is still reading. */
function rehearse({ story, round, family }) {
  const lines = [...story.lines.map((_, i) => ({ text: round.spoken(i) })), ...Object.values(reactions[story.lang]).filter((l) => l.text)];
  for (const l of lines) speakAs(family, l, story.lang).catch(() => {}); // asked for again, and reported, when it is played
}

async function sendVoice(res, line, lang, family) {
  let audio = null;
  if (family) try { audio = await speakAs(family, line, lang); } catch (e) { warn('Family voice failed, using the narrator', e); }
  if (!audio) try { audio = await sarvam.speak(line, lang, reactions[lang].voice); } catch (e) { warn('Voice failed', e); }
  if (audio) { res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' }); return res.end(audio); }
  send(res, 200, { speak: line.text }); // the browser's own voice reads it, labelled as a stand-in
}
function send(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

const booksFor = (id, credit, next) => [...(credit ? [{ title: credit.title, by: credit.author, link: credit.link }] : []), ...(books[id] ?? next ?? []).map(([slug, title, by]) => ({ title, by, link: `https://storyweaver.org.in/en/stories/${slug}` }))];
const card = ({ id, lang, title, about, lines, credit, cover, next }) => ({ books: booksFor(id, credit, next), id, lang, title, about, count: lines.length, asks: Boolean(reactions[lang].ask), credit, art: id.startsWith('my-') ? (cover ? `/api/cover/${id}` : '/art/book.svg') : `/art/${id.split('-')[0]}.svg` });
const MAX_FILE = 8e6;
async function bytesOf(req) {
  const parts = []; let n = 0;
  for await (const c of req) { parts.push(c); if ((n += c.length) > MAX_FILE) throw new Bad(413, 'That file is over 8 MB. Use a smaller one.'); }
  return Buffer.concat(parts);
}

async function api(req, res, path) {
  const ip = ipOf(req);
  if (path[0] === 'cover' && req.method === 'GET') {
    const story = await added(path[1] ?? '');
    if (!story?.cover) throw new Bad(404, 'No cover');
    res.writeHead(200, { 'Content-Type': story.cover, 'Cache-Control': 'private, max-age=86400' });
    return res.end(await coverOf(story));
  }
  if (path[0] === 'add' && req.method === 'POST') {
    if (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') throw new Bad(403, 'Add stories from the Jhooth page.');
    if (!sarvam.hasKey()) throw new Bad(503, 'Adding stories needs the Sarvam connection, which is off.');
    if (!allow('add', ip, 6, 600_000) || !allow('add', 'everyone', 100, 86_400_000)) throw new Bad(429, 'Too many stories added. Wait a few minutes and try again.');
    const link = new URL(req.url, 'http://x').searchParams.get('link')?.trim().slice(0, 300);
    const raw = await bytesOf(req);
    const isText = req.headers['content-type']?.startsWith('text/plain');
    try { return send(res, 201, card(await addStory({ link, ...(isText ? { text: raw.toString('utf8') } : { file: raw }) }))); }
    catch (e) {
      if (e instanceof AddError) throw new Bad(422, e.message);
      warn('Adding a story failed', e);
      throw new Bad(502, 'The story could not be read just now. Try again in a minute.');
    }
  }
  if (path[0] === 'family') {
    if (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') throw new Bad(403, 'Use the Jhooth page for this.');
    if (path[1] && req.method === 'DELETE') return send(res, 200, { gone: await forget(path[1]) });
    if (path[1] && req.method === 'GET') { const v = await lent(path[1]); if (!v) throw new Bad(404, 'That voice has been deleted.'); return send(res, 200, { until: v.until }); }
    if (!sarvam.hasKey()) throw new Bad(503, 'Family voices need the Sarvam connection, which is off.');
    const q = new URL(req.url, 'http://x').searchParams;
    try {
      if (req.method === 'GET') return send(res, 200, ask(q.get('lang')));
      if (req.method !== 'POST') throw new Bad(405, 'Use POST');
      if (!allow('family', ip, 8, 600_000) || !allow('family', 'everyone', 80, 86_400_000)) throw new Bad(429, 'Too many recordings. Wait a few minutes and try again.');
      return send(res, 201, await lend(q.get('ask'), await bytesOf(req)));
    } catch (e) {
      if (e instanceof Bad) throw e;
      if (e instanceof FamilyError) throw new Bad(422, e.message);
      warn('Family voice failed', e);
      throw new Bad(502, 'The voice could not be copied just now. Try again in a minute.');
    }
  }
  if (path[0] === 'dictate' && req.method === 'POST') {
    if (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') throw new Bad(403, 'Tell stories from the Jhooth page.');
    if (!sarvam.hasKey()) throw new Bad(503, 'Telling a story aloud needs the Sarvam connection, which is off. You can type it.');
    if (!allow('dictate', ip, 20, 600_000) || !allow('dictate', 'everyone', 200, 86_400_000)) throw new Bad(429, 'Too many recordings. Wait a few minutes, or type the story.');
    const sound = await bytesOf(req), type = soundType(sound);
    if (!type) throw new Bad(422, 'That recording could not be read. You can type the story.');
    try { return send(res, 200, { text: await sarvam.dictate(sound, type) }); }
    catch (e) { warn('Dictate failed', e); throw new Bad(502, 'That could not be written down just now. Try again, or type it.'); }
  }
  if (path[0] === 'meaning' && req.method === 'GET') {
    const story = await find(path[1] ?? '');
    if (!story) throw new Bad(404, 'No such story');
    if (!allow('meaning', ip, 30, 600_000)) throw new Bad(429, 'Too many translations. Wait a few minutes and try again.');
    // The jackal tale is told in many languages, and our own English version needs no translator.
    const own = stories.find((s) => s.id === story.id.replace(/-[a-z]{2}$/, '') && s.lang === 'en-IN');
    if (own) return send(res, 200, { text: own.lines.map((l) => l.text).join(' ') });
    let text = null;
    try { text = await sarvam.meaning(story.lines.map((l) => l.text), story.lang); } catch (e) { warn('Translate failed', e); }
    if (!text) throw new Bad(502, 'The English is not available just now.');
    return send(res, 200, { text, ai: true });
  }
  if (req.method === 'GET' && path[0] === 'stories') {
    const mine = await Promise.all((new URL(req.url, 'http://x').searchParams.get('mine') ?? '').split(',').slice(0, 30).map(added));
    return send(res, 200, { live: sarvam.hasKey(), stories: [...stories, ...mine.filter(Boolean)].map(card) });
  }
  if (path[0] === 'reaction' && req.method === 'GET') {
    const line = Object.hasOwn(reactions, path[1]) && Object.hasOwn(reactions[path[1]], path[2]) && reactions[path[1]][path[2]];
    if (!line?.text) throw new Bad(404, 'No such line');
    return sendVoice(res, line, path[1], new URL(req.url, 'http://x').searchParams.get('family'));
  }
  if (path[0] === 'dares' && req.method === 'GET') {
    const mine = (new URL(req.url, 'http://x').searchParams.get('mine') ?? '').split(',').slice(0, 10);
    const list = await Promise.all(mine.map(async (id) => { const d = dare(id); return d && { id, title: (await find(d.storyId))?.title, plays: d.plays, fooled: d.fooled }; }));
    return send(res, 200, { dares: list.filter((d) => d?.title) });
  }
  if (path[0] === 'dares' && req.method === 'POST') {
    if (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') throw new Bad(403, 'Make challenges from the Jhooth page.');
    if (!sarvam.hasKey()) throw new Bad(503, 'Making a challenge needs the Sarvam connection, which is off.');
    const { storyId, lies } = await body(req);
    const story = await find(storyId);
    if (!story) throw new Bad(404, 'No such story');
    if (!allow('dare', ip, 15, 600_000) || !allow('dare', 'everyone', 400, 86_400_000)) throw new Bad(429, 'Too many challenges. Wait a few minutes and try again.');
    try { return send(res, 201, { id: await createDare(story, lies, reactions[story.lang].voice) }); }
    catch (e) {
      if (e instanceof DareError) return send(res, 422, { error: e.message, line: e.line });
      warn('Making a challenge failed', e);
      throw new Bad(502, 'The narrator could not learn your lies just now. Try again in a minute.');
    }
  }
  if (path[0] !== 'rounds') throw new Bad(404, 'Not found');
  if (!path[1]) {
    if (req.method !== 'POST') throw new Bad(405, 'Use POST');
    if (!allow('round', ip, 40, 600_000)) throw new Bad(429, 'Too many rounds. Wait a few minutes and try again.');
    const { storyId, fresh, quick, recall, dare: dareId, family: lender } = await body(req);
    if (quick) return send(res, 201, quickRound(quick === 1));
    const trap = dareId === undefined ? null : dare(String(dareId));
    if (dareId !== undefined && !trap) throw new Bad(404, 'This challenge is not here any more. Choose a tale below.');
    const story = await find(trap?.storyId ?? storyId);
    if (!story) throw new Bad(404, 'No such story');
    const family = !trap && lender && await lent(String(lender)) ? String(lender) : null;
    if (recall === true) return send(res, 201, recallRound(story, family));
    const id = randomUUID();
    const useFresh = !trap && fresh === true && allow('fresh', ip, 8, 600_000) && allow('fresh', 'everyone', 300, 86_400_000);
    const entry = { born: Date.now(), story, round: null, family, dare: trap && dareId };
    entry.ready = (trap ? Promise.resolve({ lies: trap.lies, source: 'friend' }) : chooseLies(story, useFresh, family)).then(({ lies, source }) => { entry.round = newRound(story, lies); entry.source = source; if (family) rehearse(entry); });
    rounds.set(id, entry);
    return send(res, 201, { id, lang: story.lang, title: story.title, page: story.lines.map((l) => l.text), lies: LIES_PER_ROUND, story: card(story) });
  }
  const entry = rounds.get(path[1]);
  if (!entry) throw new Bad(404, 'This round has ended. Start a new one.');
  await entry.ready;
  const { round, story } = entry;
  if (req.method === 'GET' && path[2] === 'ready') return send(res, 200, { source: entry.source });
  if (req.method === 'GET' && path[2] === 'voice') {
    const i = Number(path[3]);
    if (!Number.isInteger(i) || !story.lines[i]) throw new Bad(404, 'No such line');
    return sendVoice(res, { text: round.spoken(i), tone: story.lines[i].tone }, story.lang, entry.family);
  }
  if (req.method !== 'POST') throw new Bad(405, 'Use POST');
  const data = await body(req);
  if (path[2] === 'object') {
    const { line, elapsedMs } = data;
    if (!Number.isInteger(line) || !story.lines[line] || !Number.isFinite(elapsedMs)) throw new Bad(400, 'Say which line');
    if (entry.over) throw new Bad(409, 'The envelope is already open.');
    if (round.open !== null) throw new Bad(409, 'Answer "Pakka?" first.');
    if (++round.objections > MAX_OBJECTIONS) throw new Bad(429, 'That is enough objections for one story.');
    round.line = line;
    round.open = targetOf(round, line, elapsedMs);
    round.retried = false;
    round.resume = round.open < line ? line : line + 1;
    return send(res, 200, { ok: true });
  }
  if (path[2] === 'claim') {
    if (round.open === null) throw new Bad(409, 'Call "Jhooth!" first.');
    if (data.withdraw === true) { round.open = null; return send(res, 200, { kind: 'withdraw', resume: round.resume, score: round.score }); }
    const claim = String(data.text ?? '').slice(0, 300), opened = round.open;
    let p = 0, target = opened, judge = 'words';
    if (correctionIn(claim)) {
      const lines = [opened, ...missedSoFar(round, opened, round.line)];
      let odds = lines.map((i) => wordOnlyJudge(round, i, claim));
      if (sarvam.hasKey()) {
        try {
          // One request per line: asked together, a right answer about one lie also raises the odds of the other.
          odds = await Promise.all(lines.map((i) => sarvam.decide({ PLAYER: claim, [`LINE_${i}`]: { PAGE: story.lines[i].text, NARRATOR: round.spoken(i) } }, `Look only at LINE_${i} and PLAYER. ${claimQuestion(round, i)}`)));
          judge = 'prism';
        } catch (e) { warn('Prism failed, comparing words instead', e); }
      }
      odds = odds.map((o, k) => (repeatsLie(round, lines[k], claim) ? 0 : o));
      p = odds[0];
      // People often object a line late. If the correction fits an earlier lie, that is the one they caught.
      const best = odds.indexOf(Math.max(...odds.slice(1)), 1);
      const fits = round.planted.has(opened) && !round.caught.has(opened) && p >= 0.65;
      if (!fits && best > 0 && odds[best] >= 0.65) { target = lines[best]; p = odds[best]; }
    }
    if (round.open !== opened) throw new Bad(409, 'Already settled.');
    if (target !== opened) round.resume = round.line; // the line they interrupted is read again
    const verdict = settle(round, target, claim, p);
    return send(res, 200, { ...verdict, heard: claim, judge, resume: round.resume, score: round.score });
  }
  if (path[2] === 'finish') {
    const lies = reveal(round);
    if (entry.dare && !entry.over) countPlay(entry.dare, lies.some((l) => !l.caught));
    entry.over = true;
    return send(res, 200, { lies, score: round.score });
  }
  throw new Bad(404, 'Not found');
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png' };
const SAFE = {
  'Content-Security-Policy': "default-src 'self'; media-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Permissions-Policy': 'microphone=(self), camera=(), geolocation=()',
};
export const server = createServer(async (req, res) => {
  for (const [k, v] of Object.entries(SAFE)) res.setHeader(k, v);
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (path.startsWith('/api/')) return await api(req, res, path.slice(5).split('/'));
    const file = normalize(join(root, 'public', path === '/' ? 'index.html' : path));
    if (!file.startsWith(join(root, 'public')) || !TYPES[extname(file)]) throw new Bad(404, 'Not found');
    const data = await readFile(file).catch(() => { throw new Bad(404, 'Not found'); });
    const zip = /\.(html|css|js|svg)$/.test(file) && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '');
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)], Vary: 'Accept-Encoding', ...(zip && { 'Content-Encoding': 'gzip' }) });
    res.end(zip ? await promisify(gzip)(data) : data);
  } catch (e) {
    const status = e instanceof Bad ? e.status : e instanceof URIError ? 400 : 500;
    if (status === 500) console.error(e);
    if (!res.headersSent) send(res, status, { error: status === 500 ? 'Something broke on the server. Try again.' : e.message });
    else res.end();
  }
});

// Microphone relay: browser PCM -> Saaras Realtime -> transcripts. No audio is stored.
const wss = new WebSocketServer({ noServer: true, maxPayload: 16_000 });
server.on('upgrade', (req, socket, head) => {
  const deny = (s) => { socket.write(`HTTP/1.1 ${s}\r\nConnection: close\r\n\r\n`); socket.destroy(); };
  let url, sameSite = false;
  try { url = new URL(req.url, 'http://x'); sameSite = new URL(req.headers.origin).host === req.headers.host; } catch { /* denied below */ }
  const entry = url?.pathname === '/mic' && rounds.get(url.searchParams.get('round'));
  if (!sameSite || !entry) return deny('403 Forbidden');
  if (!sarvam.hasKey()) return deny('503 Service Unavailable');
  if (entry.mic || !allow('mic', ipOf(req), 30, 600_000) || !allow('mic', 'everyone', 1000, 86_400_000)) return deny('429 Too Many Requests');
  entry.mic = true;
  wss.handleUpgrade(req, socket, head, (client) => relay(client, entry));
});
function relay(client, entry) {
  const names = [...new Set(entry.story.lines.flatMap((l) => l.text.match(/[\p{L}\p{M}]{4,}/gu) ?? []))].slice(0, 44);
  const up = sarvam.listen(entry.story.lang, ['झूठ', 'jhooth', 'पक्का', ...[reactions[entry.story.lang].call ?? []].flat(), ...names]);
  const close = () => { entry.mic = false; clearTimeout(timer); clearInterval(meter); client.close(); if (up.readyState === up.CONNECTING) up.terminate(); else up.close(); };
  const timer = setTimeout(close, MIC_MS);
  const minute = () => { if (sarvam.hasKey()) spend(0.5); else close(); };
  const meter = setInterval(minute, 60_000);
  minute();
  const tell = (m) => client.readyState === client.OPEN && client.send(JSON.stringify(m));
  client.on('message', (pcm, binary) => {
    if (binary && up.readyState === up.OPEN) up.send(JSON.stringify({ event: 'audio_input', audio: pcm.toString('base64') }));
  });
  up.on('open', () => tell({ type: 'ready' }));
  up.on('message', (raw) => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.event === 'transcript.partial' || m.event === 'transcript.final') tell({ type: m.event.slice(11), text: String(m.text ?? '') });
    else if (m.event === 'error') console.warn(`Saaras: ${m.code} ${m.message}`);
  });
  up.on('error', (e) => { warn('Saaras connection', e); close(); });
  up.on('close', close); client.on('close', close); client.on('error', close);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  sweep();
  setInterval(sweep, 600_000).unref();
  const port = Number(process.env.PORT) || 3000;
  server.listen(port, () => console.log(`Jhooth: http://localhost:${port}  (${sarvam.hasKey() ? 'Sarvam key found' : 'no Sarvam key: browser voice, tap and type only'})`));
}
