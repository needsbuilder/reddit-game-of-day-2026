// Stem, ring and the scrap of ground the specimen stands in.

import type { Rng } from '../../../src/shared/prng.ts';
import type { Species } from '../../../src/shared/species.ts';
import {
  add,
  at,
  clamp,
  contour,
  curve,
  dotAt,
  lensFit,
  lerp,
  line,
  mix,
  mul,
  noiseOf,
  smooth,
  tangentAt,
  white,
} from './kit.ts';
import type { Ink, Pt } from './kit.ts';

export type StemPlan = {
  kind: Species['stem'];
  w0: number;
  /** Half-width at s in [0, 1], top to base. */
  w: (s: number) => number;
  /** Sideways wander of the centre line, in units. */
  dx: (s: number) => number;
};

export const planStem = (
  rng: Rng,
  kind: Species['stem'],
  R: number
): StemPlan => {
  const psi = rng.next() * 6.283;
  const k = rng.range(0.9, 1.7);
  if (kind === 'slender') {
    const w0 = rng.range(4.3, 5.5);
    const drift = rng.range(-7, 7);
    const amp = rng.range(1.2, 3.2);
    return {
      kind,
      w0,
      w: (s) => w0 * (1 + 0.14 * (1 - s) ** 6 + 0.3 * s ** 4),
      dx: (s) =>
        drift * s + amp * (Math.sin(Math.PI * k * s + psi) - Math.sin(psi)),
    };
  }
  if (kind === 'stout') {
    const w0 = Math.min(rng.range(13.5, 17), R * 0.44);
    const bulge = rng.range(0.28, 0.55);
    const c = rng.range(0.62, 0.8);
    const drift = rng.range(-4, 4);
    return {
      kind,
      w0,
      w: (s) =>
        w0 *
        (0.8 + 0.2 * smooth(0, 0.3, s) + bulge * Math.exp(-(((s - c) / 0.27) ** 2))) *
        (1 - 0.3 * smooth(0.88, 1, s)),
      dx: (s) => drift * s + 1.2 * (Math.sin(Math.PI * k * s + psi) - Math.sin(psi)),
    };
  }
  const w0 = rng.range(6.3, 8);
  const style = rng.int(3);
  const sign = rng.next() < 0.5 ? -1 : 1;
  const delta =
    sign *
    (style === 0
      ? rng.range(24, 32)
      : style === 1
        ? rng.range(16, 22)
        : rng.range(15, 21));
  const knee = rng.range(0.42, 0.6);
  const bend = (s: number): number => {
    // 0: a dog-leg. 1: a knee that juts out and comes back. 2: a bow.
    if (style === 0) return smooth(0.3, 0.72, s);
    if (style === 1) {
      const up = Math.sqrt((s - knee) ** 2 + 0.003);
      return 1 - up / knee + 0.35 * s;
    }
    return Math.sin(Math.PI * clamp(s * 1.06)) ** 0.9;
  };
  const b0 = bend(0);
  return {
    kind,
    w0,
    w: (s) => w0 * (1 + 0.1 * (1 - s) ** 5 + 0.22 * s ** 3),
    dx: (s) =>
      delta * (bend(s) - b0) +
      1.3 * (Math.sin(Math.PI * k * s + psi) - Math.sin(psi)),
  };
};

export type StemOpts = {
  view: 1 | -1;
  sa: number;
  /** Where the ring hangs, as a fraction of the stem, or null. */
  ringS: number | null;
  press: number;
};

export type StemEnd = { base: Pt; w: number };

