import { newEar } from '/ear.js';
import { music, musicButton } from '/music.js';
import { holes, mini, place, scene, thumb } from '/puzzle.js';
import { checked, missing, played } from '/shelf.js';

const $ = (id) => document.getElementById(id);
const SCREENS = ['home', 'add', 'quick', 'lie', 'dare', 'family', 'read', 'recall', 'listen', 'pakka', 'verdict', 'reveal'];
const player = new Audio();
let game = null, stories = [], live = false, mic = null, playToken = 0, lying = false, duel = false;

// The same words as in lib/game.js: a test keeps the two in step.
const CALL = /(झू[ठट]|jh?oo?th?(?![a-z])|\bliar?\b|\blies?\b|ಸುಳ್ಳ|[ಜಝ]ೂ[ಟಠತಥ]|అబద్ధ|అబద్ద|[జఝ]ూ[టఠతథ]|खोट[ंेा]|মিথ্য|[জঝ][ুূ][টঠত]|നുണ|കള്ളം|[ജഝ]ൂ[ടഠതഥ]|பொய்|ஜூ[டத]|ମିଛ|[જઝ][ુૂ][ઠટતથ]|ખોટ[ુાી]|[ଜଝ][ୁୂ][ଟଠତ]|[ਜਝ][ੁੂ][ਟਠਤਥ])/i;
// While someone talks, झूठ is often first heard as जो, जोर, चूट or "Juk". Only trusted while the narrator is on hold for them.
const NEARLY = /(^|\s)([झजच][ूोु]\S*|j[hou]\S*)[\s।.,!]*$/i;
const NOT_A_CLAIM = /^(पक्का|pakka|are you sure|sure|हाँ|हां|haan|yes|yeah|है|hai|\s|[?!।.,])*$/i;

function show(name, focus) {
  for (const s of SCREENS) $(s).hidden = s !== name;
  document.body.dataset.screen = name;
  music(name === 'home' || name === 'add');
  bare(false);
  if (name !== 'recall') board?.lose?.(null);
  table();
  window.scrollTo(0, 0);
  if (focus) $(focus).focus();
}
function notice(text) { $('notice').textContent = text ?? ''; $('notice').hidden = !text; }
async function call(path, data) {
  let res;
  try { res = await fetch(`/api/${path}`, data && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }); }
  catch { throw new Error('No connection. Check your internet, then try again.'); }
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(out.error ?? 'Something went wrong. Try again.'), { line: out.line });
  return out;
}
const guard = (fn) => async (...a) => { try { notice(); await fn(...a); } catch (e) { notice(e.message); } };

/* ---- Voice out ---- */
// Resolves true when finished, false when interrupted.
async function say(path, lang) {
  const token = ++playToken;
  let res;
  // Only the tales are told in the family voice, not a friend's challenge or the ten-second game.
  if (family && game?.lent && path.startsWith('reaction/')) path += `?family=${family.id}`;
  try { res = await fetch(`/api/${path}`); } catch { throw new Error('No connection. Check your internet, then try again.'); }
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'The narrator lost their voice. Try again.');
  if (token !== playToken) return false;
  if (res.headers.get('content-type').startsWith('audio/')) {
    const url = URL.createObjectURL(await res.blob());
    if (token !== playToken) return false;
    try {
      while (hold) await new Promise((r) => setTimeout(r, 50));
      if (token !== playToken) return false;
      player.src = url;
      if (game) game.lineStart = performance.now();
      await player.play();
      await new Promise((done, fail) => {
        stopClip = player.onended = done;
        player.onpause = () => { if (!hold) done(); };
        player.onerror = () => fail(new Error('This clip would not play. Try again.'));
      });
    } catch (e) { if (token === playToken) throw e; }
    finally { URL.revokeObjectURL(url); }
  } else {
    const { speak } = await res.json();
    if (token !== playToken) return false;
    if (game) game.lineStart = performance.now();
    await browserVoice(speak, lang);
  }
  return token === playToken;
}
function browserVoice(text, lang) {
  notice('Stand-in voice: your browser is reading this, not the Sarvam narrator.');
  return new Promise((done) => {
    const ms = 1200 + text.length * 75;
    const synth = window.speechSynthesis;
    const voice = synth?.getVoices().find((v) => v.lang.replace('_', '-').startsWith(lang.slice(0, 2)));
    game.stopVoice = done;
    if (!voice) { $('state').textContent = `“${text}”`; return setTimeout(done, ms); }
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice; u.lang = voice.lang; u.onend = u.onerror = done;
    synth.speak(u);
    setTimeout(done, ms * 3); // some browsers never fire onend
  });
}
let stopClip;
function hush() { playToken++; hold = null; player.pause(); stopClip?.(); window.speechSynthesis?.cancel(); game?.stopVoice?.(); }

// iPhones only allow sound that starts inside a tap, so play a moment of silence there.
function unlockSound() {
  const wav = new Uint8Array(46);
  wav.set([82, 73, 70, 70, 38, 0, 0, 0, 87, 65, 86, 69, 102, 109, 116, 32, 16, 0, 0, 0, 1, 0, 1, 0, 64, 31, 0, 0, 128, 62, 0, 0, 2, 0, 16, 0, 100, 97, 116, 97, 2]);
  player.src = URL.createObjectURL(new Blob([wav], { type: 'audio/wav' }));
  player.play().catch(() => {});
}

