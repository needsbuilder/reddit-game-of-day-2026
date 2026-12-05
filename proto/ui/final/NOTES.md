# Probably Edible: the reference design, notes for the React port

One page of a published mushroom book. The design has four hands, and every mark on screen belongs to exactly one of them:

| hand | face | what it sets |
|---|---|---|
| **the printer** | IM Fell (roman, italic, true small caps) | everything the book says: titles, the rule form, Fig. captions, the mushroom in a Log row, the fate word, table labels, button labels, the erratum slip |
| **the forager** | La Belle Aurore, pen | everything a player wrote: signatures in the Log, the words in the Call it blanks, the tick, "+4", "You lived.", "You died.", the ring round what is chosen, the first-visit margin note |
| **the keeper** | La Belle Aurore, pencil grey, and pencil strokes | the running record: line numbers, tally gates, struck theory counts, the remark under a death or a call, the note in the action bar, the box round a cited line |
| **the stamp** | a black pressed cross | death, and only death |

Two rules follow from this and should survive the port:

1. **Print never moves.** Only a hand or a mouth does (see Motion).
2. **Print carries no figure under twenty-one.** IM Fell has old-style figures only: its 1 is a small-cap I and its 0 a small o, so "11" reads "II" and "10 fed" reads "Io fed". Counts are therefore words (`count()`: "nine fed", "four eaten, three dead", "cracked in twelve tastings"), and patches and dates are ordinals (`patchName()`, `ordinal()`: "Patch the Fourteenth", "the ninth of December"). Numbers that are still moving (the tally, points, line numbers, the end-card totals) are written in by hand, and the hand has plain figures. "Fig. 1." is the one exception: it reads as a roman one and means the same. If a lining-figure subset is ever bundled, `count()` can be switched off in one place; until then do not print digits.

