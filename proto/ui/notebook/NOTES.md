# The forager's working notebook

A static mock-up of every screen of Probably Edible, read as one page of a ruled field notebook. Open `index.html#<state>`.

| Hash | What it shows |
| --- | --- |
| `#inline` | feed card for today's post |
| `#inline-old` | feed card of an earlier day, a door to today |
| `#plate` | expanded, first visit, nothing chosen |
| `#selected` | a mushroom chosen, its six trait lines, "Eat it" live |
| `#chew` | the two seconds of chewing |
| `#lived` | tick, points, survival line |
| `#died` | cross stamp, mourning card |
| `#call` | Call it builder with a guess the Log refuses |
| `#end` | the end card (survived) |
| `#cracked` | field-guide leaf of the cracked flush, new flush sprouting |
| `#log` | the Log scrolled, filter "slate" on |
| `#call-ok`, `#call-cap`, `#end-dead` | extras: an accepted guess, the ten-slip cap trait, the end card after a death |

It is clickable enough to walk a sitting: tap a specimen, Eat it, chew, Eat another, die, Close the day; Call it and build a sentence (the refusal is computed from the mock Log, try "is slate" and "has no stout stem"); tap filter words.

Files: `index.html` (shell and the ink-mark sprite), `style.css`, `mock.js` (data only), `app.js` (one function per component, one preset per state), `frame.html` + `frame.js` + `shoot.sh` (screenshots, see the last section).

## The rule of the look

Print is only what the stationer printed on the notebook: the title, the day's form, the ledger's column heads, the blank form on the end card, the field-guide leaf, the mourning card, and the two kinds of label (the vermilion one and the "Refused" / "Cracked" rubber stamps). Everything the forager added is handwriting, pencil, string, or a stamp.

Vermilion is on death words ("died", "3 dead", "You died.", "deadly") and on the one primary label per screen. Green is on the survival tick and nowhere else. Fates never rely on the colour: a tick and a cross are different shapes and each sits next to its word.

## Palette

| Token | Value | Use |
| --- | --- | --- |
| `--paper` | `#efe6d2` | the page, with a 10% alpha grain tile so it is not a flat fill |
| `--paper-light` | `#f7f1e0` | slips, mourning card, field-guide leaf, text on the vermilion label |
| `--paper-tag` | `#e3d4b1` | manila string tags, the slip now pasted in |
| `--ink` | `#2b2118` | print and pen |
| `--ink-soft` | `#594937` | second voice, 6.9:1 on paper |
| `--pencil` | `#5c5852` | tallies, asides, margin numbers, 5.6:1 on paper |
| `--rule` / `--rule-strong` | ink at 16% / 42% | ruling / column and margin rules |
| `--twine` | `#85683f` | string |
| `--vermilion` | `#b3301a` | death words and the primary label, 5.0:1 both ways |
| `--stamp` | `#1b1613` | the pressed cross, rubber stamps |
| `--tick` | `#2a6a3d` | the fountain-pen tick |

## Type

IM Fell English (`Fell`, `Fell SC`) for print, La Belle Aurore (`Aurore`) for anything written.

| Token | Size | Use |
| --- | --- | --- |
| `--print-s` | 15px | column heads, captions, small print (the floor for print) |
| `--print-m` | 17px | the day's form, form labels |
| `--print-l` | 21px | title in the book, "The Log", primary label (Fell SC) |
| `--print-xl` | 28px | title on the feed card (34 on a wide card), the revealed rule (25 to 33) |
| `--hand-s` | 17px | asides, what was eaten, filter words (the floor for handwriting) |
| `--hand-m` | 20px | Log names and fates, trait lines, slips, tally |
| `--hand-l` | 24px | margin note, tag name, Call it sentence, form answers |
| `--hand-xl` | 36px | the verdict |

La Belle Aurore sets its words very far apart. `--hand-words: -0.2em` closes them up and is applied to every handwritten selector in one grouped rule near the top of `style.css`. If a new handwritten element looks gappy, it is missing from that list.

`--row: 28px` is one ruled line. Trait lines, the blank lines under them and the lines behind the Call it gap all use it.

## Components