/* ---- Microphone ---- */
async function openMic() {
  if (!live) throw new Error('Voice mode needs the Sarvam connection, which is off. You can still tap and type.');
  if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) throw new Error('This browser cannot share its microphone here. You can still tap and type.');
  let stream;
  // No automatic gain: it lifts a faint narrator until it is as loud as a shout.
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false, channelCount: 1 } }); }
  catch { throw new Error('The microphone is blocked. Allow it in your browser settings, or tap and type.'); }
  const m = { stream };
  try {
    m.ctx = new AudioContext({ sampleRate: 16000 });
    await m.ctx.audioWorklet.addModule('/mic.js');
    const node = new AudioWorkletNode(m.ctx, 'mic', { numberOfOutputs: 0 });
    m.ctx.createMediaStreamSource(stream).connect(node);
    m.ws = new WebSocket(`${location.origin.replace('http', 'ws')}/mic?round=${game.id}`);
    m.ws.binaryType = 'arraybuffer';
    node.port.onmessage = ({ data }) => {
      // Silence while the narrator asks the question, or it would be taken for the answer.
      if (m.ws.readyState === WebSocket.OPEN) m.ws.send(deaf ? new ArrayBuffer(data.pcm.byteLength) : data.pcm);
      listenFor(data.level);
    };
    m.ws.onmessage = ({ data }) => heard(JSON.parse(data));
    await new Promise((ok, no) => {
      const t = setTimeout(no, 9000);
      m.ws.addEventListener('message', () => { clearTimeout(t); ok(); }, { once: true });
      m.ws.addEventListener('close', () => { clearTimeout(t); no(); }, { once: true });
    });
    m.ws.onclose = () => { if (mic === m) { closeMic(); hint(); sign(); notice('Voice stopped working. Hit the crow instead.'); } };
    mic = m;
  } catch { stop(m); throw new Error('Voice could not connect. You can still tap and type.'); }
}
// The narrator stops the moment someone speaks up, because "Jhooth!" is hard to recognise under another voice.
let hold = null, ear = newEar(), deaf = false, spokeAt = 0;
function listenFor(level) {
  const now = performance.now();
  if (hold) {
    if (level > hold.bar) hold.until = Math.min(now + 1500, hold.since + 5000);
    else if (now > hold.until) release();
    return;
  }
  if (game?.phase === 'pakka') {
    if (level > 0.02) spokeAt = now;
    $('sign').style.setProperty('--level', deaf ? 0 : Math.min(1, level * 8).toFixed(2));
  }
  if (game?.phase !== 'listening') return ear.rest();
  const bar = ear.hears(level, !player.paused);
  if (!bar) return;
  hold = { bar, since: now, until: now + 1500, resume: !player.paused, elapsedMs: now - 300 - game.lineStart, said: $('state').textContent };
  $('state').textContent = 'I heard you…';
  player.pause();
}
function release() {
  const h = hold;
  hold = null;
  ear.wrong();
  $('state').textContent = h.said;
  if (h.resume) player.play().catch(() => stopClip?.());
}
function stop(m) { m.stream?.getTracks().forEach((t) => t.stop()); m.ctx?.close(); m.ws?.close(); }
function closeMic() { const m = mic; mic = null; if (hold) release(); if (m) stop(m); }
// A microphone near a speaker also hears the narrator, so a word that is on the page is not a call.
// Nor is one that ends someone's own sentence: जो is a common word. After the narrator's words, it can be a shout.
const wordsOf = (s) => s.toLowerCase().split(/[\s।.,!?"'“”‘’;:-]+/).filter(Boolean);
function nearly(text) {
  const before = wordsOf(text).slice(0, -1);
  if (before.length > 1 && !game.words.has(before.at(-1))) return false;
  const word = text.match(NEARLY)?.[2].replace(/[।.,!]+$/, '').toLowerCase();
  return !!word && !game.alike.some((w) => w.startsWith(word));
}
function heard({ type, text }) {
  if (!text || !game) return;
  if (game.phase === 'listening') {
    if (CALL.test(text) || (hold && nearly(text))) return object();
    if (hold && type === 'final') return release();
  }
  if (game.phase === 'pakka') {
    // Just after a call, words before "Jhooth!" may be the narrator, heard through the speaker.
    const at = text.search(CALL), early = performance.now() - game.calledAt < 1500;
    if (at < 0 && early) return;
    const tidy = (s) => s.replace(new RegExp(CALL, 'gi'), '').replace(/^[\s!।,.?]+|[\s!।,.?]+$/g, '');
    const claim = (at < 0 ? '' : tidy(text.slice(at))) || (early ? '' : tidy(text));
    if (NOT_A_CLAIM.test(claim) || claim.split(/\s+/).every((w) => NEARLY.test(w))) return;
    game.answering = true;
    if (type !== 'final') return;
    if (deaf) hush();
    $('claim').value = claim;
    $('heard').textContent = 'That is what I heard. Fix it if I got it wrong.';
  }
}

/* ---- The game ---- */
async function choose(story, dare) {
  const fresh = $('fresh').checked;
  music(false);
  const r = await call('rounds', dare ? { dare } : { storyId: story.id, fresh, family: family?.id }).catch((e) => { music(['home', 'add'].includes(document.body.dataset.screen)); throw e; });
  ear = newEar();
  story = r.story;
  game = { ...r, dare, lent: !dare, line: 0, phase: 'reading', lineStart: 0, race: duel && { Red: 0, Green: 0 }, by: {} };
  document.body.classList.toggle('duel', duel);
  $('duelNote').hidden = !duel;
  $('voiceNote').hidden = !live || duel;
  $('tap').textContent = duel ? 'Start the race' : 'Play by tapping';
  $('title').textContent = r.title;
  $('title').lang = $('page').lang = r.lang.slice(0, 2);
  $('page').replaceChildren(...r.page.map((t) => Object.assign(document.createElement('p'), { textContent: t })));
  $('meaning').hidden = !live || r.lang === 'en-IN';
  $('beads').replaceChildren(...r.page.map(() => document.createElement('i')));
  $('dared').hidden = !dare;
  $('voice').hidden = !live || duel; // the microphone can't tell who shouted
  $('tap').classList.toggle('main', !live || duel);
  score({ you: 0, narrator: 0 });
  credit(story.credit);
  scene(story.art, 'whole');
  show('read', 'title');
}
$('meaning').onclick = guard(async () => {
  const g = game;
  $('meaning').disabled = true;
  try {
    const { text, ai } = await call(`meaning/${g.story.id}`);
    if (game !== g || !g.page) return; // the page has closed
    $('page').append(Object.assign(document.createElement('p'), { id: 'english', lang: 'en', textContent: text }));
    if (ai) $('page').append(Object.assign(document.createElement('p'), { className: 'small', lang: 'en', textContent: 'Translated by AI. If it differs from the page, the page is right.' }));
    $('meaning').hidden = true;
  } finally { $('meaning').disabled = false; }
});
async function begin(withVoice) {
  const buttons = [$('voice'), $('tap')];
  buttons.forEach((b) => { b.disabled = true; });
  unlockSound();
  let problem;
  try {
    if (withVoice) await openMic().catch((e) => { problem = e.message; });
    // The page is forgotten so nobody can peek. Only its separate words are kept, to tell the narrator from a shout.
    game.words = new Set(wordsOf(game.page.join(' ')));
    game.alike = [...game.words].filter((w) => NEARLY.test(w));
    delete game.page;
    $('page').replaceChildren();
    scene(game.story.art, 'playing');
    show('listen');
    $('state').textContent = $('fresh').checked ? 'Writing new lies…' : 'The narrator clears their throat…';
    await call(`rounds/${game.id}/ready`);
    hint();
    if (problem) notice(problem);
  } finally { buttons.forEach((b) => { b.disabled = false; }); }
  await narrate(0);
}
function hint() { $('hint').textContent = game.race ? matchMedia('(hover: hover)').matches ? 'Red: press A. Green: press L. Or tap your crow.' : 'Red’s crow. Tap first, and you must answer.' : mic ? 'Shout “Jhooth!” or hit the crow.' : matchMedia('(hover: hover)').matches ? 'Hit the crow, or press the space bar.' : 'Heard a lie? Tap the crow.'; }
const tally = () => `Red ${game.race.Red}, Green ${game.race.Green}`;
function score(s) { $('score').textContent = game.race ? tally() : `You ${s.you}, narrator ${s.narrator}`; }
function beads() {
  [...$('beads').children].forEach((b, i) => { b.className = i < game.line ? 'done' : i === game.line ? 'now' : ''; });
}
async function narrate(from) {
  const g = game;
  g.phase = 'listening';
  g.ended = false;
  $('open').hidden = true;
  show('listen');
  $('state').textContent = 'Listen carefully.';
  for (g.line = from; g.line < g.story.count; g.line++) {
    beads();
    g.lineStart = performance.now();
    if (!await say(`rounds/${g.id}/voice/${g.line}`, g.lang)) return;
  }
  await ending();
}
// The player opens the envelope. Until then they can still object to the last line.
async function ending() {
  const g = game;
  beads();
  g.line = g.story.count - 1;
  g.phase = 'listening';
  g.ended = true;
  $('open').hidden = false;
  const last = 'That was the last line. Was it true?';
  $('state').textContent = last;
  if (!await say(`reaction/${g.lang}/end`, g.lang)) return;
  $('state').textContent = last;
  const token = playToken;
  await new Promise((r) => setTimeout(r, 4000));
  if (token === playToken && mic) { closeMic(); hint(); } // do not keep listening while the envelope waits
}
const object = guard(async (who = 'Red') => {
  if (game?.phase !== 'listening') return;
  game.phase = 'objecting';
  const elapsedMs = game.ended ? 60_000 : hold?.elapsedMs ?? performance.now() - game.lineStart;
  hush();
  game.who = who;
  const crow = $(who === 'Green' ? 'crow2' : 'crow');
  crow.classList.add('bite');
  setTimeout(() => crow.classList.remove('bite'), 400);
  try { await call(`rounds/${game.id}/object`, { line: game.line, elapsedMs }); }
  catch (e) { await narrate(game.line).catch(() => {}); throw e; }
  await new Promise((r) => setTimeout(r, 380));
  $('claim').value = '';
  $('claim').lang = game.lang.slice(0, 2);
  $('heard').textContent = 'Only have a hunch? Leave it empty.';
  asking(false);
  game.asked = false;
  game.calledAt = performance.now();
  game.answering = false;
  game.phase = 'pakka';
  sign();
  show('pakka', mic ? 'pakkaTitle' : 'claim');
  question();
});
// The narrator asks out loud, so people answer out loud. Someone who is already answering is not talked over.
async function question() {
  const g = game, wait = (ms) => new Promise((r) => setTimeout(r, ms));
  if (!g.story.asks) return;
  if (mic) {
    spokeAt = performance.now();
    for (let i = 0; i < 20 && performance.now() - spokeAt < 900; i++) await wait(150);
  }
  if (game !== g || g.phase !== 'pakka' || g.asked || g.answering) return;
  deaf = true;
  sign();
  try { await say(`reaction/${g.lang}/ask`, g.lang); await wait(200); }
  catch { /* the question is on the screen too */ }
  finally { deaf = false; sign(); }
}
// The microphone sign: lit while it listens, a button when the microphone is off.
function sign() {
  const can = live && !game.race && !!navigator.mediaDevices?.getUserMedia;
  $('sign').hidden = !can;
  $('sign').disabled = !!mic;
  $('sign').className = mic && !deaf ? 'on' : '';
  $('signText').textContent = !mic ? 'Tap to say it' : deaf ? 'The narrator is asking…' : 'Listening. Say what the page said.';
  $('claimLabel').textContent = can ? 'Or type it' : 'What did the page say?';
}
$('sign').onclick = guard(async () => {
  $('sign').disabled = true;
  $('signText').textContent = 'Turning the microphone on…';
  try { await openMic(); hint(); } finally { sign(); }
});
// First the answer, then the doubt: "Pakka?" is asked once, after the player has committed.
function asking(sure) {
  $('pakkaTitle').innerHTML = (game.race ? `${game.who}: ` : '') + (sure ? '<span lang="hi">पक्का?</span> Are you sure?' : '<span lang="hi">तो फिर सच क्या है?</span> <br>What really happened?');
  $('claimButtons').hidden = sure;
}
const claim = guard(async (withdraw) => {
  if (game?.phase !== 'pakka') return;
  game.phase = 'judging';
  hush();
  let doubt;
  if (!withdraw && !game.asked) {
    game.asked = true;
    asking(true);
    $('pakkaTitle').focus();
    doubt = say(`reaction/${game.lang}/pakka`, game.lang).catch(() => {});
  }
  let v;
  try { v = await call(`rounds/${game.id}/claim`, withdraw ? { withdraw: true } : { text: $('claim').value }); }
  catch (e) { hush(); asking(false); game.phase = 'pakka'; throw e; }
  await doubt;
  if (v.kind === 'unsure') {
    game.phase = 'pakka';
    asking(false);
    $('heard').textContent = 'I could not tell what you meant. Say the detail that was wrong, then send it again.';
    return $('claim').focus();
  }
  const who = game.who, other = who === 'Red' ? 'Green' : 'Red', lied = v.kind === 'caught' || v.kind === 'half';
  if (game.race) {
    game.race[lied ? who : other] += { caught: 2, half: 1, gloat: 1 }[v.kind] ?? 0;
    if (lied) game.by[v.page] = who;
  }
  score(v.score);
  if (lied) place();
  game.next = v.resume;
  if (v.kind === 'withdraw') {
    show('listen');
    $('state').textContent = 'Lost your nerve?';
    await say(`reaction/${game.lang}/withdraw`, game.lang);
    return proceed();
  }
  const [title, why] = {
    caught: ['Caught! That was a lie.', 'Two points and a puzzle piece, for the catch and the correction.'],
    half: ['Yes, that was a lie.', 'One point and a puzzle piece. Remember the detail next time for two points.'],
    gloat: ['That one was true.', 'The page disagrees with you, so the narrator takes a point.'],
    fair: ['The narrator read that line correctly.', 'Nobody scores.'],
  }[v.kind];
  const raced = game.race && { caught: `Two points for ${who}, for the catch and the correction.`, half: `One point for ${who}. Say what the page said next time for two.`, gloat: `The page disagrees with ${who}, so ${other} takes a point.` }[v.kind];
  $('verdictTitle').textContent = title;
  $('vPage').textContent = v.page; $('vSpoken').textContent = v.spoken; $('vWhy').textContent = raced || why;
  $('verdict').querySelector('dl').lang = game.lang.slice(0, 2);
  $('resume').textContent = game.next < game.story.count ? 'Keep listening' : 'Open the envelope';
  game.phase = 'verdict';
  show('verdict', 'verdictTitle');
  await say(`reaction/${game.lang}/${v.kind}`, game.lang);
});
const proceed = () => (game.next < game.story.count ? narrate(game.next) : ending());
async function finish() {
  const g = game;
  hush();
  closeMic();
  const r = await call(`rounds/${g.id}/finish`, {});
  g.phase = 'over';
  const n = r.lies.filter((l) => l.caught).length;
  $('revealTitle').textContent = n === 3 ? 'You caught all three lies.' : n ? `You caught ${n} of 3 lies.` : 'You believed every lie.';
  $('revealScore').textContent = `You ${r.score.you}, narrator ${r.score.narrator}`;
  if (g.race) {
    const { Red, Green } = g.race;
    $('revealTitle').textContent = Red === Green ? 'It’s a draw.' : `${Red > Green ? 'Red' : 'Green'} wins!`;
    $('revealScore').textContent = tally();
  }
  $('lies').lang = g.lang.slice(0, 2);
  $('lies').replaceChildren(...r.lies.map((l) => {
    const li = document.createElement('li');
    li.className = l.caught ? '' : 'missed';
    const add = (tag, text, lang) => { const e = document.createElement(tag); e.textContent = text; if (lang) e.lang = lang; li.append(e); };
    add('b', g.race ? (g.by[l.page] ? `${g.by[l.page]} caught this` : 'Nobody caught this') : l.caught ? 'You caught this' : 'You believed this', 'en');
    add('span', `Narrator: ${l.spoken}`); add('span', `Page: ${l.page}`);
    return li;
  }));
  $('lieNext').hidden = !live;
  $('again').classList.toggle('main', !live);
  game.caught = n;
  const known = stories.some((s) => s.id === g.story.id);
  if (known) {
    const item = played(shelf()[g.story.id], Date.now());
    keep(g.story.id, item);
    $('laterNote').textContent = `This puzzle is on your shelf now. On ${dayName(item.due)}, three pieces will fall out. Come back and win them from memory.`;
  }
  $('later').hidden = !known;
  $('books').hidden = !g.story.books?.length;
  $('books').querySelector('ul').replaceChildren(...(g.story.books ?? []).map((b) => {
    const li = document.createElement('li');
    li.append(Object.assign(document.createElement('a'), { href: b.link, textContent: b.title, lang: g.lang.slice(0, 2), target: '_blank', rel: 'noopener noreferrer' }), ` by ${b.by}`);
    return li;
  }));
  show('reveal', 'revealTitle');
}

$('voice').onclick = guard(() => begin(true));
$('tap').onclick = guard(() => begin(false));
$('crow').onclick = () => object('Red');
$('crow2').onclick = () => object('Green');
$('claimForm').onsubmit = (e) => { e.preventDefault(); claim(false); };
$('withdraw').onclick = () => claim(true);
$('resume').onclick = guard(() => { if (game.phase === 'verdict') { hush(); return game.next < game.story.count ? proceed() : finish(); } });
$('open').onclick = guard(finish);
$('again').onclick = guard(() => { hush(); return choose(game.story, game.dare); });
$('other').onclick = () => goHome();
addEventListener('keydown', (e) => {
  if (game?.race) { if (game.phase === 'listening' && !e.repeat && (e.code === 'KeyA' || e.code === 'KeyL')) object(e.code === 'KeyA' ? 'Red' : 'Green'); return; }
  if (e.code === 'Space' && game?.phase === 'listening' && !document.activeElement.matches('button')) { e.preventDefault(); object(); }
});
addEventListener('pagehide', closeMic);

async function goHome() {
  hush(); notice(); lying = duel = false;
  $('choose').textContent = 'Choose a tale';
  history.replaceState(null, '', '/');
  if (game) scene(game.story.art, 'whole');
  show('home');
  shelve();
  await traps().catch(() => {});
}

/* ---- The puzzle that forgets ---- */
let unsaved = {}; // a private window still gets a shelf until the page closes
const shelf = () => { try { return JSON.parse(localStorage.getItem('shelf')) ?? unsaved; } catch { return unsaved; } };
function keep(id, item) { unsaved = { ...shelf(), [id]: item }; try { localStorage.setItem('shelf', JSON.stringify(unsaved)); } catch { /* private window */ } }
const pieces = (n) => `${['No', 'One', 'Two', 'Three'][n]} ${n === 1 ? 'piece' : 'pieces'}`;
const dayName = (t) => new Date(t).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
function shelve() {
  const now = Date.now(), items = Object.entries(shelf()).map(([id, item]) => ({ item, story: stories.find((s) => s.id === id) })).filter((x) => x.story)
    .sort((a, b) => missing(b.item, now) - missing(a.item, now) || a.item.due - b.item.due);
  $('shelf').hidden = !items.length;
  $('shelf').querySelector('ul').replaceChildren(...items.map(({ story, item }) => {
    const n = missing(item, now), li = document.createElement('li'), words = document.createElement('div');
    words.append(Object.assign(document.createElement('b'), { textContent: story.title, lang: story.lang.slice(0, 2) }), Object.assign(document.createElement('span'), { textContent: n ? `${pieces(n)} ${n === 1 ? 'has' : 'have'} fallen out` : `Whole until ${dayName(item.due)}` }));
    const b = Object.assign(document.createElement('button'), { className: n ? 'main' : '', textContent: n ? 'Win them back' : 'Test me now', onclick: guard(() => recall(story)) });
    b.setAttribute('aria-label', `${b.textContent}: ${story.title}`);
    li.append(mini(story.art, n), words, b);
    return li;
  }));
}
async function recall(story) {
  hush(); music(false); unlockSound(); lying = duel = false;
  const r = await call('rounds', { storyId: story.id, recall: true, family: family?.id });
  const g = game = { ...r, lent: true, phase: 'recall', line: 0, right: 0, lineStart: 0 };
  scene(story.art, 'playing');
  document.body.classList.toggle('solid', !!(board && moving && board.lose(story.art, holes())));
  document.body.classList.remove('asking');
  $('recallCount').textContent = story.title;
  $('recallCount').lang = $('recallAnswer').querySelector('dl').lang = r.lang.slice(0, 2);
  $('recallTitle').textContent = 'Three pieces fell out.';
  $('recallNote').textContent = 'Win each one back from memory. The page stays shut.';
  $('recallAsk').hidden = $('recallAnswer').hidden = $('recallEnd').hidden = true;
  show('recall', 'recallTitle');
  await new Promise((done) => setTimeout(done, 3600));
  if (game === g) await askLine();
}
async function askLine() {
  const g = game;
  document.body.classList.add('asking');
  $('recallTitle').textContent = 'Is that what the page said?';
  $('recallNote').textContent = `Line ${g.line + 1} of ${g.count}`;
  $('recallAnswer').hidden = true; $('recallAsk').hidden = false;
  g.phase = 'recall';
  $('recallTitle').focus();
  await say(`rounds/${g.id}/voice/${g.line}`, g.lang);
}
const remember = guard(async (saysLie) => {
  const g = game;
  if (g.phase !== 'recall') return;
  g.phase = 'judging';
  hush();
  let v;
  try { await call(`rounds/${g.id}/object`, { line: g.line, elapsedMs: 9999 }); v = await call(`rounds/${g.id}/claim`, {}); }
  catch (e) { g.phase = 'recall'; throw e; }
  const lied = v.kind === 'half', right = lied === saysLie;
  document.body.classList.remove('asking');
  if (right) { board?.fix?.(g.right); place(); g.right++; }
  $('recallTitle').textContent = right ? (lied ? 'Caught! That was a lie.' : 'Right. That one was true.') : lied ? 'You believed a lie.' : 'No, that one was true.';
  $('recallNote').textContent = right ? 'A piece is back in the puzzle.' : 'This piece stays out.';
  $('rPage').textContent = v.page; $('rSpoken').textContent = v.spoken;
  $('recallNext').textContent = g.line + 1 < g.count ? 'Next line' : 'See my puzzle';
  $('recallAsk').hidden = true; $('recallAnswer').hidden = false;
  $('recallTitle').focus();
  if (lied || !right) await say(`reaction/${g.lang}/${lied ? (right ? 'caught' : 'fooled') : 'gloat'}`, g.lang);
});
function remembered() {
  const g = game, before = shelf()[g.story.id] ?? played(undefined, Date.now()), after = checked(before, g.right, Date.now());
  g.phase = 'over';
  keep(g.story.id, after);
  $('recallTitle').textContent = g.right === g.count ? 'You remembered everything.' : `You remembered ${g.right} of ${g.count}.`;
  $('recallNote').textContent = after === before ? `That was practice. The puzzle is whole until ${dayName(after.due)}.`
    : after.out ? `${pieces(after.out)} ${after.out === 1 ? 'is' : 'are'} still missing. Play the tale again, or try once more from memory.` : `The puzzle is whole again, and stays that way until ${dayName(after.due)}.`;
  $('recallAnswer').hidden = true; $('recallEnd').hidden = false;
  $('recallRead').classList.toggle('main', g.right < g.count); $('recallHome').classList.toggle('main', g.right === g.count);
  $('recallTitle').focus();
}
$('recallLie').onclick = () => remember(true);
$('recallTrue').onclick = () => remember(false);
$('recallHear').onclick = guard(() => { hush(); return say(`rounds/${game.id}/voice/${game.line}`, game.lang); });
$('recallNext').onclick = guard(() => { hush(); return ++game.line < game.count ? askLine() : remembered(); });
$('recallRead').onclick = guard(() => choose(game.story));
$('recallHome').onclick = async () => { await goHome(); $('shelfTitle').scrollIntoView({ block: 'center' }); $('shelfTitle').focus(); };
$('testNow').onclick = guard(() => recall(game.story));

/* ---- Ten seconds: one line, one answer ---- */
let tries = 0;
const quick = guard(async () => {
  hush(); music(false); unlockSound(); duel = false;
  const r = await call('rounds', { quick: ++tries });
  const g = game = { ...r, phase: 'quick', lineStart: 0 };
  $('quickTitle').textContent = 'Read this. It vanishes in 4 seconds.';
  $('quickLine').textContent = r.page[0];
  $('quickLine').lang = $('quickAnswer').querySelector('dl').lang = r.lang.slice(0, 2);
  $('quickAsk').hidden = $('quickAnswer').hidden = true;
  $('quickLine').hidden = false;
  scene(r.story.art, 'playing', 1);
  show('quick', 'quickTitle');
  await new Promise((done) => setTimeout(done, 4000));
  if (game !== g) return;
  $('quickLine').textContent = '';
  $('quickTitle').textContent = 'Is the narrator telling the truth?';
  $('quickAsk').hidden = false;
  await say(`rounds/${g.id}/voice/0`, g.lang);
});
const answer = guard(async (saysLie) => {
  const g = game;
  if (g.phase !== 'quick') return;
  g.phase = 'over';
  hush();
  let v;
  try { await call(`rounds/${g.id}/object`, { line: 0, elapsedMs: 9999 }); v = await call(`rounds/${g.id}/claim`, {}); }
  catch (e) { g.phase = 'quick'; throw e; }
  const lied = v.kind === 'half', right = lied === saysLie;
  $('quickTitle').textContent = lied ? (right ? 'Caught! That was a lie.' : 'You believed a lie.') : (right ? 'Right. That one was true.' : 'No, that one was true.');
  $('qPage').textContent = v.page; $('qSpoken').textContent = v.spoken;
  $('quickAsk').hidden = $('quickLine').hidden = true; $('quickAnswer').hidden = false;
  if (right) place();
  $('quickTitle').focus();
  if (lied || !right) await say(`reaction/${g.lang}/${lied ? (right ? 'caught' : 'fooled') : 'gloat'}`, g.lang);
});
$('quickStart').onclick = $('quickMore').onclick = quick;
$('quickLie').onclick = () => answer(true);
$('quickTrue').onclick = () => answer(false);
$('quickTale').onclick = guard(() => { hush(); return choose(game.story); });

/* ---- Now you lie ---- */
const myDares = () => { try { return JSON.parse(localStorage.getItem('dares')) ?? []; } catch { return []; } };
const linkTo = (dare) => `${location.origin}/${dare ? `?dare=${dare}` : ''}`;
async function share(text, url) {
  if (navigator.share) { try { return await navigator.share({ text, url }); } catch (e) { if (e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(`${text} ${url}`); notice('Copied. Paste it into a message to your friend.'); }
  catch { notice(`Copy this link: ${url}`); }
  window.scrollTo(0, 0);
}
const DARE = 'I hid three lies in this story. Can you catch them?';
const changes = () => [...$('lieLines').children].map((t, line) => ({ line, text: t.value.trim() })).filter((l) => l.text !== game.page[l.line]);
function countLies() {
  const n = changes().length;
  [...$('lieLines').children].forEach((t, i) => t.classList.toggle('changed', t.value.trim() !== game.page[i]));
  $('lieCount').textContent = n > 3 ? `${n} lines changed. Put ${n - 3} back.` : `${n} of 3 lies`;
  $('lieSend').disabled = n !== 3;
}
async function lieAbout(story) {
  hush(); music(false); duel = false;
  const r = await call('rounds', { storyId: story.id });
  game = { ...r, phase: 'lying', lineStart: 0 };
  $('lieLines').replaceChildren(...r.page.map((value, i) => {
    const t = Object.assign(document.createElement('textarea'), { value, rows: 3, maxLength: 200, lang: r.lang.slice(0, 2), oninput: countLies });
    t.setAttribute('aria-label', `Line ${i + 1}`);
    return t;
  }));
  countLies();
  scene(r.story.art, 'whole');
  show('lie', 'lieTitle');
}
$('lieForm').onsubmit = async (e) => {
  e.preventDefault();
  const lies = changes();
  if (lies.length !== 3) return;
  $('lieSend').disabled = true;
  $('lieCount').textContent = 'The narrator is rehearsing your lies…';
  try {
    const { id } = await call('dares', { storyId: game.story.id, lies });
    try { localStorage.setItem('dares', JSON.stringify([id, ...myDares()].slice(0, 10))); } catch { /* private window: the link still works */ }
    const preview = await call('rounds', { dare: id });
    game = { ...game, id: preview.id, dare: id, phase: 'dare' };
    $('dareLies').replaceChildren(...lies.map((l) => {
      const b = Object.assign(document.createElement('button'), { type: 'button', textContent: l.text, lang: game.lang.slice(0, 2) });
      b.onclick = guard(() => { hush(); return say(`rounds/${game.id}/voice/${l.line}`, game.lang); });
      return b;
    }));
    $('dareLink').value = linkTo(id);
    show('dare', 'dareTitle');
  } catch (err) {
    countLies();
    $('lieCount').textContent = err.line === undefined ? err.message : `Line ${err.line + 1}: ${err.message}`;
    $('lieLines').children[err.line]?.focus();
  }
};
$('lieBack').onclick = $('dareHome').onclick = () => goHome();
$('dareShare').onclick = () => share(DARE, linkTo(game.dare));
$('dareLink').onfocus = (e) => e.target.select();
$('lieNext').onclick = guard(() => lieAbout(game.story));
$('shareScore').onclick = () => share(game.race ? `We raced to catch the lies in “${game.title}”. ${tally()}. Try it with someone next to you.` : `I caught ${game.caught} of 3 lies in “${game.title}”. Can you do better?`, linkTo(game.dare));
const pickFor = (heading) => { $('choose').textContent = heading; $('choose').scrollIntoView({ block: 'start' }); $('choose').focus(); };
$('lieStart').onclick = () => { lying = true; duel = false; pickFor('Choose a tale to lie about'); };
$('duelStart').onclick = () => { duel = true; lying = false; pickFor('Choose a tale to race on'); };
async function traps() {
  const ids = myDares();
  const { dares } = ids.length ? await call(`dares?mine=${ids.join(',')}`) : { dares: [] };
  $('traps').hidden = !dares.length;
  $('traps').querySelector('ul').replaceChildren(...dares.map((d) => {
    const li = document.createElement('li'), b = Object.assign(document.createElement('button'), { textContent: 'Send again', onclick: () => share(DARE, linkTo(d.id)) });
    b.setAttribute('aria-label', `Send ${d.title} again`);
    li.append(Object.assign(document.createElement('b'), { textContent: d.title }), Object.assign(document.createElement('span'), { textContent: d.plays ? `Played ${d.plays} ${d.plays === 1 ? 'time' : 'times'}, fooled someone ${d.fooled} ${d.fooled === 1 ? 'time' : 'times'}` : 'Nobody has played it yet' }), b);
    return li;
  }));
}

/* ---- A voice from the family ---- */
let family = null, sentence = null, reel = null;
const heardIt = (t) => { $('familyState').textContent = t; };
function borrow(f) {
  family = f;
  try { if (f) localStorage.setItem('family', JSON.stringify(f)); else localStorage.removeItem('family'); } catch { /* private window: it lasts until the page closes */ }
  $('familyOn').hidden = !f;
  $('familyStart').textContent = f ? 'Change the family voice' : 'Use a family voice';
  if (f) $('familyUntil').textContent = `Someone in your family is telling the tales now. Their voice will be deleted on ${dayName(f.until)}, or as soon as you ask.`;
}
async function newSentence() {
  const lang = $('familyHi').checked ? 'hi-IN' : 'en-IN';
  sentence = null;
  const s = await call(`family?lang=${lang}`);
  if (lang !== ($('familyHi').checked ? 'hi-IN' : 'en-IN')) return; // changed while we asked
  sentence = s;
  $('sentence').textContent = s.text;
  $('sentence').lang = lang.slice(0, 2);
}
$('familyStart').onclick = guard(async () => { lying = duel = false; heardIt(''); await newSentence(); show('family', 'familyTitle'); music(false); });
$('familyHi').onchange = $('familyEn').onchange = guard(newSentence);
$('familyBack').onclick = () => { if (reel) { reel.dropped = true; reel.stop(); } return goHome(); };
$('familyDelete').onclick = guard(async () => {
  $('familyDelete').disabled = true;
  try {
    const res = await fetch(`/api/family/${family.id}`, { method: 'DELETE' });
    if (!res.ok) throw new Error('The voice could not be deleted. Try again.');
    const { gone } = await res.json();
    borrow(null);
    notice(gone ? 'The family voice is deleted.' : 'The family voice is switched off. Sarvam did not answer, so we will keep trying to delete its copy.');
  } finally { $('familyDelete').disabled = false; }
});
/** Sarvam's voice copy takes WAV, and browsers record WebM or MP4. */
async function toWav(blob) {
  const { length, sampleRate, ...sound } = await new OfflineAudioContext(1, 1, 24000).decodeAudioData(await blob.arrayBuffer()).then((b) => ({ length: b.length, sampleRate: b.sampleRate, left: b.getChannelData(0) }));
  const v = new DataView(new ArrayBuffer(44 + length * 2)), put = (at, s) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  put(0, 'RIFF'); v.setUint32(4, 36 + length * 2, true); put(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); put(36, 'data'); v.setUint32(40, length * 2, true);
  sound.left.forEach((x, i) => v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x)) * 32767, true));
  return new Blob([v], { type: 'audio/wav' });
}
$('familyRecord').onclick = guard(async () => {
  if (reel) return reel.stop();
  if (!$('familyYes').checked) { heardIt('The person whose voice it is must tick the box first.'); return $('familyYes').focus(); }
  if (!sentence) await newSentence();
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return heardIt('This browser cannot record.');
  let stream;
  $('familyRecord').disabled = true;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false } }); }
  catch { return heardIt('The microphone is blocked. Allow it in your browser settings.'); }
  finally { $('familyRecord').disabled = false; }
  const parts = [], end = Date.now() + 25_000, r = reel = new MediaRecorder(stream), asked = sentence;
  const left = () => { const s = Math.ceil((end - Date.now()) / 1000); if (s <= 0) r.stop(); else $('familyRecord').textContent = `I have read it (${s})`; };
  const clock = setInterval(left, 500), locks = [$('familyHi'), $('familyEn'), $('familyYes')];
  locks.forEach((x) => { x.disabled = true; });
  r.ondataavailable = (e) => parts.push(e.data);
  r.onstop = async () => {
    clearInterval(clock);
    stream.getTracks().forEach((t) => t.stop());
    reel = null;
    $('familyRecord').textContent = 'Record';
    locks.forEach((x) => { x.disabled = false; });
    if (r.dropped) return;
    $('familyRecord').disabled = $('familyBack').disabled = true;
    heardIt('The narrator is learning the voice. This can take half a minute…');
    try {
      const res = await fetch(`/api/family?ask=${asked.ask}`, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: await toWav(new Blob(parts)) }), made = await res.json();
      if (!res.ok) throw new Error(made.error);
      const old = family;
      borrow(made);
      if (old) fetch(`/api/family/${old.id}`, { method: 'DELETE' }).catch(() => {}); // it is deleted after two days in any case
      heardIt('');
      $('familyYes').checked = false;
      await goHome();
      notice('The narrator has the family voice now. Choose a tale.');
    } catch (e) {
      heardIt(e instanceof TypeError ? 'No connection. Check your internet, then try again.' : e.name === 'EncodingError' ? 'That recording could not be used. Try again.' : e.message);
      if (/too old/.test(e.message)) await newSentence().catch(() => {});
    } finally { $('familyRecord').disabled = $('familyBack').disabled = false; }
  };
  r.start();
  left();
  heardIt('Recording. Read the sentence aloud now, in your normal voice.');
});
async function stillLent() {
  let f; try { f = JSON.parse(localStorage.getItem('family')); } catch { /* private window */ }
  borrow(f?.until > Date.now() ? f : null);
  if (family) await call(`family/${family.id}`).catch((e) => { if (/deleted/.test(e.message)) borrow(null); });
}

