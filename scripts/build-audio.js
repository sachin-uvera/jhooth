// Records every fixed line once into audio/, so playing costs almost nothing.
// node scripts/build-audio.js         counts characters only
// node scripts/build-audio.js --go    records what is missing (uses Sarvam credits)
import { cp, readdir } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
process.loadEnvFile(new URL('../.env', import.meta.url));
const { speak, hasKey } = await import('../lib/sarvam.js');
const read = (f) => JSON.parse(readFileSync(new URL(`../content/${f}`, import.meta.url), 'utf8'));
const reactions = read('reactions.json');
const jobs = [];
for (const s of read('stories.json')) {
  for (const l of s.lines) jobs.push([l, s.lang]);
  for (const l of s.lies) jobs.push([{ text: l.text, tone: s.lines[l.line].tone }, s.lang]);
}
for (const [lang, r] of Object.entries(reactions)) for (const l of Object.values(r)) if (l.text) jobs.push([l, lang]);
console.log(`${jobs.length} clips, ${jobs.reduce((n, [l]) => n + l.text.length, 0)} characters`);
if (process.argv.includes('--go')) {
  if (!hasKey()) throw new Error('Add JHOOTH_SARVAM_API_KEY to .env first');
  let failed = 0;
  const queue = [...jobs];
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let j; (j = queue.shift());) {
      try { await speak(j[0], j[1], reactions[j[1]].voice); process.stdout.write('.'); }
      catch (e) { failed++; console.error(`\n${e.message} ${e.detail ?? ''}\n  ${j[0].text}`); if ([402, 403, 422].includes(e.status)) queue.length = 0; }
    }
  }));
  await cp(new URL('../.cache/', import.meta.url), new URL('../audio/', import.meta.url), { recursive: true }).catch(() => {});
  console.log(`\n${failed} failed, ${(await readdir(new URL('../audio/', import.meta.url))).length} files in audio/`);
  process.exitCode = failed ? 1 : 0;
}
