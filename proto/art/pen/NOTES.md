# pen - specimen generator notes

Technique: simulate the pen, not the outline. No path in a specimen is stroked.

    node tools/art/sheet.ts proto/art/pen/gen.ts

Final numbers (all 1,440 species): mean 21.9 KB, max 37.8 KB, about 2 ms to
build one string in Node. Two `<filter>` elements per specimen, about ten
filtered wash elements, about 175 ink polygons. Every coordinate lands inside
x 8.2..191.4, y 12.5..230. `paperTileSvg()` is 2.1 KB.

## Files

- `geom.ts` - points, Catmull-Rom, arc-length resampling, integer-hash value
  noise (no trigonometry in the noise), point-in-polygon, clipping a polyline
  against occluders, Douglas-Peucker.
- `pen.ts` - the pen. `strokePoly` turns a guide curve into a filled polygon:
  resample, push sideways by slow drift plus a little tremor, give it a
  pressure profile (thin landing, swell, tapering exit), jitter each edge on
  its own, simplify. `contour` breaks a long outline into several strokes that
  either overlap the last one or leave a gap, and lets some strokes run drier
  (lighter ink). `shadeWeight` makes a contour heavier where the outside of the
  form faces away from the light (upper left). Path data is relative, one
  decimal, with the fewest separators SVG allows.
- `gen.ts` - anatomy, washes, assembly, `specimenSvg`, `paperTileSvg`.

## How a specimen is built

1. Skeleton in design space, from `makeRng('pen:shape:<id>')`: cap plan (one of
   3-4 hand-authored half-profiles per cap shape, each side scaled and jittered
   separately, apex skewed), stem centreline (slender: gentle bow; stout: three
   swell types; crooked: knee, zigzag or elbow built from legs and tight
   corners), each stem side with its own swell noise, optional ring (skirt,
   flaring collar or long torn sleeve), optional nibble out of the cap outline.
2. Fit: uniform scale and translate into the 200 x 240 box, standing on the
   ground line, with the height varied 80-100% so the sheet is not one size.
3. Drawing in final space, so pen widths do not scale with the specimen.
   - Four caps (button, dome, flat, bell) are seen from slightly below: the
     margin is an ellipse, its upper arc is the near edge, the whole underside
     shows inside it and the stem comes down in front of the far edge. The
     funnel is seen from slightly above so the coloured bowl shows, with gills
     or pores running down the outside onto the stem.
   - `Surf` maps (around, margin-to-centre) to paper: a solid of revolution for
     dome/bell/button, a band for the flat cap's thick edge, a disc for the
     funnel bowl. Markings, form lines and glazes are placed through it, so
     they foreshorten toward the silhouette.
   - Markings: spotted = body-colour dabs slightly off register plus a pen line
     most of the way round each; striped = dark painted streaks from margin
     toward the centre plus a broken pen line down one edge; scaly = ink
     crescents and flecks in loose offset rows, soft dabs beneath, tufts
     breaking the outline. Plain caps get only form lines by the dark edge.
   - Underside: pale gills = sparse fine tapered lines on a faint wash; dark
     gills = closer, heavier lines on a dark wash; pores = stipple, thicker on
     the dark side, with a second broken line inside the far edge.
   - Occlusion is done on guides (clip against stem and ring polygons) before
     any ink is made, plus white knock-outs under the washes (white is the
     identity under multiply).
4. Colour. Wash shapes are their own wandering outlines (stop short of the line
   here, spill over it there), and all of them sit off register by one shared
   slip vector of about a unit. Two filters:
   - `w` wet wash: fractal-noise displacement of the edge, a blur-derived alpha
     ramp that leaves a darker dried rim, mottled alpha from the same noise.
   - `s` soft glaze: the same with a blur and no rim, for shade laid into a damp
     wash. Soft glazes are held inside the form with a `clipPath` so they never
     glow outside the outline.
   Filter regions are the default-style bounding-box percentages, so each is
   tight to its element.

## Rounds

1. First render. Betrayals: uniform TV-static grain with flat fills and
   cel-shaded glaze edges; heavy uniform comic outline; stems as flat tan tubes.
   Fixed: opacity moved off the fill so the rim ramp works, grain replaced by
   multi-octave mottle, glazes made soft, stems left as paper, all lines thinner
   with more weight contrast.
2. Betrayals: soft glazes glowing outside the outline; rubber-hose stems with
   ladder-rung hatching; check-mark scales and identical blob spots.
   Fixed: glaze inset, longitudinal broken form lines on stems and caps, sides
   of the stem given independent swell, scales as crescents and flecks, spots
   as angular patches of mixed size, one registration slip for all washes,
   earth drawn up against the foot of the stem.
3. Betrayals: every ring the same tutu; flat caps too thin to carry colour;
   glow still visible. Fixed: three ring constructions, thicker flat-cap edge,
   clipPaths for soft glazes, nibbled margins, paper tile.
4. Betrayals: paper tile far too loud; stem shade a hard rectangle; funnel
   underside wash ending in a straight line across the stem. Fixed all three
   (wet wash with a wandering edge on the stem, tapering tongue of colour).
5. Greyscale and deuteranopia checks. Bone and ochre were too close in
   lightness, so bone was made paler and madder deeper. Crooked stems rebuilt
   from legs and knees. Scales put in offset rows.
6. Blind sheet: spots on buttons were few, small and crowded at the edge.
   Now sampled evenly over the paper with the big ones facing the viewer.
   Cap margin given a slow wobble, base wash made to miss the line further,
   "cut base" simplified after it read as a glass tube.
7. Second seed sheet. Flat caps on crooked stems tilted into planks: tilt
   capped. Stipple thinned toward the light. Asymmetry widened. Drier strokes.
   Green dab behind grass.
8. View angle varied per specimen. Stem top among dark gills was a white
   flash: given the gills' own shadow. Faint flush of cap colour on some stem
   bases, laid in two slanted soft passes after one pass read as a box.

## What is still weak

- One recipe. Light always from the upper left, same pen, same three ink
  tones, same two viewpoints. Forty-eight side by side read as one careful
  hand, but also as one method.
- Stout stems are large blank cylinders; stout + ring + button stacks into a
  chess-piece silhouette.
- Ring hems are still recognisably the same ruffle in three proportions.
- Flat caps show the skin only as a band 12-16 units tall. Spots and stripes
  on them are readable at 118 px but thin at 72 px.
- Scales are tidy crescents; real plates are messier.
- Button versus bell relies on the tucked margin and the flared lip; the
  tallest buttons come close to the squattest bells.
- Lines are crisp vector edges. No ink filter was used (kept the third filter
  slot free and avoided any risk of blurred ink in WebKit), so there is no
  bleed into the paper.
- Not tested in Safari. Everything used is in the allowed list (feTurbulence,
  feDisplacementMap, feGaussianBlur, feColorMatrix, feComposite, clipPath) but
  the look of the mottle depends on the browser's turbulence implementation.
- About ten filtered elements per specimen, each running a four-octave
  turbulence over its own bounding box. Fine for a one-off raster, not for
  re-filtering per frame.
- The paper tile uses two stroked hairlines for fibres. That is the page, not a
  specimen, but it is the one place a stroke exists.
