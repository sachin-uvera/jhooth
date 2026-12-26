import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const dir = process.env.RAILWAY_VOLUME_MOUNT_PATH = mkdtempSync(join(tmpdir(), 'jhooth-'));
process.env.JHOOTH_SARVAM_API_KEY = 'test';

test('the daily limit switches Sarvam off, survives a restart and resets the next day', async () => {
  delete process.env.JHOOTH_DAILY_RUPEES;
  const { spend } = await import('../lib/store.js');
  const { hasKey } = await import('../lib/sarvam.js');
  spend(5);
  assert.equal(hasKey(), true, 'no limit set');
  process.env.JHOOTH_DAILY_RUPEES = '6';
  assert.equal(hasKey(), true);
  spend(1);
  assert.equal(hasKey(), false);
  const file = join(dir, 'data', 'spent.json');
  const again = await import('../lib/store.js?restart');
  assert.equal(again.withinBudget(), false, 'still off after a restart');
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), day: '2000-01-01' }));
  assert.equal((await import('../lib/store.js?tomorrow')).withinBudget(), true);
  process.env.JHOOTH_DAILY_RUPEES = 'lots';
  assert.equal(hasKey(), false, 'a typing mistake must not mean unlimited');
});