/* ---- Adding stories ---- */
// CC BY asks us to name the makers, link the source and licence, and say what we changed.
function credit(c) {
  const p = $('credit');
  p.hidden = !c;
  if (!c) return;
  const a = (href, textContent) => Object.assign(document.createElement('a'), { href, textContent, target: '_blank', rel: 'noopener noreferrer' });
  p.replaceChildren('Adapted from ', a(c.link, c.title), ` by ${c.author}${c.artist ? `, illustrated by ${c.artist}` : ''}${c.original ? `, translated from ${c.original}` : ''}${c.publisher ? `. Published by ${c.publisher}` : ''} on StoryWeaver, under `,
    a('https://creativecommons.org/licenses/by/4.0/', 'CC BY 4.0'), `. ${c.shortened ? 'Shortened by AI, and the' : 'The'} narrator changes it on purpose. The makers have not endorsed this game.`);
}
const mine = () => { try { return JSON.parse(localStorage.getItem('stories')) ?? []; } catch { return []; } };
async function list() {
  ({ stories, live } = await call(`stories?mine=${mine().join(',')}`));
  $('fresh').closest('label').hidden = $('lieStart').hidden = $('familyStart').hidden = !live;
  const tile = (picture, title, about, lang, onclick) => {
    const b = document.createElement('button');
    b.append(picture, Object.assign(document.createElement('b'), { textContent: title, lang }), Object.assign(document.createElement('span'), { textContent: about }));
    b.onclick = onclick;
    return b;
  };
  const pick = (s) => guard(() => (lying ? lieAbout(s) : choose(s)));
  const other = (s) => s.id.startsWith('jackal-');
  $('stories').replaceChildren(...stories.filter((s) => !other(s)).map((s) => tile(thumb(s.id, s.art), s.title, s.about, s.lang.slice(0, 2), pick(s))));
  $('langs').replaceChildren(...stories.filter(other).map((s) => {
    const code = s.lang.slice(0, 2);
    return Object.assign(document.createElement('button'), { lang: code, title: s.about, textContent: code === 'or' ? 'ଓଡ଼ିଆ' : new Intl.DisplayNames(code, { type: 'language' }).of(code), onclick: pick(s) });
  }));
  shelve();
  if (live) $('stories').append(tile(thumb('add', '/art/add.svg'), 'Add a story', 'Choose one from StoryWeaver', 'en', () => { notice(); show('add', 'addTitle'); }));
}
// A story told aloud, half a minute at a time. Each part is added to the text, where it can be corrected.
let tape = null;
const said = (t) => { $('telling').textContent = t; };
$('tell').onclick = async () => {
  if (tape) return tape.stop();
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return said('This browser cannot record. You can type the story.');
  $('tell').disabled = true;
  music(false);
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
  catch { said('The microphone is blocked. Allow it in your browser settings, or type.'); return; }
  finally { $('tell').disabled = false; }
  const parts = [], end = Date.now() + 28_000; // Dictate takes 30 seconds at most
  const t = tape = new MediaRecorder(stream);
  const left = () => { const s = Math.ceil((end - Date.now()) / 1000); if (s <= 0) t.stop(); else $('tell').textContent = `Stop (${s})`; };
  const clock = setInterval(left, 500);
  t.ondataavailable = (e) => parts.push(e.data);
  t.onstop = async () => {
    clearInterval(clock);
    stream.getTracks().forEach((x) => x.stop());
    tape = null;
    $('tell').textContent = 'Tell it aloud';
    if (document.body.dataset.screen !== 'add') return said('');
    $('tell').disabled = true;
    said('Writing it down…');
    try {
      const res = await fetch('/api/dictate', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: new Blob(parts) }), r = await res.json();
      if (!res.ok) throw new Error(r.error);
      $('text').value = `${$('text').value} ${r.text}`.trim();
      if (r.text) $('tell').textContent = 'Tell the next part';
      said(r.text ? 'Written down. Check it, tell the next part, or add the story.' : 'Nothing was heard. Try again.');
    } catch (e) { said(e instanceof TypeError ? 'No connection. Check your internet, then try again.' : e.message); }
    finally { $('tell').disabled = false; }
  };
  t.start();
  left();
  said('Tell the story now.');
};
$('addBack').onclick = () => { notice(); show('home'); tape?.stop(); said(''); $('tell').textContent = 'Tell it aloud'; };
$('addForm').onsubmit = async (e) => {
  e.preventDefault();
  notice();
  const file = $('file').files[0], text = $('text').value.trim();
  if (!file && !text) { $('adding').textContent = 'Paste the story or choose a file first.'; return $('text').focus(); }
  if (file?.size > 8e6) { $('adding').textContent = 'That file is over 8 MB. Use a smaller one.'; return; }
  $('addButton').disabled = true;
  $('adding').textContent = file ? 'Reading the pages and planning lies. This can take a minute.' : 'Reading the story and planning lies…';
  try {
    const res = await fetch(`/api/add?link=${encodeURIComponent($('link').value.trim())}`, { method: 'POST', headers: { 'Content-Type': file ? 'application/octet-stream' : 'text/plain' }, body: file ?? text });
    const story = await res.json();
    if (!res.ok) throw new Error(story.error);
    try { localStorage.setItem('stories', JSON.stringify([...mine(), story.id].slice(-30))); } catch { /* private window: playable until the page closes */ }
    $('addForm').reset();
    $('adding').textContent = '';
    await list();
    await choose(stories.find((s) => s.id === story.id) ?? story);
  } catch (err) { $('adding').textContent = err instanceof TypeError ? 'No connection. Check your internet, then try again.' : err.message; }
  finally { $('addButton').disabled = false; }
};

