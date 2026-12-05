// Engraver: every species as a single-ink wood-engraved text figure.
//
//   specimenSvg(id)   one self-contained <svg viewBox="0 0 200 240">
//   toneKeySvg()      a key to the four cap colours, for the page to caption
//   paperTileSvg()    a small tileable laid-paper texture
//
// No colour at all. The four cap colours are four systems of marks (see
// cap.ts), so the plate reads the same to every eye. Seeded only from the
// species id.

import { makeRng } from '../../../src/shared/prng.ts';
import { species } from '../../../src/shared/species.ts';
import type { Species } from '../../../src/shared/species.ts';
import { buildCap } from './cap.ts';
import { clamp, inkBounds, makeInk, renderSvg, writeLayers } from './kit.ts';
import type { Pt } from './kit.ts';
import { drawGround, drawStem, planStem } from './stem.ts';

const INK = '#2a1c12';

const RADIUS: Record<Species['cap'], readonly [number, number]> = {
  button: [33, 40],
  dome: [50, 60],
  flat: [68, 80],
  funnel: [56, 67],
  bell: [34, 42],
};

const REACH: Record<Species['stem'], readonly [number, number]> = {
  slender: [86, 114],
  stout: [62, 82],
  crooked: [82, 104],
};

const REACH_ADJ: Record<Species['cap'], number> = {
  button: 6,
  dome: 0,
  flat: 8,
  funnel: -5,
  bell: -12,
};

/** The print filter: ink bitten into paper, and specks of paper in the blacks. */
const printFilter = (
  uid: string,
  seed: number,
  x: number,
  y: number,
  w: number,
  h: number
): string =>
  `<filter id="${uid}f" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB" x="${x}" y="${y}" width="${w}" height="${h}">` +
  `<feTurbulence type="fractalNoise" baseFrequency=".32" numOctaves="2" seed="${seed % 97}" result="t"/>` +
  `<feDisplacementMap in="SourceGraphic" in2="t" scale=".75" xChannelSelector="R" yChannelSelector="G" result="d"/>` +
  `<feTurbulence type="fractalNoise" baseFrequency="1.3" numOctaves="1" seed="${(seed % 89) + 3}"/>` +
  `<feColorMatrix values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 -6 2.2"/>` +
  `<feComposite in2="d" operator="in"/>` +
  `<feComposite in2="d" operator="over"/></filter>`;

export const specimenSvg = (id: number, opts?: { uid?: string }): string => {
  const sp = species(id);
  const uid = opts?.uid ?? `pe${id}`;
  const rng = makeRng(`engraver:${id}`);
  const press = rng.range(0.86, 1.12);
  const variant = rng.int(3);
  const [r0, r1] = RADIUS[sp.cap];
  const R = rng.range(r0, r1);
  const plan = planStem(makeRng(`engraver:${id}:plan`), sp.stem, R);
  const [l0, l1] = REACH[sp.stem];
  const reach = rng.range(l0, l1) + REACH_ADJ[sp.cap];
  const lenGuess = reach + R * 0.3;
  const topAngle = Math.atan2(plan.dx(0.07), 0.07 * lenGuess);
  const maxLean = sp.cap === 'funnel' ? 0.16 : 0.3;
  const lean = clamp(-0.85 * topAngle + rng.gauss() * 0.06, -maxLean, maxLean);
  const cap = buildCap({
    sp,
    rng: makeRng(`engraver:${id}:cap`),
    R,
    stemW: plan.w(0),
    lean,
    variant,
    press,
  });
  const len = reach + cap.drop;
  const top: Pt = [100, 222 - len];
  const ringAt =
    cap.view === 1 ? cap.drop + rng.range(10, 21) : rng.range(15, 27);
  const ringS = sp.ring === 'ringed' ? Math.min(0.62, ringAt / len) : null;

  const ink = makeInk();
  const stemRng = makeRng(`engraver:${id}:stem`);
  const stemOpts = { view: cap.view, sa: cap.sa, ringS, press };
  let end;
  if (cap.view === -1) {
    end = drawStem(ink, stemRng, plan, top, len, stemOpts);
    cap.draw(ink, top);
  } else {
    cap.draw(ink, top);
    end = drawStem(ink, stemRng, plan, top, len, stemOpts);
  }
  drawGround(ink, makeRng(`engraver:${id}:ground`), end, press);

  return renderSvg(ink, {
    uid,
    ink: INK,
    defs: (x, y, w, h) => printFilter(uid, id, x, y, w, h),
    groupAttr: ` filter="url(#${uid}f)"`,
    scale: rng.range(0.92, 1),
    dx: rng.gauss() * 5,
    tilt: clamp(rng.gauss() * 0.035, -0.075, 0.075),
  });
};

