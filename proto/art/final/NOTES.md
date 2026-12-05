# final - the plate attempt, refined after the jury, then corrected three times after gate critics

`specimenSvg(id, { uid })` in `gen.ts`. Pure TypeScript, no dependencies, seeded
only from the species id through `makeRng`. Also exports `paperTileSvg()`
(702 bytes, tiles at 240px, wove paper with no laid lines).

Started as a copy of `proto/art/plate/`, which is untouched. `proto/art/final-1/`
is this directory as it stood when the first gate critic saw it, before the
first corrective pass. A second critic saw the result of that pass and a third
the result of the second; the third corrective pass is described first below,
then the second, then the first. Where sections disagree, the one nearer the
top is the current state.

Render: `node tools/art/sheet.ts proto/art/final/gen.ts`
Close-up: `node proto/art/final/zoom.ts <id> [<id> ...] --w 420 --name zoom`
At phone size: the same with `--w 72 --scale 2` (or `--w 118 --scale 2`)
Whole space (sizes, filters, id prefixes, edge clearance): `node proto/art/final/check.ts`
Which ids are on the sheet: `node proto/art/final/ids.ts [sheet|blind|hand|log] [count] [seed]`
Ids by trait words, for the close-up: `node proto/art/final/find.ts stout ringed [dome] [--n 8]`

Numbers over all 1,440 species: mean 21.8 KB, largest 41.9 KB, three `<filter>`
elements each, about 1.1 ms to build one string, nothing closer than 7.5 units
to an edge. The 90 specimens of the harness average 21.2 KB (max 31.4 KB);
two other seeds gave 22.0 and 22.3 KB (max 38.3 KB).

Type check: the command in the brief (strict, with `--ignoreConfig`, which
TypeScript 6.0.3 needs on this repo because a `tsconfig.json` is present)
passes on `gen.ts` with no errors.

## Files

- `parts.ts` - authored cubic paths: three outlines per cap shape, three funnel
  wall pairs, stem centre lines (three straight, four crooked), stem width
  profiles (three slender, five stout, three crooked).
- `geom.ts` - sampling, the pen (`stroke`, `contour`, `restate`, `flick`,
  `hair`), wash outlines, and the mirrored coordinate output.
- `gen.ts` - plan, geometry, painting, filters.
- `zoom.ts`, `check.ts`, `ids.ts`, `find.ts` - tools, not part of the module.

## Third corrective pass (slate scales, dome stripes, stout skirts, stem pen)

The third critic passed the look (hand-drawn 7, period 6, legibility 9, blind
72 of 72) and listed two defects and four regressions. Only those were
touched. Every new random choice comes from a stream of its own
(`plate:<id>:pen`, `:clip`, `:skirt`, and the existing `:scales`), so the main
stream is consumed exactly as before wherever the drawing was not meant to
change.

What that leaves untouched, checked by building all 1,440 strings with the
generator as it stood before this pass and with the one here: of the 1,005
species outside the three families below, 136 are identical byte for byte and
869 differ only by pen strokes added to the stem (item 6); in none of them
is any wash, glaze, contour or marking different. Buttons, flat caps and
funnels with stripes, and every scaly cap that is not slate, draw the
markings they drew before.

Must fix.

1. **Slate scales were scraps of black paper.** The fill is the cap's own
   blue a step down (`#24384b` at 0.80 to 0.90), which is about the step
   madder and bone take to their scales, where it had been close to the ink
   (`#151d26` at 0.90 to 0.97). The pen line under a flake is lighter on
   slate (0.85 of its weight, 0.62 under a flake with a lifted lip), since a
   dark flake with a heavy line under it is black again. No flake is drawn
   wider than 8.2 units on a dome, bell or button (was 9.5) or 10.5 on a
   flat cap and in a cup (was 12), times the root of the scale. A flake
   whose drawn extent would come within about a unit of one already laid is
   not drawn, which is what stops two running together into a W or a bat;
   that includes the second of a pair. Tears in the lower edge are 0.42 as
   deep on slate. To keep the flakes from becoming one stamped tooth, each
   is built differently: 0.78 to 1.3 as broad, 0.62 to 1.08 as deep, and
   half of them with a blunt lower edge (a tongue) instead of a point.
   Where the rows leave fewer than twelve, more are set down between them
   until there are twelve or no room is left (was eight). Counted over all
   90 slate scaly species: buttons 14 to 22 flakes, domes 20 to 35, bells 14
   to 25, cups 15 to 27, flat caps 9 to 16. Checked at 72px against slate
   spotted on every cap shape, and against slate plain on flat caps and
   cups, the two shapes with the fewest flakes: scaly tells on all of them.
