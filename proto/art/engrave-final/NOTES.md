# Engraver, final: single-ink mushroom generator

The fallback look and the accessibility mode: every species as a one-ink wood
engraving on cream paper, no colour washes. This directory is the refinement
of `proto/art/engrave/` after the jury of three. The original is untouched.

    node tools/art/sheet.ts proto/art/engrave-final/gen.ts

`gen.ts` exports

- `specimenSvg(id, { uid })` the figure, viewBox 0 0 200 240.
- `toneKeySvg({ uid })` new: four plain caps, left to right bone, ochre,
  madder, slate, viewBox 0 0 400 104, no lettering. The jury asked for a
  four-swatch key on the page; the page sets the names under it
  (`out/key.png` shows it at 360px and 200px).
- `paperTileSvg()` unchanged.

Numbers for the final code over all 1,440 ids (`check.ts`): mean 23.8 KB,
largest 44.1 KB (id 907), about 4.5 ms each in Node, one `<filter>` per
specimen, drawing bounds x 8 to 191 and y 9 to 231, no NaN, same id gives the
same string, every element id carries the uid, path coordinates at one decimal.

## Type check

    npx tsc --ignoreConfig --noEmit --strict --noUncheckedIndexedAccess \
      --exactOptionalPropertyTypes --noUnusedLocals --noUnusedParameters \
      --allowImportingTsExtensions --module esnext --moduleResolution bundler \
      --target es2022 --lib es2023,dom --skipLibCheck proto/art/engrave-final/gen.ts

passes with no output. The same command without `--ignoreConfig` stops before
it reads any file: `error TS5112: tsconfig.json is present but will not be
loaded if files are specified on commandline`. That is TypeScript 6.0.3 and
the repo's root tsconfig, and it happens for every file in the repo, the
original `proto/art/engrave/gen.ts` included. Nothing in this directory can
change it.

## Files

- `kit.ts` vectors, noise, the ink sheet, stroke primitives, SVG writer.
- `cap.ts` the cap: profiles, the four tone systems, markings, underside.
- `stem.ts` stem builds, rings, ground marks.
- `gen.ts` composition, the print filter, the tone key, the paper tile.
- Working aids, not part of the generator, delete freely: `dev.ts` (chosen
  ids large), `matrix.ts` (cap x colour x markings at a given width, makes
  `out/matrix72.png`), `key.ts` (renders the tone key), `check.ts` (contract
  check over all ids), `ids.ts` (which ids the harness samples).

## What changed, against what the jury said

**Colour was the weak trait (all three judges).** Each colour is now a
different system of marks, not a different density of one:

- bone: bare paper and stipple. A few very short cuts in the deepest shade.
- ochre: short broken dashes laid round the cap along the latitude, in
  staggered rows, never a long line.
- madder: long close lines from crown to margin, each line several cuts end
  over end, with dots between the lines in the half tone.
- slate: heavy lines packed almost solid, a small bare highlight and a few
  white hair lines where the pitch opens.

The cross course is gone entirely, so no lattice, no lozenges, no wire mesh.
Lines keep the bundles of three to seven and now vary pitch per bundle.
The highlight is a share of the visible cap (lightest 5 to 13 percent, less
on flat and striped caps), not a fixed angle to the lamp. Before that change
a steep bell lost its whole lit flank and with it its colour.

**Stripes (the most generated-looking thing).** Zones parallel to the margin
are gone. Stripes run from crown to margin. On ochre, madder and slate a
stripe is paper left bare between the courses, with no outline; between the
stripes madder is cut closer so the zones read dark. Ochre dashes between two
stripes run the width of the zone, like rungs. On bone a stripe is a close
column of stipple with short cuts strung down it, because a long line is
madder's mark. Stripes keep a least width on the page so they do not close up
where a cap narrows. Nothing can join into a spiral any more.

**Stem shading (the noughts-and-crosses patch).** One course of curved strokes
wrapping the cylinder, starting somewhere in the half tone and swelling toward
the shadow edge, reaching right across under the cap and again under the ring.
A second course only in the deepest shadow under the cap, at a shallow angle.
Thin stems are shaded mostly along their length instead, since rungs across a
thin stem read as a ladder.

**One stout stem, one ring, one dog-leg.** Stout has four builds (club,
barrel, column on an abrupt bulb, peg narrowing downward). Crooked has five
(dog-leg at varying height, knee, bow, sweep at the base, S curve) and swells
at the bend. Slender tapers, bows, and ends plain, bulbed or flared. The ring
has four constructions: a long thin skirt, a narrow torn band with one long
flap, a double ring, and a cuff flaring upward. Seen from below the skirt
shows its dark inside either side of the stem. Rings scale with stem width.

**Scales (fish scale tessellation).** Placed by rejection, not in rows: big
and loose at the crown, small toward the margin, each a white tongue with a
dark tip. On ochre the white is kept small so the dashes show between.

