// The cap: a lopsided surface of revolution seen from just below (or, for the
// funnel, from just above), so that part of the underside always shows. Every
// hatch stroke is walked along that surface and laid down as its own burin cut.

import type { Rng } from '../../../src/shared/prng.ts';
import type { Species } from '../../../src/shared/species.ts';
import {
  TAU,
  at,
  clamp,
  contour,
  cross,
  cumLen,
  curve,
  dist,
  distToLoop,
  dot,
  dot3,
  dotAt,
  fill,
  inPoly,
  lensFit,
  lerp,
  line,
  mix,
  noiseOf,
  perp,
  ribbon,
  rot,
  smooth,
  sub,
  sub3,
  unit,
  unit3,
  white,
} from './kit.ts';
import type { Ink, Pt, V3 } from './kit.ts';

type Shape = Species['cap'];

export type CapOpts = {
  sp: Species;
  rng: Rng;
  /** Cap radius at its widest, in plate units. */
  R: number;
  /** Stem half-width where it meets the cap. */
  stemW: number;
  lean: number;
  variant: number;
  /** The engraver's hand: overall line weight. */
  press: number;
};

export type Cap = {
  /** +1 seen from below, -1 seen from above (the funnel). */
  view: 1 | -1;
  sa: number;
  /** How far the cap hangs below the point where the stem joins it. */
  drop: number;
  draw: (ink: Ink, anchor: Pt) => void;
};

type Course = {
  gap: number;
  cut: number;
  w0: number;
  w1: number;
  piece: readonly [number, number];
  trim: number;
  solid: boolean;
};

type Tone = { a: Course | null; b: Course | null; stip: number };

// Colour as engraving tone. bone: bare paper and stipple. ochre: one open
// course of lines. madder: two courses crossed. slate: close heavy line.
const TONES: Record<Species['colour'], Tone> = {
  bone: {
    a: {
      gap: 3.3,
      cut: 0.6,
      w0: 0.5,
      w1: 0.9,
      piece: [3, 9],
      trim: 0.7,
      solid: false,
    },
    b: null,
    stip: 1,
  },
  ochre: {
    a: {
      gap: 3.35,
      cut: -9,
      w0: 1.1,
      w1: 1.55,
      piece: [11, 28],
      trim: 0.5,
      solid: false,
    },
    b: null,
    stip: 0,
  },
  madder: {
    a: {
      gap: 2.9,
      cut: -9,
      w0: 1.0,
      w1: 1.5,
      piece: [12, 28],
      trim: 0.45,
      solid: false,
    },
    b: {
      gap: 2.9,
      cut: 0.02,
      w0: 0.95,
      w1: 1.5,
      piece: [13, 30],
      trim: 0.35,
      solid: false,
    },
    stip: 0,
  },
  slate: {
    a: {
      gap: 2.25,
      cut: -9,
      w0: 1.35,
      w1: 1.8,
      piece: [14, 30],
      trim: 0,
      solid: true,
    },
    b: {
      gap: 2.5,
      cut: 0.42,
      w0: 0.6,
      w1: 1.0,
      piece: [7, 16],
      trim: 0.5,
      solid: false,
    },
    stip: 0,
  },
};

const ALPHA: Record<Shape, readonly [number, number]> = {
  button: [29, 34],
  dome: [15, 19],
  flat: [9.5, 12],
  funnel: [21, 26],
  bell: [18, 22],
};

const LIGHT: V3 = unit3([-0.52, 0.42, 0.74]);

type Prof = { at: (u: number) => Pt; len: number; rmax: number };

/** Re-parameterise a profile curve by arc length. */
const tabulate = (f: (t: number) => Pt): Prof => {
  const N = 240;
  const raw: Pt[] = [];
  for (let i = 0; i <= N; i++) raw.push(f(i / N));
  const cum = cumLen(raw);
  const total = at(cum, N);
  const M = 120;
  const tab: Pt[] = [];
  let j = 0;
  let rmax = 0;
  for (let k = 0; k <= M; k++) {
    const s = (total * k) / M;
    while (j < N - 1 && at(cum, j + 1) < s) j++;
    const seg = at(cum, j + 1) - at(cum, j);
    const p = mix(
      at(raw, j),
      at(raw, j + 1),
      seg > 1e-9 ? clamp((s - at(cum, j)) / seg) : 0
    );
    tab.push(p);
    if (p[0] > rmax) rmax = p[0];
  }
  return {
    at: (u) => {
      const x = clamp(u) * M;
      const i = Math.min(M - 1, Math.floor(x));
      return mix(at(tab, i), at(tab, i + 1), x - i);
    },
    len: total,
    rmax,
  };
};

const pw = (x: number, e: number): number => Math.max(0, x) ** e;

type Samp = { p: Pt; vis: number; dark: number; u: number; phi: number };

