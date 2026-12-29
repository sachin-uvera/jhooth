# Jhooth (झूठ)

**The audiobook that lies to you. Catch it.**

Read a short folk tale. The page disappears, and a smug narrator reads it back with three lies hidden inside. Hear one, shout "Jhooth!", and the narrator stops. Say what really happened. "Pakka?" Are you sure? Then the page settles it.

*झूठ बोले कौवा काटे:* tell a lie and the crow will bite. So the crow is the buzzer.

**Play it:** https://jhooth-production.up.railway.app &nbsp; **Watch it:** [demo video](https://www.youtube.com/watch?v=uKt0FZxxX1k)

![Four phone screens: the home page, the Blue Jackal tale to read, the narrator reading with three puzzle pieces missing, and a caught lie next to what the page really said](docs/game.png)

## Try it in three minutes

1. **Ten seconds:** press **Catch a lie in 10 seconds**. One line, one tap, no microphone.
2. **One round:** pick *The Blue Jackal*, read it, and press **Play with my voice**. Shout "Jhooth!" when the narrator lies, then say what the page said. Earphones help.
3. **The next day, now:** go back to the home page and press **Test me now** on your shelf. How much of the tale do you still remember?

## What it does

**Now you lie.** Change one detail in three lines of a tale, and the narrator performs your lies. Send the link to a friend and see whether they catch you.

**The puzzle that forgets.** A finished tale becomes a puzzle on your shelf. The next day three pieces have fallen out. The narrator reads three lines, some of them lies, and you win the pieces back from memory, with the page shut. Remember all three and the pieces stay for three days, then seven. **Test me now** lets you try it straight away.

**Say it or type it.** Call out a lie and the narrator asks, “तो फिर सच क्या है?” The microphone sign lights up and you just answer. We added this after the first two people who tried Jhooth were unsure whether to speak or type. The game now also learns how loud its own narrator is, so it stops less often when nobody has shouted.

**Read on.** Each tale ends with a free StoryWeaver book to read next, in the same language. For a story you add yourself, the game finds the two closest in meaning on our list.

**Let Nani be the liar.** Someone at home reads one sentence aloud, and the narrator tells the tales, and the lies, in their voice, in any of the game's languages. The sentence is their consent, and it has a new word in it each time, so an old recording of someone won't work. Only that browser can use the voice. It is deleted after two days, or at once with one tap.

**Two players, one phone.** A red crow at one end, a green one at the other. Whoever taps first must answer.

**Languages:** Hindi, English, Telugu, Kannada, Tamil, Gujarati, Odia, Marathi, Bengali, Malayalam and Punjabi. Marathi, Bengali, Malayalam and Punjabi are the newest, and we would love speakers of them to tell us what sounds wrong.

**In a hurry?** "Catch a lie in 10 seconds" plays one line, with one tap and no microphone.

## Run it

You need Node.js 22 or later.

```
npm install
cp .env.example .env
npm start
```

Open http://localhost:3000. Without a Sarvam key you can play the recorded tales by tapping and typing. Add `JHOOTH_SARVAM_API_KEY` to `.env` for voice mode, new lies, challenges and added stories.

`npm test` checks the rules. `npm run voices` counts the characters to record; `node scripts/build-audio.js --go` records them, which uses Sarvam credits.

## How a round works

```mermaid
flowchart LR
  page[The tale, on the page] --> lies[Three lies<br>prepared, by a friend, or new from Sarvam 105B]
  lies --> voice[Bulbul reads it aloud]
  voice --> shout{"Jhooth!"<br>Saaras or a tap}
  shout --> say[You say what the page said]
  say --> match[Prism: does the answer<br>match the page?]
  page --> code[Plain code: does the line<br>differ from the page?]
  match --> verdict[Points and a puzzle piece]
  code --> verdict
  verdict --> shelf[Next day: pieces fall out,<br>win them back from memory]
```

## How it uses Sarvam

| Product | Job |
|---|---|
| Sarvam 105B | Writes new one-detail lies while you read |
| Prism | Checks that lies players write are real changes and suit all ages. Rejects lies that don't clearly contradict the page, and matches your objection to the page |
| Bulbul | Performs the narrator |
| Document AI | Reads a story from a PDF or a photo of a page |
| Saaras | Hears "Jhooth!" and your correction while the narrator is talking |
| Translate | Tells a Hindi or added tale in English under its page, for families who share a story but not a script. Prism checks it against the page first |
| Dictate | Writes down a story you tell aloud, half a minute at a time |
| Content Studio (voice cloning) | Tells the tales in a family member's voice, after Saaras has heard them agree |
| Token Factory (EmbeddingGemma) | Finds the next book to read after a story you add |

## Add a story

Choose **Add a story**, open the [StoryWeaver](https://storyweaver.org.in/en/stories) list, and pick a Hindi or English book. Paste its address for the credits, then paste the text or upload its PDF or a page photo. You can also tell your own story aloud, and correct the text before you add it. Sarvam 105B shortens it if it is longer than 12 sentences. Prism checks that it is fiction and suits all ages, and that a shortened tale matches the source and keeps the ending. StoryWeaver books are CC BY 4.0, so the credit is shown with the tale. Added stories are saved in `data/`.

## The page decides, not the AI

A line is a lie only if it differs from the page, which ordinary code checks. The narrator takes a point only when your correction clearly contradicts the page. If the judge is unsure, it asks you again and nobody loses a point.

## Good to know

- The tales are our own short retellings of traditional folk tales.
- Your shelf is kept in your own browser. Nobody else can see it, and there is no account.
- The app does not save microphone audio. It passes through the server to Sarvam to be turned into text.
- The narrator is an AI voice. A family voice is an AI copy, made only from a recording in which its owner agrees. Sarvam holds the copy, and the app keeps its number and the lines spoken in it until it is deleted. If Sarvam can't be reached, the app keeps trying to delete it.
- A challenge link saves the three changed lines and two totals: how often it was played and how often it fooled someone. It does not record who played.
- The built-in tales are recorded in `audio/`, so they keep the real narrator without a key.
- Rounds are kept in memory, so run one server process.
- Before you put it online, set `JHOOTH_DAILY_RUPEES` so visitors cannot use up your Sarvam credits.
- On Railway, attach a volume and the app keeps its audio and added stories there.
- Behind a hosting proxy, set `TRUST_PROXY=1` so limits apply per visitor.

## Credits

[Catch the AI](https://github.com/DIVI-AgentEmpire/catch-the-ai) also plants mistakes for learners to find. We used none of its code. The moving puzzle behind the home page is ours too (`src/board.js`), drawn with [Three.js](https://threejs.org) (MIT); after changing it, run `npm run board`. The landing-page tune is our own, written as notes in `public/music.js`. Fonts: Rozha One and Mukta, under the SIL Open Font License (in `public/fonts`).

MIT licence.
