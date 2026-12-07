# Demo film, second cut: beat sheet

57.35 seconds, 1920x1080, 30 fps. This replaces the plan in `PLAN.md` for the new project in `video/hf2/`. The old project `video/hf/` and its render stay as they are.

The film tells one continuous story, recorded in `video/footage2/` from the local harness on day 7 (Patch the Seventh, "the ninth of December"), second flush. The hidden rule is "Deadly if it has a dome cap or has pores."

- **A** is u/thistledown. A eats a safe Fig. 3 (+1), pushes their luck on Fig. 4 (pays five), dies, then calls the rule from the grave and is right (+8).
- **B** is a later forager (u/mossgate_pip; the name is never shown or spoken). B eats Fig. 2, lives, and that bite cracks the flush.
- The cracked page and Field Guide are what the next visitor sees on opening the patch. That page shows no viewer name, so the cut from B reads as one story.

The voiceover always calls A "Thistledown". It never names B.

## How to read the zoom column

- **Clip times** (`C`) are seconds from the start of that clip, from `video/footage2/timing.json`. **Film times** (`F`) are seconds from the start of the film.
- **Boxes** come from `video/footage2/regions.json` and are in CSS px of the 390x844 page (390x512 for the card). Multiply by 3 for video pixels.
- **Zoom `Z`** is relative to the whole phone fitted to the frame height (844 CSS px into 1080 px, so 1.28 output px per CSS px). At `Z` 2.0 a box is drawn at 2.56 px per CSS px.
  - The source has 3 px per CSS px, so any `Z` up to 2.34 stays sharp. No row goes above 2.2.
  - For reference, the old film showed the phone at about `Z` 0.55.
- **"Full phone"** means the whole 390x844 page at `Z` 1.25 (1080 px tall, centred). The film pulls back to it only for the brief moments when a tap lands on a bottom button, so the viewer sees where the finger went.
- **Moves** are 0.45 s, eased in and out (power2.inOut), with no overshoot.
- **Tap marks:** draw a small ink ring at the tap's x and y from `timing.json`, 0.35 s.
- **Frame:** every crop gets the game's thin double ink rule as a frame, sits on the game's paper colour, and is centred slightly above the middle so the caption can sit below it.
- **Captions:** one caption on screen at a time, in IM Fell English, at least 52 px, centred below the crop and inside the safe area. Each one fades in 0.2 s after its cut and clears 0.2 s before the next.

## Beat sheet