- **Masthead** (`.masthead`): title, "Patch No." printed with the number written in, a thick-thin printer's rule, the day's form in italic. The card adds the date in handwriting; the book drops it for height.
- **Specimen** (`.specimen`): the drawing plus one SVG over it (`viewBox 200 x 340`: 240 for the drawing, 100 for the tag). The SVG draws two turns of string round the stem, a knot, the string down to the eyelet, and the manila tag with five pay dots. Everything scales with the column, strokes stay at 1.3px. `tie: {x, y, w}` says where the stem is in the drawing's own 200 x 240 box and is hand-set in `mock.js` for the eleven specimens shown; the art generator should export it. States: `is-chosen`, `is-lived` (ghosted, ticked), `is-died` (ghosted, stamped). On the old feed card the tag carries a word instead of dots.
- **Hand** (`.hand`): five specimens across, always.
- **Panel** (`.panel--*`): whatever sits between the hand and the Log. Note, tag read-out, chew, verdict, Call it, end card, leaf.
- **Trait lines** (`.likes`, `.like`): label, a row of small ticks and crosses (one per tasting, ticks first), then the sentence "6 eaten, 3 dead". Past nine tastings the marks become pencilled tally gates.
- **The Log** (`.ledger`): printed head and column heads, a filter line, then rows. Each row: number pencilled left of the margin rule, a 44px drawing, who, tick or cross with the word, points right of a second column rule, and under the name what was eaten in words. Wrong calls are a struck sentence with what it cost; a right call is "called it with 9 theories standing", underlined. Your own rows lead with a pencilled "you". Old-timers have no "u/" and, when they die, their running count ("his 12th death").
- **Filter words** (`.filter`): one line pulled sideways on a phone, wrapped on desktop. The chosen word is ringed in pen, the matching word in each row is underlined in pencil, and a summary line ("slate: 7 eaten, 3 dead", "show all 13") appears.
- **Tally** (`.tally`): the ledger's foot. Pencilled gates, then the words. Where there is room (388px and up) the earlier theory counts stay visible, struck out, before the current one.
- **Bar** (`.bar`): under a double rule. Left a pen-boxed word (`.penbutton`), middle a two-line pencil note, right the vermilion label (`.labelbutton`). Disabled, the label is an unprinted outline.
- **Call it** (`.panel--call`): the sentence in handwriting with two slots, a verdict line, six trait words, and that trait's slips in two columns ("is slate" / "is not slate"). The trait used in the other gap is struck out. A refused guess gets a small "Refused" stamp, the reason underlined ("Hester ate one and lived"), a thumbnail of the mushroom in question and the line number; on desktop that line is also boxed in pencil in the Log.
- **End card** (`.return`): the verdict, then a printed form filled in by hand (points, days in a row, days since your last death, the patch), a quiet underlined "Share under the pinned comment", the small print. After a death the old numbers are slashed and 0 written beside them.
- **Mourning card** (`.epitaph`): black-edged, printed, pinned.
- **Field-guide leaf** (`.leaf`): running head, the rule in large print, three figures with the old books' dagger for "deadly", the record written across it and underlined, the two honours as printed titles with names written after them. Below it on the ruled page, three small specimens coming up from a pencil ground line and a note on the new flush.
- **Marks** (sprite in `index.html`): `#mark-cross`, `#mark-tick`, `#pen-line`, `#pen-arrow`. The `#ink-press` filter gives the large stamp its bare patches and rough edge; small crosses in the Log do not use it.

## Layout

- Phone: one grid column, rows masthead / hand / panel / Log / tally / bar. Only `.ledger__rows` scrolls. Call it, the end card and the leaf take the Log's room; at 780px tall and up the Log stays under the end card.
- Short phones (700px and under): the hand draws in, the Log drops its filter line while a verdict or tag is showing, and Call it hides the masthead and its own title so ten slips fit at 360 x 640.
- Desktop (760px and up): an open spread with a stitched gutter. Plate, panel and bar on the left page, the Log and tally on the right. A refusal's cited line is scrolled to and boxed. Targets on the right page are mouse-sized (32 to 38px).
- Feed card: everything that matters ends by about 400px; only the small print sits below 440. From 600px wide the specimens go left and the news right.

## Motion

