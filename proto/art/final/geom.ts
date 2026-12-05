// Geometry and pen primitives for the plate generator.
//
// Nothing here knows about mushrooms. It turns authored cubic paths into
// polylines, and polylines into the two things a plate is made of:
//   - pen strokes: filled outlines whose width swells and thins, with their
//     own slow lateral drift (a 1-D noise along the stroke, not a 2-D field,
//     so two neighbouring lines never wobble in step)
//   - wash shapes: loose closed polygons that deliberately miss the line

import type { Rng } from '../../../src/shared/prng.ts';

export type Pt = { readonly x: number; readonly y: number };

export const pt = (x: number, y: number): Pt => ({ x, y });
export const add = (a: Pt, b: Pt): Pt => pt(a.x + b.x, a.y + b.y);
export const sub = (a: Pt, b: Pt): Pt => pt(a.x - b.x, a.y - b.y);
export const mul = (a: Pt, k: number): Pt => pt(a.x * k, a.y * k);
export const mix = (a: Pt, b: Pt, t: number): Pt =>
  pt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
export const dot = (a: Pt, b: Pt): number => a.x * b.x + a.y * b.y;
export const dist = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y);
export const unit = (a: Pt): Pt => {
  const l = Math.hypot(a.x, a.y);
  return l < 1e-9 ? pt(1, 0) : pt(a.x / l, a.y / l);
};
/** Quarter turn. For a stroke travelling up the page this points right. */
export const perp = (a: Pt): Pt => pt(-a.y, a.x);
export const clamp = (v: number, lo = 0, hi = 1): number =>
  Math.max(lo, Math.min(hi, v));
export const lerp = (a: number, b: number, t: number): number =>
  a + (b - a) * t;
export const smooth = (t: number): number => {
  const c = clamp(t);
  return c * c * (3 - 2 * c);
};

/** Clamped array read that satisfies noUncheckedIndexedAccess. */
export const at = <T>(a: readonly T[], i: number): T => {
  const v = a[Math.max(0, Math.min(a.length - 1, i))];
  if (v === undefined) throw new RangeError('empty array');
  return v;
};

/** Light falls from the upper left; this is the direction it travels. */
export const LIGHT: Pt = unit(pt(0.56, 0.83));

// --- authored paths ----------------------------------------------------------

/** Parse "M x,y C x,y x,y x,y ..." (absolute, cubic only) and sample it. */
export const samplePath = (d: string, per = 16): Pt[] => {
  const nums = (d.match(/-?\d*\.?\d+/g) ?? []).map(Number);
  const n = (i: number): number => nums[i] ?? 0;
  const out: Pt[] = [pt(n(0), n(1))];
  let p0 = pt(n(0), n(1));
  for (let i = 2; i + 5 < nums.length; i += 6) {
    const c1 = pt(n(i), n(i + 1));
    const c2 = pt(n(i + 2), n(i + 3));
    const p3 = pt(n(i + 4), n(i + 5));
    for (let k = 1; k <= per; k++) {
      const t = k / per;
      const u = 1 - t;
      out.push(
        pt(
          u * u * u * p0.x +
            3 * u * u * t * c1.x +
            3 * u * t * t * c2.x +
            t * t * t * p3.x,
          u * u * u * p0.y +
            3 * u * u * t * c1.y +
            3 * u * t * t * c2.y +
            t * t * t * p3.y
        )
      );
    }
    p0 = p3;
  }
  return out;
};

export const pathLength = (pts: readonly Pt[]): number => {
  let l = 0;
  for (let i = 1; i < pts.length; i++) l += dist(at(pts, i - 1), at(pts, i));
  return l;
};

/** Even arc-length resampling. Keeps both ends. */
export const resample = (pts: readonly Pt[], step: number): Pt[] => {
  if (pts.length < 2) return [...pts];
  const total = pathLength(pts);
  const n = Math.max(1, Math.round(total / step));
  const out: Pt[] = [at(pts, 0)];
  let seg = 1;
  let acc = 0;
  for (let k = 1; k < n; k++) {
    const target = (total * k) / n;
    while (seg < pts.length - 1) {
      const l = dist(at(pts, seg - 1), at(pts, seg));
      if (acc + l >= target) break;
      acc += l;
      seg++;
    }
    const a = at(pts, seg - 1);
    const b = at(pts, seg);
    const l = dist(a, b);
    out.push(mix(a, b, l < 1e-9 ? 0 : (target - acc) / l));
  }
  out.push(at(pts, pts.length - 1));
  return out;
};

