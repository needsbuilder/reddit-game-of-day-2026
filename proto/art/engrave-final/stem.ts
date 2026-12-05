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
  const style = rng.int(60);
  const sign = rng.next() < 0.5 ? -1 : 1;
  if (kind === 'slender') {
    // Never two ruled lines: it thickens downward, bows a little, and ends
    // either plain, in a small bulb, or flared where it enters the cap.
    const st = style % 3;
    const w0 = rng.range(3.9, 5.0);
    const taper = rng.range(0.16, 0.42);
    const bulb = st === 1 ? rng.range(0.35, 0.7) : 0;
    const flare = st === 2 ? rng.range(0.28, 0.5) : rng.range(0.06, 0.18);
    const drift = rng.range(-6, 6);
    const bow = sign * rng.range(2, 6.5);
    const amp = rng.range(0.7, 2);
    return {
      kind,
      w0,
      w: (s) =>
        w0 *
        (1 +
          flare * (1 - s) ** 5 +
          taper * s ** 1.5 +
          bulb * Math.exp(-(((s - 0.94) / 0.07) ** 2))),
      dx: (s) =>
        drift * s +
        bow * 4 * s * (1 - s) +
        amp * (Math.sin(Math.PI * k * s + psi) - Math.sin(psi)),
    };
  }
  if (kind === 'stout') {
    // Four builds: a club, a barrel, a column on an abrupt bulb, and a
    // stocky peg that narrows downward.
    const st = style % 4;
    const w0 = Math.min(rng.range(12.5, 16.5), R * 0.44) * (st === 3 ? 0.88 : 1);
    const drift = rng.range(-4, 4);
    const p1 = rng.next();
    const p2 = rng.next();
    const build = (s: number): number => {
      if (st === 0) {
        return (
          (0.84 + lerp(0.5, 0.85, p1) * smooth(0.02, 0.9, s) ** 1.25) *
          (1 - 0.2 * smooth(0.9, 1, s))
        );
      }
      if (st === 1) {
        const c = lerp(0.56, 0.78, p2);
        return (
          (0.8 +
            0.2 * smooth(0, 0.3, s) +
            lerp(0.3, 0.55, p1) * Math.exp(-(((s - c) / 0.27) ** 2))) *
          (1 - 0.3 * smooth(0.88, 1, s))
        );
      }
      if (st === 2) {
        const a = lerp(0.56, 0.66, p2);
        return (
          (0.92 +
            0.1 * s +
            lerp(0.4, 0.66, p1) * smooth(a, a + 0.2, s) ** 1.3) *
          (1 - 0.45 * smooth(0.84, 1, s) ** 1.6)
        );
      }
      return (
        (1.12 - lerp(0.2, 0.34, p1) * s ** 1.4) *
        (1 + 0.1 * (1 - s) ** 4) *
        (1 - 0.25 * smooth(0.9, 1, s))
      );
    };
    return {
      kind,
      w0,
      w: (s) => w0 * build(s),
      dx: (s) =>
        drift * s + 1.2 * (Math.sin(Math.PI * k * s + psi) - Math.sin(psi)),
    };
  }
  // Crooked: five ways for a stem to have grown round something.
  const st = style % 5;
  const w0 = rng.range(6.0, 7.8);
  const p1 = rng.next();
  const p2 = rng.next();
  let delta: number;
  let where: number;
  let bend: (s: number) => number;
  if (st === 0) {
    const a = lerp(0.18, 0.42, p1);
    const b = a + lerp(0.3, 0.4, p2);
    bend = (s) => smooth(a, b, s);
    delta = rng.range(22, 30);
    where = (a + b) / 2;
  } else if (st === 1) {
    const knee = lerp(0.36, 0.64, p1);
    bend = (s) => 1 - Math.sqrt((s - knee) ** 2 + 0.004) / knee + 0.35 * s;
    delta = rng.range(15, 21);
    where = knee;
  } else if (st === 2) {
    bend = (s) => Math.sin(Math.PI * clamp(s * 1.06)) ** 0.9;
    delta = rng.range(15, 21);
    where = 0.5;
  } else if (st === 3) {
    const a = lerp(0.4, 0.55, p1);
    bend = (s) => Math.max(0, (s - a) / (1 - a)) ** 2;
    delta = rng.range(20, 28);
    where = 0.86;
  } else {
    const f = lerp(0.84, 0.98, p1);
    bend = (s) => Math.sin(6.283 * s * f);
    delta = rng.range(9, 13);
    where = 0.25 / f;
  }
  const b0 = bend(0);
  return {
    kind,
    w0,
    w: (s) =>
      w0 *
      (1 +
        0.1 * (1 - s) ** 5 +
        0.26 * s ** 2.5 +
        0.15 * Math.exp(-(((s - where) / 0.12) ** 2))),
    dx: (s) =>
      sign * delta * (bend(s) - b0) +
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
  const stout = plan.kind === 'stout';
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
  const slow = stout ? 0.07 : 0.03;
  const L: Pt[] = [];
  const Rt: Pt[] = [];
  for (let i = 0; i <= N; i++) {
    const s = i / N;
    const nr = rightOf(i);
    const w = W(i);
    const wl =
      w * (1 + 0.07 * nL(s * 5) + slow * nL(s * 2.1 + 9)) + 0.35 * nL(s * 11 + 3);
    const wr =
      w * (1 + 0.07 * nR(s * 5) + slow * nR(s * 2.1 + 9)) + 0.35 * nR(s * 11 + 3);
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

  // The lit edge is a hair line that lifts; the shadow edge is cut deep.
  contour(ink, rng, L, {
    w: 0.78 * press,
    out: 1,
    gaps: 0.8,
    over: 0.8,
    wob: 0.4,
    shade: 0.45,
  });
  contour(ink, rng, Rt, {
    w: 1.12 * press,
    out: -1,
    gaps: 0.05,
    over: 0.8,
    wob: 0.4,
    shade: 0.45,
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

  // --- the ring is planned first, because it throws a shadow down the stem ---
  let ringFrom = -1;
  let ringTo = -1;
  let drawRing: (() => void) | null = null;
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
    const arcK = o.view * o.sa * 0.5;
    const attachY = (f: number): number =>
      -arcK * a * Math.sqrt(Math.max(0, 1 - f * f));
    const kinds = o.view === 1 ? [0, 0, 1, 2, 3] : [0, 0, 2, 3];
    const kind = at(kinds, rng.int(kinds.length));
    const ry = (i / N) * len;
    // A thick stem carries a proportionally wider ring.
    const big = 1 + Math.max(0, w - 6) * 0.03;

    /** A membrane hanging from the stem. Returns how far down it reaches. */
    const frill = (
      y0: number,
      hL: number,
      hR: number,
      bL: number,
      bR: number,
      pe: number,
      ragged: number
    ): (() => void) => {
      const minor = Math.min(5.5, o.sa * 0.42 * (bL + bR));
      const scN = rng.range(5, 9);
      const scP = rng.next() * 6;
      const scA = rng.range(0.3, 0.9) * (1 + 0.7 * ragged);
      const tornAt = ragged > 0 || rng.next() < 0.3 ? rng.range(-0.7, 0.7) : 9;
      const tornD = rng.range(1.8, 3.6);
      const flapAt = ragged > 0 ? rng.range(-0.75, 0.75) : 9;
      const flapD = rng.range(3, 6.5);
      const span = (f: number): number => (f + 1) / 2;
      const hemX = (f: number): number => lerp(-bL, bR, span(f));
      const fall = (f: number): number => y0 + lerp(hL, hR, span(f));
      const ell = (f: number): number =>
        minor * Math.sqrt(Math.max(0, 1 - f * f));
      // Seen from below the near hem rides up and the far one hangs under
      // it; seen from above there is only the near hem, sagging.
      const nearY = (f: number): number =>
        fall(f) -
        o.view * ell(f) +
        scA * Math.sin(f * scN + scP) * (1 - 0.3 * f * f) -
        tornD * Math.max(0, 1 - Math.abs(f - tornAt) / 0.14) +
        flapD * Math.max(0, 1 - Math.abs(f - flapAt) / 0.22) ** 1.5;
      const farY = (f: number): number => fall(f) + ell(f);
      const attach: Pt[] = [];
      for (let k = 0; k <= 8; k++) {
        const f = k / 4 - 1;
        attach.push(P(a * f, y0 + attachY(f)));
      }
      const side = (sg: 1 | -1): Pt[] => {
        const b = sg === 1 ? bR : bL;
        const yEnd = nearY(sg);
        const pts: Pt[] = [];
        for (let k = 0; k <= 7; k++) {
          const q = k / 7;
          pts.push(P(sg * (a + (b - a) * q ** pe), lerp(y0, yEnd, q ** (pe < 1 ? 1.5 : 1))));
        }
        return pts;
      };
      const sideR = side(1);
      const sideL = side(-1);
      const hem: Pt[] = [];
      for (let k = 0; k <= 18; k++) {
        const f = 1 - k / 9;
        hem.push(P(hemX(f), nearY(f)));
      }
      const wHem = rng.range(0.95, 1.2);
      const pleats = 4 + rng.int(4);
      const inner = o.view === 1 && minor > 1.7;
      return (): void => {
        ink.layer();
        white(ink, [...attach, ...sideR, ...hem, ...[...sideL].reverse()]);
        if (inner) {
          // Under the skirt: the far wall, in shadow, either side of the stem.
          for (const sg of [-1, 1] as const) {
            const fEdge = ((sg * (w + 0.8) + bL) / (bL + bR)) * 2 - 1;
            const far: Pt[] = [];
            for (let k = 0; k <= 6; k++) {
              const f = lerp(sg, fEdge, k / 6);
              far.push(P(hemX(f), farY(f)));
            }
            contour(ink, rng, far, {
              w: 0.8 * press,
              out: 0,
              wob: 0.2,
              step: 1.6,
              tin: 1.5,
              tout: 2,
            });
            for (
              let f = sg * 0.94;
              sg * f > sg * fEdge + 0.04;
              f -= (sg * rng.range(1.3, 2)) / ((bL + bR) / 2)
            ) {
              const y1 = farY(f) - 0.5;
              const y2 = nearY(f) + 0.7;
              if (y1 - y2 < 0.9) continue;
              line(
                ink,
                [P(hemX(f), y2), P(hemX(f) + rng.gauss() * 0.15, y1)],
                rng.range(0.7, 1.0) * press
              );
            }
          }
        }
        contour(ink, rng, hem, {
          w: wHem * press,
          out: -1,
          gaps: 0.2,
          over: 0.6,
          wob: 0.3,
          step: 1.8,
          shade: 0.4,
        });
        contour(ink, rng, sideR, {
          w: 1.05 * press,
          out: 0,
          over: 0.8,
          wob: 0.25,
          step: 1.8,
        });
        contour(ink, rng, sideL, {
          w: 0.6 * press,
          out: 0,
          over: 0.8,
          wob: 0.25,
          step: 1.8,
          gaps: 0.5,
          anyGap: true,
        });
        if (rng.next() < 0.6) {
          contour(ink, rng, attach, {
            w: 0.5 * press,
            out: 0,
            gaps: 0.6,
            anyGap: true,
            wob: 0.2,
            step: 1.8,
          });
        }
        for (let k = 0; k < pleats; k++) {
          const f = lerp(-0.86, 0.9, (k + rng.next()) / pleats);
          const fh = clamp(f + rng.gauss() * 0.05, -0.95, 0.95);
          const x0 = a * f * 0.96;
          const ya = y0 + attachY(f) + 0.4;
          const x1 = hemX(fh);
          const yb = nearY(fh) - rng.range(0.5, 1.5);
          if (yb - ya < 2) continue;
          const from = rng.range(0, 0.35);
          const along = (q: number): Pt =>
            P(lerp(x0, x1, q ** pe) + rng.gauss() * 0.15, lerp(ya, yb, q));
          const pa = along(from);
          const pm = along((from + 1) / 2);
          const pb = along(1);
          if (f > 0.1 || rng.next() < 0.35) {
            lensFit(ink, [pa, pm, pb], rng.range(0.55, 0.9) * press, 0.3);
          } else {
            curve(ink, pa, pm, pb, rng.range(0.3, 0.42) * press);
          }
        }
      };
    };

    if (kind === 0) {
      // A long thin skirt, hugging the stem before it swings out.
      const hL = rng.range(12, 18);
      const hR = hL + rng.range(-3, 3);
      const d = frill(
        0,
        hL,
        hR,
        a + big * rng.range(7, 10.5),
        a + big * rng.range(7, 10.5),
        rng.range(1.3, 1.9),
        0
      );
      drawRing = d;
      ringFrom = ry;
      ringTo = ry + Math.max(hL, hR);
    } else if (kind === 2) {
      // A narrow torn band, one flap hanging longer than the rest.
      const hL = rng.range(6.5, 9.5);
      const hR = hL + rng.range(-1.5, 1.5);
      const d = frill(
        0,
        hL,
        hR,
        a + big * rng.range(7.5, 10.5),
        a + big * rng.range(7.5, 10.5),
        rng.range(0.5, 0.8),
        1
      );
      drawRing = d;
      ringFrom = ry;
      ringTo = ry + Math.max(hL, hR) + 2;
    } else if (kind === 3) {
      // A double ring: a small collar over a wider flounce.
      const h1 = rng.range(4.2, 5.6);
      const h2 = rng.range(7.5, 10.5);
      const lower = frill(
        h1 - 1,
        h2,
        h2 + rng.range(-1.5, 1.5),
        a + big * rng.range(8, 11),
        a + big * rng.range(8, 11),
        rng.range(0.6, 0.85),
        0
      );
      const upper = frill(
        0,
        h1,
        h1 + rng.range(-0.8, 0.8),
        a + big * rng.range(4.4, 6),
        a + big * rng.range(4.4, 6),
        rng.range(0.55, 0.7),
        0
      );
      drawRing = (): void => {
        lower();
        upper();
      };
      ringFrom = ry;
      ringTo = ry + h1 + h2;
    } else {
      // A cuff flaring upward, like a little cup the stem stands in.
      const h = rng.range(7.5, 11);
      const bL = a + big * rng.range(7.5, 10.5);
      const bR = a + big * rng.range(7.5, 10.5);
      const minor = Math.max(1.8, Math.min(5.5, o.sa * 0.42 * (bL + bR)));
      const wvN = rng.range(4, 8);
      const wvP = rng.next() * 6;
      const wvA = rng.range(0.3, 0.9);
      const dipAt = rng.next() < 0.4 ? rng.range(-0.6, 0.6) : 9;
      const rimX = (f: number): number => lerp(-bL, bR, (f + 1) / 2);
      const rimY = (f: number): number =>
        -minor * Math.sqrt(Math.max(0, 1 - f * f)) +
        wvA * Math.sin(f * wvN + wvP) * (1 - f * f) +
        2.2 * Math.max(0, 1 - Math.abs(f - dipAt) / 0.15);
      const rim: Pt[] = [];
      for (let k = 0; k <= 18; k++) {
        const f = k / 9 - 1;
        rim.push(P(rimX(f), rimY(f)));
      }
      const side = (sg: 1 | -1): Pt[] => {
        const b = sg === 1 ? bR : bL;
        const pts: Pt[] = [];
        for (let k = 0; k <= 6; k++) {
          const q = k / 6;
          pts.push(P(sg * (a + (b - a) * (1 - q) ** 1.6), h * q));
        }
        return pts;
      };
      const sideR = side(1);
      const sideL = side(-1);
      const foot: Pt[] = [];
      for (let k = 0; k <= 8; k++) {
        const f = 1 - k / 4;
        foot.push(P(a * f, h + attachY(f)));
      }
      const pleats = 4 + rng.int(4);
      drawRing = (): void => {
        ink.layer();
        white(ink, [...rim, ...sideR, ...foot, ...[...sideL].reverse()]);
        contour(ink, rng, rim, {
          w: 1.0 * press,
          out: -1,
          gaps: 0.25,
          over: 0.7,
          wob: 0.3,
          step: 1.8,
          shade: 0.35,
        });
        contour(ink, rng, sideR, {
          w: 1.1 * press,
          out: 0,
          over: 0.6,
          wob: 0.25,
          step: 1.8,
        });
        contour(ink, rng, sideL, {
          w: 0.62 * press,
          out: 0,
          over: 0.6,
          wob: 0.25,
          step: 1.8,
        });
        for (let k = 0; k < pleats; k++) {
          const f = lerp(-0.8, 0.9, (k + rng.next()) / pleats);
          const pa = P(rimX(f), rimY(f) + rng.range(0.8, 2));
          const pb = P(a * f * 0.92, h + attachY(f) - rng.range(0.2, 1.2));
          const pm = add(mix(pa, pb, 0.5), [rng.gauss() * 0.3, 0.5]);
          if (f > 0.05 || rng.next() < 0.3) {
            lensFit(ink, [pa, pm, pb], rng.range(0.55, 0.9) * press, -0.3);
          } else {
            curve(ink, pa, pm, pb, rng.range(0.3, 0.42) * press);
          }
        }
      };
      ringFrom = ry - minor;
      ringTo = ry + h;
    }
  }

  // --- shading: one course of strokes that wrap round the stem ---------------
  // They begin somewhere in the half-tone and swell toward the shadow edge.
  // Under the cap, and again under the ring, they reach right across.
  const cast = Math.min(len * 0.26, 12 + plan.w0 * 0.55);
  const curl = (s: number): number => lerp(o.view * o.sa, -0.32, s);
  const edgeN = noiseOf(rng);
  const patch = noiseOf(rng);
  {
    let y = rng.range(0.8, 1.8);
    let bundle = 3 + rng.int(5);
    while (y < len - 4) {
      const s = y / len;
      const underCap = smooth(cast, cast * 0.3, y);
      const underRing =
        ringTo > 0 && y > ringTo ? smooth(9, 0, y - ringTo) * 0.85 : 0;
      const d = Math.max(underCap, underRing);
      const gap = lerp(stout ? 2.7 : 2.1, 1.6, d) * rng.range(0.82, 1.22);
      const hidden = y > ringFrom + 1 && y < ringTo - 1;
      const quiet = d < 0.15 && patch(y / 12) < -0.3;
      // A thin stem is shaded mostly along its length (below); across it
      // only where a shadow falls.
      const sparse = !stout && d < 0.2 && rng.next() < 0.72;
      if (!hidden && !quiet && !sparse && rng.next() > 0.06) {
        const f0 = clamp(
          lerp(0.24 + 0.26 * edgeN(y / 15), -0.8, d ** 1.2) + rng.gauss() * 0.08,
          -0.85,
          0.82
        );
        const slope = rng.gauss() * 0.06;
        const pts: Pt[] = [];
        for (let j = 0; j <= 5; j++) {
          const f = lerp(f0, 0.97, j / 5);
          pts.push(pointAt(y + (f - f0) * plan.w(s) * slope, f, curl(s)));
        }
        lensFit(
          ink,
          pts,
          lerp(0.68, 1.0, d) * rng.range(0.82, 1.2) * press,
          0.4
        );
      }
      y += gap;
      if (--bundle <= 0) {
        bundle = 3 + rng.int(5);
        if (d < 0.3) y += gap * rng.range(0.4, 1.1);
      }
    }
    // Only in the deepest shadow, a second course laid over the first at a
    // shallow angle.
    for (let y2 = rng.range(1.5, 3); y2 < cast * 0.6; y2 += rng.range(2.3, 3.4)) {
      const f0 = rng.range(-0.1, 0.4);
      const fall = plan.w(0) * rng.range(0.3, 0.42);
      const pts: Pt[] = [];
      for (let j = 0; j <= 4; j++) {
        const f = lerp(f0, 0.96, j / 4);
        pts.push(pointAt(y2 + (f - f0) * fall, f, curl(0)));
      }
      lensFit(ink, pts, rng.range(0.5, 0.72) * press, 0.3);
    }
  }
  if (!stout) {
    // The shadow side of a thin stem: a broken line or two run beside the
    // contour, never crossing the strokes above.
    const lanes = [rng.range(0.52, 0.7), rng.range(0.18, 0.36)];
    for (let k = 0; k < lanes.length; k++) {
      const f = at(lanes, k);
      const wander = noiseOf(rng);
      let y = cast * rng.range(0.75, 1.1) + k * rng.range(2, 9);
      while (y < len - 6) {
        const l = rng.range(8, 22) * (k === 0 ? 1 : 0.7);
        const y1 = Math.min(len - 4, y + l);
        const hidden = y1 > ringFrom && y < ringTo + 7;
        if (!hidden && y1 - y > 3.5) {
          const fa = (yy: number): number => f + 0.06 * wander(yy / 11);
          lensFit(
            ink,
            [
              pointAt(y, fa(y), 0),
              pointAt(lerp(y, y1, 0.33), fa(lerp(y, y1, 0.33)), 0),
              pointAt(lerp(y, y1, 0.67), fa(lerp(y, y1, 0.67)), 0),
              pointAt(y1, fa(y1), 0),
            ],
            (k === 0 ? rng.range(0.6, 0.9) : rng.range(0.4, 0.6)) * press
          );
        }
        y = y1 + rng.range(2, 9) * (k === 0 ? 1 : 2.2);
      }
    }
  }
  // Down the lit side: a few fibres on some stems, flecks on all of them.
  if (rng.next() < 0.6) {
    const nf = clamp(Math.round(plan.w0 / 3.2) + 1, 2, 5);
    for (let k = 0; k < nf; k++) {
      const f = lerp(-0.82, 0.22, (k + rng.range(0.15, 0.85)) / nf);
      const wander = noiseOf(rng);
      let y = cast * rng.range(0.9, 1.6);
      while (y < len - 7) {
        const l = rng.range(6, 18);
        const y1 = Math.min(len - 5, y + l);
        const hidden = y1 > ringFrom && y < ringTo;
        if (!hidden && y1 - y > 3) {
          const fa = (yy: number): number => f + 0.07 * wander(yy / 13);
          lensFit(
            ink,
            [
              pointAt(y, fa(y), 0),
              pointAt((y + y1) / 2, fa((y + y1) / 2), 0),
              pointAt(y1, fa(y1), 0),
            ],
            rng.range(0.36, 0.56) * press
          );
        }
        y = y1 + rng.range(3, 13);
      }
    }
  }
  for (let y = cast + rng.range(4, 14); y < len - 8; y += rng.range(7, 19)) {
    const f = rng.range(-0.9, -0.3);
    const l = rng.range(2, 5);
    lensFit(
      ink,
      [
        pointAt(y, f, 0),
        pointAt(y + l / 2, f + rng.gauss() * 0.04, 0),
        pointAt(y + l, f, 0),
      ],
      rng.range(0.4, 0.6) * press
    );
  }

  if (drawRing) drawRing();
  return { base: cN, w: wN };
};

/** The ground mark: five ways of seating a figure on the page. */
export const drawGround = (
  ink: Ink,
  rng: Rng,
  end: StemEnd,
  press: number
): void => {
  const [bx, yb] = end.base;
  const w = end.w;
  const pick = rng.next();
  const style =
    pick < 0.27 ? 0 : pick < 0.47 ? 1 : pick < 0.65 ? 2 : pick < 0.82 ? 3 : 4;
  const litter = rng.int(5);
  const xl = bx - w - rng.range(9, 19);
  const xr = bx + w + rng.range(12, 26);
  const n1 = noiseOf(rng);
  const hump = style === 3 ? rng.range(4, 5.5) : rng.range(2.2, 3.4);
  const moundY = (x: number): number => {
    const f = (x - bx) / (w + 7);
    return yb - hump * Math.exp(-f * f * 0.55) + 1.3 + 1.0 * n1(x / 5.5);
  };
  const lineOf = (x0: number, x1: number): Pt[] => {
    const pts: Pt[] = [];
    const n = Math.max(6, Math.round((x1 - x0) / 2.4));
    for (let k = 0; k <= n; k++) {
      const x = lerp(x0, x1, k / n);
      pts.push([x, moundY(x)]);
    }
    return pts;
  };
  // The foot of the stem always disappears behind a little rise of earth.
  const hide = lineOf(bx - w - 5, bx + w + 5);
  ink.layer();
  white(ink, [...hide, [bx + w + 5, yb + 4.5], [bx - w - 5, yb + 4.5]]);

  /** Level strokes of earth and cast shadow, thinning toward the edges. */
  const earth = (rows: number, spread: number): void => {
    for (let r = 0; r < rows; r++) {
      const depth = (r + rng.range(0.1, 0.9)) / rows;
      const y = yb + 1.5 + depth * (2.5 + rows);
      const reachL =
        (bx - xl + 4) * (1 - 0.75 * depth) * rng.range(0.7, 1.1) * spread;
      const reachR =
        (xr - bx + 14) * (1 - 0.55 * depth) * rng.range(0.8, 1.15) * spread;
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
  };

  const grass = (tufts: number, tall: number): void => {
    for (let tf = 0; tf < tufts; tf++) {
      const side = rng.next() < 0.5 ? -1 : 1;
      const x0 = bx + side * (w > 9 ? w + rng.range(-1, 11) : rng.range(w * 0.5, w + 13));
      const blades = 3 + rng.int(5);
      const fan = rng.range(0.25, 0.6);
      for (let k = 0; k < blades; k++) {
        const x = x0 + rng.gauss() * 2.2;
        const root: Pt = [x, moundY(x) + 1.4];
        const h = rng.range(8, 28) * tall;
        const ang =
          (k / Math.max(1, blades - 1) - 0.5) * 2 * fan + rng.gauss() * 0.12;
        const droop =
          rng.next() < 0.25 ? rng.range(0.5, 1.1) : rng.range(0, 0.3);
        const pts: Pt[] = [root];
        for (let j = 1; j <= 6; j++) {
          const t = j / 6;
          const a2 = ang + Math.sign(ang || 1) * droop * t * t * 1.6;
          const prev = at(pts, j - 1);
          pts.push([
            prev[0] + Math.sin(a2) * (h / 6),
            prev[1] - Math.cos(a2) * (h / 6),
          ]);
        }
        lensFit(ink, pts, rng.range(1.0, 1.7) * press, -0.5);
      }
    }
  };

  const pebbles = (count: number): void => {
    for (let k = 0; k < count; k++) {
      const side = rng.next() < 0.5 ? -1 : 1;
      const x = bx + side * rng.range(w + 4, w + 17);
      const r = rng.range(1.9, 3.8);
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
  };

  const leaf = (): void => {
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
  };

  const threads = (): void => {
    const count = 4 + rng.int(4);
    for (let k = 0; k < count; k++) {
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
  };

  const crumbs = (count: number): void => {
    for (let k = 0; k < count; k++) {
      const x = lerp(xl, xr, rng.next());
      dotAt(ink, rng, [x, moundY(x) + rng.range(1.2, 6)], rng.range(0.5, 0.9));
    }
  };

  const soilLine = (x0: number, x1: number, gaps: number): void => {
    contour(ink, rng, lineOf(x0, x1), {
      w: 0.95 * press,
      out: -1,
      gaps,
      wob: 0.5,
      shade: 0.2,
      tin: 4,
      tout: 6,
    });
  };

  if (style === 2 || style === 3) {
    soilLine(bx - w - rng.range(3, 6), bx + w + rng.range(3, 7), 0.4);
  }
  if (style === 0) {
    // A patch of earth in level strokes, with something lying on it.
    soilLine(xl, xr, 1.6);
    earth(3 + rng.int(3), 1);
    if (litter === 0) grass(2 + rng.int(2), 1);
    else if (litter === 1) {
      pebbles(2 + rng.int(3));
      crumbs(14);
    } else if (litter === 2) leaf();
    else if (litter === 3) crumbs(9);
  } else if (style === 1) {
    // Hardly more than a line: longer on one side, a tick or two beneath.
    const longL = rng.next() < 0.5;
    soilLine(
      xl - (longL ? rng.range(6, 16) : -4),
      xr + (longL ? -4 : rng.range(4, 12)),
      1.1
    );
    const ticks = 2 + rng.int(3);
    for (let k = 0; k < ticks; k++) {
      const x = bx + rng.range(-w, w + 12);
      const l = rng.range(5, 13);
      const y = yb + rng.range(2.2, 4.6);
      lensFit(
        ink,
        [
          [x, y],
          [x + l / 2, y + rng.gauss() * 0.25],
          [x + l, y + rng.gauss() * 0.3],
        ],
        rng.range(0.6, 0.95) * press
      );
    }
    if (litter === 0) pebbles(1);
    else if (litter === 1) grass(1, 0.6);
  } else if (style === 2) {
    // Only grass, and the shadow under it.
    grass(2 + rng.int(3), rng.range(0.85, 1.15));
    earth(2, 0.55);
  } else if (style === 3) {
    // A hummock of moss.
    const tufts = 30 + rng.int(16);
    for (let k = 0; k < tufts; k++) {
      const x = lerp(xl + 2, xr - 2, rng.next());
      const y = moundY(x) + rng.range(-0.6, 3.2);
      const a = rng.range(-0.9, 0.9);
      const l = rng.range(2.0, 4.6);
      const tip: Pt = [x + Math.sin(a) * l, y - Math.cos(a) * l];
      lensFit(
        ink,
        [
          [x, y],
          [x + Math.sin(a) * l * 0.3 + rng.gauss() * 0.3, y - l * 0.55],
          tip,
        ],
        rng.range(0.6, 1.0) * press,
        -0.4
      );
    }
    earth(2 + rng.int(2), 0.8);
  } else {
    // Lifted specimen: a short line under the foot, its shadow in slanted
    // strokes, threads of mycelium and crumbs of soil still on it.
    soilLine(bx - w - rng.range(3, 7), bx + w + rng.range(3, 8), 0.5);
    const rows = 5 + rng.int(4);
    const slant = rng.range(0.28, 0.5);
    for (let k = 0; k < rows; k++) {
      const t = (k + rng.range(0, 0.6)) / rows;
      const x = bx - w * 0.3 + t * (w + rng.range(16, 26));
      const l = rng.range(4.5, 8.5) * (1 - 0.5 * t);
      const y = yb + 1.6 + rng.range(0, 1.2);
      lensFit(
        ink,
        [
          [x, y],
          [x + l * 0.5, y + l * 0.5 * slant + rng.gauss() * 0.15],
          [x + l, y + l * slant],
        ],
        rng.range(0.6, 1.0) * (1 - 0.3 * t) * press,
        -0.2
      );
    }
    threads();
    if (litter < 3) crumbs(8);
  }
};