/** Outer boundary of a set of closed loops, read off rays from the middle. */
const polarOutline = (loops: readonly (readonly Pt[])[], n: number): Pt[] => {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const lp of loops) {
    for (const p of lp) {
      if (p[0] < x0) x0 = p[0];
      if (p[0] > x1) x1 = p[0];
      if (p[1] < y0) y0 = p[1];
      if (p[1] > y1) y1 = p[1];
    }
  }
  const c: Pt = [(x0 + x1) / 2, (y0 + y1) / 2];
  const rad: number[] = [];
  for (let k = 0; k < n; k++) rad.push(0);
  const step = TAU / n;
  for (const lp of loops) {
    for (let i = 0, j = lp.length - 1; i < lp.length; j = i++) {
      const a = at(lp, j);
      const b = at(lp, i);
      const a0 = Math.atan2(a[1] - c[1], a[0] - c[0]);
      let da = Math.atan2(b[1] - c[1], b[0] - c[0]) - a0;
      if (da > Math.PI) da -= TAU;
      if (da < -Math.PI) da += TAU;
      const lo = Math.min(a0, a0 + da);
      const hi = Math.max(a0, a0 + da);
      const ex = b[0] - a[0];
      const ey = b[1] - a[1];
      for (let k = Math.ceil(lo / step); k <= Math.floor(hi / step); k++) {
        const dx = Math.cos(k * step);
        const dy = Math.sin(k * step);
        const den = dx * ey - dy * ex;
        if (Math.abs(den) < 1e-9) continue;
        const r = ((a[0] - c[0]) * ey - (a[1] - c[1]) * ex) / den;
        const idx = ((k % n) + n) % n;
        if (r > at(rad, idx)) rad[idx] = r;
      }
    }
  }
  const out: Pt[] = [];
  for (let k = 0; k < n; k++) {
    const r =
      (at(rad, (k + n - 1) % n) + 2 * at(rad, k) + at(rad, (k + 1) % n)) / 4;
    out.push([c[0] + Math.cos(k * step) * r, c[1] + Math.sin(k * step) * r]);
  }
  return out;
};

