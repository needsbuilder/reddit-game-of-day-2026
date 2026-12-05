// The pen. Every ink mark is a filled polygon of varying width, never a stroked
// path: a guide curve is resampled, pushed off course by slow drift and a
// little tremor, and given a pressure profile (the nib lands thin, swells,
// and lifts off in a taper).

import type { Rng } from '../../../src/shared/prng.ts';
import {
  type Pt,
  P,
  clamp,
  dist,
  dot,
  ease,
  makeNoise,
  mix,
  mul,
  nth,
  off,
  pathLen,
  perp,
  resample,
  simplify,
  slice,
  sub,
  tangent,
  unit,
} from './geom.ts';

// --- compact path data -------------------------------------------------------

const num = (tenths: number): string => {
  if (tenths === 0) return '0';
  const s = (Math.abs(tenths) / 10).toString();
  const body = s.startsWith('0.') ? s.slice(1) : s;
  return tenths < 0 ? `-${body}` : body;
};

/** Joins numbers with the fewest separators SVG path syntax allows. */
const pack = (parts: readonly string[]): string => {
  let out = '';
  let prev = '';
  for (const s of parts) {
    const needsSpace =
      prev !== '' &&
      !s.startsWith('-') &&
      !(s.startsWith('.') && prev.includes('.'));
    out += needsSpace ? ` ${s}` : s;
    prev = s;
  }
  return out;
};

const r10 = (v: number): number => Math.round(v * 10);

/** Closed polygon as "M x y l dx dy ... z", one decimal, relative. */
export const polyD = (poly: readonly Pt[]): string => {
  if (poly.length < 3) return '';
  const first = nth(poly, 0);
  let cx = r10(first.x);
  let cy = r10(first.y);
  const parts: string[] = [];
  for (let i = 1; i < poly.length; i++) {
    const p = nth(poly, i);
    const tx = r10(p.x);
    const ty = r10(p.y);
    if (tx === cx && ty === cy) continue;
    parts.push(num(tx - cx), num(ty - cy));
    cx = tx;
    cy = ty;
  }
  if (parts.length < 4) return '';
  return `M${pack([num(r10(first.x)), num(r10(first.y))])}l${pack(parts)}z`;
};

/** Closed soft shape through the midpoints of its vertices (quadratic B-spline). */
export const blobD = (pts: readonly Pt[]): string => {
  const n = pts.length;
  if (n < 3) return '';
  const start = mix(nth(pts, n - 1), nth(pts, 0), 0.5);
  let cx = r10(start.x);
  let cy = r10(start.y);
  const head = pack([num(cx), num(cy)]);
  const parts: string[] = [];
  for (let i = 0; i < n; i++) {
    const c = nth(pts, i);
    const e = mix(c, nth(pts, (i + 1) % n), 0.5);
    const ex = r10(e.x);
    const ey = r10(e.y);
    parts.push(
      num(r10(c.x) - cx),
      num(r10(c.y) - cy),
      num(ex - cx),
      num(ey - cy)
    );
    cx = ex;
    cy = ey;
  }
  return `M${head}q${pack(parts)}z`;
};

// --- a single stroke ---------------------------------------------------------

export type StrokeOpts = {
  /** Full width at the swell. */
  w: number;
  /** Length over which the nib lands, and width fraction at the very tip. */
  tin?: number;
  inMin?: number;
  /** Length of the exit taper, and width fraction at the very end. */
  tout?: number;
  outMin?: number;
  /** Slow sideways wander off the guide, in units. */
  drift?: number;
  driftLen?: number;
  /** Fine unsteadiness, in units. */
  tremor?: number;
  /** Pressure variation along the body, 0..1. */
  press?: number;
  /** Extra weight from where the stroke is and which way its right side faces. */
  weight?: (p: Pt, right: Pt, t: number) => number;
};

/** Light comes from the upper left, so forms are heavier on this side. */
export const SHADE = unit(P(0.56, 0.83));

/**
 * Line weight for a contour: heavier where the outside of the form faces away
 * from the light. `side` is +1 when the outside is to the right of travel.
 */
export const shadeWeight =
  (side: 1 | -1, lo = 0.58, gain = 0.9) =>
  (_p: Pt, right: Pt): number =>
    lo + gain * Math.max(0, dot(mul(right, side), SHADE));

