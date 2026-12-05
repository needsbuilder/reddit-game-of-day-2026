// Plain 2D geometry for the pen generator. Screen coordinates: x right, y down.

export type Pt = { readonly x: number; readonly y: number };

export const P = (x: number, y: number): Pt => ({ x, y });
export const add = (a: Pt, b: Pt): Pt => P(a.x + b.x, a.y + b.y);
export const sub = (a: Pt, b: Pt): Pt => P(a.x - b.x, a.y - b.y);
export const mul = (a: Pt, k: number): Pt => P(a.x * k, a.y * k);
export const mix = (a: Pt, b: Pt, t: number): Pt =>
  P(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
export const dot = (a: Pt, b: Pt): number => a.x * b.x + a.y * b.y;
export const hyp = (a: Pt): number => Math.hypot(a.x, a.y);
export const dist = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y);
export const unit = (a: Pt): Pt => {
  const l = hyp(a);
  return l < 1e-9 ? P(1, 0) : P(a.x / l, a.y / l);
};
/** Right-hand normal of a direction of travel (clockwise quarter turn on screen). */
export const perp = (a: Pt): Pt => P(-a.y, a.x);
export const rot = (a: Pt, ang: number): Pt => {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  return P(a.x * c - a.y * s, a.x * s + a.y * c);
};
/** a + b * k */
export const off = (a: Pt, b: Pt, k: number): Pt =>
  P(a.x + b.x * k, a.y + b.y * k);

export const clamp = (v: number, lo: number, hi: number): number =>
  v < lo ? lo : v > hi ? hi : v;
export const lerp = (a: number, b: number, t: number): number =>
  a + (b - a) * t;
export const ease = (t: number): number => {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
};

/** Clamped index access that never returns undefined. */
export const nth = <T>(arr: readonly T[], i: number): T => {
  const v = arr[i < 0 ? 0 : i >= arr.length ? arr.length - 1 : i];
  if (v === undefined) throw new RangeError('empty list');
  return v;
};

export const pathLen = (pts: readonly Pt[]): number => {
  let l = 0;
  for (let i = 1; i < pts.length; i++) l += dist(nth(pts, i - 1), nth(pts, i));
  return l;
};

/** n + 1 points equally spaced by arc length along a polyline. */
export const resample = (pts: readonly Pt[], n: number): Pt[] => {
  const total = pathLen(pts);
  const out: Pt[] = [nth(pts, 0)];
  if (pts.length < 2 || total < 1e-6 || n < 1) {
    out.push(nth(pts, pts.length - 1));
    return out;
  }
  let seg = 1;
  let acc = 0;
  let a = nth(pts, 0);
  let b = nth(pts, 1);
  let segLen = dist(a, b);
  for (let i = 1; i < n; i++) {
    const target = (total * i) / n;
    while (acc + segLen < target && seg < pts.length - 1) {
      acc += segLen;
      seg++;
      a = b;
      b = nth(pts, seg);
      segLen = dist(a, b);
    }
    const t = segLen < 1e-9 ? 0 : (target - acc) / segLen;
    out.push(mix(a, b, clamp(t, 0, 1)));
  }
  out.push(nth(pts, pts.length - 1));
  return out;
};

/** Point at fraction t (0..1) of the arc length. */
export const along = (pts: readonly Pt[], t: number): Pt => {
  const total = pathLen(pts);
  const target = clamp(t, 0, 1) * total;
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = nth(pts, i - 1);
    const b = nth(pts, i);
    const d = dist(a, b);
    if (acc + d >= target) return mix(a, b, d < 1e-9 ? 0 : (target - acc) / d);
    acc += d;
  }
  return nth(pts, pts.length - 1);
};

/** Sub-polyline between arc-length fractions t0 and t1. */
export const slice = (pts: readonly Pt[], t0: number, t1: number): Pt[] => {
  const total = pathLen(pts);
  const a = clamp(Math.min(t0, t1), 0, 1) * total;
  const b = clamp(Math.max(t0, t1), 0, 1) * total;
  const out: Pt[] = [];
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const p = nth(pts, i - 1);
    const q = nth(pts, i);
    const d = dist(p, q);
    const s0 = acc;
    const s1 = acc + d;
    if (s1 >= a && s0 <= b && d > 1e-9) {
      if (out.length === 0) out.push(mix(p, q, clamp((a - s0) / d, 0, 1)));
      out.push(mix(p, q, clamp((b - s0) / d, 0, 1)));
    }
    acc = s1;
  }
  if (out.length === 0) out.push(nth(pts, 0), nth(pts, 0));
  return out;
};