**Funnel tops (black starburst).** Only the shaded half of the bowl carries
tone, the lit half is paper, lines start at staggered heights instead of all
running into the throat. Dark gills on a funnel wall are now a black ground
with white cuts, as under the other caps (they were tapering ribbons that
read as pale gills).

**Contour weight.** The ramp from lit to shadow side is steeper and curved:
about 0.4 of nominal where the form faces the light, 2.2 where it turns away.

**Ground (same lozenge under every figure).** Five ways of seating a figure:
a patch of level strokes with litter, hardly more than a line, grass and its
shadow only, a hummock of moss, or a lifted specimen with mycelium threads and
a slanted shadow.

**Flat caps.** Slightly thicker profile seen from slightly lower, so the
shoulder band is about 40 percent of the cap's height, and the highlight on
it is cut to a third so the band keeps its tone. They are not tilted toward
the eye: that hides the underside, which is the trait nothing else carries.

One bug found on the way and worth knowing: the burin stroke was fitted
through points walked along the surface, which bunch where the surface turns
from the eye. The swell landed in the bunch and the visible part of the
stroke was a hair. That is why flat caps lost their colour at 72px. Strokes
are resampled evenly before fitting now.

## Rounds

Each round: render, look, name the three worst betrayals, fix.

0. Baseline as received. Grid patch on every stem; latitude bands with zigzag
   infill; ruled lattice on madder.
1. Tone systems, meridian stripes and loose scales rewritten. Betrayals: the
   highlight ate half of every cap; stripes too thin to see; funnels still a
   starburst.
2. Tone curve remapped, funnel bowl shaded on one half only. Betrayals: stems
   and rings still the old single construction; contour weight uniform;
   ground identical.
3. `stem.ts` rewritten (builds, bends, rings, wrapped shading, ground marks),
   contour ramp steepened. Betrayals: rings too small to break the silhouette
   at 72px; flat caps thick as cushions; ochre rows crowding into a mesh on
   the near wall of a bowl.
4. Rings enlarged, flat caps thinned, rows thinned in bowls. Betrayals at
   72px: madder nearly white on flat caps (the stroke bug above); ochre
   stripes read as ladders; slate not dark enough.
5. Stroke fit fixed, madder cuts lapped, slate packed closer. Betrayals: bone
   striped and madder striped both "dark lines on a light cap"; thin stems
   ladder-like; steep bells blank on the lit flank.
6. Bone stripes redrawn as stippled columns, thin stems shaded along their
   length, highlight made a share of the visible cap. Tone key added.
7. to 12. Blind tests on fresh samples, below.

## Blind test

The harness shows the same 12 species every run, so after the first look it
is no longer blind. Each test below is a fresh sample
(`sheet.ts --seed N --out <elsewhere>`), read in full before opening its key.

| seed | score | misread | fix |
| ---- | ----- | ------- | --- |
| 31   | 71/72 | ochre striped bell read plain | fewer, wider zones on ochre |
| 77   | 70/72 | funnel dark gills read pale; slate spotted funnel read scaly | black wall with white cuts; fewer, larger spots in bowls |
| 123  | 68/72 | ochre scaly flat read bone; slate spotted flat read madder; bone striped bell read madder plain (two traits) | scale whites shrunk on ochre; slate packed solid; bone's shade cuts dropped on striped caps |
| 2024 | 71/72 | madder striped dome read plain | wider bare bands, closer cuts between |
| 9    | 71/72 | ochre striped bell read plain again | stripes given a least width on the page |
| 555  | 72/72 | none | |

Treat 72/72 with care. The reader wrote the generator and knows the four tone
systems; a player meeting them cold needs the key. Of the nine traits misread
over the first five samples, five were markings, three colour and one
underside, so markings and colour are still the two to watch. Cap shape, stem
and ring were never misread, and underside not again after the funnel gill
fix.

## Still weak

- Ochre with stripes is the least certain marking, worst on narrow bells and
  on flat caps: columns of rungs with gaps. Readable, never obvious.
- Bone stripes are dotted columns. Clear at 118px, faint at 72px, gone at
  40px.
- A crooked stem of the bow kind and a slender stem that happens to bow are
  the closest stem pair. Read right every time, but on a second look.
- Scales on madder read as a knitted texture more than as shingles. On ochre
  a scale with its tick looks a little like a bird track.
- Flat caps still show a band, not a face. See above for why.
- Slate cap over dark gills on a funnel: only a thin white lip between them.
- At 40px only shape, stem, ring, slate against the rest, and dark gills are
  dependable. Unchanged from the first attempt, and the tag text has to carry
  the rest there.
- The displacement roughening is uniform; above about 400px wide it starts to
  look like a filter. Checked in headless Chrome only. The filter still uses
  nothing outside feTurbulence, feDisplacementMap, feColorMatrix and
  feComposite, but Safari has not been seen.
- `toneKeySvg()` is 37 KB, heavier than it needs to be for four swatches.
