// Where files are kept, and the daily spending limit. A host's permanent volume is used when there is one.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const base = process.env.RAILWAY_VOLUME_MOUNT_PATH;
export const folder = (name) => base ? pathToFileURL(join(base, name, '/')) : new URL(`../${name}/`, import.meta.url);

// Amounts are estimates in rupees, rounded up from Sarvam's price list. The day changes at midnight in India.
const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
const file = () => new URL('spent.json', folder('data'));
let spent;
function current() {
  if (!spent) try { spent = JSON.parse(readFileSync(file(), 'utf8')); } catch { spent = {}; }
  if (spent.day !== today() || !Number.isFinite(spent.rupees)) spent = { day: today(), rupees: 0 };
  return spent;
}
/** No limit unless JHOOTH_DAILY_RUPEES is set. A limit that is not a number counts as 0. */
export function withinBudget() {
  const limit = process.env.JHOOTH_DAILY_RUPEES?.trim();
  return !limit || current().rupees < (Number(limit) || 0);
}
export function spend(rupees) {
  current().rupees += rupees;
  try { mkdirSync(folder('data'), { recursive: true }); writeFileSync(file(), JSON.stringify(spent)); }
  catch (e) { console.warn(`Could not save today's spending: ${e.message}`); }
}
