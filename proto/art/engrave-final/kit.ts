// Geometry, noise and the ink sheet for the engraver.
//
// Everything is drawn in one ink. A drawing is a list of layers; a layer is a
// set of reserved-white shapes followed by ink. White is how an engraver keeps
// paper: it hides the ink below it and multiplies away to nothing on the page.

import type { Rng } from '../../../src/shared/prng.ts';

export type Pt = readonly [number, number];
export type V3 = readonly [number, number, number];

export const TAU = Math.PI * 2;

export const clamp = (v: number, lo = 0, hi = 1): number =>
  v < lo ? lo : v > hi ? hi : v;
export const lerp = (a: number, b: number, t: number): number =>
  a + (b - a) * t;
export const smooth = (e0: number, e1: number, x: number): number => {
  const t = clamp((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};

/** Clamped index read that never yields undefined. */
export const at = <T>(a: readonly T[], i: number): T => {
  const v = a[i < 0 ? 0 : i >= a.length ? a.length - 1 : i];
  if (v === undefined) throw new RangeError('empty array');
  return v;
};

export const add = (a: Pt, b: Pt): Pt => [a[0] + b[0], a[1] + b[1]];
export const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
export const mul = (a: Pt, s: number): Pt => [a[0] * s, a[1] * s];
export const mix = (a: Pt, b: Pt, t: number): Pt => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
];
export const hyp = (a: Pt): number => Math.hypot(a[0], a[1]);
export const dist = (a: Pt, b: Pt): number =>
  Math.hypot(a[0] - b[0], a[1] - b[1]);
export const unit = (a: Pt): Pt => {
  const l = Math.hypot(a[0], a[1]) || 1;
  return [a[0] / l, a[1] / l];
};
export const perp = (a: Pt): Pt => [-a[1], a[0]];
export const dot = (a: Pt, b: Pt): number => a[0] * b[0] + a[1] * b[1];
export const rot = (a: Pt, ang: number): Pt => {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  return [a[0] * c - a[1] * s, a[0] * s + a[1] * c];
};

export const sub3 = (a: V3, b: V3): V3 => [
  a[0] - b[0],
  a[1] - b[1],
  a[2] - b[2],
];
export const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const dot3 = (a: V3, b: V3): number =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const unit3 = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** Smooth 1D value noise in [-1, 1]. */
export const makeNoise = (seed: number): ((x: number) => number) => {
  const h = (n: number): number => {
    let x = Math.imul(n ^ seed, 0x9e3779b1);
    x ^= x >>> 15;
    x = Math.imul(x, 0x85ebca6b);
    x ^= x >>> 13;
    x = Math.imul(x, 0xc2b2ae35);
    x ^= x >>> 16;
    return (x >>> 0) / 2147483648 - 1;
  };
  return (x: number): number => {
    const i = Math.floor(x);
    const f = x - i;
    const s = f * f * (3 - 2 * f);
    const a = h(i);
    return a + (h(i + 1) - a) * s;
  };
};

export const noiseOf = (rng: Rng): ((x: number) => number) =>
  makeNoise(rng.int(0x7fffffff));

// --- polylines ---------------------------------------------------------------

export const cumLen = (pts: readonly Pt[]): number[] => {
  const out: number[] = [0];
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    acc += dist(at(pts, i - 1), at(pts, i));
    out.push(acc);
  }
  return out;
};

export const pathLen = (pts: readonly Pt[]): number => {
  let acc = 0;
  for (let i = 1; i < pts.length; i++) acc += dist(at(pts, i - 1), at(pts, i));
  return acc;
};

/** Evenly spaced points along a polyline, end points kept. */
export const resample = (pts: readonly Pt[], step: number): Pt[] => {
  if (pts.length < 2) return [...pts];
  const cum = cumLen(pts);
  const total = at(cum, cum.length - 1);
  const n = Math.max(1, Math.round(total / step));
  const out: Pt[] = [];
  let j = 0;
  for (let i = 0; i <= n; i++) {
    const s = (total * i) / n;
    while (j < cum.length - 2 && at(cum, j + 1) < s) j++;
    const seg = at(cum, j + 1) - at(cum, j);
    const t = seg > 1e-9 ? (s - at(cum, j)) / seg : 0;
    out.push(mix(at(pts, j), at(pts, j + 1), clamp(t)));
  }
  return out;
};