| # | Film time | Clip and moment | Zoom region | Caption | Voiceover (spoken at) |
|---|---|---|---|---|---|
| 1 | 0.00-1.70 | **a-died C7.00-8.70.** Cold open on the real death, as a flash-forward. The chew card is on stage, and at C7.99 (F0.99) the black cross lands on Fig. 4 and "You died." appears. | `stage-frame` (a-died at 9.74) x12 y43 w366 h234, Z 2.0, so 937x599. Push slowly from 2.0 to 2.1 across the beat. The title "Probably Edible" is set in IM Fell above the crop. | (none; the title only) | F0.10-0.95: "Probably Edible." |
| 2 | 1.70-3.50 | **The real Reddit feed:** `video/footage/reddit/feed-full.png`, a still. The post by probably-edible-game, "Probably Edible No. 2: Monday's patch", with the feed card on Reddit. | Crop in source px x615 y396 w715 h580 (the post header, title and card only). This leaves out the "Get ready for visitors" box at y255-339 and the sidebar. Scale 1.40 to 1.50 (about 1037x841). Do not go past 1.5: it is a 1.34x desktop capture. | A subreddit tries not to get poisoned. | F1.70-5.00: "Every day, a whole subreddit tries not to get poisoned." |
| 3 | 3.50-5.70 | **card C1.50-3.70.** Today's card for the story's day: "Today's rule concerns two traits, and either will do", the Lately row, "9 fed, 4 dead, 4 theories left", Forage. Forage is tapped at C3.52 (F5.52). | From C1.50, the whole `card` x0 y0 w390 h512 at Z 1.2. At C2.50, move to `card-lately` plus `card-tally-and-forage`, x24 y264 w342 h142, Z 2.0 (876x364). Tap ring at (195, 381). | Tap Forage to play. | (silent under the tap) |
| 4 | 5.70-8.95 | **a-plate C0.30-3.55.** The plate: five mushrooms with their pay dots, and "Today's rule concerns two traits, and either will do." | `plate-row` plus `plate-caption`, x12 y52 w366 h184, Z 2.1 (984x495). Drift 0.03 to the right; otherwise hold. | Five mushrooms. One hidden rule. | F5.90-8.90: "Five invented mushrooms. A hidden rule makes some deadly." |
| 5a | 8.95-14.20 | **a-lived C0.00-5.25.** A taps Fig. 3 at C0.71 (F9.66). The tag opens at C1.66 (F10.61): "Bone scaly funnel cap, crooked stem, ringed, dark gills", "pays one if you live", and the six tallies (dark gills: eight eaten, none dead). Eat it is tapped at C4.98 (F13.93). | C0.00-1.40: `plate-row` x20 y52 w350 h156, Z 2.1, tap ring at (195, 131). C1.40-4.60: move to `tag-and-grid` x12 y243 w366 h182, Z 2.1 (984x489), and hold. C4.60-5.25: pull back to the full phone, tap ring on Eat it at (290, 811). | Read how others like it fared. | F9.10-10.40: "Thistledown taps one." F10.70-13.80: "Its tag shows how others like it fared. Mostly fine." |
| 5b | 14.20-17.15 | **a-lived C5.25-8.20.** Chewing from C5.26. At C7.27 (F16.22): the tick, "+1", "You lived.", then "One banked today. Your tasting ruled out no theories." | C5.25: move to `stage-frame` plus `verdict-words`, x12 y43 w366 h291, Z 2.0 (937x745). Hold. | Lived. One point banked. (from F16.30) | F14.30-15.90: "It pays just one point." F16.30-16.80: "Lived." |
| 6a | 17.15-22.70 | **a-died C0.40-5.95.** A taps Eat another at C0.61 (F17.36), then Fig. 4 at C1.63 (F18.38). The tag opens at C2.47 (F19.22): "Ochre scaly button cap, stout stem, bare, pores", five dots, "pays five if you live", "stout stem: three eaten, three dead", "pores: none eaten". Eat it is tapped at C5.70 (F22.45). | C0.40-2.10: full phone, tap rings at (287, 811) then (265, 131). C2.10-5.40: move to `tag-and-grid` x12 y243 w366 h182, Z 2.1, and hold (pencil note P2). C5.40-5.95: full phone, tap ring at (307, 811). | Untried pays more. (from F19.40) | F17.30-18.90: "Then, a greedier second bite." F19.40-22.30: "Nobody has tried pores yet, so it pays five." |
| 6b | 22.70-25.65 | **a-died C5.95-8.90.** The chew card, "It pays five if you are still here in two seconds." At C7.99 (F24.74) the black cross lands and "You died." appears, with the points going from 1 to 0. The slip starts to tip in at C8.44 (F25.19). | C5.95: move to `stage-frame` x12 y43 w366 h234, Z 2.0, and hold. Keep the Log out of frame: the app's layout jump at C8.0-8.4 happens below this box. | Dead. Today's points gone. (from F24.90) | (silent from F22.30 to F25.30, so the chew and the stamp carry it) |
| 6c | 25.65-29.65 | **a-died C8.90-12.90.** The erratum settles at C9.74 (F26.49): "Fig. 4, for probably edible read deadly. u/thistledown cooked it thoroughly. That was never the problem. ... Your death ruled out two theories. The patch is obliged." The Log tally now reads "6 4 2 theories left", with 6 and 4 struck through. | `erratum` plus `log-tally`, x12 y262 w366 h246, Z 2.0 (937x630). The move starts at C8.90, after the slip's tip begins at 8.44 (see note 6 in the capture report). Pencil note P3. | Each death rules out theories. | F25.30-29.40: "Dead, points and all. But the death rules out two possible rules." |
| 7 | 29.65-31.05 | **a-call C0.55-1.95.** A taps "Call it anyway" at C0.71 (F29.81). The Form of Assertion opens at C1.01 (F30.11): "One to a forager, per day. The deceased may apply." | C0.55-0.95: full phone, tap ring at (89, 811). C0.95: move to `call-head` plus `call-sentence`, x12 y43 w366 h161, Z 2.1 (984x433). | The deceased may apply. | F29.75-31.95: "The dead may still make one call." |
| 8 | 31.05-33.65 | **a-call C6.00-8.60.** The first blank already reads "has a dome cap". "has pores" drops into the second blank at C6.34 (F31.39). At C7.70 (F32.75) the clerk's line appears: "Two theories stand, so right pays eight." | `call-sentence` plus `call-terms`, x12 y111 w366 h170, Z 2.1 (984x457), hold. Pencil note P4. | Name the rule. Earlier pays more. | F32.50-34.30: "Thistledown signs one of the two." |
| 9 | 33.65-36.65 | **a-call C9.85-12.85.** Sign and call it is tapped at C10.01 (F33.81). The account appears at C10.69 (F34.49): "To calling it, with two theories standing +8" and "Points today 1 8". | C9.85-10.40: full phone, tap ring at (280, 811). C10.40: move to `account-bill` plus `account-points-today`, x12 y278 w366 h121, Z 2.2 (1031x341), and hold. | Right. Eight points. (from F34.60) | F34.70-36.20: "Right. Eight points." |
| 10 | 36.65-39.05 | **b-crack C1.90-4.30.** A later forager's plate. Fig. 2 is tapped at C2.13 (F36.88), and the tag opens at C2.98 (F37.73): "Slate scaly button cap, stout stem, ringed, pale gills", "pays five if you live". | `plate-row` plus `tag-head`, x12 y52 w366 h231, Z 2.0 (937x591), tap ring at (125, 131). Keep the tally grid out of frame (see "Watch for" below). | Later, another forager eats. | F36.80-38.70: "Later, another forager tries one." |
| 11 | 39.05-42.05 | **b-crack C7.40-10.40.** At C7.60 (F39.25): "+5", "You lived." At C8.60 (F40.25): "That tasting cracked the flush. Its rule goes in the field guide." The Log note reads "Your tasting cracked the second flush. This is the Log of the third." | C7.40-8.90: `stage-frame` plus `verdict-words`, x12 y43 w366 h312, Z 1.9 (890x759). C8.90: move to `cracked-note` plus `log-note`, x12 y336 w366 h100, Z 2.2 (1031x282). | The flush, or round, is cracked. (from F40.40) | F39.30-39.80: "Lives." F40.20-42.90: "That leaves one rule. The round is cracked." |
| 12 | 42.05-46.05 | **cracked C1.60-5.60.** The page settles at C1.81 (F42.26): "The rule of the second flush was this: Deadly if it has a dome cap or has pores. Cracked in fifteen tastings, five dead." Then the Honours: "The Canary u/saltmarsh_ian, whose death ruled out four theories." and "Called it u/thistledown, with two theories still standing." | C1.60-3.60: `cracked-headline` x12 y64 w366 h121, Z 2.2 (1031x341). C3.60: move to `honours` x12 y548 w366 h117, Z 2.2 (1031x330). Pencil note P5. Fig. A and Fig. B are left out for time. | The rule, printed for everyone. | F43.20-45.90: "Its rule is printed. Thistledown called it." |
| 13 | 46.05-48.45 | **cracked C6.20-8.60.** The Field Guide shows at C6.37 (F46.22): "The Field Guide of r/ProbablyEdible", then "The ninth of December, the second flush. Deadly if it has a dome cap or has pores. Cracked in fifteen tastings, five dead." | `guide-list` header plus `guide-first-line`, x12 y43 w366 h144, Z 2.1 (984x387), hold. | Into the subreddit's Field Guide. | F46.30-48.30: "Into the subreddit's own Field Guide." |
| 14 | 48.45-50.55 | **card-after C1.20-3.30.** The same feed card after the crack: "5 fed, 4 dead, 34 theories left", with 54 and 48 struck through. | `card-lately` plus `card-tally`, x24 y264 w342 h86, Z 2.1 (919x231). | A harder round sprouts. | F48.55-50.45: "A harder round sprouts at once." |
| 15 | 50.55-52.55 | **a-end C0.30-2.30.** A comes back to the end card. The share line reads "Patch No. 7: ate 2 and died, called it, 8 points. Streak: 1 day.", as u/thistledown, under the pinned comment, with "Share it" below. | `share-line` is not in regions.json; I read it off the still `a-end.png`: x12 y460 w366 h86, Z 2.1 (984x231). Check it with getBoundingClientRect before rendering. | Share your day, if you like. | F50.80-55.10: "Share your day under the pinned comment. Theories go there too." |
| 16 | 52.55-55.35 | **The real Reddit thread:** `video/footage/reddit/thread-full.png`, a still. The stickied comment from probably-edible-game, "Theories go here. Spoiler-tag anything you are sure of.", and the one real share reply under it, "Patch No. 2: ate 1 and lived, 1 point. Streak: 1 day." | Crop in source px x587 y820 w613 h160, scale 1.5 (920x240). This leaves out the moderator buttons on the right and "7 views". | Theories go in the comments. | (continues from row 15) |
| 17 | 55.35-57.35 | **End card on paper.** "Probably Edible", "r/ProbablyEdible", and the game's own line cropped from the card still: "None of these exist. Do not eat real mushrooms because of a Reddit game." | The line sits under the card frame on `card.png`, at about x16 y425 w300 h40 CSS. Scale it so it reads at the caption size. | (the end card is the caption) | F55.45-57.20: "Please do not eat real mushrooms." |

