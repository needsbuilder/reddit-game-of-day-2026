# The printed plate: notes for the port

One page of a published mushroom book. Everything the book says is letterpress (IM Fell); everything a reader did to the book is pen (La Belle Aurore): the first-visit margin note, the ring round the chosen figure, the tick, the points, the words in the Call it blanks, the reader's own lines in the Log, the numbers on the end card. Death is the only thing the book itself prints in colour, and it admits it the way books do: with an erratum slip.

## Files

- `index.html`: the shell and the "sorts" (one inline SVG of symbols: stamp, tick, swelled rule, pen arrow, and the wear filter for large stamps).
- `style.css`: tokens first, then one block per component, then two layout overrides (short phones, desktop spread), then motion.
- `mock.js`: data only, plus small copies of `traitIndices`, `chipLabel`, `ruleKills`, `describeRule`, `traitStats` from `src/shared`. The hidden rule is in here because this is a mock.
- `app.js`: one function per component, returning markup. State is one object `S`; `PRESETS` maps each hash to a state.
- `shoot.sh` retakes `shots/`. `audit.sh` loads every state at every size and prints overflow, tap targets under 44px, type under 15px (17px for handwriting) and how tall the Log is. `matrix.sh <dir> <w> <h>` shoots all states at one size.

States: `#inline #inline-old #plate #selected #chew #lived #died #call #end #cracked #log`, plus `#call-ok` (a guess the Log allows) and `#end-dead`. Left and right arrow keys walk through them. From `#plate` the flow is clickable: choose, sift, eat (Fig. 3 kills), call, end.

**Screenshots under 500px wide need `@width` in the hash.** Headless Chrome will not lay a window out narrower than 500px, so `shot.ts --w 390` on its own gives a 500px layout with the right side cut off. `--hash plate@390` makes the page show itself in a 390px frame. `shoot.sh` does this.

## Palette

| token | value | use | contrast on paper |
|---|---|---|---|
| `--paper` | `#f0e8d5` | the page | |
| `--paper-plate` | `#f5eedd` | inside a plate frame | |
| `--paper-slip` | `#f9f4e6` | erratum slip, active blank, text on vermilion | |
| `--ink` | `#2b2017` | print | 13.0 |
| `--ink-soft` | `#5a4836` | captions, asides, disabled labels | 7.1 |
| `--ink-faint` | `#8f7d63` | rules and spent type only, never words that matter | 3.3 |
| `--rule` | `#bfae90` | hairlines between rows | |
| `--pen` | `#27242c` | handwriting | 12.5 |
| `--vermilion` | `#b32f18` | death, and the one primary button | 5.2 (5.7 for slip on vermilion) |
| `--stamp` | `#17130f` | the pressed cross | |
| `--tick` | `#2e6a3e` | the tick, the only green | 5.3 |

No gradients except hard-edged masks (the bites), no shadows, no radius anywhere except the pay dots.

## Type scale