- **Choosing a tag**: the drawing lifts and grows about 10% from its foot with a slight overshoot (220ms), two pencil strokes are drawn under it left to right (400ms), and the string and tag swing once from the knot and settle (900ms, 6 degrees falling to nothing). The other four drop to half strength. It should feel like picking one up by its string.
- **Chew**: three bites at 250, 850 and 1450ms. Each bite removes a scalloped piece of the cap at once (a mask, no fade) and the drawing gives a short nod (220ms: tips 3 degrees, dips 3px, comes back). Pencil crumbs appear at the second bite. The three dots after "Chewing" come up one after another on a 1.2s loop. No easing on the bites themselves: teeth are abrupt. Resolves at 2000ms.
- **Tick**: drawn in one stroke from the left, 420ms, slow-fast-slow, like a pen. Nothing bounces. The "+4" is simply there.
- **Stamp**: arrives large (190%) and transparent, lands in 120ms slightly under size, recovers to full in the last 80ms. No fade out, no shake of the page. The mourning card is already pinned when the stamp lands.
- **Sprouting**: each of the three comes up from the ground line, widening as it rises, 700ms with a small overshoot, staggered 150 / 350 / 600ms.
- **Reduced motion**: all of the above is switched off and every end state is the resting state (underline drawn, bites present, tick whole, sprouts up).

## What is weak

- **Small phones when something is chosen.** At 360 x 640 the six trait lines leave the Log one and a half rows. It is in view and scrolls, but the Log is the heart and it is squeezed. A two-column trait block would give it back about 80px, at the cost of the marks.
- **Log rows are tall** (about 78px): name line plus two lines of description, because the handwriting cannot go under 17px and is wide. Five rows show at 390 x 844, two and a half at 360 x 640.
- **Handwriting legibility.** La Belle Aurore at 17px is readable but slow, and "u/" names with underscores look odd in it. If the jury finds the Log hard to read, the fix is to set the description line in Fell italic 15px and keep handwriting for names and fates.
- **Call it on a short phone** hides the masthead (and so the day's form) and shrinks the hand to make room for the ten cap slips. The slip grid is plain; the slips do not move into the sentence, they only tick.
- **Tall phones have a blank ruled stretch** in Call it and under the leaf. It reads as notebook page, but it is unused room.
- **Desktop left page** is mostly empty ruled lines on first visit, and the filter words wrap to four lines on the right page.
- **The fate strip on the feed card** uses initials ("MT", "p") in place of avatars. Real snoovatars with the stamp over them are in the spec and not mocked.
- **Stamp texture** is an SVG filter, fine for one or two large stamps, not for many. It will look slightly different in Safari.
- **Old-timer portraits, mute button, life list, logged-out hand, retry state, "cracked while you were chewing"** are not drawn.
- **Wide feed card** leaves the specimens at about 130px between two bands of empty paper; they could be larger if the right column gave up width.

## Things a port should know

- The mock's hidden rule is the brief's sentence, "Deadly if it is slate and has no ring". With the engine's current tier 2 band (16 to 40%) that rule kills 12.5% and is not a legal theory; swap in a real one when wiring data. The Log, the trait counts and the refusals in the mock are all consistent with that rule.
- Trait counts and refusals are computed in `app.js` from the mock Log with the same logic as `traitStats` and `ruleKills`; nothing on screen is typed in by hand except tallies and theory counts.
- The feed card's fine print is the footer line from the spec. The date is Friday 4 December so the tier matches the weekly ramp.

## Screenshots

`tools/ui/shot.ts` cannot lay a page out narrower than 500px: headless Chrome clamps the window, so a "390 wide" shot of `index.html` is a 500px layout with the right side cut off. `frame.html` puts `index.html` in an iframe of the exact size and is what `shoot.sh` shoots:

```
sh proto/ui/notebook/shoot.sh                      # the full set into shots/
sh proto/ui/notebook/shoot.sh DIR 360 640 call log # named states at one size
node tools/ui/shot.ts proto/ui/notebook/frame.html out.png --w 390 --h 844 --hash plate@390x844
```

`shots/` holds every state at 390 x 844, the two feed cards at 390 x 512, `plate-360.png` (360 x 640), `plate-desktop.png` (900 x 640), `inline-320.png`, `inline-720.png`, and the extras `call-ok.png` and `end-dead.png`. Every expanded state was also checked at 360 x 640, 430 x 932 and 900 x 640, and both feed cards at 320, 390 and 720.
