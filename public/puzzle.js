// The story picture as a jigsaw. Three pieces are missing, one for each lie.
const NS = 'http://www.w3.org/2000/svg', COLS = 9, ROWS = 6, W = 1200 / COLS, H = 800 / ROWS;
const el = (tag, attrs, ...kids) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...kids);
  return e;
};
// Which way each tab points. A fixed pattern, so the cut never changes between screens.
const way = (a, b, c) => ((a * 7 + b * 13 + c * 5) % 3 ? 1 : -1);
const TAB = [[.2, 0, .42, .05, .4, -.04], [.36, -.16, .36, -.25, .5, -.25], [.64, -.25, .64, -.16, .6, -.04], [.58, .05, .8, 0, 1, 0]];
function edge(x1, y1, x2, y2, sign) {
  if (!sign) return `L${x2} ${y2}`;
  const dx = x2 - x1, dy = y2 - y1, at = (t, o) => `${(x1 + dx * t - dy * o * sign).toFixed(1)} ${(y1 + dy * t + dx * o * sign).toFixed(1)}`;
  return TAB.map((p) => `C${at(p[0], p[1])} ${at(p[2], p[3])} ${at(p[4], p[5])}`).join('');
}
function piece(r, c) {
  const x = c * W, y = r * H, X = x + W, Y = y + H;
  return `M${x} ${y}${edge(x, y, X, y, r && way(r, c, 0))}${edge(X, y, X, Y, c < COLS - 1 && way(r, c + 1, 1))}`
    + `${edge(X, Y, x, Y, r < ROWS - 1 && -way(r + 1, c, 0))}${edge(x, Y, x, y, c && -way(r, c, 1))}Z`;
}
const all = Array.from({ length: ROWS * COLS }, (_, i) => piece(Math.floor(i / COLS), i % COLS)).join('');
// Holes sit in the part of the picture that stays visible above the controls.
export const holes = () => (innerWidth < innerHeight ? [[0, 3], [1, 5], [2, 4]] : [[1, 1], [0, 5], [2, 7]]);

let art = '', layer, placed = 0;
const picture = (extra = {}) => el('image', { href: art, width: 1200, height: 800, preserveAspectRatio: 'xMidYMid slice', ...extra });

/** mode: 'whole' shows the full picture; 'playing' blurs it, so it cannot give the answers away. */
export function scene(name, mode, gaps = 3) {
  art = name; placed = 0;
  layer = el('g', {});
  const svg = el('svg', { viewBox: '0 0 1200 800', preserveAspectRatio: 'xMidYMid slice' },
    picture(mode === 'playing' ? { class: 'soft' } : {}),
    el('path', { d: all, class: 'light' }), el('path', { d: all, class: 'cut' }), layer);
  if (mode === 'playing') holes().slice(0, gaps).forEach(([r, c], i) => layer.append(el('path', { d: piece(r, c), class: 'hole', id: `hole${i}` })));
  document.getElementById('puzzle').replaceChildren(svg);
}
/** Drops the next missing piece into place, in focus. */
export function place() {
  const hole = document.getElementById(`hole${placed}`);
  if (!hole) return;
  const id = `clip${placed++}`, d = hole.getAttribute('d');
  hole.replaceWith(el('g', { class: 'drop' }, el('clipPath', { id }, el('path', { d })), picture({ 'clip-path': `url(#${id})` }), el('path', { d, class: 'fitted' })));
}
/** At the end the picture comes into focus. Lies you believed stay as gaps. */
export const focus = () => document.querySelector('#puzzle .soft')?.classList.remove('soft');

/** A small copy of the whole picture for the shelf, with this many pieces missing. */
export const mini = (src, gaps) => el('svg', { viewBox: '0 0 1200 800', 'aria-hidden': 'true' }, el('image', { href: src, width: 1200, height: 800, preserveAspectRatio: 'xMidYMid slice' }),
  el('path', { d: all, class: 'cut' }), ...[[1, 2], [2, 6], [4, 4]].slice(0, gaps).map(([r, c]) => el('path', { d: piece(r, c), class: 'gap' })));

const FACE = { bandar: [604, 430], tenali: [326, 500], jackal: [600, 350], lion: [450, 410] };
/** One jigsaw piece showing the main character of a story. */
export function thumb(name, src) {
  const id = `thumb-${name}`, box = [4 * W - 34, 2 * H - 34, W + 68, H + 68], d = piece(2, 4);
  const img = el('image', { href: src, width: 1200, height: 800, preserveAspectRatio: 'xMidYMid slice', transform: `translate(${4.5 * W} ${2.5 * H}) scale(.42) translate(${(FACE[name] ?? [600, 400]).map((n) => -n).join(' ')})` });
  return el('svg', { viewBox: box.join(' '), 'aria-hidden': 'true' }, el('clipPath', { id }, el('path', { d })), el('g', { 'clip-path': `url(#${id})` }, img), el('path', { d, class: 'fitted' }));
}