2. **The short slab on striped domes.** On a dome or a bell every band now
   starts between 0.10 and 0.34 of the way down from the crown and runs to
   the margin. One band in six used to start at 0.50 to 0.65; those are
   whole bands now, 0.74 as wide as their neighbours. A band comes to a
   point at the crown (0.07 of its width, was 0.3, which was the peaked
   top). At the margin its two edges are carried on five units past the
   edge and the band is cut by a `<clipPath>` drawn from the cap's own
   boundary (`<uid>c`, written only for these caps), so its end follows the
   margin instead of being a straight chord just short of it. No band is
   shorter than 0.66 of the cap.

Regressions.

3. **Slate scales heavier than in final-1.** Item 1.
4. **Rings on stout stems had shrunk to a ribbon.** Three causes, three
   changes. The membrane hugged the stem and flared only at the hem, so with
   a small overhang its side lay on the stem's contour: it now leaves the
   stem at the attachment and flares all the way down. The overhang was
   measured from the stem's width at the attachment, so where the stem
   swells below the ring (every stout stem under a button) the stem's own
   contour stood outside the skirt: it is now measured from the widest the
   stem gets behind the membrane. And the membrane was a second coat over
   the stem's wash, a band of darker tone: the stem's wash and glaze are now
   lifted from under it (a white shape a unit inside its edge) and the skirt
   is painted on clean paper at about the stem's strength (0.35), so it is
   one opaque piece in front of the stem. The overhang is 0.27 to 0.44 of
   the half width a side before jitter (cuff 0.20 to 0.36, final-1 0.36 to
   0.64) and the drop 0.50 to 0.78 (cuff 0.42 to 0.70). A torn skirt keeps
   about half its width on the torn side (was 0.3). The first corrective
   pass's reasons for the cuff still hold in part: the skirt sits high, the
   long sleeve is not used, and the glaze still passes behind it.
   Cost: a stout ringed specimen has one more white shape and two more
   filter passes (still three `<filter>` elements).
5. **The short stripe on the madder dome.** Item 2.
6. **Less pen on the stems than plate had.** After its first passage of pen
   work (unchanged) a stem gets a second, of another kind and usually
   somewhere else: a stem with fibres gets a short course of leaning strokes
   low down or under the cap (85%), one with a hatch course gets two to four
   fibres (85%), one with stipple or hoops gets one to three fibres (75%), a
   stem that had nothing gets a course or fibres (94%). About a third of
   stems that are not under a funnel also get three to five hoop lines in
   the shadow under the cap. The added fibres are tapered strokes at 0.55 to
   0.82, not hair lines, because a hair line down a thin stem is lost at the
   size the plate is seen. Of the 1,005 species outside the families above,
   869 gain strokes and 136 stay as they were. It is still less pen than
   plate: plate's stems all carried the same motif, which the jury counted
   against it.

### Rounds of the third corrective pass

1. Slate fill, size limit, no touching; whole bands on domes and bells.
   The flakes that were left were all one small tooth, final-1's fault at a
   lighter weight. Bands ended in a straight chord a unit short of the
   margin, which is where the flat cut came from; carried on and clipped.
2. Stout skirt flared and measured from the widest part; second pen
   passage. First overhang (0.32 to 0.5) made a parasol on a funnel's stem
   and a tutu under a button; brought down, and capped where the stem
   swells. Flakes varied in build, minimum count raised.
