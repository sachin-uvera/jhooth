// The home page background: a real 3D jigsaw that slowly takes itself apart and builds the next picture.
import { WebGLRenderer, Scene, PerspectiveCamera, HemisphereLight, DirectionalLight, Mesh, PlaneGeometry, MeshStandardMaterial, Shape, ExtrudeGeometry, CanvasTexture, SRGBColorSpace, RepeatWrapping, Vector3, Color, PCFShadowMap } from 'three';
const COLS = 9, ROWS = 6, W = 12 / COLS, H = 8 / ROWS, THICK = .17, FLY = 5.2, GAP = 1.7, HOLD = 5, SPREAD = 20;
const way = (a, b, c) => ((a * 7 + b * 13 + c * 5) % 3 ? 1 : -1);
const TAB = [[.2, 0, .42, .05, .4, -.04], [.36, -.16, .36, -.25, .5, -.25], [.64, -.25, .64, -.16, .6, -.04], [.58, .05, .8, 0, 1, 0]];
function outline(r, c) {
  const x = c * W, y = r * H, X = x + W, Y = y + H, cx = x + W / 2, cy = y + H / 2, s = new Shape();
  const P = (a, b) => [a - cx, cy - b]; // the drawing's y points down
  s.moveTo(...P(x, y));
  const edge = (x1, y1, x2, y2, sign) => {
    if (!sign) return s.lineTo(...P(x2, y2));
    const dx = x2 - x1, dy = y2 - y1, at = (t, o) => P(x1 + dx * t - dy * o * sign, y1 + dy * t + dx * o * sign);
    for (const p of TAB) s.bezierCurveTo(...at(p[0], p[1]), ...at(p[2], p[3]), ...at(p[4], p[5]));
  };
  edge(x, y, X, y, r && way(r, c, 0)); edge(X, y, X, Y, c < COLS - 1 && way(r, c + 1, 1)); edge(X, Y, x, Y, r < ROWS - 1 && -way(r + 1, c, 0)); edge(x, Y, x, y, c && -way(r, c, 1));
  return s;
}
const clamp = (v) => Math.min(1, Math.max(0, v)), smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const chance = (n) => { const v = Math.sin(n * 127.1 + 11.7) * 43758.5453; return v - Math.floor(v); };

