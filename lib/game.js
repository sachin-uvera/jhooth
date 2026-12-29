// Round rules. The page is the only judge: a line is true if and only if it is
// identical to the page line, so an AI mistake can never decide what is a lie.

export const LIES_PER_ROUND = 3;
const REACTION_MS = 3500; // people often object just after the lying line has ended

export const words = (s) =>
  s.normalize('NFC').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];

// The second part is "lie" in the other Indian languages, and "jhooth" as each script writes it, with any ending.
const CALL = /^(jh?oo?th?|jhut|झूठ|झूठा|झूट|lie|liar|lies|(?:ಸುಳ್ಳ|[ಜಝ]ೂ[ಟಠತಥ]|అబద్ధ|అబద్ద|[జఝ]ూ[టఠతథ]|खोट[ंेा]|মিথ্য|[জঝ][ুূ][টঠত]|നുണ|കള്ളം|[ജഝ]ൂ[ടഠതഥ]|பொய்|ஜூ[டத]|ମିଛ|[જઝ][ુૂ][ઠટતથ]|ખોટ[ુાી]|[ଜଝ][ୁୂ][ଟଠତ]|[ਜਝ][ੁੂ][ਟਠਤਥ]).*)$/u;
const FILLER = new Set(['pakka', 'पक्का', 'haan', 'हाँ', 'हां', 'yes', 'sure', 'है', 'hai', 'that', 's', 'is', 'a', 'it', 'ye', 'yeh', 'यह', 'ये']);
export const isCall = (s) => words(s).some((w) => CALL.test(w));
/** What is left of an utterance after "Jhooth!" and filler; '' if nothing useful. */
export const correctionIn = (s) => {
  const useful = words(s).filter((w) => !CALL.test(w) && !FILLER.has(w));
  return useful.length ? words(s).filter((w) => !CALL.test(w)).join(' ') : '';
};

export function pickLies(candidates, n = LIES_PER_ROUND, rnd = Math.random) {
  const pool = [...candidates];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const seen = new Set();
  return pool.filter((l) => !seen.has(l.line) && seen.add(l.line)).slice(0, n);
}

/** A memory check: three lines of a tale the player has read before, one or two of them lies. */
export function pickRecall(story, rnd = Math.random) {
  const lies = pickLies(story.lies, rnd() < 0.5 ? 1 : 2, rnd);
  const others = pickLies(story.lines.map((_, line) => ({ line })).filter((l) => !lies.some((x) => x.line === l.line)), 3 - lies.length, rnd);
  const at = [...lies, ...others].map((l) => l.line).sort((a, b) => a - b);
  return { at, lies: lies.map((l) => ({ line: at.indexOf(l.line), text: l.text })) };
}

/** Rejects any lie that is not a small, real change to an existing line. */
export function validLie(story, lie) {
  const page = story.lines[lie?.line]?.text;
  if (!page || typeof lie.text !== 'string' || lie.text.length > 200 || isCall(lie.text)) return false;
  const a = words(page), b = words(lie.text);
  const kept = a.filter((w) => b.includes(w)).length;
  return a.join(' ') !== b.join(' ') && kept / a.length >= 0.4 && Math.abs(a.length - b.length) <= 4;
}

export function newRound(story, lies) {
  const planted = new Map(lies.map((l) => [l.line, l.text]));
  return {
    story, planted, caught: new Set(), open: null, score: { you: 0, narrator: 0 }, objections: 0, retried: false,
    spoken: (i) => planted.get(i) ?? story.lines[i].text,
  };
}

/** Which line is the player objecting to? Gives the benefit of the doubt on slow reactions. */
export function targetOf(round, line, elapsedMs) {
  const live = (i) => round.planted.has(i) && !round.caught.has(i);
  const early = elapsedMs < (live(line) ? 600 : REACTION_MS);
  return early && live(line - 1) ? line - 1 : line;
}

/** Lies the player has heard and not caught, latest first. Their correction may be about any of these. */
export const missedSoFar = (round, target, line) =>
  [...round.planted.keys()].filter((i) => i !== target && i <= line && !round.caught.has(i)).sort((a, b) => b - a);

export const claimQuestion = (round, target) => round.planted.has(target)
  ? 'Does what the player says agree with the PAGE line about the detail where the PAGE and the NARRATOR differ?'
  : 'Does what the player says clearly contradict the PAGE line?';

/** True if the player only said the narrator's changed words back. Prism sometimes takes that for a right answer. */
export function repeatsLie(round, target, claim) {
  const page = words(round.story.lines[target].text), lie = words(round.planted.get(target) ?? ''), said = words(correctionIn(claim));
  return said.every((w) => lie.includes(w)) && said.some((w) => !page.includes(w));
}

/** Used when Prism is unavailable: compares words only. */
export function wordOnlyJudge(round, target, claim) {
  const page = words(round.story.lines[target].text), said = words(claim);
  if (round.planted.has(target)) {
    const heard = words(round.planted.get(target));
    return page.some((w) => !heard.includes(w) && said.includes(w)) ? 1 : 0;
  }
  return said.length && said.some((w) => !page.includes(w) && !FILLER.has(w)) ? 1 : 0;
}

/** p is the probability that the answer to claimQuestion is yes. */
export function settle(round, target, claim, p) {
  const lie = round.planted.has(target) && !round.caught.has(target);
  const hasClaim = correctionIn(claim) !== '';
  const unsure = hasClaim && p > 0.35 && p < 0.65;
  if (unsure && !round.retried) { round.retried = true; return { kind: 'unsure' }; }
  round.retried = false;
  round.open = null;
  let kind;
  if (lie) {
    round.caught.add(target);
    kind = hasClaim && p >= 0.65 ? 'caught' : 'half';
    round.score.you += kind === 'caught' ? 2 : 1;
  } else if (!round.planted.has(target) && hasClaim && p >= 0.65) {
    kind = 'gloat';
    round.score.narrator += 1;
  } else kind = 'fair';
  return { kind, page: round.story.lines[target].text, spoken: round.spoken(target) };
}

export const reveal = (round) => [...round.planted.keys()].sort((a, b) => a - b).map((i) => ({
  page: round.story.lines[i].text, spoken: round.planted.get(i), caught: round.caught.has(i),
}));
