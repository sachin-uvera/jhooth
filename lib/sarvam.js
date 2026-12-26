// Thin client for the Sarvam APIs (https://docs.sarvam.ai). The key never leaves the server.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import WebSocket from 'ws';

const API = 'https://api.sarvam.ai';
const key = () => process.env.JHOOTH_SARVAM_API_KEY?.trim();
export const hasKey = () => Boolean(key());
const FLASH = 'bulbul:v4-flash';
const narrator = () => process.env.JHOOTH_NARRATOR_MODEL?.trim() || FLASH;

async function post(path, body, timeout) {
  const res = await fetch(API + path, {
    method: 'POST',
    headers: { 'api-subscription-key': key(), 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(timeout),
  });
  if (!res.ok) {
    const err = new Error(`Sarvam ${path} returned ${res.status}`);
    err.status = res.status;
    err.detail = (await res.text()).slice(0, 300);
    throw err;
  }
  return res.json();
}

/** Prism: probability that the answer is yes. */
export async function decide(state, instructions) {
  const r = await post('/v2/systemone', {
    model: 'sarvam-prism', state, questions: { q: { type: 'noul', instructions } },
  }, 6000);
  return r.answers.q.noul;
}

/** Sarvam 105B: propose new one-detail lies for a story. */
export async function writeLies(story) {
  const r = await post('/v2/chat/completions', {
    model: 'sarvam-105b', temperature: 0.9, max_tokens: 1200, reasoning_effort: null,
    messages: [
      { role: 'system', content: 'You help run a memory game for all ages. A player reads a folk tale, then a narrator reads it back with small lies. Rewrite chosen lines so that exactly ONE concrete detail is false: who, what, where, when, how many, or why. Keep the language, script, length and every other word the same. The change must clearly contradict the original and still sound believable. Never add violence, religion, caste, politics or real people. Never use the words lie or झूठ.' },
      { role: 'user', content: `Lines:\n${story.lines.map((l, i) => `${i}: ${l.text}`).join('\n')}\n\nGive 6 lies, each on a different line.` },
    ],
    response_format: { type: 'json_schema', json_schema: { name: 'lies', strict: true, schema: {
      type: 'object', additionalProperties: false, required: ['lies'], properties: { lies: { type: 'array', items: {
        type: 'object', additionalProperties: false, required: ['line', 'text'],
        properties: { line: { type: 'integer' }, text: { type: 'string' } } } } } } } },
  }, 20000);
  return JSON.parse(r.choices[0].message.content).lies;
}

/** Bulbul. Returns mp3 bytes from the shipped audio, the cache, or the API. Null without a key. */
export async function speak({ text, tone }, lang, voice) {
  const name = createHash('sha256').update(`${voice}|${tone ?? ''}|${text}`).digest('hex').slice(0, 24) + '.mp3';
  for (const dir of ['audio', '.cache']) {
    try { return await readFile(new URL(`../${dir}/${name}`, import.meta.url)); } catch { /* not there */ }
  }
  if (!hasKey()) return null;
  const model = narrator();
  const r = await post('/text-to-speech', {
    text: tone && model !== FLASH ? `<${tone}>${text}` : text,
    language_code: lang, model, speaker: voice, output_audio_codec: 'mp3', speech_sample_rate: 24000,
  }, 90000);
  const audio = Buffer.from(r.audios[0], 'base64');
  await mkdir(new URL('../.cache/', import.meta.url), { recursive: true });
  await writeFile(new URL(`../.cache/${name}`, import.meta.url), audio);
  return audio;
}

/** Saaras Realtime: 16 kHz mono PCM in, transcripts out. */
export function listen(lang, keyterms) {
  const q = new URLSearchParams({
    language_code: lang, model: 'saaras:v4', stream_type: 'fast', mode: 'transcribe',
    silence_duration_ms: '700', min_speech_duration_ms: '150', keyterms: JSON.stringify(keyterms),
  });
  return new WebSocket(`${API.replace('https', 'wss')}/speech-to-text-realtime/ws?${q}`, {
    headers: { 'api-subscription-key': key() }, handshakeTimeout: 8000,
  });
}
