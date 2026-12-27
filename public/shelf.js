// When a finished puzzle loses its pieces. Kept in this browser only: { step, out, due } for each tale.
export const PIECES = 3, DAYS = [1, 3, 7]; // the better you remember, the longer the pieces stay
export const morning = (now, days) => { const d = new Date(now); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + days); return d.getTime(); };
/** The tale was just played, so the page is fresh in mind. */
export const played = (old, now) => { const step = old?.step ?? 0; return { step, out: 0, due: morning(now, DAYS[step]) }; };
export const missing = (item, now) => (now >= item.due ? PIECES : item.out);
/** After a memory check. Nothing changes if no piece was missing: that was practice. */
export function checked(item, right, now) {
  if (!missing(item, now)) return item;
  if (right < PIECES) return { step: 0, out: PIECES - right, due: morning(now, DAYS[0]) };
  const step = now >= item.due ? Math.min(item.step + 1, DAYS.length - 1) : item.step;
  return { step, out: 0, due: morning(now, DAYS[step]) };
}
