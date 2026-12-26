// Records every fixed line once into audio/, so playing costs almost nothing.
// node scripts/build-audio.js         counts characters only
// node scripts/build-audio.js --go    records what is missing (uses Sarvam credits)
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
process.loadEnvFile(new URL('../.env', import.meta.url));
const { clipName, speak, hasKey } = await import('../lib/sarvam.js');
const read = (f) => JSON.parse(readFileSync(new URL(`../content/${f}`, import.meta.url), 'utf8'));
const reactions = read('reactions.json');
const jobs = [];
const stories = read('stories.json').filter((s) => !s.draft);
for (const s of stories) {
  for (const l of s.lines) jobs.push([l, s.lang]);
  for (const l of s.lies) jobs.push([{ text: l.text, tone: s.lines[l.line].tone }, s.lang]);
}
for (const [lang, r] of Object.entries(reactions)) if (stories.some((s) => s.lang === lang)) for (const l of Object.values(r)) if (l.text) jobs.push([l, lang]);
console.log(`${jobs.length} clips, ${jobs.reduce((n, [l]) => n + l.text.length, 0)} characters`);
if (process.argv.includes('--go')) {
  if (!hasKey()) throw new Error('Add JHOOTH_SARVAM_API_KEY to .env first');
  const out = new URL('../audio/', import.meta.url);
  await mkdir(out, { recursive: true });
  let failed = 0;
  const queue = [...jobs];
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let j; (j = queue.shift());) {
      const voice = reactions[j[1]].voice;
      try { await writeFile(new URL(clipName(j[0], voice), out), await speak(j[0], j[1], voice)); process.stdout.write('.'); }
      catch (e) { failed++; console.error(`\n${e.message} ${e.detail ?? ''}\n  ${j[0].text}`); if ([402, 403, 422].includes(e.status)) queue.length = 0; }
    }
  }));
  console.log(`\n${failed} failed, ${(await readdir(out)).length} files in audio/`);
  process.exitCode = failed ? 1 : 0;
}