/** Draws pictures[0] whole, then swaps to the next one piece by piece for as long as run(true) holds. onFail: use the flat picture. */
export async function board(canvas, pictures, onFail) {
  const small = innerWidth < 700;
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' });
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = PCFShadowMap;
  const world = new Scene(); world.background = new Color('#1d1466');
  world.add(new HemisphereLight('#ffffff', '#b9b0ff', 1.95));
  const sun = new DirectionalLight('#fff8ec', 2.0); sun.position.set(-5, 6.5, 11); sun.castShadow = true;
  sun.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048); Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 7, bottom: -7, near: 1, far: 26 }); sun.shadow.bias = -.0006; sun.shadow.normalBias = .012; sun.shadow.radius = 5; world.add(sun);
  const table = new Mesh(new PlaneGeometry(60, 40), new MeshStandardMaterial({ color: '#2a1f80', roughness: .95 })); table.receiveShadow = true; world.add(table);
  // A light paper grain, so the print does not look like plastic.
  const g = document.createElement('canvas'); g.width = g.height = 256; const gx = g.getContext('2d'), px = gx.createImageData(256, 256); for (let i = 0; i < px.data.length; i += 4) { const v = 150 + Math.random() * 105; px.data.set([v, v, v, 255], i); } gx.putImageData(px, 0, 0);
  const grain = new CanvasTexture(g); grain.wrapS = grain.wrapT = RepeatWrapping; grain.repeat.set(9, 6);
  const skins = await Promise.all(pictures.map(async (src) => {
    const im = new Image(); im.src = src; await im.decode();
    const c = document.createElement('canvas'); c.width = small ? 1200 : 1800; c.height = c.width / 1.5; c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
    const map = new CanvasTexture(c); map.colorSpace = SRGBColorSpace; map.anisotropy = 8;
    const m = new MeshStandardMaterial({ map, bumpMap: grain, bumpScale: .25, roughness: 1 });
    m.onBeforeCompile = (s) => { // printed on top, grey-brown card on the sides
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vUp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvUp = position.z;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vUp;').replace('#include <map_fragment>', `#include <map_fragment>\ndiffuseColor.rgb = mix(vec3(.50,.40,.29), diffuseColor.rgb, smoothstep(${(THICK - .045).toFixed(3)}, ${(THICK - .02).toFixed(3)}, vUp));`);
    };
    return m;
  }));
  const slots = []; const set = [[], []];
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const x = (c + .5) * W - 6, y = 4 - (r + .5) * H, geo = new ExtrudeGeometry(outline(r, c), { depth: THICK - .06, bevelThickness: .03, bevelSize: .028, bevelOffset: -.034, bevelSegments: 3, curveSegments: small ? 5 : 8 });
    geo.translate(0, 0, .03);
    const p = geo.attributes.position, uv = geo.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + x + 6) / 12, (p.getY(i) + y + 4) / 8);
    slots.push({ x, y, i: r * COLS + c });
    for (const s of set) { const m = new Mesh(geo, skins[0]); m.castShadow = m.receiveShadow = true; m.visible = false; world.add(m); s.push(m); }
  }
  // q = 0 lies in the picture, q = 1 is out of view. First straight up, then away.
  function put(m, s, q, seed) {
    m.visible = q < 1; if (!m.visible) return;
    const side = s.x === 0 ? (seed % 2 ? 1 : -1) : Math.sign(s.x), a = chance(seed * 3 + s.i), b = chance(seed * 5 + s.i + 40), e = smooth(.16, 1, q), up = smooth(0, .3, q);
    m.position.set(s.x + side * e * (10.5 - Math.abs(s.x) * .55), s.y + e * (a * 5 - 2 + s.y * .35), up * (.95 + a * .5) + e * 2.1);
    m.rotation.set((b - .5) * 2.6 * e + up * .16 * (b - .5), side * (.35 + a * 1.35) * e + up * .2 * side, (a - .5) * 2.4 * e);
  }
  const camera = new PerspectiveCamera(28, 1, .1, 80), v = new Vector3();
  function aim(dist, turn) { const tilt = .36; camera.position.set(Math.sin(turn) * dist * Math.cos(tilt), -Math.sin(tilt) * dist, Math.cos(turn) * Math.cos(tilt) * dist); camera.up.set(0, 1, 0); camera.lookAt(0, 0, 0); camera.updateMatrixWorld(); }
  let far = 14;
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight; renderer.setPixelRatio(Math.min(devicePixelRatio, small ? 1.75 : 1.5)); renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    // As far back as possible while the picture still fills the view.
    let lo = 3, hi = 40; for (let k = 0; k < 24; k++) { const d = (lo + hi) / 2; aim(d, 0); const fits = [[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([a, b]) => { v.set(a, b, .5).unproject(camera).sub(camera.position); const t = (THICK - camera.position.z) / v.z; return t > 0 && Math.abs(camera.position.x + v.x * t) < 5.85 && Math.abs(camera.position.y + v.y * t) < 3.9; }); if (fits) lo = d; else hi = d; } far = lo;
  }
  let turn = 0, clock = -1.5, delay = [], still = false, raf = 0, last = 0, late = 0;
  const LENGTH = SPREAD + FLY + GAP + .1, land = (t) => 1 - (1 - t) ** 2.4;
  function plan() { // a slow wave from one corner, with a little disorder
    set[0].forEach((m) => { m.material = skins[turn % skins.length]; }); set[1].forEach((m) => { m.material = skins[(turn + 1) % skins.length]; });
    const [dx, dy] = [[1, .6], [-1, .6], [1, -.6], [-1, -.6]][turn % 4], raw = slots.map((s) => s.x * dx + s.y * dy + (chance(turn * 91 + s.i) - .5) * 5), lo = Math.min(...raw), hi = Math.max(...raw);
    delay = raw.map((n) => (n - lo) / (hi - lo) * SPREAD);
  }
  // set[0] is taken apart while set[1] builds the next picture in the gaps. Below zero the clock is the pause between pictures.
  function frame(dt) {
    if (gaps) return quiz(dt);
    clock += dt;
    if (clock > LENGTH) { turn++; clock = -HOLD; set.push(set.shift()); plan(); still = false; }
    if (still && clock < 0) return;
    slots.forEach((s, i) => { const t = clock - delay[i]; put(set[0][i], s, clamp(t / FLY) ** 1.35, turn * 2); put(set[1][i], s, 1 - land(clamp((t - GAP) / FLY)), turn * 2 + 1); });
    aim(far, Math.sin(clamp(clock / LENGTH) * Math.PI * 2) * .045); renderer.render(world, camera);
    still = clock < 0;
  }
  // The memory check: one picture lies whole except for the gaps, whose pieces fly out now and come back one by one.
  let gaps = null;
  function lose(src, at) {
    if (!src && !gaps) return false;
    const k = pictures.indexOf(src);
    gaps = null; still = false; plan();
    if (k < 0) return false;
    set[0].forEach((m) => { m.material = skins[k]; }); set[1].forEach((m) => { m.visible = false; });
    gaps = at.map(([r, c], n) => ({ i: r * COLS + c, t: -.6 - n * .4, back: false }));
    return true;
  }
  const fix = (n) => { if (gaps?.[n]) { Object.assign(gaps[n], { t: 0, back: true }); still = false; } };
  function quiz(dt) {
    if (still) return;
    for (const g of gaps) g.t += dt;
    slots.forEach((s, i) => { const g = gaps.find((x) => x.i === i), t = g && clamp(g.t / 2.2); put(set[0][i], s, !g ? 0 : g.back ? 1 - land(t) : t ** 1.35, 2); });
    aim(far, 0); renderer.render(world, camera);
    still = gaps.every((g) => g.t > 2.2);
  }
  function go(now) {
    raf = requestAnimationFrame(go); const dt = last && (now - last) / 1000; last = now;
    late = Math.max(0, late + (dt > .055 && dt < 1 ? 1 : -1));
    if (late > 30) return giveUp(); // under 18 frames a second for a while: a still picture is better, and the page stays quick
    frame(Math.min(.05, dt));
  }
  const run = (on) => { cancelAnimationFrame(raf); raf = last = 0; if (on) raf = requestAnimationFrame(go); };
  const giveUp = () => { run(false); observer.disconnect(); renderer.dispose(); onFail(); };
  const observer = new ResizeObserver(() => { if (canvas.clientWidth) { resize(); still = false; frame(0); } });
  canvas.addEventListener('webglcontextlost', giveUp, { once: true });
  plan(); observer.observe(canvas);
  return { run, lose, fix };
}