export const drawStem = (
  ink: Ink,
  rng: Rng,
  plan: StemPlan,
  top: Pt,
  len: number,
  o: StemOpts
): StemEnd => {
  const { press } = o;
  const N = Math.max(14, Math.round(len / 2.5));
  const C: Pt[] = [];
  for (let i = 0; i <= N; i++) {
    const s = i / N;
    C.push([top[0] + plan.dx(s), top[1] + s * len]);
  }
  const rightOf = (i: number): Pt => {
    const t = tangentAt(C, i);
    return [t[1], -t[0]];
  };
  const W = (i: number): number => plan.w(i / N);
  const nL = noiseOf(rng);
  const nR = noiseOf(rng);
  const L: Pt[] = [];
  const Rt: Pt[] = [];
  for (let i = 0; i <= N; i++) {
    const s = i / N;
    const nr = rightOf(i);
    const w = W(i);
    const wl = w * (1 + 0.07 * nL(s * 5)) + 0.35 * nL(s * 11 + 3);
    const wr = w * (1 + 0.07 * nR(s * 5)) + 0.35 * nR(s * 11 + 3);
    const c = at(C, i);
    L.push([c[0] - nr[0] * wl, c[1] - nr[1] * wl]);
    Rt.push([c[0] + nr[0] * wr, c[1] + nr[1] * wr]);
  }
  const c0 = at(C, 0);
  const nr0 = rightOf(0);
  const up0 = mul(tangentAt(C, 0), -1);
  const w0 = W(0);
  const poly: Pt[] = [...L];
  const cN = at(C, N);
  const nrN = rightOf(N);
  const wN = W(N);
  for (let k = 1; k < 8; k++) {
    const th = (k / 8) * Math.PI;
    poly.push([
      cN[0] - nrN[0] * wN * Math.cos(th),
      cN[1] - nrN[1] * wN * Math.cos(th) + wN * 0.3 * Math.sin(th),
    ]);
  }
  for (let i = N; i >= 0; i--) poly.push(at(Rt, i));
  if (o.view === -1) {
    poly.push(add(at(Rt, 0), mul(up0, 9)), add(at(L, 0), mul(up0, 9)));
  } else {
    for (let k = 1; k < 8; k++) {
      const th = (k / 8) * Math.PI;
      const f = Math.cos(th);
      const h = Math.sin(th) * o.sa * w0;
      poly.push([
        c0[0] + nr0[0] * w0 * f + up0[0] * h,
        c0[1] + nr0[1] * w0 * f + up0[1] * h,
      ]);
    }
  }
  ink.layer();
  white(ink, poly);

  contour(ink, rng, L, {
    w: 0.85 * press,
    out: 1,
    gaps: 0.7,
    over: 0.8,
    wob: 0.4,
    shade: 0.3,
  });
  contour(ink, rng, Rt, {
    w: 1.15 * press,
    out: -1,
    gaps: 0.08,
    over: 0.8,
    wob: 0.4,
    shade: 0.3,
  });

  const pointAt = (y: number, f: number, bulge: number): Pt => {
    const x = clamp(y / len) * N;
    const i = Math.min(N - 1, Math.floor(x));
    const c = mix(at(C, i), at(C, i + 1), x - i);
    const nr = rightOf(i);
    const t = tangentAt(C, i);
    const w = lerp(W(i), W(i + 1), x - i);
    const h = -bulge * w * Math.sqrt(Math.max(0, 1 - f * f));
    return [c[0] + nr[0] * w * f + t[0] * h, c[1] + nr[1] * w * f + t[1] * h];
  };

  // Fibres along the length, gathering on the shadow side.
  const cast = Math.min(len * 0.24, 13 + plan.w0 * 0.5);
  const nz = noiseOf(rng);
  const nf = clamp(Math.round(plan.w0 / 1.5) + 2, 4, 13);
  for (let k = 0; k < nf; k++) {
    const f = lerp(-0.8, 0.92, (k + rng.range(0.15, 0.85)) / nf);
    const thr = rng.range(-0.08, 0.08);
    let run: Pt[] = [];
    const flush = (): void => {
      let i0 = 0;
      while (i0 < run.length - 1) {
        const want = Math.round(rng.range(3, 9));
        const i1 = Math.min(run.length - 1, i0 + want);
        lensFit(
          ink,
          run.slice(i0, i1 + 1),
          rng.range(0.45, 0.6 + 0.3 * smooth(-0.5, 0.9, f)) * press
        );
        i0 = i1 + (rng.next() < 0.5 ? 1 : 0);
      }
      run = [];
    };
    for (let i = 1; i < N; i++) {
      const s = i / N;
      const y = s * len;
      const shade =
        0.6 * smooth(-0.6, 1, f) +
        0.7 * smooth(cast, 0, y) +
        0.3 * smooth(0.8, 1, s) +
        0.3 * nz(s * 6 + k * 3.7);
      if (shade > 0.4 + thr) run.push(pointAt(y, f * 0.95, 0));
      else flush();
    }
    flush();
  }
  // The cap's shadow across the top of the stem.
  for (let y = rng.range(1, 2); y < cast; y += rng.range(1.7, 2.5)) {
    const k = y / cast;
    const f0 = lerp(-0.92, 0.3, k) + rng.range(-0.1, 0.15);
    const pts: Pt[] = [];
    for (let j = 0; j <= 6; j++) {
      pts.push(pointAt(y, lerp(f0, 0.96, j / 6), o.view * o.sa));
    }
    lensFit(ink, pts, lerp(1.0, 0.55, k) * press, 0.3);
  }
  {
    // Slanting strokes down the shadow side, in loose patches: no stem is
    // shaded evenly from top to bottom.
    const stout = plan.kind === 'stout';
    const patch = noiseOf(rng);
    const lo = stout ? 0.45 : 0.1;
    const hi = stout ? 0.8 : 0.55;
    const gapLo = stout ? 2.1 : 2.3;
    const gapHi = stout ? 3.6 : 4.4;
    for (let y = cast + 1.5; y < len - 5; y += rng.range(gapLo, gapHi)) {
      if (patch(y / 14) < (stout ? -0.25 : -0.05) || rng.next() < 0.12) continue;
      const s = y / len;
      const f0 = rng.range(lo, hi);
      const slant = plan.w(s) * rng.range(0.3, 0.6);
      const pts: Pt[] = [];
      for (let j = 0; j <= 4; j++) {
        const f = lerp(f0, 0.95, j / 4);
        pts.push(pointAt(y + (f - f0) * slant * 2, f, lerp(o.view * o.sa, -0.4, s)));
      }
      lensFit(ink, pts, rng.range(0.5, 0.85) * press, 0.3);
    }
    // A few flecks down the lit side too, so it is not left as bare paper.
    for (let y = cast + rng.range(4, 14); y < len - 8; y += rng.range(7, 19)) {
      const f = rng.range(-0.9, -0.35);
      const l = rng.range(2, 6);
      lensFit(ink, [pointAt(y, f, 0), pointAt(y + l / 2, f + rng.gauss() * 0.04, 0), pointAt(y + l, f, 0)], rng.range(0.4, 0.6) * press);
    }
  }

  if (o.ringS !== null) {
    const i = clamp(Math.round(o.ringS * N), 2, N - 3);
    const c = at(C, i);
    const t = tangentAt(C, i);
    const nr = rightOf(i);
    const w = W(i);
    const P = (x: number, y: number): Pt => [
      c[0] + nr[0] * x + t[0] * y,
      c[1] + nr[1] * x + t[1] * y,
    ];
    const a = w + 0.7;
    const flare = rng.range(7.5, 10.5) + w * 0.12;
    const bL = a + flare * rng.range(0.82, 1.1);
    const bR = a + flare * rng.range(0.82, 1.1);
    const hL = rng.range(8, 13);
    const hR = rng.range(8, 13);
    const sagH = rng.range(2, 4.5);
    const scN = rng.range(5, 8);
    const scP = rng.next() * 6;
    const scA = rng.range(0.4, 1.7);
    const tornAt = rng.next() < 0.3 ? rng.range(-0.6, 0.6) : 9;
    const tornD = rng.range(2, 4.5);
    const arcK = o.view * o.sa * 0.5;
    const attachY = (f: number): number =>
      -arcK * a * Math.sqrt(Math.max(0, 1 - f * f));
    const hemX = (f: number): number => lerp(-bL, bR, (f + 1) / 2);
    const hemY = (f: number): number =>
      lerp(hL, hR, (f + 1) / 2) +
      sagH * Math.max(0, 1 - f * f) ** 0.6 +
      scA * Math.sin(f * scN + scP) * (1 - 0.3 * f * f) -
      tornD * Math.max(0, 1 - Math.abs(f - tornAt) / 0.13);
    const attach: Pt[] = [];
    for (let k = 0; k <= 8; k++) {
      const f = k / 4 - 1;
      attach.push(P(a * f, attachY(f)));
    }
    const sideR: Pt[] = [];
    const sideL: Pt[] = [];
    for (let k = 0; k <= 6; k++) {
      const q = k / 6;
      const e = 1 - (1 - q) ** 2.2;
      sideR.push(P(a + (bR - a) * e, hemY(1) * q ** 1.5));
      sideL.push(P(-(a + (bL - a) * e), hemY(-1) * q ** 1.5));
    }
    const hem: Pt[] = [];
    for (let k = 0; k <= 16; k++) {
      const f = 1 - k / 8;
      hem.push(P(hemX(f), hemY(f)));
    }
    sideL.reverse();
    ink.layer();
    white(ink, [...attach, ...sideR, ...hem, ...sideL]);
    contour(ink, rng, hem, {
      w: 1.05 * press,
      out: -1,
      gaps: 0.2,
      over: 0.6,
      wob: 0.3,
      step: 1.8,
      shade: 0.3,
    });
    contour(ink, rng, sideR, {
      w: 0.95 * press,
      out: 0,
      over: 0.8,
      wob: 0.25,
      step: 1.8,
    });
    contour(ink, rng, sideL, {
      w: 0.75 * press,
      out: 0,
      over: 0.8,
      wob: 0.25,
      step: 1.8,
    });
    contour(ink, rng, attach, {
      w: 0.6 * press,
      out: 0,
      gaps: 0,
      wob: 0.2,
      step: 1.8,
    });
    const pleats = 5 + rng.int(4);
    for (let k = 0; k < pleats; k++) {
      const f = lerp(-0.86, 0.9, (k + rng.next()) / pleats);
      const p0 = P(a * f * 0.96, attachY(f) + 0.4);
      const fh = f + rng.gauss() * 0.05;
      const p1 = P(hemX(fh), hemY(fh) - rng.range(0.6, 1.6));
      const from = rng.range(0, 0.4);
      const pa = mix(p0, p1, from);
      const pm = add(mix(pa, p1, 0.5), [rng.gauss() * 0.4, rng.range(-0.8, 0.3)]);
      if (f > 0.15 || rng.next() < 0.4) {
        lensFit(ink, [pa, pm, p1], rng.range(0.55, 0.85) * press);
      } else {
        curve(ink, pa, pm, p1, rng.range(0.3, 0.42) * press);
      }
    }
    // Shadow the skirt throws on the stem.
    for (let x = -w + 1.2; x < w - 0.4; x += rng.range(1.5, 2.2)) {
      const f = ((x + bL) / (bL + bR)) * 2 - 1;
      const y0 = hemY(f) + rng.range(0.8, 1.5);
      const reach = rng.range(2, 5.5) * (0.55 + 0.6 * ((x / w + 1) / 2));
      lensFit(
        ink,
        [P(x, y0), P(x + rng.gauss() * 0.2, y0 + reach)],
        rng.range(0.5, 0.75) * press
      );
    }
  }
  return { base: cN, w: wN };
};