3. The skirt was still a darker band because it was a second coat: stem
   colour lifted from under it, a unit inside the skirt's edge so that no
   rim of bare paper is left where the wash wanders off the exact edge.
4. The added fibres were hair lines and could not be seen on thin stems at
   290px; made tapered strokes. Shares raised until few stems were bare.
5. Families read through on grids of 24 at 190px (striped domes and bells,
   stout ringed, slate scaly) and at 72px (slate scaly against spotted and
   plain), then two fresh sample sheets and the blind sets below.

### Blind tests of the third corrective pass

Read from the image before opening the key, scored by a script, on the
final code.

- seed 211: 72 of 72.
- seed 613: 72 of 72.
- `out/blind.png` (seed 1848): 72 of 72, but the brief quoted four of its
  specimens and I had its key open at the start of the pass: a check, not a
  test.
- Seed 211 and `out/blind.png` downscaled to the 72px card size: cap,
  colour and markings hold on all 24.

### Not taken up in the third pass

The critic named two reads that were correct but slow. Neither was on the
list to fix and both are as they were: a ring that falls on the kink of a
crooked stem can look like a joint (blind No. 3), and brown spots on the
disc of a bone funnel are faint at 72px (blind No. 4).

### Still weak after the third corrective pass

- Slate scales are now the quietest scales on the sheet: madder and bone
  flakes are heavier, and madder still has the torn W shapes slate lost.
  It reads at 72px with margin, but the three colours are again one family
  at different strengths, the other way round.
- The lifted lip under about half of the slate flakes is a sliver of paper
  colour. It is what keeps a dark flake from sinking into the blue, and at
  5x it can look like a bevel.
- Bands on a dome all start at much the same height now, so a striped dome
  has less accident in it than a striped flat cap or cup.
- A stout skirt is one idea again (a frilled skirt, or the same torn on one
  side). Under a button it makes three tiers: ball, neck, skirt. That is
  the trade the first critic objected to, taken back about half way.
- The second pen passage is always on the shaded side, like the first.
- `clip-path` inside the filtered wash group is checked in Chrome only.

## Second corrective pass (scales on dark caps, buttons, flat tilt)

The second critic passed the look (hand-drawn 7, period 6.5, legibility 8.5,
blind 72 of 72) and listed two defects and five regressions. Nothing else was
touched: filters, stems, rings, undersides, spots, feet, and every cap that is
not named below draw exactly what they drew before. New random choices come
from a stream of their own (`plate:<id>:scales`), so the old stream is not
shifted for the caps that were already right.

Must fix.

1. **Scaly on slate faded at 72px.** On slate a flake is now filled almost
   with the ink (`#151d26` at 0.9 to 0.97, was the cap's navy at 0.68 to
   0.84), and none is left lighter than the ground: the flakes that used to
   be lifted in cream (42 to 62% of them) are dark as well and keep the light
   as a sliver of paper colour under the lower edge, below the pen line, the
   lip of a flake that has curled up. Bare ticks of the pen are not used on
   slate. A slate cap carries at least eight filled flakes (any scaly cap at
   least six); a short loop sets more down between the rows until it does.
   Flakes on slate keep a distance from each other so two dark ones never run
   together into one blot.