export const tangentAt = (pts: readonly Pt[], i: number): Pt =>
  unit(sub(at(pts, i + 1), at(pts, i - 1)));

export const inPoly = (p: Pt, poly: readonly Pt[]): boolean => {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = at(poly, i);
    const b = at(poly, j);
    if (
      a[1] > p[1] !== b[1] > p[1] &&
      p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]
    ) {
      inside = !inside;
    }
  }
  return inside;
};

export const distToSeg = (p: Pt, a: Pt, b: Pt): number => {
  const ab = sub(b, a);
  const l2 = dot(ab, ab);
  const t = l2 > 1e-12 ? clamp(dot(sub(p, a), ab) / l2) : 0;
  return dist(p, [a[0] + ab[0] * t, a[1] + ab[1] * t]);
};

export const distToLoop = (p: Pt, loop: readonly Pt[]): number => {
  let best = Infinity;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const d = distToSeg(p, at(loop, j), at(loop, i));
    if (d < best) best = d;
  }
  return best;
};

// --- the ink sheet -----------------------------------------------------------

export type Prim =
  | { k: 'w'; pts: readonly Pt[] }
  | { k: 'f'; pts: readonly Pt[] }
  | { k: 'l'; a: Pt; b: Pt; s1: readonly Pt[]; s2: readonly Pt[] }
  | { k: 's'; pts: readonly Pt[]; w: number }
  | { k: 'q'; a: Pt; c: Pt; b: Pt; w: number }
  | { k: 'd'; p: Pt; q: Pt; w: number };

export type Ink = {
  layers: Prim[][];
  /** Start a new layer: its whites will cover all ink drawn so far. */
  layer: () => void;
  add: (p: Prim) => void;
};

export const makeInk = (): Ink => {
  let cur: Prim[] = [];
  const layers: Prim[][] = [cur];
  return {
    layers,
    layer: () => {
      cur = [];
      layers.push(cur);
    },
    add: (p) => {
      cur.push(p);
    },
  };
};

export const white = (ink: Ink, pts: readonly Pt[]): void => {
  if (pts.length >= 3) ink.add({ k: 'w', pts });
};
export const fill = (ink: Ink, pts: readonly Pt[]): void => {
  if (pts.length >= 3) ink.add({ k: 'f', pts });
};
export const line = (ink: Ink, pts: readonly Pt[], w: number): void => {
  if (pts.length >= 2) ink.add({ k: 's', pts, w });
};
/** Even-width stroke through three points. */
export const curve = (ink: Ink, a: Pt, m: Pt, b: Pt, w: number): void => {
  ink.add({
    k: 'q',
    a,
    c: [2 * m[0] - (a[0] + b[0]) / 2, 2 * m[1] - (a[1] + b[1]) / 2],
    b,
    w,
  });
};
/** A stipple dot: a tiny round-capped dash, never quite a circle. */
export const dotAt = (ink: Ink, rng: Rng, p: Pt, w: number): void => {
  const a = rng.next() * TAU;
  const l = 0.12 + rng.next() * 0.3 * w;
  ink.add({
    k: 'd',
    p,
    q: [p[0] + Math.cos(a) * l, p[1] + Math.sin(a) * l],
    w,
  });
};

const quadAt = (a: Pt, c: Pt, b: Pt, t: number): Pt => {
  const u = 1 - t;
  return [
    u * u * a[0] + 2 * u * t * c[0] + t * t * b[0],
    u * u * a[1] + 2 * u * t * c[1] + t * t * b[1],
  ];
};
const cubicAt = (a: Pt, c1: Pt, c2: Pt, b: Pt, t: number): Pt => {
  const u = 1 - t;
  const k0 = u * u * u;
  const k1 = 3 * u * u * t;
  const k2 = 3 * u * t * t;
  const k3 = t * t * t;
  return [
    k0 * a[0] + k1 * c1[0] + k2 * c2[0] + k3 * b[0],
    k0 * a[1] + k1 * c1[1] + k2 * c2[1] + k3 * b[1],
  ];
};

/**
 * The burin stroke: a line that swells in the middle and dies to a point at
 * both ends, fitted through a run of roughly even points. `bias` slides the
 * fat part toward the start (<0) or the end (>0).
 */