const KEY: readonly Species['colour'][] = ['bone', 'ochre', 'madder', 'slate'];

/**
 * A key to the four cap colours as engraving tones: four plain caps on cut
 * stems, left to right bone, ochre, madder, slate. No lettering; the page
 * sets the names under it. viewBox 0 0 400 104, transparent, one filter.
 */
export const toneKeySvg = (opts?: { uid?: string }): string => {
  const uid = opts?.uid ?? 'pekey';
  let body = '';
  KEY.forEach((colour, i) => {
    const sp: Species = {
      id: 0,
      cap: 'dome',
      colour,
      marks: 'plain',
      stem: 'slender',
      ring: 'bare',
      under: 'pale gills',
    };
    const plan = planStem(makeRng(`engraver:key:${colour}:plan`), 'slender', 35);
    const cap = buildCap({
      sp,
      rng: makeRng(`engraver:key:${colour}:cap`),
      R: 35,
      stemW: plan.w(0),
      lean: (i - 1.5) * 0.04,
      variant: i % 3,
      press: 1,
    });
    const ink = makeInk();
    const top: Pt = [0, 0];
    cap.draw(ink, top);
    drawStem(ink, makeRng(`engraver:key:${colour}:stem`), plan, top, cap.drop + 20, {
      view: cap.view,
      sa: cap.sa,
      ringS: null,
      press: 1,
    });
    const [x0, y0, x1, y1] = inkBounds(ink);
    const s = Math.min(84 / (x1 - x0), 88 / (y1 - y0));
    const cx = 50 + i * 100;
    body += writeLayers(ink, (p) => [
      cx + (p[0] - (x0 + x1) / 2) * s,
      96 + (p[1] - y1) * s,
    ]);
  });
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 104">${printFilter(uid, 41, 0, 0, 400, 104)}` +
    `<g fill="${INK}" stroke="${INK}" stroke-linecap="round" stroke-linejoin="round" filter="url(#${uid}f)">${body}</g></svg>`
  );
};

/** Laid paper: soft blotches, fine tooth, faint wire lines. Tiles at 240px. */
export const paperTileSvg = (): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240">` +
  `<filter id="a" x="0" y="0" width="240" height="240" filterUnits="userSpaceOnUse">` +
  `<feTurbulence type="fractalNoise" baseFrequency=".0083 .0125" numOctaves="2" seed="11" stitchTiles="stitch"/>` +
  `<feColorMatrix values="0 0 0 0 .47 0 0 0 0 .34 0 0 0 0 .16 0 0 0 .22 -.07"/></filter>` +
  `<filter id="b" x="0" y="0" width="240" height="240" filterUnits="userSpaceOnUse">` +
  `<feTurbulence type="fractalNoise" baseFrequency=".7 .8" numOctaves="2" seed="5" stitchTiles="stitch"/>` +
  `<feColorMatrix values="0 0 0 0 .36 0 0 0 0 .25 0 0 0 0 .12 0 0 0 .32 -.13"/></filter>` +
  `<rect width="240" height="240" filter="url(#a)"/>` +
  `<rect width="240" height="240" filter="url(#b)"/>` +
  `<path d="M0 3h240M0 9h240M0 15h240M0 21h240M0 27h240M0 33h240M0 39h240M0 45h240M0 51h240M0 57h240M0 63h240M0 69h240M0 75h240M0 81h240M0 87h240M0 93h240M0 99h240M0 105h240M0 111h240M0 117h240M0 123h240M0 129h240M0 135h240M0 141h240M0 147h240M0 153h240M0 159h240M0 165h240M0 171h240M0 177h240M0 183h240M0 189h240M0 195h240M0 201h240M0 207h240M0 213h240M0 219h240M0 225h240M0 231h240M0 237h240" stroke="#6b5230" stroke-opacity=".035" stroke-width="1.2"/>` +
    `</svg>`;
