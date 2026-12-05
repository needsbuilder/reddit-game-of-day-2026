// Small 2D helpers for the watercolour specimen generator. Pure functions only.

import type { Rng } from '../../../src/shared/prng.ts';

export type Pt = readonly [number, number];

const ZERO: Pt = [0, 0];

export const add = (a: Pt, b: Pt): Pt => [a[0] + b[0], a[1] + b[1]];
export const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
export const mul = (a: Pt, k: number): Pt => [a[0] * k, a[1] * k];
export const dot = (a: Pt, b: Pt): number => a[0] * b[0] + a[1] * b[1];
export const len = (a: Pt): number => Math.hypot(a[0], a[1]);
export const dist = (a: Pt, b: Pt): number =>
  Math.hypot(a[0] - b[0], a[1] - b[1]);
export const unit = (a: Pt): Pt => {
  const l = len(a);
  return l < 1e-9 ? [1, 0] : [a[0] / l, a[1] / l];
};
export const lerp = (a: number, b: number, t: number): number =>
  a + (b - a) * t;
export const mix = (a: Pt, b: Pt, t: number): Pt => [
  lerp(a[0], b[0], t),
  lerp(a[1], b[1], t),
];
export const clamp = (v: number, lo: number, hi: number): number =>
  Math.max(lo, Math.min(hi, v));

/** Normal on the port side: travelling left to right on screen it points up. */
export const port = (t: Pt): Pt => [t[1], -t[0]];

/** Clamped index access, so loops stay clean under noUncheckedIndexedAccess. */
export const at = (a: readonly Pt[], i: number): Pt =>
  a[Math.max(0, Math.min(a.length - 1, i))] ?? ZERO;

/** One decimal, no leading zero. */
export const n1 = (v: number): string => {
  const r = Math.round(v * 10) / 10;
  if (r === 0) return '0';
  const s = String(r);
  if (s.startsWith('0.')) return s.slice(1);
  if (s.startsWith('-0.')) return `-${s.slice(2)}`;
  return s;
};

export const pp = (p: Pt): string => `${n1(p[0])} ${n1(p[1])}`;

/** Quadratic smoothing through segment midpoints. */
export const smooth = (pts: readonly Pt[], closed: boolean): string => {
  const n = pts.length;
  if (n < 2) return '';
  if (n === 2) return `M${pp(at(pts, 0))}L${pp(at(pts, 1))}`;
  if (closed) {
    let d = `M${pp(mix(at(pts, n - 1), at(pts, 0), 0.5))}Q`;
    for (let i = 0; i < n; i++) {
      const next = at(pts, (i + 1) % n);
      d += `${i ? ' ' : ''}${pp(at(pts, i))} ${pp(mix(at(pts, i), next, 0.5))}`;
    }
    return `${d}Z`;
  }
  let d = `M${pp(at(pts, 0))}Q`;
  for (let i = 1; i < n - 1; i++) {
    const end =
      i === n - 2 ? at(pts, n - 1) : mix(at(pts, i), at(pts, i + 1), 0.5);
    d += `${i > 1 ? ' ' : ''}${pp(at(pts, i))} ${pp(end)}`;
  }
  return d;
};

export type Sampler = {
  total: number;
  at: (s: number) => Pt;
  tan: (s: number) => Pt;
};

/** Arc-length access to a polyline. Extrapolates past both ends. */
export const sampler = (pts: readonly Pt[]): Sampler => {
  const cum: number[] = [0];
  for (let i = 1; i < pts.length; i++) {
    cum.push((cum[i - 1] ?? 0) + dist(at(pts, i), at(pts, i - 1)));
  }
  const total = cum[cum.length - 1] ?? 0;
  const pos = (s: number): Pt => {
    let i = 0;
    while (i < pts.length - 2 && (cum[i + 1] ?? 0) < s) i++;
    const a = cum[i] ?? 0;
    const b = cum[i + 1] ?? a + 1;
    return mix(at(pts, i), at(pts, i + 1), (s - a) / Math.max(b - a, 1e-6));
  };
  const tan = (s: number): Pt => unit(sub(pos(s + 1.5), pos(s - 1.5)));
  return { total, at: pos, tan };
};

export const resample = (pts: readonly Pt[], step: number): Pt[] => {
  const sm = sampler(pts);
  const n = Math.max(2, Math.ceil(sm.total / step) + 1);
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) out.push(sm.at((sm.total * i) / (n - 1)));
  return out;
};

export const resampleClosed = (pts: readonly Pt[], step: number): Pt[] => {
  const out = resample([...pts, at(pts, 0)], step);
  out.pop();
  return out;
};

/** Signed area; positive when the polygon runs clockwise on screen (y down). */
export const area = (poly: readonly Pt[]): number => {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = at(poly, i);
    const q = at(poly, (i + 1) % poly.length);
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
};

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

/** Split a polyline into the runs where keep() holds. */
export const clipRuns = (
  pts: readonly Pt[],
  keep: (p: Pt) => boolean
): Pt[][] => {
  const runs: Pt[][] = [];
  let cur: Pt[] = [];
  for (const p of pts) {
    if (keep(p)) cur.push(p);
    else {
      if (cur.length > 1) runs.push(cur);
      cur = [];
    }
  }
  if (cur.length > 1) runs.push(cur);
  return runs;
};