/** The part of a polyline between two arc lengths. */
export const slice = (pts: readonly Pt[], s0: number, s1: number): Pt[] => {
  const out: Pt[] = [];
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = at(pts, i - 1);
    const b = at(pts, i);
    const l = dist(a, b);
    const lo = acc;
    const hi = acc + l;
    if (hi >= s0 && lo <= s1 && l > 1e-9) {
      if (out.length === 0) out.push(mix(a, b, clamp((s0 - lo) / l)));
      out.push(mix(a, b, clamp((s1 - lo) / l)));
    }
    acc = hi;
  }
  return out;
};

/** Point and unit tangent at a fraction of the arc length. */
export const along = (
  pts: readonly Pt[],
  f: number
): { p: Pt; t: Pt } => {
  const total = pathLength(pts);
  const target = clamp(f) * total;
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = at(pts, i - 1);
    const b = at(pts, i);
    const l = dist(a, b);
    if (acc + l >= target && l > 1e-9) {
      return { p: mix(a, b, (target - acc) / l), t: unit(sub(b, a)) };
    }
    acc += l;
  }
  const a = at(pts, pts.length - 2);
  const b = at(pts, pts.length - 1);
  return { p: b, t: unit(sub(b, a)) };
};

export const tangentAt = (pts: readonly Pt[], i: number): Pt =>
  unit(sub(at(pts, i + 1), at(pts, i - 1)));

/** Smooth 1-D value noise in [-1, 1], one independent curve per call. */
export const noise1 = (rng: Rng): ((x: number) => number) => {
  const vals: number[] = [];
  for (let i = 0; i < 48; i++) vals.push(rng.range(-1, 1));
  const off = rng.range(0, 48);
  return (x: number): number => {
    const v = x + off;
    const i = Math.floor(v);
    const f = v - i;
    const a = at(vals, ((i % 48) + 48) % 48);
    const b = at(vals, (((i + 1) % 48) + 48) % 48);
    return a + (b - a) * f * f * (3 - 2 * f);
  };
};

// --- emission ----------------------------------------------------------------

const tenths = (v: number): number => Math.round(v * 10);

const fmt = (t: number): string => {
  if (t === 0) return '0';
  const neg = t < 0;
  const a = Math.abs(t);
  const whole = Math.floor(a / 10);
  const frac = a % 10;
  const body =
    frac === 0 ? String(whole) : `${whole === 0 ? '' : whole}.${frac}`;
  return neg ? `-${body}` : body;
};

export const num = (v: number): string => fmt(tenths(v));

// A minority of specimens are lit from the right. They are the same drawing
// mirrored, and the mirroring is done here, in the numbers that are written
// out, so the SVG needs no flipped transform around its filters. The switch is
// set and cleared inside one synchronous call of the generator.
let mirrorX = false;
export const setMirror = (on: boolean): void => {
  mirrorX = on;
};
/** An x coordinate as it is written out. */
export const outX = (x: number): number => (mirrorX ? 200 - x : x);

/** Polyline as a path: one absolute move, then relative lines, one decimal. */
export const polyD = (pts: readonly Pt[], close: boolean): string => {
  if (pts.length < 2) return '';
  const first = at(pts, 0);
  let px = tenths(outX(first.x));
  let py = tenths(first.y);
  let d = `M${fmt(px)} ${fmt(py)}l`;
  let started = false;
  for (let i = 1; i < pts.length; i++) {
    const p = at(pts, i);
    const x = tenths(outX(p.x));
    const y = tenths(p.y);
    const dx = x - px;
    const dy = y - py;
    if (dx === 0 && dy === 0) continue;
    const sx = fmt(dx);
    const sy = fmt(dy);
    d += `${started && !sx.startsWith('-') ? ' ' : ''}${sx}${sy.startsWith('-') ? '' : ' '}${sy}`;
    started = true;
    px = x;
    py = y;
  }
  if (!started) return '';
  return close ? `${d}z` : d;
};

// --- the pen -----------------------------------------------------------------

export type Pen = {
  rng: Rng;
  /** Nominal full width. */
  w: number;
  /** Length over which the stroke comes up to weight. */
  tin?: number;
  /** Length over which it lifts off. */
  tout?: number;
  /** Width fraction at the very tips. */
  tip?: number;
  /** Lateral hand drift, in units. */
  wob?: number;
  /** +1 if the outside of the form is to the right of travel, -1 if left. */
  side?: number;
  /** How strongly weight follows the light (needs side). */
  shade?: number;
  step?: number;
};

/** How far a contour point is turned away from the light, 0 lit .. 1 shaded. */
export const shadeAt = (tangent: Pt, side: number): number =>
  clamp(0.5 + 0.5 * dot(mul(perp(tangent), side), LIGHT));