Faces: `Fell` (regular, italic), `Fell SC` (true small caps, for running heads, section heads, old-timers' names and primary buttons), `Aurore` (handwriting).

| token | px | use |
|---|---|---|
| `--t-small` | 15 | floor for print: captions, asides, table counts |
| `--t-body` | 16 | body, Log names, chips |
| `--t-lead` | 18 | running title, Log title, plain buttons |
| `--t-head` | 20 | primary buttons, survival line, printed half of the Call it sentence |
| `--t-rule` | 26 | the revealed rule on the field-guide page |
| `--t-title` | 30 | feed-card title (38 on a wide card) |
| `--t-fate` | 40 | "You lived." / "You died." |
| `--t-hand` | 20 | handwriting in the Log (18 for the second line; floor is 17) |
| `--t-hand-lg` | 27 | margin note, end-card numbers (25 in blanks, 40 for the points by the tick) |

IM Fell has old-style figures only: 1 looks like a small-cap I and 0 like a small o. So nothing prints a lone zero ("none dead", "none eaten"), and where a number is the reader's it is in handwriting, which has ordinary figures.

## Components

- **Running head** (`.runhead`): Patch No. left, title in small caps centre, date right, double rule under. On the field-guide page the centre reads "The Field Guide".
- **Plate** (`.plate`, `.plate-frame`, `.fig`): thick-thin engraved frame; five figures at two heights; each figure is one button holding the drawing, "Fig. n." and pay dots. The announced rule form is the plate's caption. The drawing is 118% of its column and bleeds over its neighbours' white; `mix-blend-mode: multiply` makes that safe.
- **Pay dots** (`.dots`): five 6px dots, n filled. The number is in the figure's accessible name and in words in the explanation ("Pays 4 if you live").
- **Explanation** (`.explain`): empty until a figure is chosen (first visit: the margin note). Then the tag in words, pay, and a 3 by 2 table of the six trait values with "4 eaten, 3 dead". Each cell is a button that sifts the Log; the pressed cell is reversed out.
- **The Log** (`.log`, `.obs`): head with the tally (always in view), optional sift line with "Show all", rows newest first. A row: number, thumbnail, name (old-timers in small caps, u/names in roman, you in pen), fate mark plus word plus points, abbreviated tag. Wrong calls are a struck sentence and "Lost 2 points"; right calls read "called it with 9 theories standing". When sifted, the matching word in each row is underlined.
- **Action bar** (`.bar`): primary on the right under the thumb. `.btn--primary` is a vermilion printed label with an inner rule; `.btn--plain` a double-ruled box; `.btn-text` underlined words.
- **Stage** (`.stage`): the chosen figure alone in the frame for chew, lived, died.
- **Erratum slip** (`.erratum`): "Fig. 3, for *probably edible* read *deadly*", the epitaph, what it cost and what it bought. Paler stock, hairline edge, turned one degree, laid over the frame's bottom edge.
- **Call it** (`.call`, `.sentence`, `.blank`, `.chips`): a two-line printed form with ruled blanks filled in pen, a six-row table of words (one row per trait), one control to turn the active blank round ("is slate" to "is not slate"), and the verdict line. The joiner is printed, since the day's form fixes it. A trait used in the other blank greys its row.
- **Verdict** (`.verdict`): refusal shows the contradicting entry's thumbnail and mark: "The Log says no. Hester ate one and lived (No. 2)." and disables Call it. Otherwise it states the stakes in numbers.
- **End card** (`.endcard`, `.end-hand`, `.leaders`): the hand as a small plate with what each bite did, the fate, three dot-leader lines with numbers written in, the patch line, "Read the theories", and the share control as plain underlined words.
- **Field-guide page** (`.guide`, `.honours`, `.sprout`): the rule large, two specimens that differ only in the trait that mattered, the record, honours as a ruled list with small-cap terms, an errata joke for the dead, and the next flush as three caps coming up through a ground line.
- **Feed card** (`.card`): the plate ends at 434px; only the disclaimer sits below it. Under 600px one column; from 600px a spread, figures composed two above and one below on the left, letterpress on the right.

## Motion

Print never moves. Only the reader's hand and mouth do.

- **Choosing a figure**: a pen ring is drawn round "Fig. n." in 280ms, ease-out, one stroke that overshoots its start. The other four drop to 70% ink in 200ms. Nothing lifts or scales. Sound: pencil scratch.
- **Chew** (2s): three bites come out of the cap rim at 0.35s, 0.87s and 1.39s (hard-edged mask holes, no fade), each with a 3px dip and one-degree tilt of the figure, like a hand jolted by a jaw. The three dots after "Chewing" are set one per bite. The bar says "No going back now." and offers nothing. It should feel slightly too long.
- **Tick**: one stroke written in 420ms, slow into the corner and fast out of it, starting from a small pool of ink. "+4" is wiped in left to right straight after, as if written. Then nothing: no bounce, no glow. Sound: shop bell.
- **Stamp**: arrives from 1.6x in 160ms accelerating, stops dead, settles 5% in the last frames. It should feel like a thump, heavier than anything else on the page. The erratum slip slides up 14px and turns into place 300ms later, as if tipped in by hand. Sound: harmonium wheeze on the slip, not the stamp.
- **Your line in the Log**: not animated here. In the port, write it in (left-to-right wipe, about 500ms) after the tick or stamp settles.
- **Sprouting**: three caps rise through the ground line over 700ms, staggered 180ms, and stop at different heights.
- `prefers-reduced-motion`: all of it is instant, and the chew shortens to 0.9s with no bites.

## Decisions worth knowing

- The trait statistics and the Log filter are one control. There is no separate chip row.
- Chew, lived and died replace the hand with the one figure, so the hand is not on screen for those three states. "Eat another" goes back to the plate, where Stop is still offered.
- Polarity in Call it is one "turn it round" control on the active blank instead of 40 chips. Twenty-one words fit a phone at 44px; forty do not.
- Log rows use an abbreviated tag ("slate scaly bell, crooked, bare, pores") so most rows are two lines. The full tag is in the explanation and the stage caption.
- An old post shows its plate revealed (stamps and ticks on the three figures, the rule as caption), one result line, one line about today, and the button.

## What is weak

- **The old-style 1 and 0.** "1 eaten, 1 dead" and "No. 11" read as I and II to anyone who has not met old figures. Zeros are written out; ones are not. If playtests stumble, spell small counts in the table or subset a face with lining figures for numbers only.
- **Selected at 360x640**: the Log shows three rows (165px). At 360x640 after dying it shows two and a half (152px; the slip takes the room).
- **Bite positions** are guessed per cap shape (`.bitten[data-cap]`). On crooked stems and narrow caps they can miss or leave a fleck. The generator should export the cap rim.
- **The reader's own Log rows** run to three lines in handwriting on a phone.
- **Sifting is not discoverable** beyond the words "Tap one to sift". The cells look like a table, which is the point and the problem.
- **End card on a tall phone** is centred with a lot of paper above and below; the button sits mid-screen.
- **Desktop plate** leaves blank paper under the explanation before anything is chosen. The stage and field-guide page on desktop are a centred left page beside the Log, competent but not composed.
- **Stamps on small thumbnails** (feed-card strip, 34px) cover most of the mushroom they condemn.
- **No avatars.** The printed table has names only. If snoovatars are required they need their own treatment (a small engraved-oval portrait column), not designed here.
- **Not built**: old-timer bio on tap, retry state for a failed call, logged-out guest hand, "cracked while you were chewing", the Life list, focus management after a state change (the mock re-renders and drops focus).
- The paper is flat colour. No laid texture was added; it may look too clean next to the drawings.
