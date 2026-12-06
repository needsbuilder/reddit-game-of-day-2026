// The page's store of drawings. The generator runs at most once per species
// per page; each drawing is then rasterised once per size bucket through a
// canvas into a PNG blob URL, and every <img> of that species at that size
// shares it. A raster is a plain bitmap to the browser: no filter is run
// again when the page scrolls, animates or re-renders.
//
// Where a canvas cannot be read back (a browser that taints it on an SVG
// image), the data URI of the SVG itself is used instead, which is the
// floor: still generated once, still one string shared by every <img>.

import { specimen } from './gen.ts';
import type { Specimen } from './gen.ts';
import { bucketFor, cacheKey, svgUri, SIZES } from './key.ts';
import type { Bucket, Size } from './key.ts';

const drawings = new Map<number, Specimen>();
const uris = new Map<number, string>();
const rasters = new Map<string, string>();
const wanted = new Set<string>();
const queue: { id: number; bucket: Bucket }[] = [];
const listeners = new Set<() => void>();

let version = 0;
let rasterWorks = typeof document !== 'undefined';
let pumping = false;

/** The drawing of a species, generated on first use and kept. */
export const drawingOf = (id: number): Specimen => {
  let found = drawings.get(id);
  if (found === undefined) {
    found = specimen(id, { uid: `s${id}` });
    drawings.set(id, found);
  }
  return found;
};

const uriOf = (id: number): string => {
  let found = uris.get(id);
  if (found === undefined) {
    found = svgUri(drawingOf(id).svg);
    uris.set(id, found);
  }
  return found;
};

const changed = (): void => {
  version += 1;
  for (const listener of listeners) listener();
};

/** For useSyncExternalStore. */
export const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const cacheVersion = (): number => version;

const devicePixels = (): number =>
  typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;

/** The bucket a size of figure wants on this screen. */
export const bucketOf = (size: Size): Bucket =>
  bucketFor(SIZES[size], devicePixels());

/** What an <img> of this species at this size should show now. */
export const imageOf = (id: number, size: Size): string => {
  if (!rasterWorks) return uriOf(id);
  return rasters.get(cacheKey(id, bucketOf(size))) ?? uriOf(id);
};

/**
 * What an <img> can show now without running the generator: the raster if
 * it is made, else null (ask for it with want()). Where rasters do not work,
 * the SVG itself.
 */
export const readyImageOf = (id: number, size: Size): string | null => {
  if (!rasterWorks) return uriOf(id);
  return rasters.get(cacheKey(id, bucketOf(size))) ?? null;
};

/** Has the raster for this species at this size been made? */
export const isReady = (id: number, size: Size): boolean =>
  !rasterWorks || rasters.has(cacheKey(id, bucketOf(size)));

const loadImage = (src: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('the drawing did not load'));
    img.src = src;
  });

const toBlob = (canvas: HTMLCanvasElement): Promise<Blob> =>
  new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob === null) reject(new Error('no blob'));
      else resolve(blob);
    }, 'image/png');
  });

const rasterise = async (id: number, bucket: Bucket): Promise<string> => {
  const w = bucket;
  const h = Math.round(bucket * 1.2);
  // Sized, so every browser draws the vector at the raster's own size.
  const sized = drawingOf(id).svg.replace(
    '<svg ',
    `<svg width="${w}" height="${h}" `
  );
  const img = await loadImage(svgUri(sized));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx === null) throw new Error('no canvas');
  ctx.drawImage(img, 0, 0, w, h);
  // Throws a SecurityError where the canvas was tainted by the SVG.
  return URL.createObjectURL(await toBlob(canvas));
};

const idle = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

const pump = async (): Promise<void> => {
  if (pumping) return;
  pumping = true;
  try {
    for (let job = queue.shift(); job !== undefined; job = queue.shift()) {
      const key = cacheKey(job.id, job.bucket);
      if (rasters.has(key) || !rasterWorks) continue;
      try {
        rasters.set(key, await rasterise(job.id, job.bucket));
        changed();
      } catch {
        // This browser will not give the pixels back: use the SVG itself.
        rasterWorks = false;
        changed();
      }
      await idle();
    }
  } finally {
    pumping = false;
  }
};

/** Ask for the raster of these species at this size, in the background. */
export const want = (ids: readonly number[], size: Size): void => {
  if (!rasterWorks) return;
  const bucket = bucketOf(size);
  for (const id of ids) {
    const key = cacheKey(id, bucket);
    if (wanted.has(key)) continue;
    wanted.add(key);
    queue.push({ id, bucket });
  }
  void pump();
};

/**
 * Make these rasters now, waiting at most `ms`: used while the page shows
 * "Gathering the patch." so the first screen arrives drawn.
 */
export const warm = async (
  jobs: readonly { ids: readonly number[]; size: Size }[],
  ms: number
): Promise<void> => {
  for (const job of jobs) want(job.ids, job.size);
  const all = jobs.flatMap((job) =>
    job.ids.map((id) => ({ id, size: job.size }))
  );
  const done = (): boolean => all.every((job) => isReady(job.id, job.size));
  const began = Date.now();
  while (!done() && Date.now() - began < ms) {
    await new Promise((resolve) => {
      setTimeout(resolve, 16);
    });
  }
};
