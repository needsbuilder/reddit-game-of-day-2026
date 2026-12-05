# final - the plate attempt, refined after the jury

`specimenSvg(id, { uid })` in `gen.ts`. Pure TypeScript, no dependencies, seeded
only from the species id through `makeRng`. Also exports `paperTileSvg()`
(702 bytes, tiles at 240px, wove paper with no laid lines).

Started as a copy of `proto/art/plate/`, which is untouched.

Render: `node tools/art/sheet.ts proto/art/final/gen.ts`
Close-up: `node proto/art/final/zoom.ts <id> [<id> ...] --w 420 --name zoom`
Whole space (sizes, filters, id prefixes, edge clearance): `node proto/art/final/check.ts`
Which ids are on the sheet: `node proto/art/final/ids.ts [sheet|blind|hand|log] [count] [seed]`

Numbers over all 1,440 species: mean 20.4 KB, largest 40.8 KB, three `<filter>`
elements each, about 1 ms to build one string, nothing closer than 6.7 units to
an edge. The 90 specimens of the harness average 19.3 KB (max 28.4 KB).

Type check: the command in the brief stops with TS5112 on this repo under
TypeScript 6.0.3 for any file, the original plate included, because a
`tsconfig.json` is present. With `--ignoreConfig` added and nothing else
changed, `gen.ts` passes with no errors.

## Files

- `parts.ts` - authored cubic paths: three outlines per cap shape, three funnel
  wall pairs, stem centre lines (three straight, four crooked), stem width
  profiles (three slender, five stout, three crooked).
- `geom.ts` - sampling, the pen (`stroke`, `contour`, `restate`, `flick`,
  `hair`), wash outlines, and the mirrored coordinate output.
- `gen.ts` - plan, geometry, painting, filters.
- `zoom.ts`, `check.ts`, `ids.ts` - tools, not part of the module.

## What changed from plate, by jury point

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

## Rounds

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

## Blind test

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

## Still weak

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
  feDisplacementMap, feGaussianBlur, feComposite and feColorMatrix with
  userSpaceOnUse regions and sRGB interpolation; six or seven filter passes per
  specimen. Safari has not been looked at.
- Mirroring uses a module-level switch in `geom.ts`, set and cleared inside one
  synchronous call. The output is still a pure function of the id.