export const buildCap = (o: CapOpts): Cap => {
  const { sp, rng, R, stemW, press } = o;
  const shape = sp.cap;
  const view: 1 | -1 = shape === 'funnel' ? -1 : 1;
  const [aLo, aHi] = ALPHA[shape];
  const alpha = (rng.range(aLo, aHi) * Math.PI) / 180;
  const sa = Math.sin(alpha);
  const ca = Math.cos(alpha);
  const v = o.variant % 3;
  const k1 = rng.next();
  const k2 = rng.next();

  // --- profile -------------------------------------------------------------
  let rawTop: (t: number) => Pt;
  let rawOut: ((t: number) => Pt) | null = null;
  let zg = 0.1;
  if (shape === 'button') {
    const open = Math.min(0.93, (stemW + 11) / R);
    const thM = Math.min(lerp(2.28, 2.5, k1), Math.PI - Math.asin(open));
    const h = v === 0 ? 1 : v === 1 ? lerp(1.1, 1.22, k2) : lerp(0.76, 0.86, k2);
    rawTop = (t) => {
      const th = t * thM;
      return [Math.sin(th), h * (Math.cos(th) - Math.cos(thM))];
    };
    zg = 0.12;
  } else if (shape === 'dome' || shape === 'flat') {
    const set: readonly [number, number, number] =
      shape === 'dome'
        ? v === 0
          ? [1, 1, lerp(0.9, 1.02, k1)]
          : v === 1
            ? [0.8, 0.78, lerp(0.72, 0.82, k1)]
            : [1, 1.3, lerp(0.88, 1.0, k1)]
        : v === 0
          ? [0.42, 0.55, lerp(0.31, 0.35, k1)]
          : v === 1
            ? [0.5, 0.7, lerp(0.29, 0.33, k1)]
            : [0.6, 0.8, lerp(0.33, 0.37, k1)];
    const [ea, eb, h] = set;
    rawTop = (t) => {
      const th = (t * Math.PI) / 2;
      return [pw(Math.sin(th), ea), h * pw(Math.cos(th), eb)];
    };
    zg = shape === 'dome' ? 0.14 : 0.05;
  } else if (shape === 'bell') {
    const b = v === 0 ? lerp(0.58, 0.66, k1) : v === 1 ? 0.6 : 0.78;
    const H =
      v === 0 ? lerp(1.85, 2.2, k2) : v === 1 ? lerp(2.0, 2.4, k2) : lerp(1.8, 2.1, k2);
    const body = (t: number): number =>
      v === 0
        ? b * pw(1 - pw(1 - t, 2.4), 0.62)
        : v === 1
          ? b * pw(t, 0.85)
          : b * pw(1 - pw(1 - t, 3), 0.5);
    const fe = v === 0 ? 5 : v === 1 ? 4 : 8;
    rawTop = (t) => [body(t) + (1 - b) * pw(t, fe), H * (1 - t)];
    zg = 0.3;
  } else {
    const r0 = Math.min(0.3, (stemW * 1.05) / R);
    const p = v === 0 ? lerp(1.7, 2.0, k1) : v === 1 ? lerp(1.05, 1.25, k1) : lerp(1.35, 1.6, k1);
    const Dz =
      v === 0 ? lerp(0.98, 1.12, k2) : v === 1 ? lerp(0.68, 0.78, k2) : lerp(0.84, 0.96, k2);
    const depth = Math.min(0.24, (Math.tan(alpha) * 0.92) / 1.5);
    rawOut = (t) => [r0 + (1 - r0) * pw(t, p), Dz * t];
    rawTop = (t) => [t, Dz - depth * pw(1 - t, 1.5)];
    zg = 0;
  }
  const top = tabulate(rawTop);
  const out = rawOut ? tabulate(rawOut) : null;
  const rm = top.at(1)[0];
  const zgR = Math.min(zg * R, (0.5 * rm * R * sa) / ca);

  // --- the lopsidedness of a real thing -------------------------------------
  const wavy = { button: 0.35, dome: 0.95, flat: 1.3, funnel: 1.7, bell: 0.9 }[
    shape
  ];
  const ecc = rng.range(0.015, 0.06) * (shape === 'button' ? 0.6 : 1);
  const phE = rng.next() * TAU;
  const lob = 0.022 * wavy * rng.range(0.5, 1.4);
  const ph2 = rng.next() * TAU;
  const ph3 = rng.next() * TAU;
  const ph5 = rng.next() * TAU;
  const zw = 0.02 * wavy * rng.range(0.4, 1.4) * (shape === 'button' ? 0 : 1);
  const pz2 = rng.next() * TAU;
  const pz3 = rng.next() * TAU;
  const shear = rng.gauss() * (shape === 'bell' ? 0.07 : 0.045) * view;
  const notched = shape !== 'button' && rng.next() < 0.38;
  const notchPhi = rng.range(0.22, 0.78) * Math.PI;
  const notchDepth = notched ? rng.range(0.06, 0.13) : 0;
  const notchW = rng.range(0.035, 0.07);

  // No cap is a turned solid: it swells a little here and falls in there,
  // and never the same on both sides.
  const lump = rng.range(0.014, 0.034) * (shape === 'button' ? 0.7 : 1);
  const lumpN = noiseOf(rng);
  const modR = (u: number, phi: number): number => {
    let m =
      1 +
      lump *
        Math.min(1, u * 3) *
        lumpN(u * 2.7 + 1.9 * Math.cos(phi) + 0.8 * Math.sin(phi)) +
      ecc * u * Math.cos(phi - phE) +
      lob *
        u *
        u *
        (0.6 * Math.cos(2 * phi + ph2) +
          0.5 * Math.cos(3 * phi + ph3) +
          0.3 * Math.cos(5 * phi + ph5));
    if (notchDepth > 0) {
      let d = phi - notchPhi;
      d -= Math.round(d / TAU) * TAU;
      m -= notchDepth * Math.exp(-((d / notchW) ** 2)) * smooth(0.7, 1, u);
    }
    return m;
  };
  const modZ = (u: number, phi: number): number =>
    R *
    zw *
    u *
    u *
    (0.6 * Math.cos(2 * phi + pz2) + 0.4 * Math.cos(3 * phi + pz3));

  const surfOf =
    (prof: Prof) =>
    (u: number, phi: number): V3 => {
      const [r0, z0] = prof.at(u);
      const r = r0 * R * modR(u, phi);
      const z = z0 * R + modZ(u, phi);
      return [r * Math.cos(phi) + shear * z, r * Math.sin(phi), z];
    };
  const topSurf = surfOf(top);
  const outSurf = out ? surfOf(out) : null;
  const ri = stemW * 1.02;
  const sag = R * 0.04;
  const underSurf = (rho: number, phi: number): V3 => {
    const m = topSurf(1, phi);
    return [
      lerp(ri * Math.cos(phi) + shear * zgR, m[0], rho),
      lerp(ri * Math.sin(phi), m[1], rho),
      lerp(zgR, m[2], rho) - sag * 4 * rho * (1 - rho),
    ];
  };

  const raw2 = (p: V3): Pt => [p[0], -(p[2] * ca) - view * p[1] * sa];
  const attach: V3 = view === 1 ? [shear * zgR, 0, zgR] : [0, 0, 0];
  const a2 = raw2(attach);
  let off: Pt = [0, 0];
  const proj = (p: V3): Pt => {
    const q = rot(sub(raw2(p), a2), o.lean);
    return [off[0] + q[0], off[1] + q[1]];
  };
  const cam: V3 = [0, ca, -view * sa];

  const sampler =
    (surf: (u: number, phi: number) => V3, flip: number, deep: number) =>
    (u: number, phi: number): Samp => {
      const eu = 0.006;
      const ep = 0.012;
      const du = sub3(
        surf(Math.min(1, u + eu), phi),
        surf(Math.max(0, u - eu), phi)
      );
      const dp = sub3(surf(u, phi + ep), surf(u, phi - ep));
      const c = cross(du, dp);
      const l = (Math.hypot(c[0], c[1], c[2]) || 1) * flip;
      const n: V3 = [c[0] / l, c[1] / l, c[2] / l];
      const lam = dot3(n, LIGHT);
      let dark = smooth(1.0, -0.45, lam) ** 0.8;
      if (deep > 0) {
        // inside a funnel: darker toward the throat and under the near lip
        dark = clamp(
          dark * 0.8 +
            deep * pw(1 - u, 1.2) +
            0.22 * Math.max(0, Math.sin(phi)) * u * u
        );
      }
      return { p: proj(surf(u, phi)), vis: dot3(n, cam), dark, u, phi };
    };
  const topS = sampler(topSurf, 1, view === -1 ? 0.36 : 0);
  const outS = outSurf ? sampler(outSurf, -1, 0) : null;

  const loopOf = (
    surf: (u: number, phi: number) => V3,
    u: number,
    n: number
  ): Pt[] => {
    const pts: Pt[] = [];
    for (let i = 0; i < n; i++) pts.push(proj(surf(u, (i / n) * TAU)));
    return pts;
  };

  const drop = ((): number => {
    if (view === -1) return stemW * sa;
    let m = 0;
    for (const p of loopOf(topSurf, 1, 48)) if (p[1] > m) m = p[1];
    return m;
  })();

  const Lp = top.len * R;

  const draw = (ink: Ink, anchor: Pt): void => {
    off = anchor;
    const rim = loopOf(topSurf, 1, 144);
    const loops: Pt[][] = [rim];
    for (let k = 1; k <= 40; k++) loops.push(loopOf(topSurf, k / 41, 80));
    if (outSurf) {
      for (let k = 0; k <= 24; k++) loops.push(loopOf(outSurf, k / 25, 64));
    }
    const outline = polarOutline(loops, 220);
    let rcx = 0;
    let rcy = 0;
    for (const p of rim) {
      rcx += p[0] / rim.length;
      rcy += p[1] / rim.length;
    }
    const rimC: Pt = [rcx, rcy];

    // --- one hatch line, walked and cut into strokes -------------------------
    const emitRun = (run: readonly Samp[], c: Course): void => {
      const pts = run.map((q) => q.p);
      const cum = cumLen(pts);
      const total = at(cum, cum.length - 1);
      if (total < 1.4) return;
      let i0 = 0;
      while (i0 < pts.length - 1) {
        const want = rng.range(c.piece[0], c.piece[1]);
        let i1 = i0 + 1;
        while (i1 < pts.length - 1 && at(cum, i1) - at(cum, i0) < want) i1++;
        if (total - at(cum, i1) < c.piece[0] * 0.5) i1 = pts.length - 1;
        let dk = 0;
        for (let i = i0; i <= i1; i++) dk += at(run, i).dark;
        dk /= i1 - i0 + 1;
        const w = lerp(c.w0, c.w1, clamp(dk)) * press * rng.range(0.86, 1.14);
        const seg = pts.slice(i0, i1 + 1);
        if (c.solid) {
          const thin: Pt[] = [];
          for (let i = 0; i < seg.length; i++) {
            if (i % 2 === 0 || i === seg.length - 1) thin.push(at(seg, i));
          }
          line(ink, thin, w);
          i0 = i1 >= pts.length - 1 ? i1 : Math.max(i0 + 1, i1 - 1);
        } else {
          if (seg.length >= 2 && c.trim > 0) {
            seg[0] = mix(at(seg, 0), at(seg, 1), rng.next() * c.trim);
            const e = seg.length - 1;
            seg[e] = mix(at(seg, e), at(seg, e - 1), rng.next() * c.trim);
          }
          lensFit(ink, seg, w);
          i0 = i1;
        }
      }
    };

    const walk = (
      fn: (s: number) => Samp,
      s0: number,
      s1: number,
      ds: number,
      c: Course,
      thr: number
    ): void => {
      let run: Samp[] = [];
      const steps = Math.max(1, Math.ceil((s1 - s0) / ds - 1e-9));
      for (let k = 0; k <= steps; k++) {
        const q = fn(s0 + ((s1 - s0) * k) / steps);
        if (
          q.vis > 0.03 &&
          q.dark > c.cut + thr &&
          (view === 1 || q.u < 0.8 || distToLoop(q.p, rim) > lip)
        ) {
          run.push(q);
        } else {
          if (run.length >= 2) emitRun(run, c);
          run = [];
        }
      }
      if (run.length >= 2) emitRun(run, c);
    };

    // Hatching stops just short of the margin, so the edge stays a line of
    // bare paper.
    const U_END = view === 1 ? 1 - rng.range(1.5, 2.2) / Lp : 0.985;
    const lip = rng.range(1.9, 2.5);
    const phiStart = view === 1 ? -Math.PI / 2 : rng.next() * TAU;

    const hatchTop = (): void => {
      const tone = TONES[sp.colour];
      const drift = noiseOf(rng);
      if (tone.a) {
        const c = tone.a;
        let phi = rng.range(0, 0.08);
        let i = 0;
        // Lines are laid in small bundles, a hand's width at a time, with a
        // slightly wider breath between one bundle and the next.
        let bundle = 3 + rng.int(5);
        while (phi < TAU) {
          const f = Math.max(0.36, Math.abs(Math.sin(phi)));
          const dphi = (c.gap / (R * top.rmax * f)) * rng.range(0.8, 1.22);
          if (--bundle <= 0) {
            bundle = 3 + rng.int(5);
            phi += dphi * rng.range(0.2, 0.5);
          }
          const lv = i % 8 === 0 ? 3 : i % 4 === 0 ? 2 : i % 2 === 0 ? 1 : 0;
          const need = (0.6 * f) / (1 << lv);
          let u0 = 0.035;
          while (u0 < 0.9 && top.at(u0)[0] / top.rmax < need) u0 += 0.015;
          u0 += rng.range(0, 0.035);
          const ph = phi;
          const k = i;
          walk(
            (s) => topS(s, ph + 0.35 * dphi * drift(s * 3.1 + k * 7.7)),
            u0,
            U_END - rng.range(0, 0.9) / Lp,
            2.3 / Lp,
            c,
            rng.gauss() * 0.07
          );
          phi += dphi;
          i++;
        }
      }
      if (tone.b) {
        // The second course crosses the first on the slant, never square:
        // lozenges, not a grid.
        const c = tone.b;
        const dir = rng.next() < 0.5 ? -1 : 1;
        const tanT = Math.tan(rng.range(0.56, 0.78));
        const cosT = 1 / Math.sqrt(1 + tanT * tanT);
        const r1 = Math.max(0.2, top.at(1)[0]);
        const du = 2.3 / Lp;
        let phi = rng.range(0, 0.08);
        let i = 0;
        while (phi < TAU) {
          const f = Math.max(0.36, Math.abs(Math.sin(phi)));
          const dphi = (c.gap / (R * r1 * cosT * f)) * rng.range(0.8, 1.22);
          const lv = i % 8 === 0 ? 3 : i % 4 === 0 ? 2 : i % 2 === 0 ? 1 : 0;
          const need = Math.max(0.16, (0.6 * f) / (1 << lv));
          const path: [number, number][] = [];
          let ph = phi;
          const k = i;
          for (let u = U_END - rng.range(0, 0.9) / Lp; u > 0.03; u -= du) {
            const r = top.at(u)[0];
            if (r / top.rmax < need && u < 0.8) break;
            path.push([u, ph + 0.3 * dphi * drift(u * 3.3 + k * 4.1)]);
            ph += (dir * tanT * du * Lp) / (Math.max(0.14, r) * R);
          }
          if (path.length > 2) {
            walk(
              (j) => {
                const q = at(path, Math.round(j));
                return topS(q[0], q[1]);
              },
              0,
              path.length - 1,
              1,
              c,
              rng.gauss() * 0.07
            );
          }
          phi += dphi;
          i++;
        }
      }
      // Stipple: the whole of bone's tone, and a soft edge for the others.
      const n = Math.round((R * R * (tone.stip > 0 ? 0.5 : 0.1)) / 1);
      for (let i = 0; i < n; i++) {
        const q = topS(Math.sqrt(rng.next()) * 0.95 + 0.01, rng.next() * TAU);
        if (q.vis < 0.05 || rng.next() > q.vis * 1.6) continue;
        const want =
          tone.stip > 0
            ? (0.07 + smooth(0.12, 0.95, q.dark) * 0.85) * (view === -1 ? 2.2 : 1)
            : smooth(0.3, 0.0, Math.abs(q.dark - 0.08)) * 0.5;
        if (rng.next() > want) continue;
        dotAt(ink, rng, q.p, lerp(0.5, 0.95, q.dark) * press);
      }
    };

    // --- tangent-plane drawing, for anything that sits on the cap ------------
    const local = (u: number, phi: number): ((x: number, y: number) => Pt) => {
      const c = topSurf(u, phi);
      const eu = unit3(
        sub3(topSurf(Math.min(1, u + 0.01), phi), topSurf(u - 0.01, phi))
      );
      const ep = unit3(sub3(topSurf(u, phi + 0.02), topSurf(u, phi - 0.02)));
      return (x, y) =>
        proj([
          c[0] + ep[0] * x + eu[0] * y,
          c[1] + ep[1] * x + eu[1] * y,
          c[2] + ep[2] * x + eu[2] * y,
        ]);
    };

    const visFrom = (): number => {
      const ph = view === 1 ? Math.PI / 2 : (3 * Math.PI) / 2;
      for (let u = 0.04; u < 0.9; u += 0.02) {
        if (topS(u, ph).vis > 0.14) return u;
      }
      return 0.5;
    };

    const outSign = (pts: readonly Pt[]): 1 | -1 => {
      let cx = 0;
      let cy = 0;
      for (const p of pts) {
        cx += p[0] / pts.length;
        cy += p[1] / pts.length;
      }
      const t = unit(sub(at(pts, 1), at(pts, 0)));
      return dot(perp(t), sub(at(pts, 0), [cx, cy])) > 0 ? 1 : -1;
    };

    const spots = (): void => {
      const uLo = Math.max(0.1, visFrom() + 0.03);
      const want = Math.round(
        { button: 9, dome: 10, flat: 8, funnel: 9, bell: 9 }[shape] *
          rng.range(0.85, 1.2)
      );
      const big = shape === 'flat' ? 0.9 : shape === 'button' ? 1.12 : 1;
      type Spot = { c: Pt; r: number; u: number; phi: number };
      const placed: Spot[] = [];
      let tries = 0;
      while (placed.length < want && tries++ < 500) {
        const u = rng.range(uLo, 0.9);
        const phi = rng.next() * TAU;
        const q = topS(u, phi);
        if (q.vis < 0.2) continue;
        const r =
          rng.range(3.0, 4.7) * (rng.next() < 0.3 ? 1.45 : 1) * big * (view === -1 ? 1.3 : 1);
        if (placed.some((s) => dist(s.c, q.p) < s.r + r + 1.6)) continue;
        placed.push({ c: q.p, r, u, phi });
      }
      ink.layer();
      const shapes: Pt[][] = [];
      for (const s of placed) {
        const f = local(s.u, s.phi);
        const pa = rng.next() * TAU;
        const pb = rng.next() * TAU;
        const pc = rng.next() * TAU;
        const e = rng.range(0.08, 0.3);
        const e3 = rng.range(0.04, 0.2);
        const e5 = rng.range(0, 0.1);
        const pts: Pt[] = [];
        for (let k = 0; k < 18; k++) {
          const a = (k / 18) * TAU;
          const rr =
            s.r *
            (1 +
              e * Math.cos(2 * a + pa) +
              e3 * Math.cos(3 * a + pb) +
              e5 * Math.cos(5 * a + pc));
          pts.push(f(Math.cos(a) * rr, Math.sin(a) * rr));
        }
        shapes.push(pts);
        white(ink, pts);
      }
      for (const pts of shapes) {
        const closed = [...pts, at(pts, 0), at(pts, 1)];
        contour(ink, rng, closed, {
          w: 1.0 * press,
          out: outSign(pts),
          gaps: 0.7,
          wob: 0.22,
          step: 1.3,
          shade: 0.8,
          tin: 1.5,
          tout: 2.5,
        });
        // A wart stands up: shade its lower right from the inside.
        let cx = 0;
        let cy = 0;
        for (const p of pts) {
          cx += p[0] / pts.length;
          cy += p[1] / pts.length;
        }
        const c: Pt = [cx, cy];
        const ticks = 2 + rng.int(3);
        for (let k = 0; k < ticks; k++) {
          const i0 = Math.round(lerp(0, 5, (k + rng.next()) / ticks));
          const pa = mix(at(pts, i0 % 18), c, rng.range(0.18, 0.3));
          const pb = mix(at(pts, (i0 + 2) % 18), c, rng.range(0.18, 0.34));
          // keep only the ones that fall on the shadow side
          const side = dot(unit(sub(mix(pa, pb, 0.5), c)), [0.52, 0.85]);
          if (side < 0.2) continue;
          curve(ink, pa, mix(mix(pa, pb, 0.5), c, -0.06), pb, 0.45 * press);
        }
        if (rng.next() < 0.6) {
          dotAt(ink, rng, mix(c, at(pts, rng.int(18)), rng.range(0, 0.4)), 0.5);
        }
        // ...and let it throw a little shadow down the cap.
        if (sp.colour !== 'slate') {
          const casts = 2 + rng.int(3);
          for (let k = 0; k < casts; k++) {
            const j = 1 + Math.round(((k + rng.next()) / casts) * 5);
            const e = at(pts, j % 18);
            const dir = unit(sub(e, c));
            if (dot(dir, [0.52, 0.85]) < 0.1) continue;
            const p0: Pt = [e[0] + dir[0] * 0.9, e[1] + dir[1] * 0.9];
            const l = rng.range(1.6, 3.4);
            line(
              ink,
              [p0, [p0[0] + 0.45 * l + dir[0] * 0.4, p0[1] + 0.9 * l]],
              rng.range(0.45, 0.65) * press
            );
          }
        }
      }
    };

    const scales = (): void => {
      const uLo = Math.max(view === -1 ? 0.36 : 0.16, visFrom() + 0.02);
      type Scale = { u: number; phi: number; s: number };
      const list: Scale[] = [];
      const rowGap =
        rng.range(7.2, 8.6) * (shape === 'flat' ? 0.75 : view === -1 ? 1.25 : 1);
      let row = 0;
      for (let u = 0.9; u > uLo; u -= rowGap / Lp) {
        const r = Math.max(0.1, top.at(u)[0]) * R;
        const size =
          lerp(2.9, 4.9, u) *
          (shape === 'flat' || shape === 'button' ? 0.85 : 1);
        const dphi = (size * 2.75) / r;
        for (
          let phi = (row % 2) * dphi * 0.5 + rng.range(0, 0.1);
          phi < TAU;
          phi += dphi * rng.range(0.9, 1.15)
        ) {
          const uu = u + rng.gauss() * (1.5 / Lp);
          const pp = phi + rng.gauss() * dphi * 0.16;
          if (topS(uu, pp).vis < 0.12) continue;
          if (rng.next() < 0.1) continue;
          list.push({ u: uu, phi: pp, s: size * rng.range(0.7, 1.3) });
        }
        row++;
      }
      ink.layer();
      const drawn: { pts: Pt[]; f: (x: number, y: number) => Pt; s: number }[] =
        [];
      for (const sc of list) {
        const f = local(sc.u, sc.phi);
        const point = rng.range(1.0, 1.9);
        const skew = rng.gauss() * 0.24;
        const lop = rng.range(0.75, 1.2);
        const pts: Pt[] = [];
        for (let k = 0; k <= 6; k++) {
          const a = k / 3 - 1;
          pts.push(
            f(
              (a + skew * (1 - Math.abs(a))) * sc.s * 0.92 * (a < 0 ? lop : 1),
              sc.s * (0.8 - (a < 0 ? 1.4 : 1.4 * lop) * Math.abs(a) ** point)
            )
          );
        }
        white(ink, pts);
        drawn.push({ pts, f, s: sc.s });
      }
      for (const d of drawn) {
        const wmax = rng.range(1.0, 1.45) * press * (sp.colour === 'bone' ? 0.78 : 1);
        ribbon(ink, d.pts, (s, total) => {
          const t = s / total;
          return wmax * (0.22 + 0.78 * Math.sin(Math.PI * t) ** 1.4);
        });
        const ticks = sp.colour === 'bone' ? rng.int(2) : 1 + rng.int(3);
        for (let k = 0; k < ticks; k++) {
          const x = d.s * rng.range(-0.45, 0.5);
          const y0 = d.s * (0.8 - 1.4 * Math.abs(x / (d.s * 0.92)) ** 1.3) + 0.7;
          const len = rng.range(1.4, 3.2);
          line(
            ink,
            [d.f(x, y0), d.f(x + rng.gauss() * 0.3, y0 + len)],
            rng.range(0.38, 0.55) * press
          );
        }
      }
    };

    /** Visible stretches of a latitude, as lists of phi. */
    const latRuns = (u: number, minVis: number): number[][] => {
      const runs: number[][] = [];
      let run: number[] = [];
      const n = 120;
      for (let i = 0; i <= n; i++) {
        const phi = phiStart + (i / n) * TAU;
        if (topS(u, phi).vis > minVis) {
          run.push(phi);
        } else {
          if (run.length > 3) runs.push(run);
          run = [];
        }
      }
      if (run.length > 3) runs.push(run);
      return runs;
    };

    const stripes = (): void => {
      // Space the zones evenly as the eye sees them, not along the surface,
      // so they do not crowd where the cap turns away.
      const uLo = Math.max(visFrom(), view === -1 ? 0.3 : 0);
      const front = view === 1 ? Math.PI / 2 : (3 * Math.PI) / 2;
      const us: number[] = [];
      const seen: Pt[] = [];
      for (let u = uLo; u <= 0.95; u += 0.01) {
        us.push(u);
        seen.push(topS(u, front).p);
      }
      const sc = cumLen(seen);
      const span = at(sc, sc.length - 1);
      const uAt = (frac: number): number => {
        let j = 0;
        while (j < sc.length - 1 && at(sc, j) < frac * span) j++;
        return at(us, j);
      };
      const n = clamp(Math.round(span / 11.5), 2, 4);
      // On a dark cap a zone is a band of bare paper with one line down it;
      // on a pale cap it is a doubled dark line.
      const darkGround = sp.colour === 'slate' || sp.colour === 'madder';
      const thin = span < 24 ? 0.62 : 1;
      const halo = (darkGround ? 1.5 : 1.2) * thin;
      type Band = { u: number; half: number };
      const bands: Band[] = [];
      for (let k = 0; k < n; k++) {
        bands.push({
          u: uAt((k + 0.56 + rng.range(-0.14, 0.14)) / n),
          half: (rng.range(1.3, 1.9) * thin) / Lp,
        });
      }
      ink.layer();
      const wob = noiseOf(rng);
      // A zone is never a perfect ring: it lifts, restarts and wanders.
      type Arc = { b: Band; phis: number[]; ph0: number };
      const arcs: Arc[] = [];
      for (const b of bands) {
        const ph0 = rng.next() * 9;
        for (const run of latRuns(b.u, 0.06)) {
          let i0 = 0;
          const breaks = darkGround
            ? rng.next() < 0.35
              ? 1
              : 0
            : view === -1
              ? 1 + rng.int(2)
              : rng.next() < 0.55
                ? 1
                : 0;
          const cuts: number[] = [];
          for (let k = 0; k < breaks; k++) {
            cuts.push(Math.round(rng.range(0.12, 0.88) * run.length));
          }
          cuts.sort((x, y) => x - y);
          for (const c of [...cuts, run.length]) {
            const hole = c === run.length ? 0 : 2 + rng.int(4);
            const part = run.slice(i0, Math.max(i0, c - hole));
            if (part.length > 4) arcs.push({ b, phis: part, ph0 });
            i0 = c + hole;
          }
        }
      }
      const bandU = (a: Arc, phi: number, k: number): number =>
        clamp(
          a.b.u + k * a.b.half + (0.9 / Lp) * wob(phi * 1.7 + a.ph0),
          0.01,
          0.992
        );
      for (const a of arcs) {
        const h = 1 + halo / (a.b.half * Lp);
        const poly: Pt[] = [];
        for (const phi of a.phis) poly.push(proj(topSurf(bandU(a, phi, -h), phi)));
        for (let i = a.phis.length - 1; i >= 0; i--) {
          const phi = at(a.phis, i);
          poly.push(proj(topSurf(bandU(a, phi, h), phi)));
        }
        white(ink, poly);
      }
      for (const a of arcs) {
        for (const k of darkGround ? [0] : [-0.5, 0.5]) {
          const kk = k + rng.gauss() * 0.1;
          const pts = a.phis.map((phi) => proj(topSurf(bandU(a, phi, kk), phi)));
          contour(ink, rng, pts, {
            w: rng.range(1.25, 1.75) * press * (darkGround ? 0.75 : 1),
            out: 0,
            gaps: darkGround ? 0.15 : 0.4,
            anyGap: true,
            wob: 0.4,
            step: 2.6,
            tin: 4,
            tout: 6,
          });
        }
      }
    };

    const marks = (): void => {
      if (sp.marks === 'spotted') spots();
      else if (sp.marks === 'scaly') scales();
      else if (sp.marks === 'striped') stripes();
    };

    // --- pores: a stippled sponge --------------------------------------------
    const pores = (inside: (p: Pt) => boolean, squash: number): void => {
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      for (const p of outline) {
        const q = rot(sub(p, rimC), -o.lean);
        if (q[0] < x0) x0 = q[0];
        if (q[0] > x1) x1 = q[0];
        if (q[1] < y0) y0 = q[1];
        if (q[1] > y1) y1 = q[1];
      }
      const gx = rng.range(3.2, 3.6);
      const gy = gx * squash;
      let row = 0;
      for (let y = y0; y < y1; y += gy) {
        for (let x = x0 + (row % 2) * gx * 0.5; x < x1; x += gx) {
          const q: Pt = [x + rng.gauss() * gx * 0.2, y + rng.gauss() * gy * 0.22];
          const p: Pt = [
            rimC[0] + rot(q, o.lean)[0],
            rimC[1] + rot(q, o.lean)[1],
          ];
          if (!inside(p) || rng.next() < 0.05) continue;
          const sh = clamp(0.5 + (0.45 * x) / (R * rm) - (0.3 * (y - y0)) / (y1 - y0 + 1));
          dotAt(ink, rng, p, lerp(0.8, 1.35, sh) * rng.range(0.85, 1.15) * press);
        }
        row++;
      }
    };

    // --- the underside seen from below ---------------------------------------
    const underside = (): void => {
      const U = (rho: number, phi: number): Pt => proj(underSurf(rho, phi));
      if (sp.under === 'pores') {
        const inner = rim.map((p) => mix(rimC, p, 0.955));
        pores((p) => inPoly(p, inner), clamp(sa * 1.9, 0.5, 0.85));
        return;
      }
      const pale = sp.under === 'pale gills';
      if (!pale) {
        // Dark gills the way Bewick would cut them: a black ground, and the
        // gaps between the gills taken out as white lines.
        fill(
          ink,
          rim.map((p) => mix(rimC, p, 0.962))
        );
        ink.layer();
      }
      const g = pale ? 3.0 : 3.5;
      let phi = rng.range(0, 0.1);
      let i = 0;
      while (phi < TAU) {
        const f = Math.max(0.22, Math.hypot(Math.sin(phi), sa * Math.cos(phi)));
        const dphi = (g / (R * rm * f)) * rng.range(0.72, 1.3);
        const lv = i % 4 === 0 ? 2 : i % 2 === 0 ? 1 : 0;
        if (pale) {
          const rho0 =
            lv === 2
              ? 0.02
              : lv === 1
                ? rng.range(0.2, 0.34)
                : rng.range(0.45, 0.72);
          const bend = dphi * rng.gauss() * 0.3;
          if (lv === 0 && rng.next() < 0.18) {
            phi += dphi;
            i++;
            continue;
          }
          const a = U(rho0, phi);
          const b = U(rng.range(0.955, 0.98), phi);
          const m = U((rho0 + 0.97) / 2, phi + bend);
          if (rng.next() < 0.3) {
            lensFit(ink, [a, m, b], rng.range(0.6, 0.85) * press);
          } else {
            curve(ink, a, m, b, rng.range(0.3, 0.46) * press);
          }
        } else {
          const half = dphi * rng.range(0.09, 0.17);
          const rho0 =
            lv === 2
              ? rng.range(0.16, 0.3)
              : lv === 1
                ? rng.range(0.36, 0.52)
                : rng.range(0.58, 0.8);
          const skew = dphi * rng.gauss() * 0.15;
          white(ink, [
            U(rho0, phi + skew),
            U(0.99, phi - half),
            U(0.99, phi + half),
          ]);
        }
        phi += dphi;
        i++;
      }
    };

    // --- the underside of a funnel: its outer wall ---------------------------
    const coneUnder = (): void => {
      if (!outS) return;
      if (sp.under === 'pores') {
        const grown = rim.map((p) => mix(rimC, p, 1.03));
        const shrunk = outline.map((p) => mix(rimC, p, 0.97));
        pores((p) => inPoly(p, shrunk) && !inPoly(p, grown), 0.9);
        return;
      }
      const pale = sp.under === 'pale gills';
      const g = pale ? 3.0 : 4.1;
      let phi = rng.range(0.02, 0.1);
      let i = 0;
      while (phi < Math.PI) {
        const f = Math.max(0.3, Math.abs(Math.sin(phi)));
        const dphi = (g / (R * f)) * rng.range(0.75, 1.3);
        const lv = i % 4 === 0 ? 2 : i % 2 === 0 ? 1 : 0;
        const uEnd =
          lv === 2
            ? rng.range(0.06, 0.2)
            : lv === 1
              ? rng.range(0.3, 0.5)
              : rng.range(0.55, 0.78);
        const pts: Pt[] = [];
        const wid: number[] = [];
        for (let u = rng.range(0.925, 0.95); u >= uEnd; u -= 0.045) {
          const q = outS(u, phi);
          if (q.vis < 0.04) break;
          pts.push(q.p);
          wid.push(q.vis);
        }
        if (pts.length >= 2) {
          if (pale) {
            if (rng.next() < 0.3) lensFit(ink, pts, rng.range(0.6, 0.85) * press, -0.3);
            else line(ink, pts, rng.range(0.3, 0.46) * press);
          } else {
            const cum = cumLen(pts);
            const total = at(cum, cum.length - 1);
            const w0 = g * rng.range(0.84, 0.97);
            ribbon(ink, pts, (s) => w0 * lerp(1, 0.25, s / total));
          }
        }
        phi += dphi;
        i++;
      }
    };

    const silhouette = (): void => {
      const n = outline.length;
      const free = outline.map((p) => distToLoop(p, rim) > 1.1);
      let s0 = free.indexOf(false);
      if (s0 < 0) s0 = 0;
      let run: Pt[] = [];
      const flush = (): void => {
        if (run.length >= 4) {
          contour(ink, rng, run, {
            w: 1.15 * press,
            out: -1,
            gaps: 1,
            over: 1.3,
            wob: 0.5,
          });
        }
        run = [];
      };
      for (let k = 0; k <= n; k++) {
        const i = (s0 + k) % n;
        if (at(free, i)) run.push(at(outline, i));
        else flush();
      }
      flush();
    };

    const rimLines = (): void => {
      const half = rim.length / 2;
      const near = rim.slice(0, half + 1);
      const far = [...rim.slice(half), at(rim, 0)];
      contour(ink, rng, near, {
        w: 1.1 * press,
        out: -1,
        gaps: 0.25,
        over: 1.6,
        wob: 0.4,
        shade: 0.3,
      });
      contour(ink, rng, far, {
        w: (view === 1 ? 0.95 : 0.8) * press,
        out: view === 1 ? 1 : -1,
        gaps: view === 1 ? 0.2 : 0.8,
        over: 1.2,
        wob: 0.4,
        shade: 0.35,
      });
      if (notchDepth > 0 && view === 1) {
        const a = topS(0.985, notchPhi);
        if (a.vis > 0.1) {
          const b = topS(rng.range(0.74, 0.84), notchPhi + rng.gauss() * 0.02);
          lensFit(
            ink,
            [a.p, topS(0.9, notchPhi + rng.gauss() * 0.012).p, b.p],
            0.8 * press,
            -0.4
          );
        }
      }
    };

    const navel = (): void => {
      for (const u of [0.035, 0.075, 0.12, 0.17]) {
        const span = lerp(2.4, 1.2, u / 0.17);
        const mid = (3 * Math.PI) / 2 + rng.gauss() * 0.15;
        const pts: Pt[] = [];
        for (let k = 0; k <= 8; k++) {
          pts.push(proj(topSurf(u, mid + (k / 8 - 0.5) * span * 2)));
        }
        lensFit(ink, pts, lerp(1.5, 0.8, u / 0.17) * press);
      }
      // Creases running down into the throat, heavier on the near wall.
      const creases = 11 + rng.int(7);
      for (let k = 0; k < creases; k++) {
        const phi = ((k + rng.range(0.1, 0.9)) / creases) * TAU;
        const near = Math.max(0, Math.sin(phi));
        const u0 = rng.range(0.1, 0.17);
        const u1 = u0 + rng.range(0.1, 0.2) + 0.14 * near;
        const bend = rng.gauss() * 0.05;
        lensFit(
          ink,
          [
            proj(topSurf(u0, phi)),
            proj(topSurf((u0 + u1) / 2, phi + bend)),
            proj(topSurf(u1, phi + bend * 2)),
          ],
          rng.range(0.6, 0.95 + 0.4 * near) * press,
          -0.35
        );
      }
    };

    ink.layer();
    white(ink, outline);
    if (view === 1) {
      hatchTop();
      silhouette();
      marks();
      ink.layer();
      white(ink, rim);
      underside();
      rimLines();
    } else {
      coneUnder();
      silhouette();
      ink.layer();
      white(ink, rim);
      hatchTop();
      navel();
      marks();
      rimLines();
    }
  };

  return { view, sa, drop, draw };
};
