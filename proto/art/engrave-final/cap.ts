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
  /** Distance between neighbouring lines at the margin, in plate units. */
  gap: number;
  /** Tone below which the line lifts and the paper is left bare. */
  cut: number;
  w0: number;
  w1: number;
  piece: readonly [number, number];
  trim: number;
  solid: boolean;
  /** Share of the visible cap left bare as the highlight (not funnels). */
  hi?: number;
  /** Successive cuts along one line overlap instead of leaving a gap. */
  lap?: boolean;
};

// Colour as engraving tone. Each colour is a different system of marks, not
// a different density of the same one:
//   bone    bare paper, stipple, a few short cuts in the deepest shade
//   ochre   short broken dashes laid across the cap, round the form
//   madder  long close lines run from crown to margin, dots between them
//   slate   heavy lines packed almost solid, with a small bare highlight
const MERIDIAN: Record<Species['colour'], Course | null> = {
  bone: {
    gap: 3.3,
    cut: 0.6,
    w0: 0.5,
    w1: 0.9,
    piece: [2.5, 6],
    trim: 0.7,
    solid: false,
  },
  ochre: null,
  madder: {
    gap: 2.55,
    cut: 0.085,
    w0: 1.02,
    w1: 1.55,
    piece: [10, 23],
    trim: 0.15,
    solid: false,
    hi: 0.1,
    lap: true,
  },
  slate: {
    gap: 1.62,
    cut: 0.05,
    w0: 1.55,
    w1: 2.15,
    piece: [14, 30],
    trim: 0,
    solid: true,
    hi: 0.055,
  },
};