2. **Flat caps, slate and madder.** Flakes were spaced evenly round the cap,
   which on a cap seen edge on crowds most of them into the two tips, where
   only outline bumps survive. On slate and madder flat caps they are spaced
   evenly as drawn, stop at 0.9 of the half width, are allowed a third more
   length down the face, and are all filled. Madder was not on the critic's
   list but had the same failure at 72px (the last pass's notes say so), so
   it gets the same placement, with its own dark a tenth denser. Bone and
   ochre flat caps read as they were and are unchanged.
3. **Oversized flakes.** A flake is never drawn wider than 9.5 units (times
   the root of the specimen's scale) on a dome, bell or button, 12 on a slate
   or madder flat cap and in a slate cup, 16 on the other flat caps and cups,
   and never longer than 0.62 of that. The limit is on the drawn size, so it
   bites exactly where the surface map stretched a flake: the two-pronged
   shapes on the madder dome and the triangle on the slate bell are gone,
   and the bone caps the critic named as the right size do not change.

Regressions.

4. **Scaly buttons** (slate R3C2, madder R5C7). Five rows instead of three,
   spaced as drawn across the ball and not round it, no place in a row left
   empty, no bare ticks and no lifted flakes on any button. Counted on the 18
   slate scaly buttons that is 14 to 30 filled flakes on a ball (a pair grown
   together counts as two) where there were about 2 to 15. The lowest row stops at 0.77 of
   the way to the margin, which leaves a band of clear colour above the
   opening so a dark underside is not taken for one more row of scales.
5. **Button size.** The opening's radius is 23.2 to 25.2 (was 21.5 to 23.5)
   and the ball is drawn 1.05 to 1.15 of that high, so a button is about 80
   units across and a little taller than wide: an egg, as in final-1, but
   still one size for every stem. A dome is 100 to 116 across at unit scale.
6. **Plain buttons.** A plain button always gets its shading with the pen:
   one or two courses of lines that follow the roundness in from the shaded
   edge, 6 to 14 units long as drawn (set round the ball, as the ordinary
   course is, they came out 2 to 4 units long and were lost against the
   outline), drawn as tapered flicks at the pen's weight so they show on
   madder and slate. Where the plan asked for strokes climbing from the
   margin it gets those as well, where it asked for stipple it keeps the
   stipple. It also always gets the second, narrower load of glaze.
7. **Flat caps on crooked stems.** They may tip to 0.24 rad (14 degrees) and
   follow 0.7 of the stem's lean; on other stems the limit stays 0.13. The
   plain margin and shallow lens from the last pass are kept, which is what
   stops a tipped flat cap reading as a funnel. Checked on all 48 bare
   crooked flat caps: none reads as a funnel.
8. **Striped buttons.** Five or six bands (was five or six round the ball, of
   which three showed), spaced as drawn, each 0.5 to 0.8 of its slot wide and
   0.46 of that at the crown, none cut short.

### Rounds of the second corrective pass

1. Slate fill, lifted edge, size limit, minimum count, flat-face placement.
   The first lifted edge was the whole flake repeated a unit and a half
   lower, which read as a white drop shadow; made a sliver under the lower
   edge only. Dark flakes ran together into blots; spacing added.
2. Buttons enlarged, flat tilt, button stripes. First try at 1.1 to 1.2 high
   was a balloon; brought down. Lengthening the ordinary hatch course on a
   plain button did nothing visible (2 to 4 units long), so it got a course
   of its own measured as drawn.
3. Whole sheet compared cell by cell with the sheet before the pass. The
   size limit and spacing had been applied to every scaly cap and had thinned
   the ochre and bone flat caps and funnels; limits loosened there and the
   spacing kept to slate. A changed number of random draws had reshuffled
   bone buttons; fixed so the old stream is consumed exactly as before.
4. All 72 slate scaly species, all 48 plain buttons, 36 striped buttons, 48
   crooked flat caps read through at 110px. A slate dome and cup still had
   one long flake each; length limit added. Plain buttons all carried the
   same course; varied by the plan's shading mode.
5. Madder flat caps given the flat-face placement. Scaly buttons had empty
   middles and crowded sides; rows spaced as drawn, then five rows.
6. Blind sets (below). One miss led to the clear band above a button's
   opening. Ochre plain button R5C5 still thin; the meridian plan now gets
   the edge course too.

### Blind tests of the second corrective pass

Read from the image before opening the key, scored by a script.

- seed 411: 72 of 72.
- seed 733, at 2x: 71 of 72. Dark gills under a stout slate scaly button read
  as pale: the dark crescent sat right under the lowest row of dark flakes.
  Fixed in round 6 (lowest row moved up). The same set read from a 50%
  downsample scored 68 of 72 (three undersides and one madder scaly bell
  taken for spotted); all four are specimens this pass does not change, and
  at a true 1x render they read correctly.
- seed 905, on the final code but one: 72 of 72.
- `out/blind.png` (seed 1848): 72 of 72, read before opening the key, but
  the brief had named three of its specimens, so it is a check, not a test.

### Still weak after the second corrective pass

- Scaly on slate is now the darkest marking in the set. It reads at 72px
  and at 40px, but a slate scaly cap is visibly inkier than a bone one; it is
  one family drawn at two strengths.
- On a slate or madder flat cap the flakes sit in one band along the face.
  Rows cannot be told apart there, so it reads as a scatter of dark shingles.
- Scaly buttons are denser than any other scaly cap (14 to 30 small flakes
  on a ball). Deliberate, for margin at 72px, but a sheet shows it.
- A madder scaly bell whose habit is fine and ticked (1359, 1361) has few
  dark flakes and a couple of lifted ones, and is the weakest scaly cap
  left. Not changed: the critic read madder bells without trouble.
- The pen course on a plain button is one idea, lines in from the right
  edge, at two lengths and with or without strokes from the margin.
- Crooked flat caps tip up to 14 degrees, not the 24 of final-1. That was the
  trade against reading as a funnel.
- The underside of a button is still the smallest readable area on the page.

## Corrective pass after the gate critic

The critic passed the look (hand-drawn 7, period 6.5, legibility 8) and listed
seven defects. What was done about each, in the critic's order. Where this
section and the older one below disagree, this one is the current state.

Trait misreads.

1. **Flat read as funnel.** A flat cap now tips at most 0.13 rad (7.5 degrees)
   whatever the stem does; the cap's own tilt is scaled to 0.6. Its margin is
   one plain ellipse: no lobes on either the near or the far edge, no nibble,
   and the slow wave on the near edge is cut to a third of a unit. The dished
   pancake outline is replaced by a long low arch and the boss is broadened,
   so in all three outlines the middle third holds the highest point. The
   underside lens is shallower (0.15 to 0.19 of the radius, was 0.17 to 0.23).
2. **Two kinds of button.** There is one button. The radius of its opening is
   drawn from one range for every stem and is not multiplied by the
   specimen's scale, so the ball comes out 69 to 75 units across on every
   specimen, as tall as wide (the egg outline was shortened to 3.16 radii),
   about half a dome. The stout-stem widening and flattening are gone. A
   stout stem under a button is 0.88 of its usual girth and necks in to about
   half; the neck is finished before the stem passes behind the margin, so
   the underside shows either side of it. On thin stems the ball is now four
   to six stem widths across, not two, and stripes survive at 40px.

Regressions against plate.

3. **Stout stem with a ring.** The skirt is cut down to a cuff: it overhangs
   by 0.2 to 0.36 of the half width a side before jitter (about a tenth to a
   quarter of the stem's width), hangs 0.42 to 0.7 of the half width, at most
   0.15 of the stem's length, and its slant is halved. The long sleeve is no
   longer used on stout stems. The ring sits at 0.62 to 0.8 of the stem (0.46
   to 0.56 under a button, below the neck), so more stem shows below the hem
   than above the attachment. The shaded-side glaze used to be two brush
   strokes, each pointed at both ends, one above and one below the ring,
   which is most of why the stem read as two pieces; it is now left blunt
   where it meets the membrane, so the tone goes behind the ring and comes
   out again.
4. **Bare stout stems.** Three of the five profiles were redrawn: the swollen
   foot and the club swell more, the squat cylinder became a bulb with a
   shoulder, the rooting one became a spindle drawn out into the ground. The
   foot is rounded under like a bulb over its last few units (not on a foot
   already drawn in to a point, not on a cut one). A stem that stands in the
   ground has earth laid across the front of its foot, crumbs, a short pen
   stroke, and only the shaded end of its underside drawn, so it stands in
   the ground and not on it; the ground behind is sized from the widest part
   of the foot. Lifted specimens are about 14% of stout stems (20% of the
   others), and a third of those are cut: about one stout stem in twenty.
5. **Glazes as cel shading.** Both wash filters were rebuilt. The first wash
   keeps its ragged pooled edge (a little wider) and exchanges the
   hard-edged thin patches for soft streaks, longer across than down, that
   stay within about a fifth of the tone. The glaze is displaced further
   and at three octaves so its edge is ragged, then split by a slow noise:
   where the mask is high the edge is crisp and carries a tide line, where
   it is low the shape is eroded by a unit and a half and blurred by the
   same, which loses the edge inside the shape without any halo outside it.
   A second matrix lets the density wander by up to about a fifth. Nothing is
   blurred by more than 1.5 units (0.9px at 118px), so there is no cloud.
6. **Plain slate funnel.** The band under the lip, the second band and the
   blob are replaced by one shaded hollow: a whole shape round the navel that
   reaches the wall on the side of the light and runs out past the centre,
   and a second, smaller load of the same colour in the middle of it. No
   area is left over as a patch of its own.
7. **Scales.** Four ways of making one, mixed by weight: a whole flake, a
   flake whose lower edge comes away in two or three points, a pair grown
   together, and only the pen's tick under a scale that was not filled in.
   Each specimen leans to one of three habits (coarse and torn, fine with
   more ticks, mixed). A scale's length is set from its drawn width, so it is
   a shingle on a bell as well and not a fang; its upper edge is straight or
   bulging, not horned. On slate 42 to 62% of the flakes are lifted lighter
   than the ground (cream body colour at about a third) with a heavier dark
   line under them; on madder 10 to 30%, on ochre up to 20%, on bone none.
   One tuft in four on the silhouette is only a flick.

### Rounds of the corrective pass

1. Geometry: flat tilt and margin, one button, cuff, foot profiles and
   rounding, earth across the foot. Feet rounded on profiles that already
   narrow came out as skittles balanced on a point, and the ground behind was
   sized from the tucked-in base and hidden by the bulb. Rounding now stops
   at a minimum width, ground uses the widest part of the foot.
2. Filters. The first version of the streaks was strong and horizontal and
   read as a sheen on round caps; the blurred half of the glaze leaked
   outside the line as a halo. Streaks cut to a fifth at most, glaze eroded
   before it is blurred. Funnel hollow and the new scales went in here.
3. Scales after length was tied to width were too small to see on the sheet,
   and at 72px the light flakes on slate read as white spots. Scales widened,
   fewer bare ticks, light flakes changed from white at a half to cream at a
   third with a heavier line. Slate scaly and slate spotted checked side by
   side at 72px. Rooting profile was a straight wedge; made a spindle.
4. Blind test on a fresh seed: missed the underside of a stout button. The
   neck was only half finished where the stem met the margin and filled the
   opening. Neck now ends before the margin, lens a little deeper, the
   shadow glazes under a button lightened for pale gills.
5. Dark flakes with horns read as birds; filled in as shingles. Funnel scale
   rows moved in from the rim, where lifted flakes bit into the back edge.
   Bells got a closer pitch.
6. Second sample sheets (seeds 7 and 99) read through for the families the
   critic named, and two more blind sets.

### Blind test of the corrective pass

Read from `blind.png` before opening the key, then scored by a script.

- seed 23 (before round 4): 71 of 72. The miss was pale gills under a stout
  button read as dark. Fixed in round 4.
- seed 31: 72 of 72.
- seed 57, on the final code: 72 of 72.
- `out/blind.png` (seed 1848): 72 of 72, but I had opened its key at the
  start of the pass, so that one is a check and not a test.

### Still weak after the corrective pass

- A stout stem under a button is a bottle: full width, a shoulder, a narrow
  neck. It is what lets the gills show, and it is one silhouette, but a
  sheet with six of them shows the family.
- The cuff on stout stems is one idea (a frilled band, or the same torn on
  one side) at different heights and sizes.
- The underside of a button is still the smallest readable area on the
  page: about 12 units of gill either side of the stem at 118px.
- Scaly on madder flat caps is small dark flecks; it reads at 72px as
  texture and tufts on the outline more than as separate scales.
- The glaze filter is twelve primitives, one of them feMorphology. Checked
  in Chrome only.

## What changed from plate, by jury point (the pass before the gate critic)

Trait misreads first.

- **Button against dome** (5 of 12 blind caps were wrong). The button is now a
  closed ball or egg: three new outlines, all taller than wide, the margin
  tucked in to an opening about 0.6 of the ball's width, and the whole cap
  about half the width of a dome. The flat-bottomed bun is gone. On a stout
  stem the stem necks in under the ball so the gills still show either side.
  Domes are always at least 2.1 times wider than tall.
- **Ring.** The stepped cuff is replaced by a thin membrane hanging from one
  attachment line; the stem keeps its width through it. Four habits chosen by
  hash: frilled skirt, short thick collar (thin stems only), long sleeve, skirt
  torn away on one side. Hem is scalloped and ragged with an occasional tear,
  hangs at a slant, sits anywhere from the middle to the upper third, and
  throws a hard-edged shadow on the stem. On thin stems the membrane is
  roughly two to three stem widths across (less on the torn side of a torn
  one).
- **Scaly against spotted.** Scales are dark: pointed flakes in offset rows,
  larger at the centre, fewer and larger on flat caps and in cups, with three
  to five tufts standing off the silhouette. Spots are light: reserved paper
  on coloured caps, large at the crown, small and squashed at the margin, some
  cut by the outline, half with only a pen crescent on the shaded side. Bone
  gets four to six large outlined brown patches.
- **Dark gills under bells.** Underside lens deepened by about a third.
- **Underside in general.** Dark gills are a near-black ground with light
  lines left in. Pores are fewer, larger dots in three sizes on olive buff,
  denser on the shaded side and thinning toward the stem. On funnels both run
  a little way down the stem and end raggedly.
- **Stripes.** Domes, bells and buttons keep meridian bands (the jury's named
  strength) with unequal widths. Flat caps and funnel cups get unequal streaks
  that start at the margin, bend, and die before the disc, instead of a
  pinwheel of equal wedges.

Generator tells.

- **Speckle** in the wash filter: removed. The first wash now has a ragged
  edge, pigment pooled along it, and at most a hard-edged thinner patch.
- **Blurred shadows**: removed. There is no blur on pigment at all. Shading is
  one or two flat glazes cut to the form, rounded, with a tide line (the blur
  in the filter only finds the edge). Stems get one brush stroke of glaze on
  the shaded side, or none.
- **Stem shading** was one motif on the right. Now five treatments by hash:
  none, long broken fibres, a leaning hatch course, stipple, and (rarely) one
  course of hoop lines that opens out as it leaves the shadow. The under-cap
  knot and the below-ground whisker fan are deleted. Thirty percent of
  specimens are lit from the right; they are written out mirrored.
- **Stout stems**: five profiles (swollen foot, club, rooting, squat, belly)
  instead of three, and the neck under a button starts at a different height
  each time.
- **Double contour**: one committed contour per edge with longer runs, a
  restated passage on at most 30% of specimens and only one, overshoot cut to
  half a unit, nothing drawn outside the silhouette except scale tufts.
- **Hatching** keeps a rhythm but not a ruler: spacing closes and opens, the
  angle drifts, a stroke is skipped, a course pauses.
- **Feet**: five grounds by hash (lifted and bare, earth with a pebble, grass,
  moss, dead leaves) and three bases (rounded, cut with a knife, rootlets).
  Hard-edged brown and green, no grey smudge, no dotted line.
- **Funnels**: three new S-curved walls that run into the stem, a rim with
  lobes, slow wander and flutter instead of an ellipse.
- **Paper**: wove, laid lines removed.

Period feel.

- Madder warmed to a faded rose crimson and the whole palette lowered a little
  in chroma. Lightness order bone > ochre > slate > madder is kept.
- The wash overruns the line by a hair in up to two places per cap.
- Sepia hatch or stipple on the shaded side of most caps and stems.

## Rounds of the first pass

Each round: render, look at sheet, detail and crops, write down what betrays
the generator, fix.

1. First render of the rebuild. Paper mottle read as generated clouds; glazes
   read as cel shading with a rim light between glaze and line; scales were V
   darts like clip-art arrows; buttons were pin heads; white warts without
   outlines looked like the old speckle; a crown dab poked out of a cap.
2. Soft blooms in the wash looked airbrushed and made a gloss streak on striped
   buttons; the collar ring on stout stems brought the three-tier look back;
   hoop lines under the cap were the old ladder again.
   Blooms became hard-edged thin patches, collar restricted to thin stems,
   hoops made rare and short.
3. Pale gills on stout buttons could not be seen; stem stipple sat in one row
   like stitching; scale glyphs with a lifted tip looked like bird marks.
4. Flat-cap stripes too faint at 118px; wart bumps on the outline looked like
   handles; funnel wall glaze was a faceted box; ring on a stout button's neck
   read as a pagoda. Stripes strengthened, bumps removed, wall glaze wanders,
   ring moved down to the full width of the stem.
5. Stout skirts all the same size; ground too faint to see; scale rows too
   regular. Ring overhang and drop now vary by a factor of two, earth is laid
   higher and stronger, scales jittered.
6. Scale shapes self-intersected into W's; hatch courses were at one angle and
   spacing. Fixed both.
7. Blind test on blind.png (below): two underside misses on stout buttons.
   Opening widened against the ball, neck narrowed, a wart placement stall on
   small caps fixed.
8. Ground still thin; mirroring moved from an SVG transform into the written
   coordinates so no filter sits under a flipped transform.
9. Small: flat-cap warts enlarged, decurrent edge made ragged.

## Blind test of the first pass

`out/blind.png`, read before opening the key: 70 of 72. Both misses were the
underside of a button on a stout stem (No. 8 dark gills read as pale, No. 10
pale gills unsure against pores). After round 7 the dark crescent shows on
No. 8. I had read the jury's notes on this set, so it was not fully blind.

A fresh set with `--seed 7` (three domes, three bells, five buttons, one flat,
none seen before): 72 of 72.

Button against dome, the one confusion plate had, did not occur in either set.

## Jury points not taken, and why

- **Concentric zones for striped funnels** (judge 1). The legibility tester
  found wash's concentric bands the weakest stripes of the four attempts and
  plate's radial ones the strongest, and legibility ranks first. Kept radial,
  removed the pinwheel look.
- **Nothing at all under a third of the feet.** The contract asks for a ground
  mark, so 20% are lifted specimens with only a scratch of shadow.
- **'Fig. 3' numerals and a plate mark.** The specimen may not contain text,
  and both belong to the page, not to this module.
- **Engraving as an accessibility mode.** Not touched.

## Still weak after the first pass (the first three were taken up above)

- Stout ringed stems are still a recognisable family on a sheet of 48: a
  membrane and a stump below it. They now differ in habit, size and height,
  but nine in one sheet will be noticed by someone looking for it.
- Scales are one family of dark flake. Varied in size, tilt and how much of
  the edge is inked, but a close look finds the family.
- Glazes are flat shapes with a crisp edge. At 2x on a plain madder cap the
  stacked glazes can read as layers in a drawing program. At game sizes they
  read as hand colouring.
- Pale gills on a closed button are read mostly by elimination: cream with a
  few lines, against a dark crescent or olive with dots.
- The light lines left in dark gills are faint at 118px; dark gills read as a
  dark mass, which is enough to tell them apart.
- The ring on a thin stem at 40px is still only a few pixels. Keep the caption
  as the source for ring, markings and underside in Log rows.
- Checked in Chrome only. Everything is path, feTurbulence,
  feDisplacementMap, feGaussianBlur, feMorphology, feComposite and
  feColorMatrix with userSpaceOnUse regions and sRGB interpolation; six or
  seven filter passes per specimen. Safari has not been looked at.
- Mirroring uses a module-level switch in `geom.ts`, set and cleared inside one
  synchronous call. The output is still a pure function of the id.