export const lensFit = (
  ink: Ink,
  raw: readonly Pt[],
  w: number,
  bias = 0,
  depth = 0
): void => {
  // Points walked along a surface bunch up where it turns away from the eye.
  // Space them evenly first, or the swell of the stroke lands in the bunch.
  const pts =
    depth === 0 && raw.length > 2
      ? resample(raw, pathLen(raw) / (raw.length - 1))
      : raw;
  const n = pts.length;
  if (n < 2) return;
  const a = at(pts, 0);
  const b = at(pts, n - 1);
  if (dist(a, b) < 0.5) return;
  const nrm = perp(unit(sub(b, a)));
  const off = (p: Pt, k: number): Pt => [p[0] + nrm[0] * k, p[1] + nrm[1] * k];
  const errTo = (q: Pt, frac: number): number =>
    Math.abs(dot(sub(q, at(pts, Math.round((n - 1) * frac))), nrm));
  const m = n === 2 ? mix(a, b, 0.5) : at(pts, (n - 1) >> 1);
  const qc: Pt = [2 * m[0] - (a[0] + b[0]) / 2, 2 * m[1] - (a[1] + b[1]) / 2];
  const qErr =
    n < 5
      ? 0
      : Math.max(
          errTo(quadAt(a, qc, b, 0.25), 0.25),
          errTo(quadAt(a, qc, b, 0.75), 0.75)
        );
  if (qErr < 0.38 && Math.abs(bias) < 0.05) {
    ink.add({ k: 'l', a, b, s1: [off(qc, w)], s2: [off(qc, -w)] });
    return;
  }
  const p1 = n < 4 ? quadAt(a, qc, b, 1 / 3) : at(pts, Math.round((n - 1) / 3));
  const p2 =
    n < 4 ? quadAt(a, qc, b, 2 / 3) : at(pts, Math.round(((n - 1) * 2) / 3));
  const c1: Pt = [
    (-5 * a[0] + 18 * p1[0] - 9 * p2[0] + 2 * b[0]) / 6,
    (-5 * a[1] + 18 * p1[1] - 9 * p2[1] + 2 * b[1]) / 6,
  ];
  const c2: Pt = [
    (2 * a[0] - 9 * p1[0] + 18 * p2[0] - 5 * b[0]) / 6,
    (2 * a[1] - 9 * p1[1] + 18 * p2[1] - 5 * b[1]) / 6,
  ];
  const cErr =
    n < 8
      ? 0
      : Math.max(
          errTo(cubicAt(a, c1, c2, b, 1 / 6), 1 / 6),
          errTo(cubicAt(a, c1, c2, b, 0.5), 0.5),
          errTo(cubicAt(a, c1, c2, b, 5 / 6), 5 / 6)
        );
  if (cErr < 0.5 || depth > 3) {
    const k = w * 0.667;
    const ka = k * (1 - bias);
    const kb = k * (1 + bias);
    ink.add({
      k: 'l',
      a,
      b,
      s1: [off(c1, ka), off(c2, kb)],
      s2: [off(c2, -kb), off(c1, -ka)],
    });
    return;
  }
  const h = (n - 1) >> 1;
  lensFit(ink, pts.slice(0, h + 2), w, 0, depth + 1);
  lensFit(ink, pts.slice(h - 1), w, 0, depth + 1);
};

/** A filled ribbon along a polyline, width given per point (by arc length). */
export const ribbon = (
  ink: Ink,
  pts: readonly Pt[],
  width: (s: number, total: number) => number
): void => {
  const n = pts.length;
  if (n < 2) return;
  const cum = cumLen(pts);
  const total = at(cum, n - 1);
  if (total < 0.4) return;
  const left: Pt[] = [];
  const right: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const nr = perp(tangentAt(pts, i));
    const hw = Math.max(0.04, width(at(cum, i), total) / 2);
    const p = at(pts, i);
    left.push([p[0] + nr[0] * hw, p[1] + nr[1] * hw]);
    right.push([p[0] - nr[0] * hw, p[1] - nr[1] * hw]);
  }
  right.reverse();
  fill(ink, [...left, ...right]);
};

/** Light comes from the upper left, so weight gathers lower right. */
export const SHADE: Pt = unit([0.52, 0.85]);