/* ---- The moving puzzle behind the home page ---- */
let moving = !matchMedia('(prefers-reduced-motion: reduce)').matches, board = null, first = '';
try { moving = { on: true, off: false }[localStorage.getItem('motion')] ?? moving; } catch { /* private window */ }
function bare(on) { document.body.classList.toggle('bare', on); $('bare').textContent = on ? 'Show page' : 'Hide page'; }
async function table() {
  const on = () => moving && (document.body.dataset.screen === 'home' || document.body.matches('.solid[data-screen=recall]'));
  $('motion').textContent = moving ? 'Pause motion' : 'Play motion';
  if (on() && first && board === null) {
    board = false; // one try only
    const flat = () => { board = false; delete document.body.dataset.table; document.body.classList.remove('solid'); $('motion').hidden = true; };
    const art = stories.map((s) => s.art).filter((a, i, all) => a.startsWith('/art/') && a !== '/art/book.svg' && all.indexOf(a) === i), from = art.indexOf(first);
    try { board = await (await import('/board.js')).board($('table'), [...art.slice(from), ...art.slice(0, from)], flat); document.body.dataset.table = ''; }
    catch (e) { console.warn('No 3D here, keeping the flat picture:', e.message); flat(); }
  }
  if (board) board.run(on() && seen()); // on phones the puzzle scrolls away: don't drain the battery for it
}
const seen = () => $('table').getBoundingClientRect().bottom > 0;
let inView = true;
addEventListener('scroll', () => { if (inView !== (inView = seen())) table(); }, { passive: true });
$('bare').onclick = () => bare(!document.body.classList.contains('bare'));
$('motion').onclick = () => { moving = !moving; try { localStorage.setItem('motion', moving ? 'on' : 'off'); } catch { /* private window */ } table(); };

musicButton($('music'));
music(true);
guard(async () => {
  await list();
  first = stories[Math.floor(Math.random() * 4)].art;
  scene(first, 'whole');
  table();
  traps().catch(() => {});
  await stillLent();
  const dare = new URLSearchParams(location.search).get('dare');
  if (dare) await choose(null, dare).catch((e) => { history.replaceState(null, '', '/'); throw e; });
})();