export const strokePoly = (
  rng: Rng,
  guide: readonly Pt[],
  o: StrokeOpts
): Pt[] => {
  const L = pathLen(guide);
  if (L < 0.5 || guide.length < 2) return [];
  const n = Math.max(3, Math.ceil(L / 1.15));
  const g = resample(guide, n);
  const drift = o.drift ?? 0.45;
  const driftLen = o.driftLen ?? 26;
  const tremor = o.tremor ?? 0.1;
  const press = o.press ?? 0.28;
  const tin = Math.min(o.tin ?? 3.2, L * 0.3);
  const tout = Math.min(o.tout ?? 6.5, L * 0.45);
  const inMin = o.inMin ?? 0.34;
  const outMin = o.outMin ?? 0.1;
  const nzD = makeNoise(rng.int(0x7fffffff));
  const nzT = makeNoise(rng.int(0x7fffffff));
  const nzP = makeNoise(rng.int(0x7fffffff));
  const ph = rng.range(0, 100);
  // Short strokes cannot wander far.
  const dAmp = drift * clamp(L / 22, 0.15, 1);

  const centre: Pt[] = [];
  const rights: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const s = (L * i) / n;
    const r = perp(tangent(g, i));
    const d = dAmp * nzD(ph + s / driftLen) + tremor * nzT(ph + s / 2.6) * 0.8;
    centre.push(off(nth(g, i), r, d));
    rights.push(r);
  }
  const left: Pt[] = [];
  const right: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const s = L * t;
    const c = nth(centre, i);
    const r = nth(rights, i);
    const a = inMin + (1 - inMin) * ease(s / Math.max(tin, 1e-6));
    const b = outMin + (1 - outMin) * ease((L - s) / Math.max(tout, 1e-6));
    const pr = 1 + press * nzP(ph + s / 9);
    const wt = o.weight ? o.weight(c, r, t) : 1;
    const hw = Math.max(0.07, 0.5 * o.w * a * b * pr * wt);
    // Each edge of the line is ragged on its own account.
    const jl = 1 + 0.16 * nzT(ph + 40 + s / 1.7);
    const jr = 1 + 0.16 * nzT(ph + 80 + s / 1.7);
    left.push(off(c, r, -hw * jl));
    right.push(off(c, r, hw * jr));
  }
  const l2 = simplify(left, 0.055);
  const r2 = simplify(right, 0.055);
  r2.reverse();
  return [...l2, ...r2];
};

// --- ink layers --------------------------------------------------------------

/** Three ink densities; each becomes one <path>. */
export type Ink = { dark: string[]; mid: string[]; pale: string[] };
export type Tone = keyof Ink;

export const newInk = (): Ink => ({ dark: [], mid: [], pale: [] });

export const line = (
  ink: Ink,
  tone: Tone,
  rng: Rng,
  guide: readonly Pt[],
  o: StrokeOpts
): void => {
  const d = polyD(strokePoly(rng, guide, o));
  if (d !== '') ink[tone].push(d);
};

export type ContourOpts = StrokeOpts & {
  /** Range of stroke lengths before the pen lifts. */
  seg?: readonly [number, number];
  /** Chance that a lift leaves a gap instead of an overlap. */
  gap?: number;
  /** Largest gap, in units. */
  gapMax?: number;
};

/**
 * A long outline drawn the way a hand does it: several strokes, each landing a
 * little before the last one ended or a little after, never quite on top.
 */
export const contour = (
  ink: Ink,
  tone: Tone,
  rng: Rng,
  guide: readonly Pt[],
  o: ContourOpts
): void => {
  const L = pathLen(guide);
  if (L < 1) return;
  const [lo, hi] = o.seg ?? [34, 70];
  const gapP = o.gap ?? 0.3;
  let s = 0;
  let first = true;
  while (s < L - 0.5) {
    let len = rng.range(lo, hi);
    if (L - (s + len) < lo * 0.45) len = L - s;
    const s1 = Math.min(L, s + len);
    const last = s1 >= L - 0.01;
    const piece = slice(guide, s / L, s1 / L);
    // The pen runs drier on some strokes than on others.
    const t: Tone =
      tone === 'dark' && !first && rng.next() < 0.22 ? 'mid' : tone;
    line(ink, t, rng, piece, {
      ...o,
      inMin: first ? (o.inMin ?? 0.34) : 0.3,
      outMin: last ? (o.outMin ?? 0.1) : 0.16,
      tout: last ? (o.tout ?? 6.5) : Math.min(o.tout ?? 6.5, 5),
    });
    first = false;
    if (last) break;
    if (rng.next() < gapP) s = s1 + rng.range(0.8, o.gapMax ?? 2.6);
    else s = s1 - rng.range(1.5, 4.5);
  }
};

/** A stipple dot: a tiny lopsided polygon, no two alike. */
export const dot1 = (
  ink: Ink,
  tone: Tone,
  rng: Rng,
  c: Pt,
  r: number
): void => {
  const k = 3 + rng.int(3);
  const a0 = rng.range(0, 6.283);
  const pts: Pt[] = [];
  for (let i = 0; i < k; i++) {
    const a = a0 + (i / k) * 6.283 + rng.range(-0.35, 0.35);
    const rr = r * rng.range(0.6, 1.25);
    pts.push(P(c.x + Math.cos(a) * rr, c.y + Math.sin(a) * rr * 0.85));
  }
  const d = polyD(pts);
  if (d !== '') ink[tone].push(d);
};

/** Straight-ish guide between two points with a slight bow to one side. */
export const bowed = (a: Pt, b: Pt, bow: number): Pt[] => {
  const n = Math.max(3, Math.ceil(dist(a, b) / 1.6));
  const r = perp(unit(sub(b, a)));
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    out.push(off(mix(a, b, t), r, bow * 4 * t * (1 - t)));
  }
  return out;
};
