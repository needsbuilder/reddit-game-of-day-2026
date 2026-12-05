# wash - a field naturalist's colour study

`specimenSvg(id, { uid })` in `gen.ts`, helpers in `geom.ts`. Also exports `paperTileSvg()` (429 B, fine tooth only).

Render: `node tools/art/sheet.ts proto/art/wash/gen.ts`

Numbers over all 1,440 ids: mean 27.4 KB, max 37.3 KB, about 1 ms per specimen to generate, 3 filters each, every coordinate inside x 7.3..191.9, y 14.7..232.1. Same id gives the same string. Type-checks clean under the repo's strict flags (no casts, no interfaces).

## How it is built

1. **Skeleton, then fit.** `dims()` draws all proportions from the id. `skeleton()` turns them into polylines: cap outline, rim ellipse (near and far arc), stem centreline and its two sides, ring position. It runs once at scale 1 to measure, then again scaled and placed so the drawing fills the box with a random 88 to 100 percent fill. Stem width is kept in view units so "slender" and "stout" mean the same on every cap.
2. **Cap shapes.** Four convex shapes share one construction: a half profile of control points (three hand-authored profiles per shape, picked by hash), mirrored with each control point jittered separately, sheared, then given a slow wobble. So the two shoulders never match. The underside is the rim ellipse seen from slightly below, with the stem coming out of its middle. The funnel is seen from slightly above instead: the mouth ellipse carries the cap colour and markings, the outside wall carries gills or pores running down to the stem (three wall profiles: trumpet, wedge with a lobed margin, goblet).
3. **Three filters.**
   - `w` (dry wash): low-frequency displacement, then `1.5 * shape - 0.72 * blur(shape)` so the inside thins and the edge keeps its pigment (the dried rim), then two noise masks for uneven density and granulation.
   - `s` (wet): displacement plus a small blur, for shadow glazes and charged-in colour.
   - `i` (line): fine displacement and a light grain so pen and pencil catch the paper tooth.
4. **Cap colour in layers, no gradients.** A dilute tint over the whole cap that stops short of the line on the lit side (bare paper there), then three glazes of the colour stepping round toward the shaded side, each leaving a tide line, optionally a lifted light on the lit shoulder. On top, wet: two shadow glazes, pigment pooled along the lower margin, a second pigment charged in, and a touch of cap colour creeping over the margin into the gills. Pigment drifts a little per specimen inside its family.
5. **Markings.** Spotted: warts in body colour over the wash (tan scurf on bone), irregular, sized by position, each with a crescent of pen on its shaded side. Striped: concentric zones that follow the cap, broken and of uneven width, so they run across the cap while gills radiate. Scaly: torn flakes in three constructions and two strengths, random rotation, a darker crown, some hanging over the outline.
6. **Underside.** Pale gills: cream wash, fine sepia flicks with short gills between. Dark gills: umber wash, heavier lines. Pores: olive-buff wash and stipple dots in three sizes on a jittered grid. Gill flicks behind the stem are cut where they emerge.
7. **Stem, ring, ground.** Stem: pale wash, two or three loaded strokes down the shaded side, dry-brush fibres, earth stain at the foot, sometimes a flush of the cap colour or a brown lower half. Ring: a skirt with independently drawn sides, a sagging ragged hem with a tear, pleats, a cast shadow under it. Ground: a few hard-edged strokes of earth plus one of four litters (grass, moss dabs, a dead leaf, pebbles).
8. **Line last.** `pen()` cuts a contour into runs; each run is a ribbon polygon that swells and thins, overshoots, restarts slightly off the last one, and is drawn with a probability that rises on the shaded side. So the margin, ring, dark side of the stem get line, the lit dome mostly gets only pencil. `pencil()` is a thin graphite stroke that wanders off the contour.
9. **Accidents.** Slug bite in the outline (20 percent), split margin (22 percent), torn ring hem, varying finish.

## Rounds

1. First render. Betrayals: cloud-pattern paper tile, airbrushed halos and a drop-shadow ground, tube stems with timid grainy ink. Fixed: tile reduced to fine grain, wet blur halved, underpainting pulled inside the outline, ground redrawn as brush strokes, ink widened, stem shading as a hard-edged stroke.
2. Betrayals: caps were flat stickers with grain, scales and spots timid, rings like lampshades. Fixed: tint plus three stepped glazes and a lifted light, bolder scales, ring sides drawn independently, more lean and stem variety.
3. Blind test failed on buttons (read as domes) and one crooked stem. Fixed: button profiles closed into a ball with a tucked margin and capped scale, crooked bends enlarged, ring bigger on thin stems, noise masks made shallower.
4. Betrayals: scales in neat rows of identical lozenges, clean vector bands. Fixed: scales placed by rejection sampling with three constructions, stripes broken and of uneven width.
5. Betrayals: wart holes poking outside the wash (even-odd artefact), lumpy stout stems, same ground everywhere. Fixed: warts painted as body colour instead of holes, stem wobble lengthened, four ground litters, stem habits, bite and split margin. Ink ribbons resampled coarser to win back about 2 KB.
6. Blind test again: button undersides unreadable on stout stems, marks too small on buttons. Fixed: wider opening, marks sized from the cap's widest latitude, occlusion shadow moved off the stem.
7. Betrayals: stem shading one uniform stripe, flushes with a straight cut. Fixed: tapering strokes, flushes ending in a point.
8. Betrayals: ground still blurred (it was in the wet filter), scales like confetti. Fixed: ground moved to the dry filter and enlarged, scales in two strengths with a broad torn form.
9. Seed 7 sheet: charged pigment spilling over the outline as a smudge, one dome profile reading as a drum. Fixed: `keepIn()` pulls soft touches back inside, dome profile rounded, margins wavier.
10. Grayscale check: slate and madder were the same lightness. Fixed: slate lightened, madder deepened (order light to dark is bone, ochre, slate, madder). Bell profile made more conical. Checked rasterising through WebKit (QuickLook) as well as Chrome.

## Still weak

- The granulation is the same noise at the same scale in every wash. A close look reads it as a texture pass.
- Rim ellipses are very regular. The margin wave is small.
- The ring is one idea drawn many ways. Side by side they read as a family of frills.
- Elbow-type crooked stems can look like a bent pipe.
- On a flat cap the coloured band is only about 6 px tall at 72 px, so stripes there are two thin lines.
- Button with stout stem shows only a crescent of underside. Pores versus pale gills is readable at 118 px, marginal below.
- Every specimen is lit and finished by the same recipe. There is no real difference in handling between a quick sketch and a worked-up study.