export const nearestIdx = (pts: readonly Pt[], p: Pt): number => {
  let best = 0;
  let bd = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const d = dist(at(pts, i), p);
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  return best;
};

/** Uniform Catmull-Rom through the control points. */
export const spline = (c: readonly Pt[], per: number): Pt[] => {
  const out: Pt[] = [];
  const cr = (a: number, b: number, d: number, e: number, t: number): number =>
    0.5 *
    (2 * b +
      (-a + d) * t +
      (2 * a - 5 * b + 4 * d - e) * t * t +
      (-a + 3 * b - 3 * d + e) * t * t * t);
  for (let i = 0; i < c.length - 1; i++) {
    const p0 = at(c, i - 1);
    const p1 = at(c, i);
    const p2 = at(c, i + 1);
    const p3 = at(c, i + 2);
    for (let k = 0; k < per; k++) {
      const t = k / per;
      out.push([
        cr(p0[0], p1[0], p2[0], p3[0], t),
        cr(p0[1], p1[1], p2[1], p3[1], t),
      ]);
    }
  }
  out.push(at(c, c.length - 1));
  return out;
};

export const bezier = (a: Pt, b: Pt, c: Pt, d: Pt, n: number): Pt[] => {
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    const k0 = u * u * u;
    const k1 = 3 * u * u * t;
    const k2 = 3 * u * t * t;
    const k3 = t * t * t;
    out.push([
      k0 * a[0] + k1 * b[0] + k2 * c[0] + k3 * d[0],
      k0 * a[1] + k1 * b[1] + k2 * c[1] + k3 * d[1],
    ]);
  }
  return out;
};

/** Slow three-part wander, the way a hand drifts off a true curve. */
export const wobble = (
  r: Rng,
  lam: number,
  amp: number
): ((s: number) => number) => {
  const p1 = r.range(0, 6.283);
  const p2 = r.range(0, 6.283);
  const p3 = r.range(0, 6.283);
  const f = 6.283 / (lam * r.range(0.8, 1.25));
  return (s: number): number =>
    amp *
    (0.6 * Math.sin(f * s + p1) +
      0.3 * Math.sin(f * 2.17 * s + p2) +
      0.15 * Math.sin(f * 4.3 * s + p3));
};

/** Unit tangent at vertex i of a polyline. */
export const tangentAt = (
  pts: readonly Pt[],
  i: number,
  closed: boolean
): Pt => {
  const n = pts.length;
  if (closed) return unit(sub(at(pts, (i + 1) % n), at(pts, (i - 1 + n) % n)));
  return unit(sub(at(pts, i + 1), at(pts, i - 1)));
};

/** Displace an open polyline along its port normal. */
export const offset = (
  pts: readonly Pt[],
  d: (i: number, t: number) => number
): Pt[] =>
  pts.map((p, i) =>
    add(
      p,
      mul(port(tangentAt(pts, i, false)), d(i, i / Math.max(pts.length - 1, 1)))
    )
  );

/** Closed variable-width ribbon around a centreline. */
export const ribbon = (cl: readonly Pt[], w: readonly number[]): string => {
  if (cl.length < 2) return '';
  const a: Pt[] = [];
  const b: Pt[] = [];
  for (let i = 0; i < cl.length; i++) {
    const n = port(tangentAt(cl, i, false));
    const h = (w[i] ?? 0.4) / 2;
    a.push(add(at(cl, i), mul(n, h)));
    b.push(sub(at(cl, i), mul(n, h)));
  }
  b.reverse();
  return smooth([...a, ...b], true);
};

/** A single pen or brush flick: a lens between a and b bowed through `via`. */
export const flick = (a: Pt, via: Pt, b: Pt, th: number): string => {
  const n = port(unit(sub(b, a)));
  const c: Pt = [
    2 * via[0] - (a[0] + b[0]) / 2,
    2 * via[1] - (a[1] + b[1]) / 2,
  ];
  const c1 = add(c, mul(n, th));
  const c2 = sub(c, mul(n, th));
  return `M${pp(a)}Q${pp(c1)} ${pp(b)} ${pp(c2)} ${pp(a)}Z`;
};

/** Irregular rounded blob around a centre. */
export const blob = (
  r: Rng,
  c: Pt,
  rx: number,
  ry: number,
  rough: number,
  n = 8
): Pt[] => {
  const out: Pt[] = [];
  const ph = r.range(0, 6.283);
  for (let i = 0; i < n; i++) {
    const a = ph + (i / n) * 6.283 + r.range(-0.18, 0.18);
    const k = 1 + r.range(-rough, rough);
    out.push([c[0] + Math.cos(a) * rx * k, c[1] + Math.sin(a) * ry * k]);
  }
  return out;
};

export type Box = { x0: number; y0: number; x1: number; y1: number };

export const bbox = (pts: readonly Pt[]): Box => {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of pts) {
    x0 = Math.min(x0, p[0]);
    y0 = Math.min(y0, p[1]);
    x1 = Math.max(x1, p[0]);
    y1 = Math.max(y1, p[1]);
  }
  return { x0, y0, x1, y1 };
};
