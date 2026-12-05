# plate - hand-authored parts, pen and wash

`specimenSvg(id, { uid })` in `gen.ts`. Pure TypeScript, no dependencies, seeded
only from the species id through `makeRng`. Also exports `paperTileSvg()`
(about 1 KB, tiles at 240px).

Render: `node tools/art/sheet.ts proto/art/plate/gen.ts`
Close-up while tuning: `node proto/art/plate/zoom.ts <id> [<id> ...] --w 480 --name zoom`

Numbers over all 1,440 species: mean 24.9 KB, largest 49.3 KB, three `<filter>`
elements each, about 2 ms to build one string. The 90 specimens of the harness
average 24.5 KB (max 37.2 KB).

## Files

- `parts.ts` - the authored cubic paths: three outlines per cap shape (button,
  dome, flat, bell), three funnel wall pairs, three ring skirts, stem centre
  lines (three straight, three crooked) and stem width profiles. Left and right
  halves are different curves on purpose.
- `geom.ts` - sampling of those paths and the two drawing primitives: the pen
  and the wash outline.
- `gen.ts` - plan (every per-specimen choice), geometry, painting, filters.
- `zoom.ts` - renders chosen ids large, same pipeline as the harness.

## How a specimen is built

1. **Plan.** One RNG stream picks the outline construction, proportions, lean,
   cap tilt, margin lobes, and accidents (a nibble in the margin, a split, a
   dent in the outline, a slanted ring).
2. **Geometry.** The stem is an authored centre line plus its own slow sway,
   with separate noise on the left and right widths. Dome-type caps are seen
   from slightly below: an authored top outline, a near margin that rolls into
   the far margin at the tips, and the far margin as the lower arc, so the
   underside shows as a lens. The funnel is seen from slightly above: the cup
   shows the cap colour, the outside wall carries gills or pores down into the
   stem. Everything is measured, scaled and placed to fill the 200 x 240 box,
   then rebuilt at that scale so line weights never scale.
3. **Surface map.** Each cap has a `(u, t)` map (across, crown to margin).
   Stripes, warts, scales and shading are all placed in it, so they bend with
   the form and foreshorten at the edges.
4. **Ink.** A contour is not a stroked path. `stroke()` turns a polyline into a
   filled outline whose width follows pressure noise, taper at both ends and
   which way the form faces the light (thin and sometimes absent upper left,
   heavy lower right). Its sideways drift is a 1-D noise along the stroke, so
   neighbouring lines never wobble together. `contour()` splits a long outline
   into several strokes that lift on the lit side and restart with an overlap
   elsewhere. `restate()` is the second, thinner line that leaves the contour
   and rejoins it. Hatching is hair lines (stroked at 0.5, with the first 60%
   restroked at 0.8 so each reads as bite then lift); gills are tapered flicks
   in uneven angular steps with short intermediate gills; pores are rejection
   sampled stipple in three sizes.
5. **Wash.** Wash shapes are separate polygons, offset from the ink by a
   per-specimen misregistration of 0.7 to 1.5 units, pushed in and out by noise,
   and held back from the edge that faces the light so a sliver of paper is
   left. The first wash goes through the crisp filter (ragged edge, pigment
   pooled at the edge, mottled body). Shading is a handful of overlapping brush
   loads cut in surface coordinates and put through the soft filter. Warts on
   coloured caps are white shapes laid over the wash (white is paper once the
   image is multiplied) with a pen line round their dark side.
6. **Order.** Dome types: underside wash and gills, a white stem silhouette to
   hide the far gills, then stem, ring and cap. Funnel: stem and wall, a white
   cup, then the cup. Three to six filter applications per specimen.

## Trait channels

| trait | how it reads without colour |
| --- | --- |
| cap | silhouette; five different view constructions |
| colour | lightness steps bone > ochre > slate > madder (madder is a blue-leaning lake, no vermilion) |
| plain / spotted / striped / scaly | nothing / few pale outlined patches (brown on bone) / broad dark bands crown to margin / many small curled pen flicks |
| stem | width (about 10 vs 36 units) or a clearly bent centre line |
| ring | a skirt wider than the stem, stem lines interrupted behind it |
| underside | pale wash and fine lines / near-black wash / mid-tone wash with dots only, bulging lower |

## Rounds

1. First assembly. Betrayals: line far too heavy and jittery (marker, not pen);
   stout stems and rings looked like stacked blobs; paper tile streaky.
   Rewrote: thinner contours, less tremor, displacement filter down to a
   paper-tooth 1 unit.
2. Betrayals: white speckle in the washes looked like a noise filter; soft
   second wash looked airbrushed; hoop marks on stems were cartoon bands.
   Added hair-line hatching that follows the form, a separate soft filter,
   crooked "elbow" line redrawn.
3. Betrayals: cap looked like a cut half-ball; hair lines evenly spread; ring a
   belt. Rolled margin at the tips, lines crowd to the dark edge, smaller rings,
   speckle nearly removed, quieter paper.
4. Betrayals: one geometric shadow shape with a visible straight edge;
   button on a stout stem hid its underside; a fringe of ticks all round the
   margin. Shading became several overlapping brush loads; stout stems neck in
   under a button; ticks only in one or two clusters.
5. Betrayals: ochre and slate too close in grey; stripes weak on dark caps;
   crooked stem only leaning. New pigments, thinner ground wash under stripes,
   all three crooked lines redrawn, ring hangs at a slant.
6. Betrayals: dead straight margin towards the viewer; stems as bent pipes;
   grey smudges outside the stem line. Margin wave, stem sway and flare under
   the cap, soft wash displaced less, ring drop capped on short stems.
7. Betrayals: an orange spike (highlight hole poking out of a flat cap, a bug)
   and a round bare patch that read as a glossy highlight. Removed the patch;
   the wash now stops short of the lit edge instead.
8. Betrayals: funnel wall split into two flat facets by a ruled shadow edge;
   cloud-like mottle. Wall shadow moved to the soft layer with a wandering edge,
   mottle amplitude down.
9. Legibility pass on blind.png: warts too small on buttons and bunched at the
   edges; marks on flat caps all on the top edge. Warts are walked across the
   cap in unequal steps and enlarged on small caps; the flat cap's surface map
   spreads down the visible band.

## Still weak

- A stout stem with a ring can read as two tiers. It is a ring, but it is the
  least graceful combination.
- The scales are the most cartoon-like marking: neat curled flicks. A real
  plate would vary them from fibrils at the margin to flakes at the crown.
- Wash unevenness comes from fractal noise. At the sizes the game uses it reads
  as watercolour; enlarged four times, someone who knows Perlin noise may see it.
- Hair lines are constant-width strokes in two weights. Fine at 118px, visible
  at large zoom.
- All 48 are clearly one hand: same ground marks, same shading habits. That is
  right for one book, but there is no second specimen, section or spore drawing
  to break the rhythm of a page.
- Pores versus gills at 40px (Log thumbnails) relies on the tone of the wash,
  not on dots versus lines.
- Checked in Chrome only. Everything used is plain SVG 1.1 (path,
  feTurbulence, feDisplacementMap, feGaussianBlur, feComposite, feColorMatrix),
  but Safari has not been looked at; the filters use userSpaceOnUse regions and
  sRGB interpolation to keep the two close.
- Two of 1,440 species put a ground scratch 6 to 7 units from the left edge
  instead of 8.
