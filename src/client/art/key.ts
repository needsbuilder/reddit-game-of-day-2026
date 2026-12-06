// How a drawing is cached. Pure, so it can be tested without a browser.
//
// The generator runs once per species per page (its SVG is kept by species
// id). Each SVG is then rasterised once per size bucket: a 36px Log thumbnail
// and a 280px stage figure want different pixels, and a bucket is the width
// in device pixels the raster is made at. The same raster serves every place
// that shows that species at that bucket: the plate, the tags, the Log rows,
// the feed card.

import type { SpecimenShape } from './gen.ts';

/** Raster widths in device pixels (heights are 1.2 times, as the drawing). */
export const BUCKETS = [96, 160, 256, 400, 640] as const;

export type Bucket = (typeof BUCKETS)[number];

/** Where a drawing is shown, by the most CSS pixels it is ever drawn wide. */
export const SIZES = {
  /** Log rows, the verdict, the feed card's "Lately". */
  thumb: 44,
  /** The plate, the stage's other four, the end card's hand. */
  fig: 120,
  /** The feed card's three figures. */
  card: 170,
  /** The stage's principal figure, the field-guide figures. */
  large: 260,
} as const;

export type Size = keyof typeof SIZES;

/** The smallest bucket at least as wide as the drawing on screen. */
export const bucketFor = (cssWidth: number, dpr: number): Bucket => {
  const ratio = Number.isFinite(dpr) && dpr > 0 ? Math.min(dpr, 3) : 1;
  const want = Math.ceil(Math.max(1, cssWidth) * ratio);
  for (const bucket of BUCKETS) if (bucket >= want) return bucket;
  return BUCKETS[BUCKETS.length - 1] ?? 640;
};

/** The cache key of one species at one bucket. */
export const cacheKey = (species: number, bucket: Bucket): string =>
  `${species}@${bucket}`;

/** An SVG as a data URI an <img> can show. */
export const svgUri = (svg: string): string =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/**
 * The bite marks' positions as CSS custom properties, in percent of the
 * drawing's box (200 by 240 units), from where the generator says the cap's
 * outline is: --b1x/--b1y to --b3x/--b3y, and the radius --br.
 *
 * A flat cap is a thin lens: a bite centred on its outline would take the
 * whole thickness and leave the gills bare. There each bite is set just
 * outside the outline, along its outward normal, and made smaller, so it
 * takes a crescent from the edge.
 */
export const biteVars = (
  shape: SpecimenShape,
  flat = false
): Record<string, string> => {
  const pct = (n: number) => `${(Math.round(n * 10) / 10).toFixed(1)}%`;
  const r = flat ? shape.r * 0.8 : shape.r;
  const cx = (shape.cap.x0 + shape.cap.x1) / 2;
  const cy = (shape.cap.y0 + shape.cap.y1) / 2;
  const a = Math.max(1, (shape.cap.x1 - shape.cap.x0) / 2);
  const b = Math.max(1, (shape.cap.y1 - shape.cap.y0) / 2);
  const vars: Record<string, string> = {
    '--br': pct((r / 200) * 100),
  };
  shape.bites.forEach((bite, i) => {
    let { x, y } = bite;
    if (flat) {
      // The outward normal of the cap's ellipse at this point.
      const nx = (x - cx) / (a * a);
      const ny = (y - cy) / (b * b);
      const len = Math.hypot(nx, ny);
      if (len > 0) {
        x += (nx / len) * shape.r * 0.45;
        y += (ny / len) * shape.r * 0.45;
      }
    }
    vars[`--b${i + 1}x`] = pct((x / 200) * 100);
    vars[`--b${i + 1}y`] = pct((y / 240) * 100);
  });
  return vars;
};
