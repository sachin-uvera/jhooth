// Decides when someone has spoken up over the narrator, from the microphone level every 100 ms.
// The first stranger test showed the game stopping for its own narrator, so it first learns how loud the narrator is here.
// Tuned on recorded shouts with a narrator under them: 1.1 times the narrator pauses for nothing, 1.4 misses shouts.
const LEARN = 20, NEEDED = 3, MARGIN = 1.25;
export function newEar() {
  let room = 0.01, echo = 0, learnt = 0, loud = 0, fussy = 1;
  return {
    /** The level this was louder than, or 0 if nobody spoke up. */
    hears(level, playing) {
      if (playing && learnt < LEARN) { learnt++; echo = Math.max(echo, level); return 0; }
      // Never above 0.3: a shout close to the phone must always get through.
      const bar = Math.min(0.3, Math.max(0.025, room * 3.5, playing ? echo * MARGIN : 0) * fussy);
      if (level > bar) return ++loud < NEEDED ? 0 : (loud = 0, bar);
      loud = Math.max(0, loud - 0.5); // a shout dips between its two sounds
      room += (level - room) * (level < room ? 0.2 : 0.05);
      if (playing) echo = Math.max(level, echo * 0.995);
      return 0;
    },
    /** It was not a call, so take more convincing next time. */
    wrong() { fussy = Math.min(4, fussy * 1.6); },
    rest() { loud = 0; },
  };
}