/** One pen stroke as a closed, filled outline. */
export const stroke = (raw: readonly Pt[], o: Pen): string => {
  const pts = resample(raw, o.step ?? 2.3);
  if (pts.length < 2) return '';
  const total = pathLength(pts);
  if (total < 0.6) return '';
  const tin = Math.min(o.tin ?? 3, total * 0.45);
  const tout = Math.min(o.tout ?? 7, total * 0.6);
  const tip = o.tip ?? 0.16;
  const wob = o.wob ?? 0.45;
  const side = o.side ?? 0;
  const shade = o.shade ?? 1;
  const drift = noise1(o.rng);
  const tremor = noise1(o.rng);
  const press = noise1(o.rng);
  const left: Pt[] = [];
  const right: Pt[] = [];
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = at(pts, i);
    if (i > 0) s += dist(at(pts, i - 1), p);
    const t = tangentAt(pts, i);
    const n = perp(t);
    const lateral = (drift(s / 38) * 0.95 + tremor(s / 11) * 0.22) * wob;
    let wmul = 0.72 + 0.56 * (0.5 + 0.5 * press(s / 19));
    if (side !== 0) {
      const f = shadeAt(t, side);
      wmul *= 1 + shade * (-0.42 + 0.9 * Math.pow(f, 1.3));
    }
    const up = tin <= 0 ? 1 : lerp(0.5, 1, smooth(s / tin));
    const down = tout <= 0 ? 1 : lerp(tip, 1, smooth((total - s) / tout));
    const hw = Math.max(0.11, (o.w * wmul * up * down) / 2);
    const c = add(p, mul(n, lateral));
    left.push(sub(c, mul(n, hw)));
    right.push(add(c, mul(n, hw)));
  }
  right.reverse();
  return polyD([...left, ...right], true);
};

export type Contour = Pen & {
  /** Range of single-stroke lengths before the pen lifts. */
  run?: readonly [number, number];
  /** Chance of leaving a gap on the lit side, 0..1. */
  gap?: number;
};

/**
 * A contour the way a hand draws it: several strokes, lifting where the form
 * faces the light (sometimes leaving the paper to finish the line) and
 * restarting with a small overlap elsewhere.
 */
export const contour = (raw: readonly Pt[], o: Contour): string => {
  const pts = resample(raw, 1.6);
  const total = pathLength(pts);
  if (total < 1) return '';
  const run = o.run ?? [38, 96];
  const gapChance = o.gap ?? 0.75;
  const side = o.side ?? 0;
  let d = '';
  let pos = 0;
  let guard = 0;
  while (pos < total - 0.5 && guard++ < 40) {
    let end = pos + o.rng.range(run[0], run[1]);
    if (total - end < run[0] * 0.4) end = total;
    end = Math.min(end, total);
    d += stroke(slice(pts, pos, end), o);
    if (end >= total) break;
    const here = along(pts, end / total);
    const lit = side === 0 ? 0.5 : 1 - shadeAt(here.t, side);
    if (o.rng.next() < gapChance * lit * lit * 1.6) {
      pos = end + o.rng.range(1.4, 2.2 + 5 * lit);
    } else {
      pos = Math.max(0, end - o.rng.range(1.2, 4.5));
    }
  }
  return d;
};

/**
 * The second, thinner line: a restatement that leaves the main contour, runs
 * beside it for a while and rejoins it.
 */
export const restate = (
  raw: readonly Pt[],
  rng: Rng,
  side: number,
  opts: { off?: number; w?: number; from?: number; to?: number } = {}
): string => {
  const pts = resample(raw, 2.2);
  const total = pathLength(pts);
  if (total < 14) return '';
  const from = opts.from ?? rng.range(0.05, 0.55);
  const to = opts.to ?? Math.min(0.98, from + rng.range(0.18, 0.42));
  const part = slice(pts, from * total, to * total);
  if (part.length < 3) return '';
  const off = opts.off ?? rng.range(0.7, 1.3);
  const moved = part.map((p, i) => {
    const u = i / (part.length - 1);
    const n = mul(perp(tangentAt(part, i)), side);
    return add(p, mul(n, off * Math.pow(Math.sin(Math.PI * u), 0.6)));
  });
  return stroke(moved, {
    rng,
    w: opts.w ?? 0.5,
    tin: 5,
    tout: 9,
    wob: 0.5,
    tip: 0.2,
  });
};

/** A short tapering hatch stroke through a few points, heavy end first. */
export const flick = (
  pts: readonly Pt[],
  w: number,
  rng: Rng,
  tip = 0.12
): string =>
  stroke(pts, {
    rng,
    w,
    tin: 0.8,
    tout: pathLength(pts) * 0.9,
    tip,
    wob: 0.22,
    step: 3.2,
  });