/** Uniform Catmull-Rom through the control points, sampled about every `step` units. */
export const spline = (
  ctrl: readonly Pt[],
  closed = false,
  step = 1.2
): Pt[] => {
  const n = ctrl.length;
  if (n < 3) return [...ctrl];
  const get = (i: number): Pt =>
    closed ? nth(ctrl, ((i % n) + n) % n) : nth(ctrl, i);
  const out: Pt[] = [];
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const p0 = get(i - 1);
    const p1 = get(i);
    const p2 = get(i + 1);
    const p3 = get(i + 2);
    const k = Math.max(2, Math.ceil(dist(p1, p2) / step));
    for (let j = 0; j < k; j++) {
      const t = j / k;
      const t2 = t * t;
      const t3 = t2 * t;
      out.push(
        P(
          0.5 *
            (2 * p1.x +
              (-p0.x + p2.x) * t +
              (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
              (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
          0.5 *
            (2 * p1.y +
              (-p0.y + p2.y) * t +
              (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
              (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3)
        )
      );
    }
  }
  if (!closed) out.push(nth(ctrl, n - 1));
  return out;
};

/** Smooth value noise in [-1, 1] from an integer hash. No trigonometry. */
export const makeNoise = (seed: number): ((x: number) => number) => {
  const h = (i: number): number => {
    let t = (seed ^ Math.imul(i, 0x9e3779b1)) >>> 0;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2147483648 - 1;
  };
  return (x: number): number => {
    const i = Math.floor(x);
    const f = x - i;
    const u = f * f * (3 - 2 * f);
    return h(i) + (h(i + 1) - h(i)) * u;
  };
};

export const inPoly = (p: Pt, poly: readonly Pt[]): boolean => {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = nth(poly, i);
    const b = nth(poly, j);
    if (
      a.y > p.y !== b.y > p.y &&
      p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x
    ) {
      inside = !inside;
    }
  }
  return inside;
};

/** The runs of a polyline that satisfy `keep`, with ends bisected to the boundary. */
export const runs = (line: readonly Pt[], keep: (p: Pt) => boolean): Pt[][] => {
  const out: Pt[][] = [];
  let cur: Pt[] = [];
  const edge = (a: Pt, b: Pt): Pt => {
    // a is kept, b is not
    let lo = 0;
    let hi = 1;
    for (let k = 0; k < 6; k++) {
      const m = (lo + hi) / 2;
      if (keep(mix(a, b, m))) lo = m;
      else hi = m;
    }
    return mix(a, b, lo);
  };
  let prev: Pt | undefined;
  let prevKeep = false;
  for (const p of line) {
    const k = keep(p);
    if (k) {
      if (!prevKeep && prev) cur.push(edge(p, prev));
      cur.push(p);
    } else if (prevKeep && prev) {
      cur.push(edge(prev, p));
      out.push(cur);
      cur = [];
    }
    prev = p;
    prevKeep = k;
  }
  if (cur.length > 1) out.push(cur);
  return out.filter((r) => r.length > 1);
};

export const outside = (line: readonly Pt[], polys: readonly Pt[][]): Pt[][] =>
  runs(line, (p) => !polys.some((poly) => inPoly(p, poly)));

export type Box = { x0: number; y0: number; x1: number; y1: number };
export const bbox = (lists: readonly (readonly Pt[])[]): Box => {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const pts of lists) {
    for (const p of pts) {
      if (p.x < x0) x0 = p.x;
      if (p.x > x1) x1 = p.x;
      if (p.y < y0) y0 = p.y;
      if (p.y > y1) y1 = p.y;
    }
  }
  return { x0, y0, x1, y1 };
};

/** Ramer-Douglas-Peucker on an open polyline. */
export const simplify = (pts: readonly Pt[], tol: number): Pt[] => {
  const n = pts.length;
  if (n < 3) return [...pts];
  const keep: boolean[] = new Array<boolean>(n).fill(false);
  keep[0] = true;
  keep[n - 1] = true;
  const stack: [number, number][] = [[0, n - 1]];
  for (;;) {
    const top = stack.pop();
    if (!top) break;
    const [i0, i1] = top;
    const a = nth(pts, i0);
    const b = nth(pts, i1);
    const d = sub(b, a);
    const l = hyp(d);
    let worst = -1;
    let worstD = tol;
    for (let i = i0 + 1; i < i1; i++) {
      const p = nth(pts, i);
      const dd =
        l < 1e-9
          ? dist(p, a)
          : Math.abs((p.x - a.x) * d.y - (p.y - a.y) * d.x) / l;
      if (dd > worstD) {
        worstD = dd;
        worst = i;
      }
    }
    if (worst > 0) {
      keep[worst] = true;
      stack.push([i0, worst], [worst, i1]);
    }
  }
  return pts.filter((_, i) => keep[i] === true);
};

/** Unit tangent at sample i of a polyline. */
export const tangent = (pts: readonly Pt[], i: number): Pt =>
  unit(sub(nth(pts, i + 1), nth(pts, i - 1)));