Every pair of cuts lands on a still screen or just before a tap, so no animation is cut off mid-move.

Two cuts are jump cuts on a screen that is not moving: 5b to 6a (a-lived C8.20 to a-died C0.40, the same "You lived" stage) and 7 to 8 (the form, with the first three chip taps left out). Cut 5b to 6a hard. For 7 to 8, use a 6-frame dissolve.

## Voiceover, in one piece

Probably Edible. Every day, a whole subreddit tries not to get poisoned. Five invented mushrooms. A hidden rule makes some deadly. Thistledown taps one. Its tag shows how others like it fared. Mostly fine. It pays just one point. Lived. Then, a greedier second bite. Nobody has tried pores yet, so it pays five. Dead, points and all. But the death rules out two possible rules. The dead may still make one call. Thistledown signs one of the two. Right. Eight points. Later, another forager tries one. Lives. That leaves one rule. The round is cracked. Its rule is printed. Thistledown called it. Into the subreddit's own Field Guide. A harder round sprouts at once. Share your day under the pinned comment. Theories go there too. Please do not eat real mushrooms.

That is 132 words. When the voice is speaking, it runs at 2.6 to 3.1 words a second. It is quiet over the Forage tap and through the 3-second chew before the death.

**Delivery:** calm, dry and unhurried, like a naturalist reading field notes. No sell and no rising "game trailer" voice. The jokes are in the flatness: "Dead, points and all." and "Mostly fine." Put a short beat before "Lived." and before "Right."