/** A straight flick between two points with a slight bow. */
export const dash = (
  a: Pt,
  b: Pt,
  w: number,
  rng: Rng,
  bow = 0
): string => {
  const n = perp(unit(sub(b, a)));
  const m = add(mix(a, b, 0.5), mul(n, bow));
  const q = (t: number): Pt => {
    const u = 1 - t;
    return pt(
      u * u * a.x + 2 * u * t * m.x + t * t * b.x,
      u * u * a.y + 2 * u * t * m.y + t * t * b.y
    );
  };
  const n1 = Math.max(2, Math.round(dist(a, b) / 4));
  const pts: Pt[] = [];
  for (let i = 0; i <= n1; i++) pts.push(q(i / n1));
  return flick(pts, w, rng);
};

// --- washes --------------------------------------------------------------------

/**
 * A closed wash outline: the given boundary pushed in and out by a slow noise
 * and shifted off register. The filter roughens it further.
 */
export const washD = (
  boundary: readonly Pt[],
  rng: Rng,
  opts: {
    loose?: number;
    inset?: number;
    dx?: number;
    dy?: number;
    /** Extra distance to hold back from the edge that faces the light. */
    lit?: number;
    /** Where the brush ran over the line: [arc fraction, distance]. */
    over?: readonly (readonly [number, number])[];
  } = {}
): string => {
  const pts = resample(boundary, 4);
  const total = pathLength(pts);
  const loose = opts.loose ?? 1.4;
  const inset = opts.inset ?? 0.5;
  const nz = noise1(rng);
  const out: Pt[] = [];
  let s = 0;
  // Signed area decides which way is inward.
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = at(pts, i);
    const b = at(pts, (i + 1) % pts.length);
    area += a.x * b.y - b.x * a.y;
  }
  const inward = area > 0 ? 1 : -1;
  for (let i = 0; i < pts.length; i++) {
    const p = at(pts, i);
    if (i > 0) s += dist(at(pts, i - 1), p);
    const prev = at(pts, (i - 1 + pts.length) % pts.length);
    const next = at(pts, (i + 1) % pts.length);
    const n = mul(perp(unit(sub(next, prev))), inward);
    const facing = Math.max(0, dot(n, LIGHT));
    let push =
      inset +
      nz(s / 21) * loose +
      (opts.lit ?? 0) * Math.pow(facing, 1.6) * (0.75 + 0.5 * nz(s / 9 + 5));
    for (const [f, amt] of opts.over ?? []) {
      const d = (s / Math.max(total, 1) - f) / 0.035;
      if (Math.abs(d) < 1) push -= amt * (1 - d * d);
    }
    out.push(
      pt(p.x + n.x * push + (opts.dx ?? 0), p.y + n.y * push + (opts.dy ?? 0))
    );
  }
  return polyD(out, true);
};

/** An irregular closed blob around a centre (warts, dabs, stains). */
export const blob = (
  c: Pt,
  rx: number,
  ry: number,
  rot: number,
  rng: Rng,
  rough = 0.22
): Pt[] => {
  const n = Math.max(7, Math.min(16, Math.round((rx + ry) * 1.1)));
  const out: Pt[] = [];
  const cs = Math.cos(rot);
  const sn = Math.sin(rot);
  const ph = rng.range(0, Math.PI * 2);
  const k1 = rng.range(-rough, rough);
  const k2 = rng.range(-rough, rough);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const r =
      1 +
      k1 * Math.sin(2 * a + ph) +
      k2 * Math.sin(3 * a + ph * 1.7) +
      rng.range(-rough, rough) * 0.35;
    const x = Math.cos(a) * rx * r;
    const y = Math.sin(a) * ry * r;
    out.push(pt(c.x + x * cs - y * sn, c.y + x * sn + y * cs));
  }
  return out;
};

/** Close a polyline by repeating its first point (for contouring blobs). */
export const closed = (pts: readonly Pt[]): Pt[] => [...pts, at(pts, 0)];

/** Zero-length round-capped subpaths: stipple. */
export const dotsD = (pts: readonly Pt[]): string =>
  pts.map((p) => `M${num(outX(p.x))} ${num(p.y)}h.1`).join('');

export const bounds = (
  pts: readonly Pt[]
): { x0: number; y0: number; x1: number; y1: number } => {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of pts) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return { x0, y0, x1, y1 };
};

/**
 * A hair line for engraver's hatching: an open polyline to be stroked. The
 * first part is returned separately so it can be stroked a little heavier,
 * which reads as the pen biting and then lifting.
 */
export const hair = (
  pts: readonly Pt[],
  rng: Rng,
  jitter = 0.25
): { whole: string; bite: string } => {
  const moved = pts.map((p) =>
    pt(p.x + rng.range(-jitter, jitter), p.y + rng.range(-jitter, jitter))
  );
  const cut = Math.max(2, Math.ceil(moved.length * 0.6));
  return {
    whole: polyD(moved, false),
    bite: polyD(moved.slice(0, cut), false),
  };
};
