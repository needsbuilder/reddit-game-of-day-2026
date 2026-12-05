# Counter and register: notes for whoever ports this

A plate of five mushrooms on a shop counter, and a visitors' book of who ate
what with a fate column. Static mock-up: `index.html` + `style.css` (the
design), `app.js` (one function per component, returns an HTML string),
`mock.js` (the data `GET /api/patch` would send), `frame.js` (screenshot
helper only, do not port).

States by hash: `#inline #inline-old #plate #selected #chew #lived #died #call
#end #cracked #log`, plus `#call-ok` (a guess the Log accepts), `#call-empty`
(the blank form) and `#end-dead`. Every state can be opened cold, and the whole
sitting can be clicked through from `#inline`.

## Screenshots, and one trap in the tool

Headless Chrome on macOS will not make a window narrower than 500px, so
`shot.ts --w 390` crops a 500px layout instead of rendering a 390px one.
`frame.js` works round it: with a hash like `plate@360x640` the page shows
itself in an iframe of exactly that size. A plain `--hash plate` at the 500px
floor falls back to a 390px-wide iframe.

    node tools/ui/shot.ts proto/ui/counter/index.html out.png --w 360 --h 640 --hash plate@360x640

`shots/` holds every state at 390x844, the two feed cards at 390x512, 320 and
720, and `-360` (360x640), `-430` and `-desktop` (900x640) variants of the
states where the layout changes.

## Palette (all in `:root`)

| token | value | use |
| --- | --- | --- |
| `--paper` | `#f1e7d1` | the page, with two faint repeating gradients for laid lines |
| `--stock` | `#f9f2e1` | lighter card stock: tags, the docket, forms, cards, the plate |
| `--ink` | `#2b1f16` | print and handwriting (13.0:1 on paper) |
| `--ink-soft` | `#5a4636` | secondary print, engraved lines (7.2:1) |
| `--rule` | `#8f775a` | ruled lines only, never text |
| `--rule-faint` | `#cdbb97` | lines between Log entries |
| `--vermilion` | `#b3301b` | the word that goes with a death, and the one primary button (5.1:1 as text, 5.6:1 under the button label) |
| `--pen-green` | `#2c6a43` | the survival tick, nothing else |
| `--stamp-black` | `#17130f` | the cross stamp and mourning borders |

Nothing is told by colour alone: every death has the cross and the word
"died" or "dead", every survival the tick and "lived"; pay dots carry
`aria-label="pays 4 of 5"` and the docket says "pays four if you live".

## Type

IM Fell English (print), IM Fell English SC (small-cap labels, used where an
app would use an all-caps kicker), La Belle Aurore (anything a person wrote:
signatures, remarks, the margin note, what is written into form blanks, the
amounts on the bill).

| token | px | use |
| --- | --- | --- |
| `--fs-display` | 36 | feed title, the rule on a field-guide page, "You lived." |
| `--fs-title` | 26 | "You chew" |
| `--fs-lead` | 20 | buttons, survival line |
| `--fs-body` | 17 | body |
| `--fs-small` | 15 | the floor for print |
| `--fs-hand-large` | 34 | points won |
| `--fs-hand` | 22 | signatures |
| `--fs-hand-small` | 19 | remarks in the Log (handwriting floor is 17) |

A few sizes sit between tokens (16, 18, 19, 24) where a line had to fit; they
are literal in the CSS and could be folded into the scale.