const ALPHA: Record<Shape, readonly [number, number]> = {
  button: [29, 34],
  dome: [15, 19],
  flat: [8.6, 10.6],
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
          ? [0.46, 0.6, lerp(0.35, 0.39, k1)]
          : v === 1
            ? [0.54, 0.72, lerp(0.34, 0.38, k1)]
            : [0.62, 0.8, lerp(0.37, 0.41, k1)];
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
      let dark = clamp((1 - lam) / 1.3) ** 0.75;
      if (deep > 0) {
        // Inside a funnel the wall toward the light is the one in shade.
        // Push that further than the lamp would: half the bowl carries the
        // tone, the other half is left as paper.
        const side = u * (Math.cos(phi) - 0.3 * Math.sin(phi));
        dark = clamp(
          0.7 * smooth(0.72, -0.62, side) +
            deep * pw(1 - u, 2) +
            0.1 * Math.max(0, Math.sin(phi)) * u * u
        );
      }
      return { p: proj(surf(u, phi)), vis: dot3(n, cam), dark, u, phi };
    };
  const topS = sampler(topSurf, 1, view === -1 ? 0.36 : 0);
  const outS = outSurf ? sampler(outSurf, -1, 0) : null;

  // The highlight is a share of what the eye sees of the cap, not a fixed
  // angle to the lamp: a steep bell and a low dome each keep a small bare
  // patch, and neither loses its tone.
  const toneTable = ((): { d: number; w: number }[] => {
    const list: { d: number; w: number }[] = [];
    for (let i = 0; i < 22; i++) {
      const u = (i + 0.5) / 22;
      for (let j = 0; j < 40; j++) {
        const q = topS(u, ((j + 0.5) / 40) * TAU);
        if (q.vis > 0.05) list.push({ d: q.dark, w: top.at(u)[0] * q.vis });
      }
    }
    return list.sort((a, b) => a.d - b.d);
  })();
  const toneTotal = toneTable.reduce((acc, t) => acc + t.w, 0);
  /** The tone below which the lightest share `p` of the visible cap lies. */
  const darkAt = (p: number): number => {
    let acc = 0;
    for (const t of toneTable) {
      acc += t.w;
      if (acc >= p * toneTotal) return t.d;
    }
    return 0;
  };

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
        const w =
          lerp(c.w0, c.w1, clamp(dk)) *
          press *
          rng.range(0.86, 1.14) *
          (view === -1 ? lerp(0.5, 1, smooth(0.12, 0.42, dk)) : 1);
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
          // A long line is several cuts end over end, their tails
          // overlapping; the last one keeps its weight down to the margin.
          const last = i1 >= pts.length - 1;
          lensFit(ink, seg, w, last && c.lap ? 0.4 : 0);
          i0 = last || !c.lap ? i1 : Math.max(i0 + 1, i1 - 1);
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
          q.dark > cutOf(c) + thr &&
          (view === 1 || q.u < 0.8 || distToLoop(q.p, rim) > lip) &&
          !(reserve && inBand(q.u, q.phi) > 0)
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
    // The meridian that faces the eye most squarely.
    const front = view === 1 ? Math.PI / 2 : (3 * Math.PI) / 2;
    // A funnel keeps the lit half of its bowl as paper.
    const shy = view === -1 ? 0.04 : 0;
    // How large the bare highlight is. A flat cap shows only its shoulder,
    // which would otherwise be half highlight and lose its colour; a striped
    // cap already has its paper in the stripes.
    const hl =
      (shape === 'flat' ? 0.35 : 1) * (sp.marks === 'striped' ? 0.45 : 1);
    const cutOf = (c: Course): number =>
      c.hi === undefined
        ? c.cut
        : view === 1
          ? darkAt(c.hi * hl)
          : c.cut * hl;
    const cutDash = view === 1 ? darkAt(0.13 * hl) : 0.12 * hl + shy;

    // --- stripes: bands running from crown to margin -------------------------
    // On a toned cap a band is paper left bare between the courses. On a bone
    // cap it is a dark streak. Never an outlined shape.
    type Band = { c: number; half: number; u0: number; ph: number };
    const bands: Band[] = [];
    const striped = sp.marks === 'striped';
    const reserve = striped && sp.colour !== 'bone';
    if (striped) {
      const pitch =
        { button: 24, dome: 29, flat: 33, funnel: 31, bell: 23 }[shape] *
        rng.range(0.9, 1.12) *
        (sp.colour === 'bone'
          ? shape === 'bell'
            ? 1.05
            : 0.76
          : sp.colour === 'ochre'
            ? 1.22
            : sp.colour === 'madder'
              ? 1.12
              : 1);
      const n = Math.max(sp.colour === 'ochre' ? 6 : 7, Math.round((TAU * R * top.rmax) / pitch));
      const frac =
        sp.colour === 'bone'
          ? 0.3
          : sp.colour === 'ochre'
            ? 0.3
            : sp.colour === 'madder'
              ? 0.42
              : 0.31;
      const c0 = rng.next() * TAU;
      for (let k = 0; k < n; k++) {
        bands.push({
          c: c0 + ((k + rng.range(-0.2, 0.2)) / n) * TAU,
          half: (Math.PI / n) * frac * rng.range(0.74, 1.28),
          u0:
            view === -1
              ? rng.range(0.3, 0.46)
              : shape === 'bell' && sp.colour === 'bone'
                ? rng.range(0.2, 0.36)
                : rng.range(0.16, 0.38),
          ph: rng.next() * 40,
        });
      }
    }
    const bandN = noiseOf(rng);
    const minHalf = sp.colour === 'ochre' ? 2.5 : sp.colour === 'madder' ? 2 : 1.4;
    const bandCap = (Math.PI / Math.max(1, bands.length)) * 0.52;
    /** How far inside a band a point lies: 0 outside, 1 on its middle. */
    const inBand = (u: number, phi: number): number => {
      let best = 0;
      for (const b of bands) {
        const grow = smooth(b.u0, b.u0 + 0.14, u);
        if (grow <= 0) continue;
        let d = phi - b.c - b.half * 0.4 * bandN(u * 4.5 + b.ph);
        d -= Math.round(d / TAU) * TAU;
        // A band keeps a least width on the page, or it closes up where
        // the cap narrows; but never more than half of its turn.
        const r = Math.max(1, top.at(u)[0] * R);
        const half = Math.min(
          Math.max(b.half * (0.42 + 0.58 * grow), (minHalf * grow) / r),
          bandCap
        );
        const v = 1 - Math.abs(d) / half;
        if (v > best) best = v;
      }
      return best;
    };

    /** Lines from crown to margin: madder, slate, and bone's deepest shade. */
    const meridians = (c: Course, dots: boolean): void => {
      const drift = noiseOf(rng);
      let phi = rng.range(0, 0.08);
      let i = 0;
      // Lines are laid in small bundles, a hand's width at a time, with a
      // slightly wider breath between one bundle and the next.
      let bundle = 3 + rng.int(5);
      let pitch = rng.range(0.86, 1.16);
      while (phi < TAU) {
        const f = Math.max(0.36, Math.abs(Math.sin(phi)));
        const dphi = (c.gap / (R * top.rmax * f)) * pitch * rng.range(0.86, 1.16);
        if (--bundle <= 0) {
          bundle = 3 + rng.int(5);
          pitch = rng.range(0.82, 1.2);
          phi += dphi * rng.range(0.15, 0.5);
        }
        const lv = i % 8 === 0 ? 3 : i % 4 === 0 ? 2 : i % 2 === 0 ? 1 : 0;
        const need = (0.6 * f) / (1 << lv);
        let u0 = view === -1 ? 0.2 : 0.035;
        while (u0 < 0.9 && top.at(u0)[0] / top.rmax < need) u0 += 0.015;
        // In a bowl the lines must not all run down into the throat.
        u0 += view === -1 ? rng.range(0, 0.16) : rng.range(0, 0.045);
        const ph = phi;
        const k = i;
        const u1 = U_END - (rng.next() < 0.2 ? rng.range(1, 3.2) : rng.range(0, 1)) / Lp;
        walk(
          (s) => topS(s, ph + 0.35 * dphi * drift(s * 3.1 + k * 7.7)),
          u0,
          u1,
          2.3 / Lp,
          c,
          shy + rng.gauss() * (view === -1 ? (c.solid ? 0.035 : 0.09) : 0.02)
        );
        if (dots && i % 2 === 0) {
          // Dots between the lines, where the tone is neither light nor deep.
          const pm = phi + dphi * 0.5;
          for (
            let u = u0 + rng.range(0.02, 0.1);
            u < u1 - 0.02;
            u += rng.range(2.6, 4.4) / Lp
          ) {
            if (top.at(u)[0] * R * dphi < 1.9) continue;
            const q = topS(u, pm + rng.gauss() * dphi * 0.07);
            if (q.vis < 0.12 || q.dark < cutOf(c) + shy + 0.03 || q.dark > 0.66) continue;
            if (reserve && inBand(q.u, q.phi) > 0) continue;
            if (view === -1 && q.u > 0.8 && distToLoop(q.p, rim) < lip) continue;
            dotAt(ink, rng, q.p, lerp(0.5, 0.8, q.dark) * press);
          }
        }
        phi += dphi;
        i++;
      }
    };

    /** Ochre: short dashes laid round the cap, staggered, thinning to paper
     *  where the light falls. */
    const dashes = (): void => {
      const cut = cutDash;
      const drift = noiseOf(rng);
      const uV = Math.max(0.04, visFrom() - 0.03);
      let prev: Pt | null = null;
      let want = 0;
      let row = 0;
      let bundle = 3 + rng.int(4);
      for (let u = uV; u < U_END - 0.4 / Lp; u += 0.5 / Lp) {
        // Rows are spaced as the eye sees them: down the front of a cap,
        // across the side of a bowl.
        const pf = proj(topSurf(u, view === 1 ? front : Math.PI));
        if (prev && dist(pf, prev) < want) continue;
        prev = pf;
        want = rng.range(2.3, 3.1) * (striped ? 0.78 : 1);
        if (--bundle <= 0) {
          bundle = 3 + rng.int(4);
          want += rng.range(0.5, 1.3);
        }
        row++;
        const r = Math.max(2.5, top.at(u)[0] * R);
        const dphi = 1.45 / r;
        const thr = rng.gauss() * 0.02;
        const ph0 = phiStart + rng.next() * dphi;
        let run: Samp[] = [];
        const flush = (): void => {
          const pts = run.map((q) => q.p);
          const cum = cumLen(pts);
          const total = at(cum, cum.length - 1);
          if (striped && total < 24 && pts.length > 2) {
            // Between two stripes the dash runs the width of the zone, so
            // the zones read as rungs and the stripes as the gaps.
            if (total > 1.8 && rng.next() > 0.07) {
              let dk = 0;
              for (const q of run) dk += q.dark / run.length;
              // ...though not every rung reaches both sides.
              const short = rng.next() < 0.38 ? Math.floor(pts.length * rng.range(0.2, 0.5)) : 0;
              const left = rng.next() < 0.5;
              const a = (rng.next() < 0.3 ? 1 : 0) + (left ? short : 0);
              const b = pts.length - (rng.next() < 0.3 ? 1 : 0) - (left ? 0 : short);
              if (b - a < 2) {
                run = [];
                return;
              }
              lensFit(
                ink,
                pts.slice(a, b),
                lerp(1.08, 1.6, clamp(dk * 1.2)) * press * rng.range(0.85, 1.15),
                rng.range(-0.3, 0.3)
              );
            }
            run = [];
            return;
          }
          let i0 = rng.int(3);
          while (i0 < run.length - 1) {
            const dk = at(run, i0).dark;
            const len = rng.range(4, 10) * lerp(0.75, 1.25, clamp(dk * 1.4));
            let i1 = i0 + 1;
            while (i1 < run.length - 1 && at(cum, i1) - at(cum, i0) < len) i1++;
            if (at(cum, i1) - at(cum, i0) > 1.8) {
              lensFit(
                ink,
                pts.slice(i0, i1 + 1),
                lerp(0.92, 1.5, clamp(dk * 1.2)) *
                  press *
                  rng.range(0.85, 1.15) *
                  (shape === 'flat' ? 1.15 : 1),
                rng.range(-0.3, 0.3)
              );
            }
            const skip =
              rng.range(1.5, 3.4) * lerp(1.5, 0.75, clamp(dk * 1.5)) * (striped ? 0.6 : 1);
            let i2 = i1;
            while (i2 < run.length - 1 && at(cum, i2) - at(cum, i1) < skip) i2++;
            i0 = Math.max(i1 + 1, i2);
          }
          run = [];
        };
        const n = Math.ceil(TAU / dphi);
        for (let k = 0; k <= n; k++) {
          const phi = ph0 + k * dphi;
          const q = topS(
            clamp(u + (0.55 / Lp) * drift(phi * 2.6 + row * 5.3), 0.01, 0.992),
            phi
          );
          // On the near and far walls of a bowl the rows crowd together,
          // so only every second or third one is cut there.
          const ff =
            view === 1 ? 1 : Math.hypot(Math.cos(phi), sa * 1.3 * Math.sin(phi));
          const thin =
            ff > (striped ? 0.55 : 0.72) ||
            (ff > 0.42 ? row % 2 === 0 : row % 3 === 0);
          if (
            thin &&
            q.vis > 0.05 &&
            q.dark > cut + thr &&
            (view === 1 || q.u < 0.8 || distToLoop(q.p, rim) > lip) &&
            !(reserve && inBand(q.u, q.phi) > 0)
          ) {
            run.push(q);
          } else if (run.length > 0) {
            flush();
          }
        }
        if (run.length > 0) flush();
      }
    };

    /** A striped bone cap. Bone is drawn in dots and flecks, so its stripes
     *  are too: a close column of stipple with short cuts strung down it,
     *  never a long line (that is madder's mark). */
    const streaks = (): void => {
      for (const b of bands) {
        const mid = (u: number): number =>
          b.c + b.half * 0.4 * bandN(u * 4.5 + b.ph);
        const uA = b.u0 + rng.range(0.02, 0.08);
        const uB = U_END - rng.range(0, 1.2) / Lp;
        for (let u = uA; u < uB; u += rng.range(0.75, 1.25) / Lp) {
          const grow = smooth(b.u0, b.u0 + 0.18, u);
          const r = Math.max(2, top.at(u)[0] * R);
          const spread = Math.min(b.half * 0.62 * (0.35 + 0.65 * grow), 2.1 / r);
          const count = rng.next() < 0.5 + 0.4 * grow ? 2 : 1;
          for (let j = 0; j < count; j++) {
            const q = topS(u, mid(u) + spread * rng.range(-1, 1));
            if (q.vis < 0.07) continue;
            dotAt(ink, rng, q.p, rng.range(0.9, 1.35) * press);
          }
        }
        // The cuts: three to eight units long, with paper between them.
        let u = uA + rng.range(0, 5) / Lp;
        while (u < uB - 3 / Lp) {
          const len = rng.range(3, 8) / Lp;
          const u1 = Math.min(uB, u + len);
          const side = b.half * rng.range(-0.3, 0.3);
          const pts: Pt[] = [];
          let seen = true;
          for (let j = 0; j <= 3; j++) {
            const uu = lerp(u, u1, j / 3);
            const q = topS(uu, mid(uu) + side);
            if (q.vis < 0.07) seen = false;
            pts.push(q.p);
          }
          if (seen) {
            lensFit(ink, pts, rng.range(1.25, 1.9) * press, rng.range(-0.3, 0.3));
          }
          u = u1 + rng.range(2.5, 7) / Lp;
        }
      }
    };

    const hatchTop = (): void => {
      const col = sp.colour;
      const mer = MERIDIAN[col];
      if (mer && !(col === 'bone' && striped)) {
        // Between its stripes a madder cap is cut closer, so the zones read
        // as dark against the bare bands.
        meridians(
          striped && col === 'madder'
            ? { ...mer, gap: mer.gap * 0.8, w0: mer.w0 * 1.12 }
            : mer,
          col === 'madder' && !striped
        );
      }
      if (col === 'ochre') dashes();
      if (col === 'bone' && striped) streaks();
      // Stipple: the whole of bone's tone, and a soft edge to the highlight
      // of the others.
      const bone = col === 'bone';
      const edge =
        col === 'ochre' ? cutDash : mer && col === 'madder' ? cutOf(mer) + shy : -1;
      const n = Math.round(R * R * (bone ? 0.62 * (view === -1 ? 0.72 : 1) : edge > 0 ? 0.14 : 0));
      for (let i = 0; i < n; i++) {
        const q = topS(Math.sqrt(rng.next()) * 0.95 + 0.01, rng.next() * TAU);
        if (q.vis < 0.05 || rng.next() > q.vis * 1.6) continue;
        let want: number;
        if (bone) {
          want = (0.06 + smooth(0.24, 1, q.dark) * 0.85) * (view === -1 ? 1.5 : 1);
          if (striped) want *= 0.55;
        } else {
          if (reserve && inBand(q.u, q.phi) > 0) continue;
          want = smooth(0.06, 0.0, Math.abs(q.dark - edge + 0.02)) * 0.6;
        }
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
        { button: 9, dome: 10, flat: 8, funnel: 7, bell: 9 }[shape] *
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
          rng.range(3.0, 4.7) * (rng.next() < 0.3 ? 1.45 : 1) * big * (view === -1 ? 1.55 : 1);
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
        const e3 = rng.range(0.03, 0.12);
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
      // Shaggy scales: white tongues with a dark tip, big and loose at the
      // crown, small and crowded toward the margin, never in rows.
      const uLo = Math.max(view === -1 ? 0.34 : 0.06, visFrom() - 0.02);
      const k = { button: 0.8, dome: 1, flat: 0.84, funnel: 1.12, bell: 0.88 }[
        shape
      ];
      const dashed = sp.colour === 'ochre';
      type Scale = { u: number; phi: number; s: number; p: Pt };
      const list: Scale[] = [];
      for (let tries = 0; tries < 1100 && list.length < 64; tries++) {
        const u = lerp(uLo, 0.94, rng.next() ** 0.75);
        const phi = rng.next() * TAU;
        const q = topS(u, phi);
        if (q.vis < 0.1) continue;
        const s =
          lerp(5.9, 2.7, smooth(uLo, 0.94, u) ** 0.8) * k * rng.range(0.72, 1.28);
        if (
          list.some(
            (o) => dist(o.p, q.p) < (o.s + s) * rng.range(1.0, 1.3) * (dashed ? 1.25 : 1)
          )
        ) {
          continue;
        }
        list.push({ u, phi, s, p: q.p });
      }
      ink.layer();
      const drawn: { pts: Pt[]; f: (x: number, y: number) => Pt; s: number }[] =
        [];
      for (const sc of list) {
        const f = local(sc.u, sc.phi);
        const point = rng.range(0.95, 1.8);
        const skew = rng.gauss() * 0.26;
        const lop = rng.range(0.72, 1.22);
        const long = rng.range(0.85, 1.3);
        const pts: Pt[] = [];
        for (let j = 0; j <= 8; j++) {
          const a = j / 4 - 1;
          pts.push(
            f(
              (a + skew * (1 - Math.abs(a))) * sc.s * 0.9 * (a < 0 ? lop : 1),
              sc.s *
                long *
                (0.8 - (a < 0 ? 1.45 : 1.45 * lop) * Math.abs(a) ** point)
            )
          );
        }
        // The tongue is closed by a rounded top so the white reads as a flap.
        const topA = at(pts, 0);
        const topB = at(pts, 8);
        const crown = f(
          skew * sc.s * 0.3,
          -sc.s * long * rng.range(1.0, 1.25) * (dashed ? 0.35 : 1)
        );
        white(ink, [...pts, mix(topB, crown, 0.7), mix(topA, crown, 0.7)]);
        drawn.push({ pts, f, s: sc.s });
      }
      const pale = sp.colour === 'bone';
      for (const d of drawn) {
        const wmax =
          rng.range(0.34, 0.46) * d.s * press * (pale ? 0.82 : dashed ? 1.25 : 1) +
          0.25;
        const lean2 = rng.range(-0.25, 0.25);
        ribbon(ink, d.pts, (s, total) => {
          const t = clamp(s / total + lean2 * Math.sin((Math.PI * s) / total));
          return wmax * (0.1 + 0.9 * Math.sin(Math.PI * t) ** 2.2);
        });
        const ticks = pale
          ? rng.next() < 0.25
            ? 1
            : 0
          : dashed
            ? rng.int(2)
            : 1 + rng.int(2);
        for (let j = 0; j < ticks; j++) {
          const x = d.s * rng.range(-0.4, 0.45);
          const y0 = d.s * (0.8 - 1.4 * Math.abs(x / (d.s * 0.9)) ** 1.3) + 0.8;
          const len = rng.range(1.2, 0.6 * d.s + 0.8);
          line(
            ink,
            [d.f(x, y0), d.f(x + rng.gauss() * 0.3, y0 + len)],
            rng.range(0.38, 0.55) * press
          );
        }
      }
    };

    const marks = (): void => {
      if (sp.marks === 'spotted') spots();
      else if (sp.marks === 'scaly') scales();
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
      if (!pale) {
        // Dark gills, as under the other caps: the wall is a black ground
        // and the gaps between the gills are cut out of it as white lines.
        fill(ink, outline);
        ink.layer();
      }
      const g = pale ? 3.0 : 3.7;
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
        if (pale) {
          const pts: Pt[] = [];
          for (let u = rng.range(0.925, 0.95); u >= uEnd; u -= 0.045) {
            const q = outS(u, phi);
            if (q.vis < 0.04) break;
            pts.push(q.p);
          }
          if (pts.length >= 2) {
            if (rng.next() < 0.3) {
              lensFit(ink, pts, rng.range(0.6, 0.85) * press, -0.3);
            } else {
              line(ink, pts, rng.range(0.3, 0.46) * press);
            }
          }
        } else {
          const uTop = 0.97;
          const half = dphi * rng.range(0.1, 0.18);
          const left: Pt[] = [];
          const right: Pt[] = [];
          for (let k = 0; k <= 5; k++) {
            const u = lerp(uTop, uEnd, k / 5);
            if (outS(u, phi).vis < 0.04) break;
            const h = half * (1 - k / 5);
            left.push(proj(outSurf ? outSurf(u, phi - h) : [0, 0, 0]));
            right.push(proj(outSurf ? outSurf(u, phi + h) : [0, 0, 0]));
          }
          if (left.length >= 2) white(ink, [...left, ...right.reverse()]);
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
