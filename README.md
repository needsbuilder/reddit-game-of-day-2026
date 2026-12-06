# Probably Edible

A daily deduction game for Reddit, built on Devvit Web.

Every day five invented mushrooms are set on your plate. A hidden rule decides which of them are deadly, and nobody is told the rule. The only evidence is the Log: what everyone else in the subreddit ate today, and whether they lived. Eat one, read what happened to others like it, and decide whether to stop or take another bite. If you die, your death goes in the Log and makes the puzzle easier for whoever comes next.

None of these mushrooms exist. Do not eat real mushrooms because of a Reddit game.

## How to play

1. Open today's post and tap **Forage**.
2. Tap a mushroom on your plate. Its tag lists its six traits (cap shape, colour, markings, stem, ring, underside) and, for each one, what the Log says about mushrooms that share it: "ringed: four eaten, three dead".
3. Tap **Eat it**. After a short chew you either live or die.
   - If you live, you bank the points on its tag and may eat again, up to three bites a day.
   - If you die, today's bite points are gone, and an epitaph is written into the Log under your name.
4. When you think you know the rule, **Call it**: build the sentence from the traits, for example "Deadly if it is slate and has no ring." You get one call a day, and it ends your sitting.
   - A right call pays well, more the earlier you make it.
   - A wrong call halves the points you banked today, and your guess is published in the Log struck through, so nobody else wastes a call on it.
   - The dead may still make one call.
5. Your day ends on a single card, an account rendered: what became of you, your points, your streak, the days since your last death and how the patch stands. From there you can share your result, open your life list (every species you have eaten and how it went) or read the subreddit's Field Guide.

A sitting takes one to three minutes and is played entirely by tapping.

## Scoring

- Each mushroom pays one to five ink dots. The less the Log knows about mushrooms like it, the more it pays. The dots never say whether it is safe.
- Dying sets the day's bite points to zero.
- A right call pays 5 + 3 × ⌈log₂ n⌉, where n is the number of theories still standing when you call.
- A wrong call halves your banked bite points, rounded down.
- Your streak counts the days you foraged. Dying does not break it.

## The daily puzzle

- **The rule changes every day and gets harder through the week.** Monday and Tuesday's rule concerns one trait. Wednesday to Friday it concerns two traits, and a mushroom must have both to be deadly. On Saturday and Sunday either of two traits will do.
- **Flushes.** When the Log leaves exactly one possible rule, the patch is cracked. Its rule is printed as a page of the subreddit's Field Guide, and a new flush sprouts at once with a fresh rule, one step harder. A busy subreddit cracks several flushes a day; a late visitor always finds a puzzle still open.
- **The old-timers.** Six regulars (Ambrose, Hester, Oswin, Araminta, Major Thrupp and Wilf) taste a few mushrooms at the start of every flush and go on tasting slowly through the day, so even a quiet subreddit has a Log to read. Most of them die. They are back the next morning.
- **Honours.** Each cracked page credits *The Canary*, the forager whose death ruled out the most theories, and *Called it*, the boldest correct call.

## Reddit integration

- **The community is the puzzle.** Nobody can solve a day alone from scratch. Every bite and every death is evidence for everyone else, so the Log is a record of the subreddit's day.
- **Theories go in the comments.** Each daily post has a pinned comment for arguing about the rule ("it's not the ring, look at the gills"). Spoiler tags are encouraged.
- **Sharing is optional.** You can reply under the pinned comment with a one-line, spoiler-free result, posted in your own name. Sharing is never required to play. If Reddit would post the reply under the game's name instead, it is taken down at once, your share stays unspent, and Share pauses for a few hours.
- **Every post is a door to today.** The app posts a new patch every day. Opening an older post shows that day's Field Guide pages and still lets you forage today's patch.
- **Logged-out visitors** can play a practice plate: a practice flush with its own rule and its own old-timers, judged but never written into the subreddit's Log. When their practice sitting is over, they are told the practice rule.

## How it is built

- **Platform.** Devvit Web 0.15: a React 19 client in the post, a Hono server, Redis for storage, the Devvit scheduler for the daily post, and post and comment delete triggers, so that a deleted post, pinned comment or share reply is forgotten (and the day's post or pinned comment is made again).
- **The feed card is light.** The inline card is built without React and draws from the post's own data before any request, so it appears at once; the full game loads only after Forage.
- **The Log is the single source of truth.** Each flush keeps an append-only Log in Redis. Every request folds it again in order to work out the standing theories, the tallies, the pay of each mushroom and the honours. Nothing derived is stored, so two players eating at the same moment cannot corrupt the state.
- **Rules stay on the server.** The hidden rules, the seeds and the hands come from a deterministic generator keyed by a secret per installation. The rule of an open flush never reaches the client, and hands are dealt from public facts only, so pooling hands reveals nothing. The only rule a client is told before a page is printed is a guest's practice rule, once their practice sitting is over; it is drawn on its own and says nothing about the real flush.
- **Every day is checked offline.** A validator runs 30 days × 8 flushes for several salts to confirm that every flush can be cracked and that no hand gives the rule away. A simulator measures crack speed, death rate and scoring balance.
- **The art is drawn by code.** There are 1,440 species (5 cap shapes × 4 colours × 4 markings × 3 stems × 2 rings × 3 undersides). Each is drawn in the browser as an SVG in the manner of a hand-coloured 19th-century plate: pen strokes of varying weight, misregistered watercolour washes, hatching and stipple, all seeded from the species number.
- **Accessibility.** Every trait is written in words on the specimen's tag, so colour is never the only way to tell mushrooms apart. Pay dots have spoken labels, tap targets are at least 44 px on phones 360 px wide and up, focus moves to each new screen, and reduced motion is respected.

## Credits and licences

- **Code.** BSD-3-Clause.
- **Fonts.** Both are under the SIL Open Font License 1.1 (licence files are in `public/fonts/`):
  - IM Fell English by Igino Marini
  - La Belle Aurore by Kimberly Geswein
- **Sound.** Every sound effect is synthesized at runtime with the Web Audio API. No samples are used.
- **Images.** All mushroom art is generated procedurally by the app. No third-party images are used.
- **External services.** The server makes no external network requests and the app uses no AI services. The only images loaded from outside the app are foragers' Reddit avatars, from Reddit's own image host.

## Development

Requires Node 24 and the Devvit CLI.

```sh
npm install
npm run dev          # devvit playtest in the dev subreddit
npm run test:unit    # engine, server and client tests
npm run test:types   # type-check client, server and shared code
npm run lint
npm run build
node tools/sim/balance.ts   # balance simulator
FUZZ_SEEDS=100 node --experimental-strip-types --test src/server/game/fuzz.test.ts   # deeper fuzz run

# a local harness: the real game service in memory, every screen
npm run build && node tools/dev/serve.ts   # http://localhost:5178/
node tools/dev/shoot.ts                    # screenshots of every state into dist/shots/
```

The layout:

- `src/client`: the React client and the specimen generator
- `src/server`: routes, the game service and the rule engine
- `src/shared`: types and helpers used by both sides
- `tools/dev`: a local harness that runs the real game service in memory