**Numbers.** Fell's figures are old-style: 1 reads as a capital I and 0 as an
o, so "11 fed, 1 dead" looks like Roman numerals. Counts up to twenty are
therefore spelled out ("Nine fed, three dead, fourteen theories left", "the
third entry in the Log") by `count()` in `app.js`; larger ones stay figures,
where the other digits make them plain. Points won stay as handwritten "+5".
This is a copy decision as much as a design one and should be confirmed.

## Components (root class = component name)

- `feed`: the 512px card. Running head (Patch No., date), title, the day's
  form, three specimens on a shelf line, "Lately" with the eight latest fates
  as small marks, the tally, Forage. Everything ends by 380px, the disclaimer
  sits at the foot and may be cut. At 600px and wider the words go left and the
  shelf right. `feed--old` swaps the form line for that day's result and rule,
  stamps the three specimens with what they were, and the button says "Forage
  today's patch".
- `masthead`: running head, the day's form, the tally. Always in view.
- `plate` > `specimen` (a button) > `specimen__figure`, `specimen__string`,
  `tag` with `dots`. The dish is one stretched SVG behind the hand. Chosen:
  the figure lifts 10px, the others fade to half, a `pen-ring` is drawn round
  the tag. Eaten: the drawing fades and carries a tick; killed: the pressed
  cross sits over it.
- `margin-note`: the one handwritten hint, first visit only. After the first
  bite `sitting-note` takes its place ("Banked today: five. Two bites remain.").
- `docket`: the chosen tag turned over. Name in words, pay, then six `stat`
  buttons, each a trait value with a small tally of ticks and crosses and the
  words "five eaten, three dead". Tapping a stat filters the Log to it.
- `chewing`: "You chew..." and a pen line that takes the two seconds.
- `verdict--lived`: tick, "You lived +5", survival line, what is banked, the
  shop bell on its bracket.
- `mourning`: black-bordered card with a thin inner line, one engraved urn
  (inline SVG symbol `#urn`), the name in small caps, the epitaph, the cause,
  and what the death did for the patch. No willow: at this size it read as
  clutter.
- `form` (Call it): "I, u/name, hereby assert that it is deadly if it [blank]
  and [blank]." `blank` buttons are filled in handwriting; the active one has
  a heavier line and a caret. `clerk` is the live ruling: what is wanted, the
  refusal ("Declined, at no charge. Hester ate one and lived. The third entry
  in the Log." with that mushroom and its mark), or the stakes. `tray`: trait
  tabs, then two rows of slips, how it is put ("is" / "is not", "has a ... cap"
  / "has no ... cap") and which value. The ring has only its two slips. The
  trait used by the other blank is struck out.
- `account` (the one end card): fate with its mark, the bites as lines of a
  bill, a `ledger` with dotted leaders and handwritten amounts (points, streak,
  days since last death), the patch line, and the share action as a quiet
  underlined line. The primary button is "Read the theories".
- `guide` (cracked): field-guide head, the rule large in italic, "Cracked in
  twelve tastings, four dead", one deadly and one wholesome specimen as
  figures, `honours` (The Canary, Called it), and `sprouting`: three caps
  breaking a ground line. The masthead and the Log already show the new flush.
- `register` (the Log): title, a thumb `index` of the six traits that opens to
  that trait's values, a column head on desktop, and `entry` rows: small
  drawing, signature, fate column (mark, word, points), the mushroom in words,
  an optional remark in handwriting. Calls are entries without a drawing:
  "wrong" with the sentence struck through, or "right +17, Called it with nine
  theories standing." Old-timers' names are buttons that open their bio and
  death count. With a filter on, the title row gives the count and the trait
  word is underlined in each entry.
- `counter`: the action bar. One vermilion `button--primary` at the right,
  where the thumb is; everything else is an outlined label. Disabled buttons
  are dashed.
- `mark` (tick, cross; `pressed` adds stamp-pad dropouts for large stamps),
  `pen-ring`, `dots`, `button`, `link-button`.

Layout: a four-row grid (masthead, stage, register, counter). Only
`register__entries` scrolls. From 760px the register becomes a right-hand
page for the full height and the stage keeps the left, so the desktop modal is
a spread, not a stretched phone. On phones the form, the end card and the
field-guide page take the whole page (`book--stage-only`); on phones 780px
tall or more the form leaves the Log visible beneath it.

## Motion (all off under `prefers-reduced-motion`)

- **Choosing a tag**: the mushroom rises 10px in 160ms, ease-out, and a pen
  loop is drawn round its tag in 300ms. It should feel like someone circling
  an item on a list, quick and a little careless, never a bounce or a glow.
  The same loop marks the chosen stat, slip and Log filter.
- **Chew**: two seconds exactly, nothing skippable, nothing spinning. Three
  bites come out of the cap edge at 0.35s, 0.95s and 1.55s as hard cuts
  (`steps`), one dot of "You chew..." lands with each, and a pen line crosses
  the page at a steady pace as the only clock. Sound carries it: chew, chew,
  swallow. The buttons go dashed; the Log stays readable.
- **Tick**: written, not popped. The stroke is revealed along its path in
  420ms, slow in the short down-stroke and fast up the long one; the bell then
  swings on its bracket for 700ms, settling. No scale, no colour flash. The
  points are already there in handwriting when the tick finishes.
- **Stamp**: comes down from 1.9x to 1x in 170ms, accelerating (ease-in), with
  a 4% overshoot under size on landing and no bounce after. It is rotated 7
  degrees and stays so. The mourning card waits 420ms and then rises 8px while
  fading in over 380ms: the stamp is abrupt, the card is quiet. The harmonium
  wheeze starts on contact.
- **Sprouting**: the three caps rise 26px over 1.4s on a long ease-out, once.
- Buttons move 1px down on press. Nothing else moves.

## What is weak

- **360x640 with something open.** With the docket or the mourning card on the
  page the Log is a strip of about 45px (its index is hidden there, and the
  docket's own lines do the filtering). It is in view but not really readable
  until you close the docket. A collapsible docket, or letting the Log slide
  over the plate, would be the fix.
- **The docket hides how big the Log is.** At 390x844 `#selected` leaves about
  165px of Log. Enough for one entry and a half.
- **Chew bites need a cap box per species.** The bites are CSS mask holes
  placed from `--cap-x/y/rx/ry`, which the mock hard-codes for the five
  mushrooms in the hand. The real generator has to export that box. Without it
  the bites land on the stem or on air.
- **The plate is flat.** One stretched ellipse with a rim line; stems of
  different drawings do not all stand at the same height on it, so some float
  a little and some dip. It reads as a plate, not yet as a lovely one.
- **Spelled-out numbers are long.** "Nine fed, three dead, fourteen theories
  left" wraps to two lines on a 320px feed card and in a wide card's left
  column. It still ends above 440px. Past twenty the tally mixes words and
  figures ("Four fed, one dead, 31 theories left"), which is honest to the
  period but uneven.
- **The form at 360x640 is tall.** It fits without scrolling, but only just,
  and the Log is not visible there while guessing; the clerk's line has to
  carry the evidence alone. Polarity-then-value slips cost a second tap for
  "is not".
- **Handwriting legibility.** La Belle Aurore at 22px is fine for names like
  `u/thistledown_gran` but its underscore and slash are loose; very long
  usernames will need truncation rules, which the mock does not have.
- **Desktop spare room.** At 900x640 `#plate`, `#chew` and `#end` leave the
  lower left third of the page empty. The Life list could live there.
- **Not designed**: retry state after a failed call, the logged-out guest
  hand, "the patch was cracked while you were chewing", the Life list, tier 1
  and tier 3 forms of the Call it sentence (one blank; "or"), dark mode.
- **Old posts** show three of that day's specimens stamped with what they
  were; whether postData can carry those verdicts for a past day is a server
  question.