/** Soil line, cast shadow and one of five kinds of litter round the base. */
export const drawGround = (
  ink: Ink,
  rng: Rng,
  end: StemEnd,
  variant: number,
  press: number
): void => {
  const [bx, yb] = end.base;
  const w = end.w;
  const xl = bx - w - rng.range(10, 19);
  const xr = bx + w + rng.range(14, 26);
  const n1 = noiseOf(rng);
  const hump = variant === 2 ? rng.range(4, 5.5) : rng.range(2.2, 3.4);
  const moundY = (x: number): number => {
    const f = (x - bx) / (w + 7);
    return yb - hump * Math.exp(-f * f * 0.55) + 1.3 + 1.0 * n1(x / 5.5);
  };
  const topLine: Pt[] = [];
  for (let k = 0; k <= 26; k++) {
    const x = lerp(xl, xr, k / 26);
    topLine.push([x, moundY(x)]);
  }
  ink.layer();
  white(ink, [...topLine, [xr, yb + 4.5], [xl, yb + 4.5]]);
  if (variant !== 2) {
    contour(ink, rng, topLine, {
      w: 0.95 * press,
      out: -1,
      gaps: 1.6,
      wob: 0.5,
      shade: 0.2,
      tin: 4,
      tout: 6,
    });
  }
  // Earth and the shadow thrown to the right, in level strokes that thin out
  // toward the edges of the patch.
  const rows = 5 + rng.int(3);
  for (let r = 0; r < rows; r++) {
    const depth = (r + rng.range(0.1, 0.9)) / rows;
    const y = yb + 1.5 + depth * 7;
    const reachL = (bx - xl + 4) * (1 - 0.75 * depth) * rng.range(0.7, 1.1);
    const reachR = (xr - bx + 14) * (1 - 0.55 * depth) * rng.range(0.8, 1.15);
    let x = bx - reachL + rng.range(0, 6);
    while (x < bx + reachR) {
      const lenS = rng.range(5, 19) * (x > bx - w ? 1.25 : 0.9);
      const x1 = Math.min(x + lenS, bx + reachR + 3);
      const tilt = rng.gauss() * 0.35;
      const heavy = x > bx - w * 0.5 && x < bx + w + 16 ? 1.25 : 0.85;
      lensFit(
        ink,
        [
          [x, y + rng.gauss() * 0.3],
          [(x + x1) / 2, y + tilt * 0.5 + rng.gauss() * 0.25],
          [x1, y + tilt],
        ],
        rng.range(0.6, 1.05) * heavy * press
      );
      x = x1 + rng.range(1.5, 7) * (depth > 0.6 ? 1.6 : 1);
    }
  }
  for (let k = 0; k < 14; k++) {
    const side = rng.next() < 0.4 ? -1 : 1;
    const x = bx + side * rng.range(w + 10, w + 34);
    dotAt(ink, rng, [x, yb + rng.range(1, 8)], rng.range(0.45, 0.8));
  }

  if (variant === 0) {
    // Two or three tufts of grass, some blades bent over.
    const tufts = 2 + rng.int(2);
    for (let tf = 0; tf < tufts; tf++) {
      const side = tf === 0 ? (rng.next() < 0.5 ? -1 : 1) : rng.next() < 0.5 ? -1 : 1;
      const x0 = bx + side * rng.range(w * 0.5, w + 15);
      const blades = 3 + rng.int(5);
      const fan = rng.range(0.25, 0.6);
      for (let k = 0; k < blades; k++) {
        const x = x0 + rng.gauss() * 2.2;
        const root: Pt = [x, moundY(x) + 1.4];
        const h = rng.range(9, 31);
        const ang = (k / Math.max(1, blades - 1) - 0.5) * 2 * fan + rng.gauss() * 0.12;
        const droop = rng.next() < 0.25 ? rng.range(0.5, 1.1) : rng.range(0, 0.3);
        const pts: Pt[] = [];
        for (let j = 0; j <= 6; j++) {
          const t = j / 6;
          const a2 = ang + Math.sign(ang || 1) * droop * t * t * 1.6;
          const prev: Pt = j === 0 ? root : at(pts, j - 1);
          pts.push(
            j === 0
              ? root
              : [prev[0] + Math.sin(a2) * (h / 6), prev[1] - Math.cos(a2) * (h / 6)]
          );
        }
        lensFit(ink, pts, rng.range(1.0, 1.7) * press, -0.5);
      }
    }
  } else if (variant === 1) {
    const stones = 2 + rng.int(3);
    for (let k = 0; k < stones; k++) {
      const side = rng.next() < 0.5 ? -1 : 1;
      const x = bx + side * rng.range(w + 3, w + 17);
      const r = rng.range(2.1, 4.0);
      const cy = moundY(x) + 1 - r * 0.4;
      const pa = rng.next() * 6;
      const pts: Pt[] = [];
      for (let j = 0; j < 10; j++) {
        const a = (j / 10) * 6.283;
        const rr = r * (1 + 0.2 * Math.cos(2 * a + pa));
        pts.push([x + Math.cos(a) * rr * 1.25, cy + Math.sin(a) * rr * 0.8]);
      }
      white(ink, pts);
      contour(ink, rng, [...pts, at(pts, 0), at(pts, 1)], {
        w: 0.75 * press,
        out: 1,
        gaps: 0.8,
        wob: 0.15,
        step: 1.2,
        shade: 0.7,
        tin: 1.2,
        tout: 2,
      });
    }
    for (let k = 0; k < 26; k++) {
      const x = lerp(xl, xr, rng.next());
      dotAt(ink, rng, [x, moundY(x) + rng.range(1.2, 5)], rng.range(0.5, 0.9));
    }
  } else if (variant === 2) {
    const tufts = 30 + rng.int(16);
    for (let k = 0; k < tufts; k++) {
      const x = lerp(xl + 2, xr - 2, rng.next());
      const y = moundY(x) + rng.range(-0.6, 3.2);
      const a = rng.range(-0.9, 0.9);
      const l = rng.range(2.0, 4.6);
      const tip: Pt = [x + Math.sin(a) * l, y - Math.cos(a) * l];
      lensFit(
        ink,
        [[x, y], [x + Math.sin(a) * l * 0.3 + rng.gauss() * 0.3, y - l * 0.55], tip],
        rng.range(0.6, 1.0) * press,
        -0.4
      );
    }
  } else if (variant === 3) {
    // A fallen leaf, lying on its side.
    const side = rng.next() < 0.5 ? -1 : 1;
    const cx = bx + side * (w + rng.range(9, 15));
    const cy = moundY(cx) + 1.5;
    const ll = rng.range(11, 17);
    const tiltA = rng.range(-0.35, 0.2) * side;
    const leafP = (u: number, v: number): Pt => {
      const x = u * ll;
      const y = v * ll * 0.3;
      return [
        cx + side * (x * Math.cos(tiltA) - y * Math.sin(tiltA)),
        cy + x * Math.sin(tiltA) + y * Math.cos(tiltA),
      ];
    };
    const edge: Pt[] = [];
    for (let j = 0; j <= 10; j++) {
      const u = j / 10;
      edge.push(leafP(u - 0.5, -(Math.sin(Math.PI * u) ** 0.8)));
    }
    for (let j = 9; j >= 1; j--) {
      const u = j / 10;
      edge.push(leafP(u - 0.5, 0.75 * Math.sin(Math.PI * u) ** 0.8));
    }
    white(ink, edge);
    contour(ink, rng, [...edge, at(edge, 0)], {
      w: 0.75 * press,
      out: 0,
      gaps: 0,
      wob: 0.2,
      step: 1.4,
    });
    line(ink, [leafP(-0.56, 0.05), leafP(0, -0.1), leafP(0.5, 0)], 0.4 * press);
    for (let j = 1; j <= 4; j++) {
      const u = j / 5 - 0.5;
      line(ink, [leafP(u, -0.08), leafP(u + 0.09, -0.62)], 0.32 * press);
    }
    const tx = bx - side * (w + rng.range(4, 10));
    line(
      ink,
      [
        [tx - 7, moundY(tx - 7) + rng.range(1, 3)],
        [tx, moundY(tx) + 0.6],
        [tx + 8, moundY(tx + 8) + rng.range(0.5, 2.5)],
      ],
      0.8 * press
    );
  } else {
    const threads = 4 + rng.int(4);
    for (let k = 0; k < threads; k++) {
      let x = bx + rng.range(-w * 0.9, w * 0.9);
      let y = yb + rng.range(1.5, 3);
      const pts: Pt[] = [[x, y]];
      const steps = 3 + rng.int(3);
      const dir = rng.gauss() * 0.8;
      for (let j = 0; j < steps; j++) {
        x += dir + rng.gauss() * 1.1;
        y += rng.range(1.2, 2.4);
        pts.push([x, y]);
      }
      line(ink, pts, rng.range(0.3, 0.48) * press);
    }
    for (let k = 0; k < 12; k++) {
      const x = lerp(xl, xr, rng.next());
      dotAt(ink, rng, [x, moundY(x) + rng.range(1.5, 6)], rng.range(0.5, 0.85));
    }
  }
};