A third rule is the affordance: **anything tappable that is not a boxed button or a figure has a hairline under it** (trait labels, old-timers' names, the small figures on the stage, "Show all", "Share this"). The one selected state is a pen loop (`penRing()`), never a fill.

## Files

- `index.html`: the shell and the "sorts" (one inline SVG: the stamp, the tick, the wear filter for large stamps, the margin-note arrow).
- `style.css`: tokens first, then one block per component, then three layout blocks (tall phone, short phone, desktop spread), then motion.
- `mock.js`: data, plus small copies of `traitIndices`, `chipLabel`, `ruleKills`, `describeRule`, `traitStats` from `src/shared`, plus `count`, `ordinal`, `patchName`. The hidden rule is in here because this is a mock.
- `app.js`: one function per component, returning markup. State is one object `S`; `PRESETS` maps each hash to a state.
- `shoot.sh` retakes `shots/` (every state at 360x640, 390x844, 430x932, 900x640; feed cards at 320, 390, 720 by 512).
- `audit.sh` loads every state at every size and prints overflow, anything under the bar, tap targets under 44px, type under 15px (17px for handwriting), clipped text, and how tall the Log's rows are. All required sizes print `ok`.
- `sheet.html?w=390&h=844&s=plate,selected,chew`: several states side by side, for looking at.

States: `#inline #inline-old #plate #selected #chew #lived #died #call #end #cracked #log`, plus `#call-ok` (a guess the Log allows), `#call-empty` (blank form, worst-case five-row table) and `#end-dead`. Left and right arrow keys walk through them. From `#plate` the flow is clickable: choose, show only its like, eat (Fig. 3 kills), pick another from the stage, call, end.

**Screenshots under 500px wide need `@width` in the hash.** Headless Chrome will not lay a window out narrower than 500px, so `shot.ts --w 390` alone gives a 500px layout with its right side cut off. `--hash plate@390` makes the page show itself in a 390px frame. `shoot.sh` does this.

## Tokens

### Palette

| token | value | use | contrast on `--paper` |
|---|---|---|---|
| `--paper` | `#f0e8d5` | the page | |
| `--paper-plate` | `#f5eedd` | inside a plate frame | |
| `--paper-slip` | `#f9f4e6` | other stock: erratum slip, tags, an active blank, text on vermilion | |
| `--ink` | `#2b2017` | print | 13.0 |
| `--ink-soft` | `#5a4836` | captions, asides, the "wanted" line in place of a disabled button | 7.1 |
| `--ink-faint` | `#8f7d63` | hairlines under tappable words only, never words | 3.3 |
| `--rule` | `#bfae90` | hairlines between rows | |
| `--pen` | `#27242c` | handwriting | 12.5 |
| `--pencil` | `#57534d` | line numbers, gates, bar notes, struck counts | 6.3 |
| `--vermilion` | `#b32f18` | death, and the one primary button | 5.2 (slip on it 5.7) |
| `--stamp` | `#17130f` | the pressed cross | |
| `--tick` | `#2e6a3e` | the tick, the only green | 5.3 |

No gradients except hard-edged masks (the bites), no shadows, no radius anywhere except dots.

### Type

Faces: `--print` (Fell roman and italic), `--caps` (Fell SC, true small caps: section heads, old-timers' names, primary buttons, "Fig." references), `--hand` (Aurore).

| token | px | use |
|---|---|---|
| `--t-small` | 15 | floor for print: captions, asides, table counts, Log descriptions |
| `--t-body` | 16 | body, trait labels, Call it words |
| `--t-lead` | 18 | running title, "The Log", plain buttons, slip head |
| `--t-head` | 20 | primary buttons, survival line, printed half of the Call it sentence |
| `--t-rule` | 28 | the revealed rule (32 on a tall phone, 38 on desktop) |
| `--t-fate` | 30 | "You lived." / "You died." on the account |
| `--t-title` | 34 | feed-card title (fluid 34 to 46 on a wide card) |
| `--h-small` | 17 | floor for handwriting: line numbers, bar notes, "you" |
| `--h-note` | 18 | the remark under a death or a call |
| `--h-body` | 20 | signatures, points, figures written in (`.num`, `.signed`) |
| `--h-large` | 26 | margin note, words in a blank, "You lived." on the stage |
| `--h-fate` | 32 | "You died." on the stage |
| `--h-points` | 40 | "+4" beside the tick |

Measure: `--gutter` 12px, `--tap` 44px.

## Components and their states

- **Running head** (`.runhead`): title in small caps left, "Patch the Fourteenth" right (the date joins it from 760px), double rule under. `.runhead--guide` reads "The Field Guide of r/sub" and wraps to two lines on a phone.
- **Tally** (`.tally`, `gates()`): `[gates] 9 fed  [gates] 3 dead  34 23 14 theories left`. Printed words, pencil gates (four strokes and a slash per five), figures in pen, "dead" in vermilion, the last two earlier theory counts struck through. A `.sr` span carries the plain sentence. Used in the Log head, on both feed cards and on the end card.
- **Plate** (`.plate`, `.plate-frame`, `.fig`): thick-thin engraved frame; five figures at two heights; each is one button (the whole column) holding the drawing, its tag and "Fig. n.". The announced rule form is the plate's caption. States of a figure: rest; `is-selected` (pen loop round "Fig. n.", `aria-pressed`); `is-aside` (drawing and tag at 50% while another is chosen; the caption stays full ink); `is-eaten is-lived` (bitten, tick, "+4" in pen where the tag was, disabled); `is-eaten is-died` (bitten, stamp, "died").
- **Pay tag** (`payTag()`, `.tag`): a shipping tag on other stock, both left corners clipped, an eyelet, twine up to the stem, tilted a degree or two, five dots. Dots are 9px at 360 wide and grow with the column. The number is in the figure's accessible name ("Pays 4 of 5") and in words in the explanation. `payDots()` is the same thing bare, for running text.
- **Explanation** (`.explain`): nothing chosen: the handwritten margin note (first visit only) over a printed key (`.key`: what the dots mean; three bites; call once. One line on a short phone, two on a tall one, three on desktop). After a bite with nothing chosen: "Four banked. Two bites left: choose another, or stop." A figure chosen: its tag in words, dots and "pays four if you live", then the table.
- **Trait table, which is also the Log's filter** (`.stats`, `.stat`): two columns by three rows. A cell: the label with a hairline under it, a run of small ticks then crosses (one mark per tasting, they squeeze before they wrap), and "four eaten, three dead" ("none eaten", "none dead"; "dead" counts in vermilion). Pressed: pen loop round the label, `aria-pressed`, and the Log shows only its like. The accessible name is the whole sentence plus "Show only these in the Log."
- **The Log** (`.log`, `.obs`): head (title, a one-line subtitle that turns into the hint "tap a trait above to see only its like" while a figure is chosen, then the tally), optional filter line ("Only bare: six eaten, three dead. Show all"), rows newest first. A tasting row: pencilled number, thumbnail, name, fate (mark plus word, then "+4" in pen), abbreviated tag in print italic ("slate scaly bell, crooked, bare, pores"; the filtered word is underlined in pen). Under a death or a call, one remark in pen ("Cause of death: confidence.", "Said it smelled fine. His twelfth."). Names: old-timers are printed in small caps with "old-timer" in italic, and the name is a 44px button that opens their bio inline (`.obs-bio`, with "Deceased twelve times."); u/names are signed in pen at 20px; the viewer's own rows have a pencilled "you" before the signature. Calls: "u/x called it:", "wrong", the sentence struck through; or "u/x called it, with nine theories still standing", tick, "right", "+17". `is-cited`: a pencil box round the row a refusal names, scrolled into view. Each row carries `--lean` and `--drop` (derived from its number) so no two signatures sit exactly alike.
- **Action bar** (`.bar`): quiet action left (`.btn--plain`), a two-line pencil note in the middle (`.bar-pencil`: "3 bites left", "one call a day"), the one primary right (`.btn--primary`, vermilion label with an inner rule). **A disabled action is not drawn as a button**: no box, no fill, just a line of italic print saying what is wanted first ("Choose one to eat", "Fill both blanks", "Declined", "Called already"); it is still a `<button disabled>` whose accessible name is "Eat it: Choose one to eat". During the chew the bar holds only "No going back now."
- **Stage** (`.stage`, `.stage-frame`): the plate re-set for chew, lived and died. The figure in the mouth is the principal figure (`.stage-fig`, large, left); the other four stay beside it at a smaller scale with their numbers (`.stage-rest`, `.rest-fig`; four in a row on a phone, two by two on desktop; after surviving they are buttons that take you back to the plate with that figure chosen). The top right corner is where the reader's hand writes (`.stage-hand`, `role="status"`): "Chewing..." and "It pays four if you are still here in two seconds."; or the tick, "+4", "You lived."; or "You died." in vermilion pen with the forfeit points struck and "0 points today". The full tag is the frame's caption. Under the frame: the survival line and what the tasting did, or the erratum slip.
- **Erratum slip** (`.erratum`): paler stock, hairline edge, one degree off true, tipped over the frame's bottom edge on the right. "Erratum. Fig. 3, for *probably edible* read *deadly*." The epitaph between rules. Small print: "Of a slate plain funnel cap, this Wednesday. Your death ruled out five theories. The patch is obliged."
- **Call it** (`.call`, `.sentence`, `.blank`, `.verdict`, `.call-struck`, `.words`): "Form of Assertion. One to a forager, per day." ("The deceased may apply."), "I, u/name, hereby assert that it is / deadly if it [blank] / and [blank]". Blanks are ruled lines filled in pen; the active one is on slip stock with a double rule. The verdict line: incomplete ("Two conditions are wanted."), refused (thumbnail with its mark, "The Log says no. Hester ate one that is slate and has dark gills, and lived (line 2). Declined, at no charge: change a blank."; also refuses a guess somebody has already had struck out), or open ("The Log has no objection. Nine theories stand, so right pays seventeen. Wrong forfeits two of your four points..."). Under it, "Struck out already:" lists earlier wrong calls with who and which line. **The words sit just above the bar**: a line of six traits (the open one ringed, one used by the other blank struck through in pen and disabled), then that trait's words two to a row with the polarity written out ("has a ring" / "has no ring"), the chosen one ringed. One to five rows of 44px. Filling the first blank moves to the second and opens the first unused trait.
- **End card** (`.endcard`): the hand as a small plate (bites, tick or stamp, "+4" or "died" under each eaten figure, the uneaten at half ink); "Account rendered / u/name, in account with the Patch"; "You lived." with the tick or "You died." in vermilion with the stamp, and "Two mushrooms eaten, one too many."; the bill (`.bill`: "To one slate striped funnel cap ... +4", "... died", "To calling it, with nine theories standing ... +17"); the ledger (`.ledger`: points today, days foraged in a row, days since your last death; on a death the old figure is struck and 0 written beside it); "The patch stands at" and the tally; "Share this under the pinned comment" as underlined words; the imprint. The bar holds a pencil note ("the Fifteenth opens tomorrow") and the primary, "Read the theories".
- **Field-guide page** (`.guide`): the rule large; "Cracked in twelve tastings, four dead."; Fig. A and Fig. B, which differ only in the trait that mattered ("slate, bare: deadly" stamped, "slate, ringed: wholesome" ticked); honours as a ruled list (The Canary, Called it, Errata: "For Major Thrupp read the late Major Thrupp; and so for..."); the next flush as three cap tips breaking a ground line, with its rule form. Only the cracked flush's numbers appear. Bar: "Its Log", "Forage the second flush".
- **Feed card** (`.card`): one plate frame ending at 420px; the imprint is the only thing below it. Head line (patch, date), title left-aligned, the rule form, three figures with Fig. captions, "Lately" (the eight latest fates as thumbnails with the mark in the lower right corner, and "Last to eat: u/name, who died."), the tally, "Forage". `.card--old`: that day's rule and "Cracked in nineteen tastings, six dead." under the title, the three figures stamped or ticked with "Fig. 1, deadly", then "Patch the Fourteenth is open today:", today's tally and "Forage today's patch".

## Layout by breakpoint

| | what changes |
|---|---|
| **Feed card under 600 wide** | one column: head, title and rule form, figures (they take whatever height is left), foot. Button bottom at 406px, frame bottom at 420px at 320 and 390 wide. Weekday dropped from the date; at 320 the date wraps under the patch name and the tally takes two lines. |
| **Feed card from 600 wide** | a spread: figures left (two above, one below between them), letterpress right. Frame bottom 420px, button bottom 402px. |
| **Phone, taller than 700** (390x844, 430x932) | one column: head, plate, explanation, Log, bar. Only the Log scrolls. The stage's principal figure is 21vh tall on every phone. Log head is two lines (title and subtitle, then tally with gates). The key shows two lines; the explanation prints the whole tag. Call it: form, Log, words, bar (the Log sits between the sentence and the words and is where the cited line is boxed). End: account, then the Log in what is left. Field guide: tall phones set the rule at 32px and the figures up to 31vh. |
| **Phone, 700 tall or less** (360x640) | row gap 4px, buttons 46px. The Log head is one line: no subtitle, no gates, one struck count. The key keeps one line; the explanation prints only the head of the tag ("Slate striped funnel cap."); a table that has been used as a filter folds away (the filter line carries the count, "Show all" brings the table back). The slip drops its first sentence. Call it and the end card hide the Log, and the form may scroll (it does not need to at 360x640, even with the five-row cap table). Errata row hidden on the field-guide page. |
| **Under 620 tall** (not a required size) | "Struck out already" hidden, field-guide figures 20vh. Nothing overlaps the bar at 375x600 or 320x568; the end card scrolls inside itself. |
| **Desktop modal, from 760 wide** (900x640) | a spread: left page 52%, right page 48% with a rule between. The Log is the right page in every state but one. Left page: plate, explanation, bar; or stage (principal figure 284px, the rest two by two); or form, words, bar; or account, bar. The field-guide page takes the whole spread: rule across the top, figures left, honours right, sprouts below, buttons bottom right. Two-line Log head, three-line key, full tags. |

Measured Log rows in view (`audit.sh`): 360x640: plate 215px, selected 164, lived 214, died 157, filtered 268. 390x844: plate 323, selected 294, lived 386, died 290. 430x932: 419, 370, 474, 378. Desktop: 526.

Thumb reach: the primary is always the bar's right-hand button. In Call it every choice (trait, word, polarity) is in the block directly above the bar; the blanks at the top only need a tap to go back and change one.

## Motion

Print never moves. `#app` carries `data-fresh` for exactly one render after the reader does something (`select`, `sift`, `trait`, `word`, `chew`, `verdict`), and only that thing is drawn. A state opened later or by its hash arrives settled, with nothing replayed.

| moment | what moves | duration, easing | sound |
|---|---|---|---|
| **Choosing a tag** | a pen loop is drawn round "Fig. n." in one stroke that overshoots its start (`draw`, stroke-dashoffset 100 to 0). The other four drawings and tags drop to 50% ink. Nothing lifts or scales. The same loop, same timing, for a trait cell, a Call it trait and a Call it word. | loop 280ms `ease-out`; fade 200ms linear | pencil scratch |
| **The chew** | 2000ms in all. Three bites come out of the cap rim at 350, 870 and 1390ms (hard-edged mask holes, no fade). With each, the figure dips 3px and tilts 1.2 degrees (`jaw`). The three dots after "Chewing" are set one per bite. Pencil crumbs appear at the second bite. The bar offers nothing. It should feel slightly too long. | each jolt 520ms `ease-in-out`, three times from 300ms; dots and crumbs 80ms | chewing, then a swallow at about 1800ms |
| **The tick** | one stroke from a small pool of ink, slow into the corner and fast out. Then "+4" is wiped in left to right as if written, then "You lived." the same way. Then nothing: no bounce, no glow. The Log row is already there. | stroke 420ms `cubic-bezier(.5, 0, .2, 1)` after 120ms; "+4" 300ms `ease-out` at 550ms; words 400ms `ease-out` at 850ms | shop bell on the stroke's end |
| **The stamp** | arrives from 1.6x, accelerating, stops dead at .95, settles to 1 in the last frames. A thump, heavier than anything else on the page. "You died." is written at 300ms, the struck points at 700ms. | stamp 160ms `cubic-bezier(.6, 0, 1, .6)` after 100ms; words 400ms and 300ms `ease-out` | a dull thud on contact |
| **The epitaph card** (erratum slip) | slides up 14px and turns from +1.5 degrees to its resting -1.1, as if tipped in by hand, after the stamp has landed. | 320ms `ease-out` at 450ms | harmonium wheeze, on the slip, not the stamp |
| **Sprouting** | three cap tips rise through the ground line and stop at different heights. | 700ms `cubic-bezier(.2, .7, .2, 1)`, staggered 180ms | |

Not animated here, worth doing in the port: the viewer's new Log row written in (left-to-right wipe, about 500ms, after the tick or stamp settles), and the new tally figure written while the old one is struck.

**`prefers-reduced-motion: reduce`**: every animation and transition runs in 0.01ms with no delay, so every end state is simply there. Choosing: the loop appears whole and the others are at 50% at once. Chew: 900ms, no jolts, no bites arriving; the figure is shown already bitten and held, all three dots set. Tick: appears whole with "+4" and "You lived.". Stamp: appears in place, no scale. Slip: appears in place at its resting tilt. Sprouts: already up. Sounds are unchanged.

## Accessibility

- Every control is a real `<button>` of at least 44 by 44px (the old-timer name button gets its height from negative margins so the row does not grow). Focus order is DOM order: head, plate, explanation, Log, words, bar. `:focus-visible` is a 2px ink outline.
- Nothing is told by colour alone: fates are a mark plus a word; pay is dots plus a number in the accessible name plus words in the explanation; a used trait is struck through; a disabled action changes its words and loses its box; "dead" counts are words.
- Print is never under 15px, handwriting never under 17px. All text is 5.2:1 or better.
- Live regions are polite: the explanation, `role="status"` on the stage's hand and on the verdict. Decorative marks are `aria-hidden`; the tally has a plain-sentence `.sr` twin.

## What came from where

Base: the plate (frame, running head, Fig. captions, erratum slip, numbered newest-first Log, trait table as filter, refusal wording, "print never moves").

From the notebook: the hand of five stays on screen in every state; tags tied with string; pencilled tally gates and struck theory counts; runs of ticks and crosses per trait; the Call it words in the thumb zone with polarity spelled out and the used trait struck; "You died." in vermilion pen with the struck points; the pencil note in the bar; crumbs at the second bite; "Struck out already"; the pencil box round the cited Log line.

From the counter: `count()` and spelled numbers; the Log's voice (signature in pen, mushroom in print, one handwritten remark, old-timer bios inline and running counts); "Form of Assertion", "Sign and call it", "Declined, at no charge"; "Account rendered, in account with the Patch" with a bill line per bite; "The patch is obliged."; "The Field Guide of r/sub", "wholesome", cap tips breaking the ground line, the desktop field-guide composition; the left-aligned feed-card title.

## What is weak or not done

- **"Patch No. 14" is printed "Patch the Fourteenth".** A consequence of the no-figures rule. The Reddit post title can still say "Patch No. 14". If that reads too precious, the alternative is a bundled lining-figure subset.
- **Short-phone hint.** At 700px tall or less the hint "tap a trait above to see only its like" is gone with the Log's subtitle; only the hairline under each label says a cell can be pressed.
- **The folded table** on a short phone: after filtering, the other five cells are hidden until "Show all". Changing filter is two taps there.
- **Bite positions** are guessed per cap shape (`.bitten[data-cap]`). On crooked stems and narrow caps they can miss. The generator should export the cap rim; the tag's twine also assumes the stem foot is at the bottom centre of the drawing.
- **Sprout positions** are tuned by hand for the three species in the mock. The port needs the cap's top from the generator.
- **320 wide** (not required): the four small figures on the stage are 39px wide, the viewer's own name clips by 4px, and the end card scrolls inside itself.
- **Handwriting repeats.** Rows lean differently, but a name signed twice still has identical letterforms. Fine at this density; do not add more script.
- **No avatars.** The register has names only. Snoovatars would need their own treatment (a small engraved-oval column).
- **End card and Log tally** both show on a tall phone, one above the other.
- **Not built**: retry state for a failed call, logged-out guest hand, "cracked while you were chewing", the Life list, the past-day expanded view, focus management after a state change (the mock re-renders and drops focus), sound.