**Jargon:**
- "Flush" is never spoken. It appears on screen in row 11, where the caption says what it means ("The flush, or round, is cracked").
- "Theories" is spoken only once, in row 15, after rows 6c and 8 have shown the word on screen next to "possible rules" in the voice. In row 6c the screen says "two theories" while the voice says "two possible rules", and the caption ties the two together.

## Pencil notes

Pencil notes are graphite marks drawn on real words that are already on screen. They are circles or underlines only, never new text and never on game buttons. Each one draws on over 0.4 s in a soft grey (#555, 2 px at 1080p, a slightly wobbly path) and clears at the cut.

| Note | Film time | Region | Mark | Exact words marked |
|---|---|---|---|---|
| P1 | F11.20-14.20 | a-lived tag grid | underline | "eight eaten, none dead" (the dark gills cell) |
| P2 | F19.70-22.40 | a-died tag grid | underline, then a circle | Underline "three eaten, three dead" (the stout stem cell, at about x203-324 y336-350 CSS). Circle "none eaten" (the pores cell, at about x203-258 y380-392 CSS). |
| P3 | F26.60-29.60 | a-died erratum and Log | underline, then a circle | Underline "Your death ruled out two theories." Circle the "2" of "6 4 2 theories left". |
| P4 | F32.90-33.65 | a-call terms | underline | "Two theories stand, so right pays eight." |
| P5 | F44.30-46.00 | cracked honours | underline | "u/thistledown, with two theories still standing." |

Take the exact positions for P1, P4 and P5 from the stills (`a-lived-tag.png`, `a-call.png`, `cracked.png`). The positions given for P2 were measured off `a-died-tag.png`.

## Music and sound

The clips have no audio track, so every sound is added in the edit. The game makes its own sounds at runtime with Web Audio. If the composer can record those from the harness, they are better than the stock suggestions below.

**Music:** `video/music/parlour-a.mp3`.
- Start it at F0.00 at about -18 dB, under the voice.
- Duck it by 8 to 10 dB whenever the voice speaks, with a 120 ms attack and a 300 ms release.
- At F22.45 (the second Eat it), dip it a further 6 dB so the chew and the silence are heard. It sits lowest for the stamp at F24.74, then comes back over 1.5 s from F25.50.
- Fade it out from F55.80 so it is gone by F57.35. The track ends on its own at 61 s, so only the tail needs the fade.
- `parlour-b.mp3` is the spare if parlour-a fights the voice.

**Sound effects:**

| Film time | Sound |
|---|---|
| F0.99 | Stamp: a dry rubber stamp on paper, with no reverb tail. |
| F5.52 | A soft paper tap on Forage. |
| F9.66, F13.93, F17.36, F18.38, F22.45, F29.81, F31.39, F36.88 | A soft paper tap on each tap ring, about -24 dB. |
| F14.21-16.10 | Chew: two or three muffled, quiet bites. |
| F16.22 | Tick: a short dry pen tick, plus a small coin-like pluck for "+1". |
| F22.72-24.60 | Chew, as before, with the music low. |
| F24.74 | Stamp, the same as at F0.99. This is the second time the viewer sees it land, now with the reason. |
| F25.19 | A paper flutter as the erratum slip tips in. |
| F33.81 | A pen nib scratch on "Sign and call it". |
| F34.49 | Tick on "+8". |
| F39.25 | Tick on "+5". |
| F40.25 | A light page turn as the flush is cracked. |
| F42.05 | Optional: a low, soft bell. Leave it out if it competes with the voice. |

## Checked against README.md

Every voiceover line and caption describes something the game does, as README.md states it:

- **"A whole subreddit tries not to get poisoned."** README's opening: the only evidence is what everyone else in the subreddit ate today and whether they lived, and under Reddit integration, "The community is the puzzle." The game posts a new patch every day.
- **Five invented mushrooms and a hidden rule.** README, first paragraph.
- **"Its tag shows how others like it fared"** (README, How to play, step 2).
- **"It pays just one point" and "Nobody has tried pores yet, so it pays five"** (Scoring: "The less the Log knows about mushrooms like it, the more it pays.").
- **"Dead, points and all"** (Scoring: "Dying sets the day's bite points to zero."). The screen shows 1 going to 0.
- **"The death rules out two possible rules"** (the erratum shows "Your death ruled out two theories"; README: "If you die, your death goes in the Log and makes the puzzle easier").
- **"The dead may still make one call"** (README, step 4: "The dead may still make one call.").
- **"Name the rule. Earlier pays more"** (step 4: "more the earlier you make it"). The clerk's line on screen says "right pays eight".
- **"That leaves one rule. The round is cracked"** (Flushes: "When the Log leaves exactly one possible rule, the patch is cracked.").
- **"Its rule is printed", "Into the subreddit's own Field Guide", and "Thistledown called it"** (Flushes, and Honours: "Called it").
- **"A harder round sprouts at once"** (Flushes: "a new flush sprouts at once with a fresh rule, one step harder").
- **"Share your day under the pinned comment. Theories go there too"** (Reddit integration: a reply under the pinned comment; the pinned comment is for arguing about the rule; sharing is optional, hence "if you like" in the caption).
- **"Please do not eat real mushrooms"** (README, second paragraph).

Nothing is invented:
- Every picture is a real game screen or a real Reddit capture.
- The tap rings and pencil notes are marks drawn over the screen, not new UI.
- No comments, players or community activity are added.
- On Reddit there are only the post, the stickied comment and the one real reply.

## Watch for

1. **The Reddit captures are older and moderator-view.** The post in row 2 is Patch the Second (Monday the 7th), not the story's day. The voice says "Every day", which is true, and row 3 then shows today's card. The crops leave out the moderator box, the sidebar and the moderator buttons.
   - If r/ProbablyEdible is public by render time, run `tools/video/reddit-capture.ts` (see PLAN.md) for logged-out captures and use the same crops on those.
     Done 2026-12-07: logged out on the phone web Reddit covers the new community with an "Unreviewed Content" sheet, so the film keeps the desktop crops above (see PLAN.md).
   - The reply in row 16 was posted by the developer's own test account through the game's real share flow. If that should not stand in for the community, crop row 16 down to the stickied comment alone (source y820-875).
2. **Row 10 hides the tally grid on purpose.** B's Fig. 2 tag shows "stout stem: four eaten, four dead", and B then lives. That is real deduction, but the script cannot explain it in the time. The script also does not know what the second standing theory was, so it must not claim that B "ruled out stout stems".
3. **The Canary is not A.** Row 12 shows u/saltmarsh_ian as The Canary on screen. The voice names only "Called it".
4. **Check the share-line box** in row 15 against the real DOM before rendering, because it was read off a still.
5. **Runtime.** The film runs 57.35 s. If the voice runs long, take the time from row 13 (down to 2.0 s) and row 5a (start at C0.30), not from the death or the call.
