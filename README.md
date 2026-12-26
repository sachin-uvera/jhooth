# Jhooth (झूठ)

**The audiobook that lies to you. Catch it.**

Read a short folk tale. The page disappears, and a smug narrator reads it back with three lies hidden inside. Hear one, shout "Jhooth!", and the narrator stops: "Pakka?" Are you sure? Say what really happened, and the page settles it.

*झूठ बोले कौवा काटे:* tell a lie and the crow will bite. So the crow is the buzzer.

## Run it

You need Node.js 22 or later.

```
npm install
cp .env.example .env
npm start
```

Open http://localhost:3000. Without a Sarvam key it runs with your browser's own voice, by tapping and typing. Add `JHOOTH_SARVAM_API_KEY` to `.env` for the real narrator, voice mode and new lies.

`npm test` checks the rules. `npm run voices` counts the characters to record; `node scripts/build-audio.js --go` records them, which uses Sarvam credits.

## How it uses Sarvam

| Product | Job |
|---|---|
| Sarvam 105B | Writes new one-detail lies while you read |
| Prism | Rejects lies that don't clearly contradict the page, and matches your objection to the page |
| Bulbul | Performs the narrator |
| Saaras | Hears "Jhooth!" and your correction while the narrator is talking |

## The page decides, not the AI

A line is a lie only if it differs from the page, which ordinary code checks. The narrator takes a point only when your correction clearly contradicts the page. If the judge is unsure, it asks you again and nobody loses a point.

## Good to know

- The tales are our own short retellings of traditional folk tales.
- The app does not save microphone audio. It passes through the server to Sarvam to be turned into text.
- The narrator is an AI voice.
- Rounds are kept in memory, so run one server process.
- Behind a hosting proxy, set `TRUST_PROXY=1` so limits apply per visitor.

## Credits

[Catch the AI](https://github.com/DIVI-AgentEmpire/catch-the-ai) also plants mistakes for learners to find. We used none of its code. Fonts: Rozha One and Mukta, under the SIL Open Font License (in `public/fonts`).

MIT licence.