export type ContourOpts = {
  /** Nominal line weight. */
  w: number;
  /** Which side is outside: +1 = perp(tangent), -1 = the other, 0 = no shading. */
  out?: 1 | -1 | 0;
  /** How readily the line lifts on the lit side. */
  gaps?: number;
  /** Overshoot past both ends, in units. */
  over?: number;
  /** Hand wobble amplitude. */
  wob?: number;
  step?: number;
  /** Taper lengths at start and end. */
  tin?: number;
  tout?: number;
  /** How strongly light direction changes the weight. */
  shade?: number;
  /** Let the line lift anywhere, not only where it faces the light. */
  anyGap?: boolean;
};

/**
 * A contour drawn by a hand: resampled, drifted off true, heavier on the
 * shadow side, lifted here and there in the light, tapering in and out.
 */
export const contour = (
  ink: Ink,
  rng: Rng,
  raw: readonly Pt[],
  o: ContourOpts
): void => {
  if (raw.length < 2 || pathLen(raw) < 1) return;
  const step = o.step ?? 2.3;
  let pts = resample(raw, step);
  const over = o.over ?? 0;
  if (over > 0 && pts.length >= 2) {
    const t0 = unit(sub(at(pts, 0), at(pts, 1)));
    const t1 = unit(sub(at(pts, pts.length - 1), at(pts, pts.length - 2)));
    const e0 = over * rng.range(0.3, 1);
    const e1 = over * rng.range(0.3, 1);
    pts = [
      add(at(pts, 0), mul(t0, e0)),
      ...pts,
      add(at(pts, pts.length - 1), mul(t1, e1)),
    ];
  }
  const n1 = noiseOf(rng);
  const n2 = noiseOf(rng);
  const n3 = noiseOf(rng);
  const wob = o.wob ?? 0.45;
  const cum = cumLen(pts);
  const out = o.out ?? 0;
  const shade = o.shade ?? 0.55;
  const moved: Pt[] = [];
  const weight: number[] = [];
  const lit: number[] = [];
  for (let i = 0; i < pts.length; i++) {
    const s = at(cum, i);
    const nr = perp(tangentAt(pts, i));
    const d = wob * (0.6 * n1(s / 19) + 0.13 * n2(s / 3.3));
    const p = at(pts, i);
    moved.push([p[0] + nr[0] * d, p[1] + nr[1] * d]);
    const face = out === 0 ? 0 : dot(mul(nr, out), SHADE);
    lit.push(-face);
    // A hair line where the form faces the light, cut deep where it turns
    // away: more than a straight ramp, the way pressure on a tool works.
    const g = (1 + face) / 2;
    const k =
      out === 0 ? 1 : lerp(1, 0.4 + 1.85 * g ** 1.5, clamp(shade / 0.55));
    weight.push(o.w * k * (1 + 0.2 * n3(s / 9)));
  }
  // Break the line where it faces the light.
  const runs: [number, number][] = [];
  const gaps = o.gaps ?? 0;
  let start = 0;
  let i = 1;
  while (i < moved.length - 1) {
    const here = at(cum, i);
    if (
      gaps > 0 &&
      (o.anyGap === true || at(lit, i) > 0.2) &&
      here - at(cum, start) > 9 &&
      at(cum, cum.length - 1) - here > 9 &&
      rng.next() < gaps * step * 0.03
    ) {
      runs.push([start, i]);
      const skip = rng.range(1.2, 4.5);
      let j = i;
      while (j < moved.length - 2 && at(cum, j) - here < skip) j++;
      start = j;
      i = j + 1;
    } else {
      i++;
    }
  }
  runs.push([start, moved.length - 1]);
  const tin = o.tin ?? 2.5;
  const tout = o.tout ?? 5;
  for (const [i0, i1] of runs) {
    if (i1 - i0 < 1) continue;
    const seg = moved.slice(i0, i1 + 1);
    const base = at(cum, i0);
    const idx = (s: number): number => {
      let k = i0;
      while (k < i1 && at(cum, k + 1) - base <= s + 1e-6) k++;
      return k;
    };
    ribbon(ink, seg, (s, total) => {
      const tp =
        Math.min(1, 0.22 + (0.78 * s) / tin) *
        Math.min(1, 0.14 + (0.86 * (total - s)) / tout);
      return at(weight, idx(s)) * tp;
    });
  }
};

// --- SVG out -----------------------------------------------------------------

const WIDTHS = [0.28, 0.38, 0.5, 0.64, 0.8, 1.0, 1.3, 1.5, 1.7, 1.95, 2.2] as const;
const quantW = (w: number): number => {
  let best: number = WIDTHS[0];
  for (const c of WIDTHS) if (Math.abs(c - w) < Math.abs(best - w)) best = c;
  return best;
};

