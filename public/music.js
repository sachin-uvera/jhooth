// The landing-page tune: a sneaky little loop, written here as notes and played by the browser.
const BEAT = 60 / 116, BARS = 8, LOOP = BARS * 4 * BEAT, RATE = 32000;
const _ = 0;
const TUNE = [ // eighth notes, one row per bar
  [74, _, 77, 74, 81, _, 77, _], [76, 77, 76, 74, 73, _, 74, _], [79, _, 82, 79, 77, _, 74, _], [76, _, 73, _, 69, _, _, _],
  [74, _, 77, 74, 81, _, 86, _], [84, _, 79, _, 76, 79, 76, _], [77, _, 74, _, 70, 74, 77, _], [76, 73, 76, 79, _, 73, _, _],
];
const CHORDS = [[50, 65, 69], [50, 65, 69], [43, 62, 70], [45, 61, 67], [50, 65, 69], [48, 64, 67], [46, 62, 65], [45, 61, 67]];
const hz = (note) => 440 * 2 ** ((note - 69) / 12);

export async function compose() {
  // Play it twice and loop the second pass, so notes ringing past the end carry over the join.
  const ctx = new OfflineAudioContext(1, Math.ceil(LOOP * 2 * RATE), RATE);
  const out = new GainNode(ctx, { gain: 0.5 });
  out.connect(ctx.destination);
  const hiss = ctx.createBuffer(1, RATE / 4, RATE);
  hiss.getChannelData(0).forEach((v, i, a) => { a[i] = Math.random() * 2 - 1; });
  const env = (t, level, length) => {
    const g = new GainNode(ctx, { gain: 0 });
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(level, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0005, t + length);
    g.connect(out);
    return g;
  };
  const tone = (type, from, to, t, level, length) => {
    const o = new OscillatorNode(ctx, { type, frequency: from });
    if (to !== from) o.frequency.exponentialRampToValueAtTime(to, t + length * 0.5);
    o.frequency.setValueAtTime(from, t);
    o.connect(env(t, level, length)); o.start(t); o.stop(t + length);
  };
  const tick = (t, pitch, level, length) => {
    const n = new AudioBufferSourceNode(ctx, { buffer: hiss }), f = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: pitch, Q: 2 });
    n.connect(f).connect(env(t, level, length)); n.start(t); n.stop(t + length);
  };
  for (let bar = 0; bar < BARS * 2; bar++) {
    const at = (eighth) => (bar * 4 + Math.floor(eighth / 2) + (eighth % 2 ? 0.6 : 0)) * BEAT; // light swing
    const [root, ...chord] = CHORDS[bar % BARS];
    TUNE[bar % BARS].forEach((n, i) => { if (n) { tone('triangle', hz(n), hz(n), at(i), 0.34, 0.42); tone('sine', hz(n + 12), hz(n + 12), at(i), 0.09, 0.2); } });
    [[0, root], [4, root + 7 > 55 ? root - 5 : root + 7]].forEach(([i, n]) => tone('triangle', hz(n), hz(n), at(i), 0.5, 0.4));
    [2, 6].forEach((i) => chord.forEach((n) => tone('triangle', hz(n), hz(n), at(i), 0.13, 0.16)));
    [0, 3, 4].forEach((i) => tone('sine', 150, 62, at(i), 0.42, 0.24)); // low drum
    [2, 6, 7].forEach((i) => tick(at(i), 1900, 0.5, 0.07)); // high drum
    for (let i = 1; i < 8; i += 2) tick(at(i), 7000, 0.16, 0.04); // shaker
  }
  return ctx.startRendering();
}

const MUTED = 'muted';
let ctx, gain, notes, tune, wanted = false, muted = false, paint = () => {};
try { muted = localStorage.getItem(MUTED) === '1'; } catch { /* private window: the choice lasts until the page closes */ }
const audible = () => wanted && !muted && ctx?.state === 'running';

function start() {
  if (!wanted || muted || document.hidden) return;
  if (!ctx) {
    ctx = new AudioContext();
    gain = new GainNode(ctx, { gain: 0 });
    gain.connect(ctx.destination);
    ctx.onstatechange = () => paint(audible());
  }
  ctx.resume(); // must happen inside the tap, so nothing is awaited before it
  gain.gain.cancelScheduledValues(ctx.currentTime);
  gain.gain.setTargetAtTime(0.9, ctx.currentTime, 0.15);
  tune ??= (notes ??= compose()).then((buffer) => {
    const s = new AudioBufferSourceNode(ctx, { buffer, loop: true, loopStart: LOOP, loopEnd: LOOP * 2 });
    s.connect(gain); s.start(0, LOOP);
  });
  paint(audible());
}
function stop() {
  paint(false);
  if (!ctx) return;
  gain.gain.cancelScheduledValues(ctx.currentTime);
  gain.gain.setTargetAtTime(0, ctx.currentTime, 0.06);
  setTimeout(() => { if (!wanted || muted || document.hidden) ctx.suspend(); }, 350);
}
export function music(on) { if (wanted !== on) { wanted = on; on ? start() : stop(); } }

export function musicButton(button) {
  paint = (on) => { button.classList.toggle('off', !on); button.querySelector('span').textContent = on ? 'Mute' : 'Play music'; };
  paint(audible());
  if (!muted) notes ??= compose(); // ready before the first tap
  button.onclick = () => {
    muted = audible();
    try { localStorage.setItem(MUTED, muted ? '1' : '0'); } catch { /* see above */ }
    muted ? stop() : start();
  };
  // Browsers stay silent until the first tap or key press, so start then.
  const wake = (e) => { if (!button.contains(e.target) && !audible()) start(); };
  addEventListener('click', wake);
  addEventListener('keydown', wake);
  document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()));
}
