# Engraver: single-ink mushroom generator

The fallback look and the accessibility mode: every species as a one-ink
engraving on cream paper, no colour washes. `gen.ts` exports
`specimenSvg(id, { uid })` and `paperTileSvg()`.

    node tools/art/sheet.ts proto/art/engrave/gen.ts

Numbers for the final code, over all 1,440 ids: mean 26.2 KB, largest 47.0 KB
(id 1063), about 4 to 7 ms to generate each in Node. One `<filter>` per
specimen. Same id gives the same string. Passes `tsc` under the repo's base
settings (strict, noUncheckedIndexedAccess, no `as` casts).

## Files

- `kit.ts` vectors, value noise, the ink sheet, stroke primitives, SVG writer.
- `cap.ts` the cap: profiles, tone hatching, markings, underside, contours.
- `stem.ts` stem, ring, ground.
- `gen.ts` composition, sizes, the print filter, the paper tile.
- `dev.ts` a working aid only (renders chosen ids large into `out/`). Not part
  of the generator; delete it freely.
- `out/matrix72.png` is an extra sheet: five cap shapes by four colours by four
  markings at 72px, made with `dev.ts`.

## How a figure is built

**Ink sheet.** A drawing is a list of layers. A layer is reserved-white shapes
followed by ink. White hides the ink under it and multiplies away to nothing on
the page, so it works as the engraver's bare paper. Everything is fitted into
the 200 x 240 plate at the end (about 9 units clear), with a small random scale
and a lean of up to 4 degrees for the whole figure.

**Cap.** A lopsided surface of revolution. Each cap shape has three profile
constructions picked by hash (button: ball, egg, bun; dome: hemisphere, cushion,
parabolic; flat: three slab profiles; funnel: trumpet, goblet, flared; bell:
campanulate, witch-hat, thimble). On top of the profile: eccentricity, margin
lobes, a wavy rim, a sheared apex, low-frequency lumps that differ left and
right, and in about a third of caps a split in the margin. The cap is seen from
a few degrees below so the underside shows as an ellipse. The funnel is seen
from above instead, so its top is the ellipse and its outer wall carries the
gills or pores. The silhouette is read off rays from the middle over all the
projected latitude loops.

**Tone is the colour.** Every hatch line is walked along the surface and cut
into separate strokes, each with its own length, trim and weight.

- bone: bare paper, stipple and a few flecks in the shade.
- ochre: one open course of lines running from apex to margin.
- madder: that course plus a second one crossing it on a slant (lozenges).
- slate: close heavy line, with the slanted course added in shadow.

Light comes from the upper left, and weight follows the surface normal. Lines
are laid in bundles of three to seven with a wider breath between bundles, and
start at staggered heights so they do not crowd at the apex.

**Stroke primitives.** The burin stroke is a filled lens (two Beziers sharing
end points) that swells in the middle and dies at both ends. Contours are
ribbons: resampled, pushed off true by two octaves of noise, heavier where the
outside faces lower right, lifted in places where it faces the light, tapered
in and out, and run slightly past their corners.

**Markings** sit in the tangent plane of the cap, so they foreshorten.
Spotted: irregular closed warts kept white, outlined, shaded inside the lower
right, throwing a short shadow. Scaly: open pointed tongues in loose rows,
heavy at the tip. Striped: zones parallel to the margin, spaced evenly as seen
rather than along the surface. On pale caps a zone is a doubled dark line, on
dark caps a band of bare paper with one line down it. Zones lift and restart.

**Underside.** Pale gills are fine dark lines of uneven spacing with short
intermediate gills. Dark gills are cut the other way round, as Bewick would: a
black ground with the gaps between gills taken out as white lines. Pores are a
jittered, foreshortened field of dots, never lines.

**Stem and ring.** Left and right edges carry separate noise. Slender is thin
and nearly straight, stout is thick with a bulb, crooked is one of three clear
bends (dog-leg, knee, bow). Shading is fibres, the cap's shadow in cross
strokes at the top, and slanted strokes in loose patches down the shadow side.
The ring is a hanging skirt wider than the stem by 7 to 11 units a side, with
pleats, a scalloped hem (sometimes torn) and its own shadow.

**Ground.** A soil line that crosses in front of the base, level shadow
strokes thrown right, and one of five kinds of litter: grass tufts, pebbles,
moss, a fallen leaf and twig, or mycelium threads.

**Print filter.** One filter, region cut to the drawing: a fine
feDisplacementMap (scale 0.75) for the bite of ink on paper, and thresholded
turbulence composited as white specks so solid blacks are not flat. Colour
space is set to sRGB so Chrome and Safari displace alike.

## Rounds

1. First render. Betrayals: cloudy digital paper; bone caps and all stems left
   as empty outlines (clip-art); stripes on funnels a mechanical bullseye and
   the flat cap's top a sliver. Fixed: quieter paper, full-coverage tone,
   stem fibres, thicker flat cap seen from lower, print filter added.
2. Betrayals: the second hatch course crossed the first square, which read as
   a wireframe globe; crooked stems read as leaning; dark cap on dark gills
   merged. Fixed: second course goes on a slant; crooked styles replaced with
   dog-leg, knee and bow; white lip reserved on funnels.
3. Betrayals: ochre, bone and madder too close in tone; funnel dish chaotic;
   spots and scales looked stamped, ground generic. Fixed: heavier ochre and
   madder weights, lighter scale ink on bone, irregular wart outlines, uneven
   scales, level-stroke earth patch, bent grass.
4. Blind test on `blind.png` against `blind-key.json`. I misread dark gills as
   pale on three flat caps, could not see the underside of stout buttons, and
   missed spots on a madder button. Fixed: dark gills redrawn as white lines
   on black; buttons seen from higher with a narrower stem top; bigger spots
   with bolder outlines and cast shadows.
5. Betrayals: stems were smooth balloons, every figure bolt upright, zones on
   slate broke into a brick pattern. Fixed: slanted shading in patches,
   whole-figure lean, single-line zones on dark caps.
6. Checks over all 1,440 ids found one NaN (ring hem) and scaly funnels near
   57 KB. A 72px matrix showed flat caps losing their colour: hatching stopped
   up to a third of the band short of the margin because of step quantisation.
   Fixed all three; hatching now runs to a set 1.5 to 2.2 units from the edge.
7. Betrayals: bone funnels were blank plates, hatch spacing too even. Fixed:
   creases and stipple into the funnel throat, funnel lean limited, hatch
   lines laid in bundles.

## Still weak

- A madder cap with stripes shows a zigzag between the zones, because the
  slanted course is chopped short there. It reads as ornament, not hatching.
- Ochre against madder is the closest colour pair. At 72px on a flat cap the
  two are hard to tell apart; the tag text has to carry it there.
- Flat caps show only a band of their top, 18 to 25 units tall, so their
  markings are the hardest to read. Scales on a flat cap are small.
- Scales inside a funnel point outward all round, so the far ones point up.
  It reads as texture more than as shingles.
- Slate cap over dark gills on a funnel is separated only by a thin white lip.
- Every ring is one construction with varied numbers. Side by side they look
  related.
- The displacement roughening is uniform over the figure. Above about 400px
  wide it starts to look like a filter, not like paper.
- Only checked in headless Chrome. Safari was not available here; the filter
  uses nothing outside feTurbulence, feDisplacementMap, feColorMatrix and
  feComposite, but it has not been seen there.