type Writer = {
  move: (p: Pt) => void;
  to: (p: Pt) => void;
  quad: (c: Pt, e: Pt) => void;
  cubic: (c1: Pt, c2: Pt, e: Pt) => void;
  nudge: (p: Pt) => void;
  close: () => void;
  text: () => string;
};

const makeWriter = (tf: (p: Pt) => Pt): Writer => {
  let d = '';
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let last = '';
  const num = (v: number): string => {
    const a = Math.abs(v);
    const i = Math.trunc(a / 10);
    const f = a % 10;
    const s = f === 0 ? String(i) : `${i === 0 ? '' : i}.${f}`;
    return v < 0 ? `-${s}` : s;
  };
  const pair = (x: number, y: number): string =>
    num(x) + (y < 0 ? '' : ' ') + num(y);
  const emit = (cmd: string, body: string): void => {
    if (cmd !== last) {
      d += cmd + body;
      last = cmd;
    } else {
      d += (body.startsWith('-') ? '' : ' ') + body;
    }
  };
  const t10 = (p: Pt): [number, number] => {
    const q = tf(p);
    return [Math.round(q[0] * 10), Math.round(q[1] * 10)];
  };
  const join = (a: string, b: string): string =>
    a + (b.startsWith('-') ? '' : ' ') + b;
  return {
    move: (p) => {
      const [x, y] = t10(p);
      if (d === '') d += `M${pair(x, y)}`;
      else d += `m${pair(x - cx, y - cy)}`;
      last = '';
      cx = x;
      cy = y;
      sx = x;
      sy = y;
    },
    to: (p) => {
      const [x, y] = t10(p);
      if (x === cx && y === cy) return;
      emit('l', pair(x - cx, y - cy));
      cx = x;
      cy = y;
    },
    nudge: (p) => {
      let [x, y] = t10(p);
      if (x === cx && y === cy) {
        x += 1;
        y += 1;
      }
      emit('l', pair(x - cx, y - cy));
      cx = x;
      cy = y;
    },
    quad: (c, e) => {
      const [x1, y1] = t10(c);
      const [x, y] = t10(e);
      emit('q', join(pair(x1 - cx, y1 - cy), pair(x - cx, y - cy)));
      cx = x;
      cy = y;
    },
    cubic: (c1, c2, e) => {
      const [x1, y1] = t10(c1);
      const [x2, y2] = t10(c2);
      const [x, y] = t10(e);
      emit(
        'c',
        join(
          join(pair(x1 - cx, y1 - cy), pair(x2 - cx, y2 - cy)),
          pair(x - cx, y - cy)
        )
      );
      cx = x;
      cy = y;
    },
    close: () => {
      d += 'z';
      last = 'z';
      cx = sx;
      cy = sy;
    },
    text: () => d,
  };
};

const primPoints = (p: Prim): readonly Pt[] => {
  switch (p.k) {
    case 'w':
    case 'f':
    case 's':
      return p.pts;
    case 'l':
      return [p.a, p.b, ...p.s1, ...p.s2];
    case 'q':
      return [p.a, p.c, p.b];
    case 'd':
      return [p.p, p.q];
  }
};

/** Bounding box of everything on the sheet: [x0, y0, x1, y1]. */
export const inkBounds = (ink: Ink): [number, number, number, number] => {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const layer of ink.layers) {
    for (const prim of layer) {
      for (const p of primPoints(prim)) {
        if (p[0] < x0) x0 = p[0];
        if (p[0] > x1) x1 = p[0];
        if (p[1] < y0) y0 = p[1];
        if (p[1] > y1) y1 = p[1];
      }
    }
  }
  return [x0, y0, x1, y1];
};

/** Write every layer of a drawing as path elements, through a transform. */
export const writeLayers = (ink: Ink, tf: (p: Pt) => Pt): string => {
  let body = '';
  for (const layer of ink.layers) {
    const whites = makeWriter(tf);
    const fills = makeWriter(tf);
    const strokes = new Map<number, Writer>();
    const stroke = (w: number): Writer => {
      const q = quantW(w);
      let wr = strokes.get(q);
      if (!wr) {
        wr = makeWriter(tf);
        strokes.set(q, wr);
      }
      return wr;
    };
    for (const p of layer) {
      switch (p.k) {
        case 'w':
        case 'f': {
          const wr = p.k === 'w' ? whites : fills;
          wr.move(at(p.pts, 0));
          for (let i = 1; i < p.pts.length; i++) wr.to(at(p.pts, i));
          wr.close();
          break;
        }
        case 'l': {
          fills.move(p.a);
          if (p.s1.length === 1) fills.quad(at(p.s1, 0), p.b);
          else fills.cubic(at(p.s1, 0), at(p.s1, 1), p.b);
          if (p.s2.length === 1) fills.quad(at(p.s2, 0), p.a);
          else fills.cubic(at(p.s2, 0), at(p.s2, 1), p.a);
          fills.close();
          break;
        }
        case 's': {
          const wr = stroke(p.w);
          wr.move(at(p.pts, 0));
          for (let i = 1; i < p.pts.length; i++) wr.to(at(p.pts, i));
          break;
        }
        case 'q': {
          const wr = stroke(p.w);
          wr.move(p.a);
          wr.quad(p.c, p.b);
          break;
        }
        case 'd': {
          const wr = stroke(p.w);
          wr.move(p.p);
          wr.nudge(p.q);
          break;
        }
      }
    }
    if (whites.text() !== '') {
      body += `<path fill="#fff" stroke="none" d="${whites.text()}"/>`;
    }
    if (fills.text() !== '') {
      body += `<path stroke="none" d="${fills.text()}"/>`;
    }
    for (const [w, wr] of strokes) {
      body += `<path fill="none" stroke-width="${w}" d="${wr.text()}"/>`;
    }
  }
  return body;
};

export type RenderOpts = {
  uid: string;
  ink: string;
  /** Markup placed before the drawing, given the drawing's bounds. */
  defs: (x: number, y: number, w: number, h: number) => string;
  /** Attribute text added to the drawing group (filter reference). */
  groupAttr: string;
  /** Size multiplier chosen by the caller, applied after fitting. */
  scale: number;
  /** Horizontal drift from centre after fitting. */
  dx: number;
  /** The whole figure leans a little on the plate, in radians. */
  tilt: number;
};

/** Fit the drawing into the 200 x 240 plate and write it out. */
export const renderSvg = (ink: Ink, o: RenderOpts): string => {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  let px = 0;
  let py = -Infinity;
  for (const layer of ink.layers) {
    for (const prim of layer) {
      for (const p of primPoints(prim)) {
        if (p[1] > py) {
          py = p[1];
          px = p[0];
        }
      }
    }
  }
  const ct = Math.cos(o.tilt);
  const st = Math.sin(o.tilt);
  const lean = (p: Pt): Pt => {
    const x = p[0] - px;
    const y = p[1] - py;
    return [px + x * ct - y * st, py + x * st + y * ct];
  };
  for (const layer of ink.layers) {
    for (const prim of layer) {
      for (const raw of primPoints(prim)) {
        const p = lean(raw);
        if (p[0] < x0) x0 = p[0];
        if (p[0] > x1) x1 = p[0];
        if (p[1] < y0) y0 = p[1];
        if (p[1] > y1) y1 = p[1];
      }
    }
  }
  const bw = Math.max(1, x1 - x0);
  const bh = Math.max(1, y1 - y0);
  const fit = Math.min(182 / bw, 222 / bh, 1.32);
  const s = fit * o.scale;
  const mx = (x0 + x1) / 2;
  const room = Math.max(0, (182 - bw * s) / 2);
  const tx = 100 + clamp(o.dx, -room, room);
  const ty = 231;
  const tf = (raw: Pt): Pt => {
    const p = lean(raw);
    return [tx + (p[0] - mx) * s, ty + (p[1] - y1) * s];
  };

  const fx = Math.max(0, Math.floor(tx + (x0 - mx) * s - 3));
  const fy = Math.max(0, Math.floor(ty - bh * s - 3));
  const fw = Math.min(200 - fx, Math.ceil(bw * s + 6));
  const fh = Math.min(240 - fy, Math.ceil(bh * s + 6));
  const body = writeLayers(ink, tf);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 240">${o.defs(fx, fy, fw, fh)}` +
    `<g fill="${o.ink}" stroke="${o.ink}" stroke-linecap="round" stroke-linejoin="round"${o.groupAttr}>` +
    `${body}</g></svg>`
  );
};
