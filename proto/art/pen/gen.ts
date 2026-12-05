// Probably Edible - specimen generator, "pen" technique.
//
// Nothing here is a stroked path. Ink is filled, variable-width polygons built
// by pen.ts; colour is two or three translucent washes whose edges wander on
// their own, pushed through one small filter for granulation and a dried rim.
// See NOTES.md in this directory.

import { makeRng, type Rng } from '../../../src/shared/prng.ts';
import { species, type Species } from '../../../src/shared/species.ts';
import {
  type Pt,
  P,
  add,
  along,
  bbox,
  clamp,
  dist,
  hyp,
  inPoly,
  lerp,
  makeNoise,
  mix,
  mul,
  nth,
  off,
  outside,
  pathLen,
  perp,
  resample,
  rot,
  simplify,
  slice,
  spline,
  sub,
  tangent,
  unit,
} from './geom.ts';
import {
  type Ink,
  type Tone,
  blobD,
  bowed,
  contour,
  dot1,
  line,
  newInk,
  polyD,
  shadeWeight,
} from './pen.ts';

const TAU = Math.PI * 2;
const HALF = Math.PI / 2;

// --- palette -----------------------------------------------------------------
// Fills are chosen for how they look multiplied over cream paper. Lightness
// steps down bone > ochre > slate > madder so the four survive without hue.

type Pal = {
  light: string;
  mid: string;
  deep: string;
  streak: string;
  spot: string;
  spotOp: number;
  inkOnCap: Tone;
};

const PALS: Record<Species['colour'], Pal> = {
  bone: {
    light: '#f7eedb',
    mid: '#e9dcc0',
    deep: '#c2b294',
    streak: '#8d7250',
    spot: '#b48f62',
    spotOp: 0.7,
    inkOnCap: 'mid',
  },
  ochre: {
    light: '#edc260',
    mid: '#d0952a',
    deep: '#9c6717',
    streak: '#754613',
    spot: '#fffaf0',
    spotOp: 0.96,
    inkOnCap: 'mid',
  },
  madder: {
    light: '#cf7b90',
    mid: '#a43a5a',
    deep: '#71213f',
    streak: '#4f152d',
    spot: '#fbf5e6',
    spotOp: 0.92,
    inkOnCap: 'dark',
  },
  slate: {
    light: '#aebdd0',
    mid: '#788ca8',
    deep: '#4e5e7a',
    streak: '#2e3a51',
    spot: '#fbf5e6',
    spotOp: 0.92,
    inkOnCap: 'dark',
  },
};

const UNDER = {
  'pale gills': { fill: '#e2d2b2', op: 0.42 },
  'dark gills': { fill: '#5e443c', op: 0.8 },
  pores: { fill: '#b9aa6c', op: 0.55 },
} as const;

const STEM_SHADE = '#b3a388';
const EARTH = '#8f8560';
const GRASS = '#7f8f4a';

// --- frames and skeleton -------------------------------------------------------

type Frame = { o: Pt; ux: Pt; uy: Pt };
const world = (f: Frame, x: number, y: number): Pt =>
  P(f.o.x + f.ux.x * x + f.uy.x * y, f.o.y + f.ux.y * x + f.uy.y * y);

type Ring = {
  left: Pt[];
  right: Pt[];
  hem: Pt[];
  collar: Pt[];
  poly: Pt[];
};

type Skel = {
  /** Stem centreline, top to base, with half-widths at the same samples. */
  centre: Pt[];
  hw: number[];
  stemL: Pt[];
  stemR: Pt[];
  f: Frame;
  R: number;
  e: number;
  /** Cap outline from the left margin over the top to the right margin. */
  top: Pt[];
  /** Funnel only: rim end down to the stem top. */
  flankL: Pt[];
  flankR: Pt[];
  ring: Ring | undefined;
};

type Half = readonly (readonly [number, number])[];

// Half-profiles, margin to apex, as (fraction of half-width, fraction of height).
// At least three constructions per cap shape.
const DOME: readonly { half: Half; h: readonly [number, number] }[] = [
  {
    half: [
      [1, 0],
      [1.035, 0.12],
      [0.98, 0.35],
      [0.86, 0.59],
      [0.66, 0.8],
      [0.4, 0.94],
      [0.15, 0.995],
      [0, 1],
    ],
    h: [0.86, 0.98],
  },
  {
    half: [
      [1, 0],
      [1.045, 0.16],
      [1.0, 0.44],
      [0.88, 0.7],
      [0.68, 0.88],
      [0.4, 0.97],
      [0.15, 1],
      [0, 1],
    ],
    h: [0.68, 0.78],
  },
  {
    half: [
      [1, 0],
      [1.03, 0.14],
      [0.96, 0.38],
      [0.8, 0.6],
      [0.56, 0.75],
      [0.32, 0.84],
      [0.15, 0.95],
      [0, 1],
    ],
    h: [0.74, 0.86],
  },
  {
    half: [
      [1, 0],
      [1.025, 0.1],
      [0.97, 0.3],
      [0.88, 0.52],
      [0.72, 0.74],
      [0.5, 0.9],
      [0.22, 0.985],
      [0, 1],
    ],
    h: [0.96, 1.06],
  },
];

const BUTTON: readonly {
  half: (rho: number) => Half;
  h: readonly [number, number];
}[] = [
  {
    half: (rho) => [
      [rho, 0],
      [0.9, 0.1],
      [1, 0.32],
      [0.97, 0.55],
      [0.84, 0.77],
      [0.6, 0.92],
      [0.3, 0.985],
      [0, 1],
    ],
    h: [1.36, 1.5],
  },
  {
    half: (rho) => [
      [rho, 0],
      [0.92, 0.09],
      [1, 0.27],
      [0.95, 0.5],
      [0.8, 0.72],
      [0.56, 0.89],
      [0.27, 0.98],
      [0, 1],
    ],
    h: [1.44, 1.56],
  },
  {
    half: (rho) => [
      [rho, 0],
      [0.93, 0.12],
      [1, 0.36],
      [0.96, 0.6],
      [0.82, 0.82],
      [0.56, 0.95],
      [0.26, 0.995],
      [0, 1],
    ],
    h: [1.12, 1.24],
  },
];

const FLAT: readonly { half: Half; h: readonly [number, number] }[] = [
  {
    half: [
      [1, 0],
      [1.02, 0.3],
      [0.985, 0.72],
      [0.9, 0.9],
      [0.6, 0.97],
      [0.3, 0.995],
      [0, 1],
    ],
    h: [0.32, 0.37],
  },
  {
    half: [
      [1, 0],
      [1.02, 0.3],
      [0.98, 0.76],
      [0.88, 0.97],
      [0.62, 1],
      [0.3, 0.9],
      [0, 0.84],
    ],
    h: [0.33, 0.38],
  },
  {
    half: [
      [1, 0],
      [1.02, 0.25],
      [0.98, 0.58],
      [0.88, 0.72],
      [0.6, 0.78],
      [0.3, 0.86],
      [0.12, 0.98],
      [0, 1],
    ],
    h: [0.36, 0.41],
  },
  {
    half: [
      [1, 0],
      [1.03, 0.34],
      [0.97, 0.8],
      [0.84, 0.94],
      [0.58, 0.9],
      [0.3, 0.97],
      [0, 1],
    ],
    h: [0.33, 0.38],
  },
];

const BELL: readonly { half: Half; h: readonly [number, number] }[] = [
  {
    half: [
      [1, 0],
      [0.9, 0.035],
      [0.75, 0.12],
      [0.65, 0.28],
      [0.59, 0.48],
      [0.49, 0.68],
      [0.33, 0.85],
      [0.15, 0.96],
      [0, 1],
    ],
    h: [1.62, 1.82],
  },
  {
    half: [
      [1, 0],
      [0.88, 0.04],
      [0.74, 0.14],
      [0.6, 0.34],
      [0.44, 0.56],
      [0.28, 0.76],
      [0.13, 0.92],
      [0.035, 0.985],
      [0, 1],
    ],
    h: [1.75, 2.0],
  },
  {
    half: [
      [1, 0],
      [0.9, 0.03],
      [0.79, 0.1],
      [0.73, 0.25],
      [0.69, 0.45],
      [0.6, 0.65],
      [0.42, 0.82],
      [0.2, 0.92],
      [0.08, 0.97],
      [0, 1],
    ],
    h: [1.7, 1.92],
  },
];

const outlineFromHalf = (
  rng: Rng,
  half: Half,
  rx: number,
  h: number,
  skewAmp: number
): Pt[] => {
  const skew = rng.range(-skewAmp, skewAmp) * rx;
  const side = (sign: number): Pt[] => {
    const sx = rng.range(0.94, 1.06);
    const sy = rng.range(0.93, 1.07);
    return half.map(([x, y], i) => {
      const edge = i === 0 || i === half.length - 1;
      const jx = edge
        ? 1
        : lerp(1, sx, Math.min(1, y * 3)) * rng.range(0.975, 1.025);
      const jy = edge ? 1 : sy * rng.range(0.97, 1.03);
      return P(sign * x * rx * jx + skew * Math.pow(y, 1.6), -y * h * jy);
    });
  };
  const l = side(-1);
  const r = side(1);
  r.reverse();
  return spline([...l, ...r.slice(1)], false, 1.1);
};

type CapPlan = {
  R: number;
  e: number;
  /** Local y of the point where the stem meets the cap. */
  attach: number;
  /** Local outline (below-view caps). */
  top: Pt[];
  /** Funnel depth, 0 for other caps. */
  depth: number;
  flankPow: number;
  /** Design stem length. */
  stemLen: number;
};

const planCap = (sp: Species, rng: Rng): CapPlan => {
  const stout = sp.stem === 'stout';
  const pick = <T>(list: readonly T[]): T => nth(list, rng.int(list.length));
  switch (sp.cap) {
    case 'dome': {
      const v = pick(DOME);
      const R = rng.range(50, 58);
      const e = R * rng.range(0.18, 0.29);
      const H = R * rng.range(v.h[0], v.h[1]);
      return {
        R,
        e,
        attach: e * 0.12,
        top: outlineFromHalf(rng, v.half, R, H, 0.1),
        depth: 0,
        flankPow: 0,
        stemLen: (stout ? 100 : 128) * rng.range(0.88, 1.1),
      };
    }
    case 'button': {
      const v = pick(BUTTON);
      const rc = rng.range(30, 35);
      const rho = rng.range(0.62, 0.72);
      const R = rc * rho;
      const e = R * rng.range(0.28, 0.4);
      const H = rc * rng.range(v.h[0], v.h[1]);
      return {
        R,
        e,
        attach: e * 0.1,
        top: outlineFromHalf(rng, v.half(rho), rc, H, 0.07),
        depth: 0,
        flankPow: 0,
        stemLen: (stout ? 78 : 104) * rng.range(0.88, 1.12),
      };
    }
    case 'flat': {
      const v = pick(FLAT);
      const R = rng.range(70, 80);
      const e = R * rng.range(0.115, 0.14);
      const H = R * rng.range(v.h[0], v.h[1]);
      return {
        R,
        e,
        attach: e * 0.12,
        top: outlineFromHalf(rng, v.half, R, H, 0.05),
        depth: 0,
        flankPow: 0,
        stemLen: (stout ? 112 : 138) * rng.range(0.88, 1.08),
      };
    }
    case 'bell': {
      const v = pick(BELL);
      const R = rng.range(36, 43);
      const e = R * rng.range(0.2, 0.31);
      const H = R * rng.range(v.h[0], v.h[1]);
      return {
        R,
        e,
        attach: e * 0.12,
        top: outlineFromHalf(rng, v.half, R, H, 0.09),
        depth: 0,
        flankPow: 0,
        stemLen: (stout ? 86 : 108) * rng.range(0.88, 1.1),
      };
    }
    case 'funnel': {
      const kind = rng.int(3);
      const R = rng.range(58, 68);
      const e = R * rng.range(0.25, 0.31);
      const depth =
        R *
        (kind === 0
          ? rng.range(0.9, 1.08)
          : kind === 1
            ? rng.range(0.78, 0.92)
            : rng.range(0.56, 0.68));
      const flankPow =
        kind === 0
          ? rng.range(2.0, 2.5)
          : kind === 1
            ? rng.range(1.15, 1.4)
            : rng.range(1.6, 1.9);
      return {
        R,
        e,
        attach: depth,
        top: [],
        depth,
        flankPow,
        stemLen: (stout ? 78 : 96) * rng.range(0.88, 1.12),
      };
    }
  }
};

type StemPlan = { centre: Pt[]; hw: number[] };

const planStem = (
  sp: Species,
  rng: Rng,
  len: number,
  topMax: number
): StemPlan => {
  const ctrl: Pt[] = [];
  let hwAt: (t: number) => number;
  if (sp.stem === 'crooked') {
    const dir = rng.next() < 0.5 ? -1 : 1;
    const kind = rng.int(3);
    // Crooked means legs and knees, not a garden hose.
    if (kind === 0) {
      const o = dir * rng.range(0.2, 0.28) * len;
      const dx = rng.range(-0.06, 0.06) * len;
      const kneeY = rng.range(0.42, 0.56);
      ctrl.push(
        P(0, 0),
        P(o * 0.5, -(kneeY * 0.45) * len),
        P(o * 0.95, -(kneeY - 0.07) * len),
        P(o, -kneeY * len),
        P(o * 0.9 + dx * 0.1, -(kneeY + 0.09) * len),
        P(o * 0.45 + dx * 0.55, -(kneeY + 0.55 * (1 - kneeY)) * len),
        P(dx, -len)
      );
    } else if (kind === 1) {
      const a = dir * rng.range(0.12, 0.16) * len;
      ctrl.push(
        P(0, 0),
        P(a * 0.6, -0.14 * len),
        P(a, -0.27 * len),
        P(a * 0.9, -0.34 * len),
        P(-a * 0.2, -0.52 * len),
        P(-a * 0.95, -0.66 * len),
        P(-a, -0.74 * len),
        P(-a * rng.range(0.6, 0.9), -len)
      );
    } else {
      const dx = dir * rng.range(0.24, 0.32) * len;
      const elbow = rng.range(0.24, 0.36);
      ctrl.push(
        P(0, 0),
        P(dx * 0.46, -elbow * 0.5 * len),
        P(dx * 0.9, -(elbow - 0.03) * len),
        P(dx * 1.01, -(elbow + 0.06) * len),
        P(dx * 1.04, -0.64 * len),
        P(dx * rng.range(0.9, 1.1), -len)
      );
    }
    const w0 = Math.min(topMax, rng.range(6.4, 7.8));
    hwAt = (t) => w0 * (0.95 + 0.2 * t) + 1.2 * Math.exp(-t / 0.06);
  } else if (sp.stem === 'slender') {
    const dx = rng.range(-0.17, 0.17) * len;
    const bow = rng.range(-0.06, 0.06) * len;
    ctrl.push(
      P(0, 0),
      P(dx * 0.3 + bow * 0.8, -0.33 * len),
      P(dx * 0.66 + bow, -0.66 * len),
      P(dx, -len)
    );
    const w0 = Math.min(topMax, rng.range(4.3, 5.5));
    const bulb = rng.next() < 0.4 ? rng.range(1.4, 2.6) : 0;
    hwAt = (t) =>
      w0 * (0.94 + 0.2 * t) +
      1.3 * Math.exp(-t / 0.06) +
      bulb * Math.exp(-(((1 - t) / 0.07) ** 2));
  } else {
    const dx = rng.range(-0.1, 0.1) * len;
    const bow = rng.range(-0.025, 0.025) * len;
    ctrl.push(
      P(0, 0),
      P(dx * 0.3 + bow, -0.33 * len),
      P(dx * 0.66 + bow, -0.66 * len),
      P(dx, -len)
    );
    const wt = Math.min(topMax, rng.range(11.5, 14.5));
    const kind = rng.int(3);
    if (kind === 0) {
      const k = rng.range(0.45, 0.65);
      hwAt = (t) => wt * (1 + k * Math.pow(t, 1.6));
    } else if (kind === 1) {
      const k = rng.range(0.32, 0.46);
      hwAt = (t) =>
        wt * (1 + k * Math.sin(Math.PI * Math.pow(t, 0.8)) + 0.1 * t);
    } else {
      const k = rng.range(5.5, 8);
      hwAt = (t) =>
        wt * (1 + 0.14 * t) + k * Math.exp(-(((1 - t) / 0.17) ** 2));
    }
  }
  ctrl.reverse();
  const dense = spline(ctrl, false, 1.2);
  const n = Math.max(24, Math.ceil(pathLen(dense) / 1.6));
  const centre = resample(dense, n);
  const hw = centre.map((_, i) => hwAt(i / n));
  return { centre, hw };
};

const stemSides = (
  rng: Rng,
  centre: readonly Pt[],
  hw: readonly number[]
): { l: Pt[]; r: Pt[] } => {
  // The two sides of a stem are never mirror images: each has its own swell.
  const nl = makeNoise(rng.int(0x7fffffff));
  const nr = makeNoise(rng.int(0x7fffffff));
  const l: Pt[] = [];
  const r: Pt[] = [];
  centre.forEach((c, i) => {
    // Travel is downward, so the right-hand normal points to screen left.
    const left = perp(tangent(centre, i));
    const w = nth(hw, i);
    const fade = Math.min(1, i / 6);
    l.push(
      off(
        c,
        left,
        w * (1 + fade * (0.085 * nl(i / 15) + 0.03 * nl(40 + i / 4.5)))
      )
    );
    r.push(
      off(
        c,
        left,
        -w * (1 + fade * (0.085 * nr(i / 15) + 0.03 * nr(40 + i / 4.5)))
      )
    );
  });
  return { l, r };
};

const planRing = (
  rng: Rng,
  centre: readonly Pt[],
  hw: readonly number[],
  stout: boolean,
  funnel: boolean
): Ring => {
  const t = funnel ? rng.range(0.2, 0.36) : rng.range(0.2, 0.34);
  const i = Math.round(t * (centre.length - 1));
  const c = nth(centre, i);
  const down = tangent(centre, i);
  const ax = mul(perp(down), -1);
  const f: Frame = { o: c, ux: ax, uy: down };
  const w = nth(hw, i);
  // Three kinds of ring: a skirt, a flaring collar, a long torn sleeve.
  const kind = rng.int(3);
  const extra = stout ? 1.5 : 0;
  const flare =
    w +
    extra +
    (kind === 0
      ? rng.range(7, 10)
      : kind === 1
        ? rng.range(10, 14)
        : rng.range(6.5, 8.5));
  const drop =
    kind === 0
      ? rng.range(8.5, 12.5)
      : kind === 1
        ? rng.range(4.5, 7)
        : rng.range(13, 18);
  const uneven = kind === 2 ? 0.3 : 0.18;
  const dl = drop * rng.range(1 - uneven, 1 + uneven);
  const dr = drop * rng.range(1 - uneven, 1 + uneven);
  const fl = flare * rng.range(0.9, 1.1);
  const fr = flare * rng.range(0.9, 1.1);
  // A skirt hangs in a concave sweep, a collar stands out and droops at the lip.
  const b1 = kind === 1 ? 0.6 : 0.42;
  const b2 = kind === 1 ? 0.16 : 0.3;
  const side = (sign: number, fo: number, d: number): Pt[] =>
    spline(
      [
        world(f, sign * (w + 0.2), -1.2),
        world(f, sign * (w + (fo - w) * b1), d * b2),
        world(f, sign * (w + (fo - w) * 0.86), d * 0.7),
        world(f, sign * fo, d),
      ],
      false,
      1
    );
  const left = side(-1, fl, dl);
  const right = side(1, fr, dr);
  const sag = kind === 1 ? rng.range(2, 3.6) : rng.range(1, 3);
  const amp = kind === 0 ? 1.2 : kind === 1 ? 0.5 : 2.3;
  const k = kind === 1 ? 5 + rng.int(2) : 6 + rng.int(4);
  const hemCtrl: Pt[] = [];
  for (let j = 0; j <= k; j++) {
    const u = j / k;
    const x = lerp(
      -fl,
      fr,
      clamp(u + (j === 0 || j === k ? 0 : rng.range(-0.3, 0.3) / k), 0, 1)
    );
    const edge = j === 0 || j === k;
    const y =
      lerp(dl, dr, u) +
      sag * 4 * u * (1 - u) +
      (edge ? 0 : rng.range(-1, 1) * amp);
    hemCtrl.push(world(f, x, y));
  }
  const hem = spline(hemCtrl, false, 1);
  const collar = bowed(world(f, -w, -1), world(f, w, -1), 1.4);
  const rr = [...right];
  rr.reverse();
  return { left, right, hem, collar, poly: [...left, ...hem, ...rr] };
};

// --- surfaces: where on the paper a point of the cap skin lands -----------------

type Surf = {
  /** u runs around the cap, v from the margin (0) to the centre or apex (1). */
  at: (u: number, v: number) => Pt;
  u0: number;
  u1: number;
  /** 0 in the light, 1 in full shade. */
  shade: (u: number, v: number) => number;
};

/** Cap seen from slightly below, treated as a solid of revolution. */
const revSurf = (top: readonly Pt[], f: Frame, R: number, e: number): Surf => {
  let ai = 0;
  let best = Infinity;
  top.forEach((p, i) => {
    const h = (p.x - f.o.x) * f.uy.x + (p.y - f.o.y) * f.uy.y;
    if (h < best) {
      best = h;
      ai = i;
    }
  });
  const N = 48;
  const left = resample(top.slice(0, ai + 1), N);
  const rightRaw = top.slice(ai);
  rightRaw.reverse();
  const right = resample(rightRaw, N);
  const at = (u: number, v: number): Pt => {
    const x = clamp(v, 0, 1) * N;
    const i = Math.min(N - 1, Math.floor(x));
    const t = x - i;
    const pl = mix(nth(left, i), nth(left, i + 1), t);
    const pr = mix(nth(right, i), nth(right, i + 1), t);
    const c = mix(pl, pr, 0.5);
    const w = mul(sub(pr, pl), 0.5);
    const k = (e / R) * hyp(w);
    return off(off(c, w, Math.sin(u)), f.uy, -k * Math.cos(u));
  };
  return {
    at,
    u0: -1.36,
    u1: 1.36,
    shade: (u, v) => clamp((u + 0.15) / 1.2, 0, 1) * (1 - 0.25 * v),
  };
};

/** Flat cap seen from slightly below: only the thick edge shows, as a band. */
const bandSurf = (top: readonly Pt[], f: Frame, R: number, e: number): Surf => {
  const loc = top.map((p) => {
    const d = sub(p, f.o);
    return P(d.x * f.ux.x + d.y * f.ux.y, d.x * f.uy.x + d.y * f.uy.y);
  });
  const topAt = (x: number): Pt => {
    let y = Infinity;
    for (let i = 1; i < loc.length; i++) {
      const a = nth(loc, i - 1);
      const b = nth(loc, i);
      if ((a.x - x) * (b.x - x) <= 0 && a.x !== b.x) {
        const yy = lerp(a.y, b.y, (x - a.x) / (b.x - a.x));
        if (yy < y) y = yy;
      }
    }
    return world(f, x, y === Infinity ? 0 : y);
  };
  const at = (u: number, v: number): Pt => {
    const n = world(f, R * Math.sin(u), -e * Math.cos(u));
    const t = topAt(R * Math.sin(u) * 0.992);
    return mix(n, t, clamp(v, 0, 1));
  };
  return {
    at,
    u0: -1.42,
    u1: 1.42,
    shade: (u, v) => clamp((u + 0.2) / 1.25, 0, 1) * (1 - 0.2 * v),
  };
};

/** Funnel cap seen from slightly above: the sunk inside of the bowl. */
const discSurf = (f: Frame, R: number, e: number): Surf => ({
  at: (u, v) => {
    const rho = 1 - clamp(v, 0, 1);
    const sink = Math.pow(1 - rho, 1.4) * 0.42 * e;
    return world(f, R * rho * Math.cos(u), sink + e * rho * Math.sin(u));
  },
  u0: 0,
  u1: TAU,
  shade: (u, v) =>
    clamp(Math.max(0.5 - 0.62 * Math.cos(u) - 0.25, v * 1.25 - 0.2), 0, 1),
});

// --- drawing context -----------------------------------------------------------

type WashEl = {
  d: string;
  fill: string;
  op: number;
  kind: 'wet' | 'soft' | 'raw';
  /** Index into Ctx.clips, or -1. */
  clip: number;
};

type Ctx = {
  sp: Species;
  pal: Pal;
  ink: Ink;
  ri: Rng;
  rw: Rng;
  washes: WashEl[];
  occ: Pt[][];
  /** The colourist's registration error: every wash sits this far off the line. */
  slip: Pt;
  /** How far the cap's edge strays from a true ellipse, by angle. */
  rimM: (a: number) => number;
  /** Shapes that soft glazes are held inside, and the one in force (-1: none). */
  clips: string[];
  clip: number;
};

const signedArea = (poly: readonly Pt[]): number => {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = nth(poly, i);
    const q = nth(poly, (i + 1) % poly.length);
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
};

/** A polygon with its corners rubbed off, as a dense closed polyline. */
const roundPoly = (pts: readonly Pt[]): Pt[] => {
  const n = pts.length;
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = mix(nth(pts, (i + n - 1) % n), nth(pts, i), 0.5);
    const c = nth(pts, i);
    const b = mix(c, nth(pts, (i + 1) % n), 0.5);
    for (let j = 0; j < 5; j++) {
      const t = j / 5;
      out.push(mix(mix(a, c, t), mix(c, b, t), t));
    }
  }
  return out;
};

/** A bite out of an outline: slugs get to every specimen sooner or later. */
const nibble = (
  rng: Rng,
  line: readonly Pt[],
  at: number,
  width: number,
  depth: number,
  side: 1 | -1
): Pt[] => {
  const L = pathLen(line);
  const centreS = at * L;
  let acc = 0;
  return line.map((p, i) => {
    if (i > 0) acc += dist(nth(line, i - 1), p);
    const d = Math.abs(acc - centreS);
    if (d >= width) return p;
    const inward = mul(perp(tangent(line, i)), side);
    const bite = Math.pow(0.5 + 0.5 * Math.cos((Math.PI * d) / width), 0.55);
    return off(p, inward, depth * bite * (1 + 0.12 * rng.range(-1, 1)));
  });
};

/**
 * A wash laid inside a region: the brush follows the region loosely, stopping
 * short of the line by up to `short` and spilling over it by up to `spill`.
 */
const washPts = (
  rng: Rng,
  region: readonly Pt[],
  short: number,
  spill: number,
  step: number,
  inset: number
): Pt[] => {
  const closed = [...region, nth(region, 0)];
  const L = pathLen(closed);
  const n = Math.max(8, Math.round(L / step));
  const pts = resample(closed, n).slice(0, n);
  const sign = signedArea(pts) > 0 ? 1 : -1;
  const nz = makeNoise(rng.int(0x7fffffff));
  const ph = rng.range(0, 50);
  return pts.map((p, i) => {
    const a = nth(pts, (i + n - 1) % n);
    const b = nth(pts, (i + 1) % n);
    // Outward normal for either winding.
    const out = mul(perp(unit(sub(b, a))), -sign);
    const wave =
      nz(ph + (i * step) / 21) * 0.75 + nz(ph + 31 + (i * step) / 7) * 0.25;
    const o = wave > 0 ? wave * spill : wave * short;
    return off(p, out, o - inset);
  });
};

const wash = (
  c: Ctx,
  region: readonly Pt[],
  fill: string,
  op: number,
  short = 2.4,
  spill = 1.5,
  step = 6.5,
  kind: 'wet' | 'soft' = 'wet',
  inset = 0
): void => {
  if (region.length < 3) return;
  const pts = washPts(c.rw, region, short, spill, step, inset).map((p) =>
    add(p, c.slip)
  );
  const d = blobD(pts);
  if (d !== '') c.washes.push({ d, fill, op, kind, clip: c.clip });
};

/** From here on, soft glazes stay inside this form (slipped like the washes). */
const holdIn = (c: Ctx, form: readonly Pt[]): void => {
  const pts = simplify([...form, nth(form, 0)], 0.3).map((p) => add(p, c.slip));
  c.clips.push(polyD(pts));
  c.clip = c.clips.length - 1;
};

/** A point on the cap's edge: an ellipse with the life left in. */
const rimPt = (c: Ctx, k: Skel, a: number, m = 1): Pt =>
  world(k.f, k.R * m * Math.cos(a), k.e * m * Math.sin(a) * c.rimM(a));

const rimArc = (c: Ctx, k: Skel, a0: number, a1: number, m = 1): Pt[] => {
  const n = Math.max(8, Math.ceil((Math.abs(a1 - a0) * k.R) / 1.3));
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) out.push(rimPt(c, k, lerp(a0, a1, i / n), m));
  return out;
};

const arc = (
  f: Frame,
  rx: number,
  ry: number,
  a0: number,
  a1: number,
  cy = 0
): Pt[] => {
  const n = Math.max(
    8,
    Math.ceil((Math.abs(a1 - a0) * Math.max(rx, ry)) / 1.3)
  );
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const a = lerp(a0, a1, i / n);
    out.push(world(f, rx * Math.cos(a), cy + ry * Math.sin(a)));
  }
  return out;
};

/** Points picked in (u, v) but kept apart on the paper, as a hand spaces them. */
const scatter = (
  rng: Rng,
  s: Surf,
  want: number,
  minD: number,
  v0: number,
  v1: number,
  tries = 400
): { u: number; v: number; p: Pt }[] => {
  const out: { u: number; v: number; p: Pt }[] = [];
  for (let k = 0; k < tries && out.length < want; k++) {
    const u = rng.range(s.u0, s.u1);
    const v = rng.range(v0, v1);
    const p = s.at(u, v);
    if (out.every((q) => dist(q.p, p) >= minD)) out.push({ u, v, p });
  }
  return out;
};

// --- cap markings ----------------------------------------------------------------

const drawSpots = (c: Ctx, s: Surf, scale: number): void => {
  const rng = c.ri;
  const flat = c.sp.cap === 'flat';
  const disc = s.u1 - s.u0 > 4;
  const want = flat ? 7 + rng.int(3) : 8 + rng.int(5);
  const base = (flat ? 5.0 : c.sp.cap === 'button' ? 4.6 : 5.2) * scale;
  // Spread over the face of the cap as it lies on the paper; the first few,
  // which are the big ones, go where the cap faces us.
  const pts: { u: number; v: number; p: Pt }[] = [];
  for (let tries = 0; tries < 500 && pts.length < want; tries++) {
    const front = pts.length < 3;
    let u: number;
    if (disc) u = front ? rng.range(0.15, 0.85) * Math.PI : rng.range(0, TAU);
    else u = Math.asin(front ? rng.range(-0.55, 0.55) : rng.range(-0.93, 0.93));
    const v = front
      ? rng.range(flat ? 0.35 : 0.22, flat ? 0.65 : 0.66)
      : rng.range(flat ? 0.3 : 0.1, flat ? 0.7 : 0.9);
    const p = s.at(u, v);
    const need = base * (front ? 2.5 : 2.0);
    if (pts.every((q) => dist(q.p, p) >= need)) pts.push({ u, v, p });
  }
  const mid = (s.u0 + s.u1) / 2;
  const dabs: string[] = [];
  pts.forEach((q, idx) => {
    // A few big patches, the rest smaller: warts are never one size.
    const big = idx < 3 ? rng.range(1.1, 1.5) : rng.range(0.55, 1);
    const r = base * big * (1 - 0.3 * q.v);
    const du = unit(sub(s.at(q.u + 0.03, q.v), s.at(q.u - 0.03, q.v)));
    const dv = unit(sub(s.at(q.u, q.v + 0.03), s.at(q.u, q.v - 0.03)));
    const span =
      dist(s.at(q.u + 0.05, q.v), s.at(q.u - 0.05, q.v)) /
      Math.max(0.01, dist(s.at(mid + 0.05, q.v), s.at(mid - 0.05, q.v)));
    const fu = disc ? 1 : clamp(span, 0.4, 1);
    const fv = flat ? 0.72 : disc ? 0.5 : 0.86;
    const kk = 5 + rng.int(3);
    const ph = rng.range(0, TAU);
    const blob: Pt[] = [];
    for (let i = 0; i < kk; i++) {
      const a = ph + ((i + rng.range(-0.25, 0.25)) / kk) * TAU;
      const rr = r * rng.range(0.7, 1.25);
      blob.push(
        add(
          q.p,
          add(mul(du, Math.cos(a) * rr * fu), mul(dv, Math.sin(a) * rr * fv))
        )
      );
    }
    // The body colour is dabbed on a little off register.
    const slip = P(rng.range(-0.8, 0.8), rng.range(-0.8, 0.6));
    dabs.push(blobD(blob.map((p) => add(p, slip))));
    // The pen goes most of the way round, heavier underneath.
    const ring = roundPoly(blob);
    const start = rng.range(0.5, 0.85);
    const span2 = rng.range(0.5, 0.82);
    const loop = [...ring, ...ring];
    const piece = slice(loop, start / 2, (start + span2) / 2);
    line(c.ink, c.pal.inkOnCap, rng, piece, {
      w: 0.8,
      drift: 0.2,
      tremor: 0.06,
      tin: 1.5,
      tout: 3,
      weight: shadeWeight(1, 0.5, 0.9),
    });
    if (rng.next() < 0.4) {
      const tick = slice(
        loop,
        (start + span2 + 0.1) / 2,
        (start + span2 + 0.22) / 2
      );
      line(c.ink, 'pale', rng, tick, {
        w: 0.55,
        drift: 0.1,
        tin: 0.8,
        tout: 1.2,
      });
    }
  });
  // Crumbs of veil between the patches.
  for (const q of scatter(rng, s, 3 + rng.int(4), base * 1.2, 0.08, 0.9, 40)) {
    if (pts.every((o) => dist(o.p, q.p) > base * 1.5)) {
      dot1(c.ink, c.pal.inkOnCap, rng, q.p, rng.range(0.45, 0.8) * scale);
    }
  }
  c.washes.push({
    d: dabs.join(''),
    fill: c.pal.spot,
    op: c.pal.spotOp,
    kind: 'wet',
    clip: -1,
  });
};

const drawStreaks = (c: Ctx, s: Surf, scale: number): void => {
  const rng = c.ri;
  const disc = s.u1 - s.u0 > 4;
  const flat = c.sp.cap === 'flat';
  const n = disc ? 11 + rng.int(3) : flat ? 12 + rng.int(3) : 7 + rng.int(3);
  const bands: string[] = [];
  const span = s.u1 - s.u0;
  const inset = disc ? 0 : 0.06;
  for (let i = 0; i < n; i++) {
    const u =
      s.u0 +
      inset +
      ((i + 0.5 + rng.range(-0.28, 0.28)) / n) * (span - 2 * inset);
    const v0 = rng.range(0.015, 0.07);
    const v1 = disc
      ? rng.range(0.5, 0.74)
      : flat
        ? rng.range(0.78, 0.98)
        : rng.range(0.56, 0.86);
    // Width in u so that a streak is a few units wide where the cap faces us.
    const ref = dist(s.at(u + 0.05, 0.15), s.at(u - 0.05, 0.15)) / 0.1;
    const wide = (rng.range(2.3, 3.6) * scale) / Math.max(ref, 12 * scale);
    const k = 7;
    const a: Pt[] = [];
    const b: Pt[] = [];
    const lean = rng.range(-0.035, 0.035);
    for (let j = 0; j <= k; j++) {
      const t = j / k;
      const v = lerp(v0, v1, t);
      const taper =
        Math.pow(1 - t, flat ? 0.3 : 0.75) *
        (0.75 + 0.25 * Math.sin(t * 9 + i));
      const uu = u + lean * t;
      a.push(s.at(uu - wide * taper * rng.range(0.8, 1.2), v));
      b.push(s.at(uu + wide * taper * rng.range(0.8, 1.2), v));
    }
    b.reverse();
    bands.push(blobD([...a, ...b]));
    // One pen line down the shaded edge of the streak, lifted here and there.
    const edge: Pt[] = [];
    const side = rng.next() < 0.7 ? 1 : -1;
    const m = 10;
    const vEnd = lerp(v0, v1, rng.range(0.6, 0.92));
    for (let j = 0; j <= m; j++) {
      const t = j / m;
      const v = lerp(v0 + 0.01, vEnd, t);
      edge.push(
        s.at(u + lean * t + side * wide * 0.7 * Math.pow(1 - t, 0.75), v)
      );
    }
    contour(c.ink, c.pal.inkOnCap, rng, edge, {
      w: 0.85,
      drift: 0.35,
      tremor: 0.08,
      seg: [9 * scale, 22 * scale],
      gap: 0.75,
      gapMax: 3.5,
      tin: 1.5,
      tout: 5,
    });
  }
  c.washes.push({
    d: bands.join(''),
    fill: c.pal.streak,
    op: 0.7,
    kind: 'wet',
    clip: -1,
  });
};

const drawScales = (c: Ctx, s: Surf, scale: number): void => {
  const rng = c.ri;
  const disc = s.u1 - s.u0 > 4;
  const flat = c.sp.cap === 'flat';
  const size = (flat ? 2.9 : c.sp.cap === 'button' ? 3.2 : 4.0) * scale;
  let pts: { u: number; v: number; p: Pt }[] = [];
  if (disc) {
    pts = scatter(rng, s, 30, size * 1.5, 0.04, 0.9, 700);
  } else {
    // Loose rows, each set off against the last, the way scales overlap.
    const height = dist(s.at(0, 0.05), s.at(0, 0.9));
    const rows = Math.max(2, Math.round(height / (size * 1.45)));
    for (let r = 0; r < rows; r++) {
      const v0 = 0.06 + ((r + 0.5) / rows) * 0.84;
      const width = dist(s.at(-1.3, v0), s.at(1.3, v0));
      const n = Math.max(1, Math.round(width / (size * (2.5 - 0.5 * v0))));
      const stagger = r % 2 === 0 ? 0.25 : 0.75;
      for (let j = 0; j < n; j++) {
        if (rng.next() < 0.1) continue;
        const fx = (j + stagger + rng.range(-0.22, 0.22)) / n;
        const u = Math.asin(clamp(lerp(-0.95, 0.95, fx), -0.97, 0.97));
        const v = clamp(v0 + rng.range(-0.035, 0.035), 0.03, 0.93);
        pts.push({ u, v, p: s.at(u, v) });
      }
    }
  }
  const dabs: string[] = [];
  for (const q of pts) {
    // Larger and looser toward the margin, small and crowded at the centre.
    const r = size * rng.range(0.7, 1.15) * (1.2 - 0.55 * q.v);
    const turn = rng.range(-0.35, 0.35);
    const across = rot(
      unit(sub(s.at(q.u + 0.04, q.v), s.at(q.u - 0.04, q.v))),
      turn
    );
    // Scales point toward the margin, like shingles.
    const down = rot(
      unit(sub(s.at(q.u, q.v - 0.04), s.at(q.u, q.v + 0.04))),
      turn
    );
    const fu = disc
      ? 1
      : clamp(
          dist(s.at(q.u + 0.05, q.v), s.at(q.u - 0.05, q.v)) /
            Math.max(0.01, dist(s.at(0.05, q.v), s.at(-0.05, q.v))),
          0.45,
          1
        );
    const sag = r * rng.range(0.35, 0.65) * (disc ? 0.6 : 1);
    const kind = rng.next();
    if (kind < 0.62) {
      // The shadow under a lifted scale: a crescent, fat in the middle.
      const a = add(q.p, mul(across, -r * fu));
      const e2 = add(q.p, mul(across, r * fu * rng.range(0.75, 1.05)));
      const b = add(
        q.p,
        add(mul(down, sag), mul(across, rng.range(-0.3, 0.3) * r))
      );
      line(c.ink, c.pal.inkOnCap, rng, spline([a, b, e2], false, 0.7), {
        w: r * rng.range(0.34, 0.5),
        drift: 0.15,
        tremor: 0.05,
        tin: r,
        inMin: 0.12,
        tout: r,
        outMin: 0.12,
        press: 0.2,
      });
      if (kind < 0.25) {
        const f0 = add(q.p, mul(across, rng.range(-0.5, 0.5) * r));
        line(
          c.ink,
          'pale',
          rng,
          [f0, add(f0, mul(down, -r * rng.range(0.6, 1)))],
          { w: 0.55, drift: 0.1, tin: 0.6, tout: 2 }
        );
      }
    } else {
      // A loose fleck, pressed at the top and flicked toward the margin.
      const a = add(q.p, mul(down, -r * 0.4));
      const b = add(
        q.p,
        add(
          mul(down, r * rng.range(0.5, 0.95)),
          mul(across, rng.range(-0.4, 0.4) * r)
        )
      );
      line(c.ink, c.pal.inkOnCap, rng, bowed(a, b, rng.range(-0.5, 0.5)), {
        w: r * rng.range(0.3, 0.42),
        drift: 0.12,
        tin: 0.7,
        inMin: 0.55,
        tout: r * 1.2,
        outMin: 0.06,
      });
    }
    if (rng.next() < 0.55) {
      const m = add(q.p, mul(down, sag * 0.3));
      const blob: Pt[] = [];
      for (let i = 0; i < 6; i++) {
        const an = (i / 6) * TAU;
        blob.push(
          add(
            m,
            add(
              mul(across, Math.cos(an) * r * fu * 0.9),
              mul(down, Math.sin(an) * r * 0.6)
            )
          )
        );
      }
      dabs.push(blobD(blob));
    }
  }
  if (dabs.length > 0) {
    c.washes.push({
      d: dabs.join(''),
      fill: c.pal.streak,
      op: 0.38,
      kind: 'soft',
      clip: -1,
    });
  }
};

/** Shaggy tufts that break the outline of a scaly cap. */
const drawTufts = (c: Ctx, edge: readonly Pt[], scale: number): void => {
  const rng = c.ri;
  const n = 6 + rng.int(4);
  for (let i = 0; i < n; i++) {
    const t = (i + rng.range(0.15, 0.85)) / n;
    const p = along(edge, t);
    const q = along(edge, Math.min(1, t + 0.01));
    const dir = unit(sub(q, p));
    const out = mul(perp(dir), -1);
    const len = rng.range(2.2, 4) * scale;
    const tip = add(
      p,
      add(mul(out, len * 0.75), mul(dir, len * rng.range(0.3, 0.9)))
    );
    const back = add(p, mul(dir, len * rng.range(1.1, 1.6)));
    line(
      c.ink,
      'dark',
      rng,
      spline(
        [
          add(p, mul(out, -0.3)),
          mix(p, tip, 0.6),
          tip,
          mix(tip, back, 0.6),
          back,
        ],
        false,
        0.7
      ),
      {
        w: 1.0,
        drift: 0.15,
        tin: 1,
        tout: 1.5,
        outMin: 0.2,
      }
    );
  }
};

/** Short hatches hugging the form on the side away from the light. */
const hatchSkin = (c: Ctx, s: Surf, scale: number, amount: number): void => {
  const rng = c.ri;
  const tone: Tone = c.pal.inkOnCap === 'dark' ? 'mid' : 'pale';
  if (s.u1 - s.u0 > 4) {
    // Inside of a funnel: arcs on the wall that faces away from the light.
    const rows = 4 + rng.int(2);
    for (let i = 0; i < rows; i++) {
      const v = 0.18 + (i / rows) * 0.5 + rng.range(-0.03, 0.03);
      const a0 = Math.PI * rng.range(0.74, 0.86);
      const a1 = Math.PI * rng.range(1.12, 1.3);
      const g: Pt[] = [];
      for (let j = 0; j <= 14; j++) g.push(s.at(lerp(a0, a1, j / 14), v));
      contour(c.ink, 'mid', rng, g, {
        w: 0.7,
        drift: 0.3,
        seg: [10 * scale, 24 * scale],
        gap: 0.6,
        tin: 1.5,
        tout: 5,
      });
    }
    return;
  }
  if (c.sp.cap === 'flat') {
    // Along the thick edge, toward the dark end.
    const rows = 2 + rng.int(2);
    for (let i = 0; i < rows; i++) {
      const v = 0.2 + ((i + rng.range(0.2, 0.8)) / rows) * 0.6;
      const u1 = s.u1 - rng.range(0.03, 0.1);
      const u0 = rng.range(0.25, 0.75);
      const g: Pt[] = [];
      for (let j = 0; j <= 12; j++) g.push(s.at(lerp(u1, u0, j / 12), v));
      contour(c.ink, tone, rng, g, {
        w: 0.65,
        drift: 0.3,
        seg: [8 * scale, 20 * scale],
        gap: 0.7,
        gapMax: 4,
        tin: 1.5,
        tout: 7,
        outMin: 0.05,
      });
    }
    return;
  }
  // Form lines that follow the swell of the cap just inside its dark edge,
  // each shorter and fainter than the one before.
  const lines = Math.max(2, Math.round((3 + rng.int(3)) * amount));
  let u = s.u1 - rng.range(0.1, 0.16);
  for (let i = 0; i < lines; i++) {
    const v0 = rng.range(0.03, 0.12);
    const v1 = rng.range(0.5, 0.8) * (1 - 0.1 * i);
    const g: Pt[] = [];
    const lean = rng.range(-0.05, 0.05);
    for (let j = 0; j <= 14; j++) {
      const t = j / 14;
      g.push(s.at(u + lean * t, lerp(v0, v1, t)));
    }
    contour(c.ink, i < 2 ? 'mid' : tone, rng, g, {
      w: 0.74 - 0.04 * i,
      drift: 0.35,
      driftLen: 18,
      tremor: 0.06,
      seg: [7 * scale, 20 * scale],
      gap: 0.72,
      gapMax: 4.5,
      tin: 1.5,
      tout: 6,
      outMin: 0.05,
    });
    u -= rng.range(0.11, 0.2);
  }
  // Short strokes tucked under the curve, just above the margin.
  const ticks = Math.round((4 + rng.int(4)) * amount);
  for (let i = 0; i < ticks; i++) {
    const uu = rng.range(0.15, 1.15);
    const v = rng.range(0.035, 0.11);
    const du = rng.range(0.07, 0.16);
    const g: Pt[] = [];
    for (let j = 0; j <= 5; j++) g.push(s.at(uu + du * (j / 5), v));
    line(c.ink, tone, rng, g, {
      w: 0.6,
      drift: 0.15,
      tin: 1,
      tout: 3,
      outMin: 0.08,
    });
  }
};

const skinRegionSide = (
  s: Surf,
  uEdge: (v: number) => number,
  vTop: number
): Pt[] => {
  const out: Pt[] = [];
  const n = 12;
  for (let i = 0; i <= n; i++) {
    const v = (i / n) * vTop;
    out.push(s.at(uEdge(v), v));
  }
  for (let i = n; i >= 0; i--) out.push(s.at(HALF, (i / n) * vTop));
  const u0 = uEdge(0);
  for (let i = 1; i < 6; i++) out.push(s.at(lerp(HALF, u0, i / 6), 0));
  return out;
};

const drawMarks = (c: Ctx, s: Surf, scale: number): void => {
  if (c.sp.marks === 'spotted') drawSpots(c, s, scale);
  else if (c.sp.marks === 'striped') drawStreaks(c, s, scale);
  else if (c.sp.marks === 'scaly') drawScales(c, s, scale);
};

// --- underside -----------------------------------------------------------------

const gillTone = (c: Ctx): Tone =>
  c.sp.under === 'dark gills' ? 'dark' : 'mid';

const drawUnderBelow = (c: Ctx, k: Skel, scale: number): void => {
  const rng = c.ri;
  const { f, R, e } = k;
  const stemTopHw = nth(k.hw, 0);
  const cy = e * 0.12;
  const rimAt = (a: number, m: number): Pt => rimPt(c, k, a, m);
  const collarAt = (a: number): Pt =>
    world(
      f,
      (stemTopHw + 0.9 * scale) * Math.cos(a),
      cy + (stemTopHw + 0.9 * scale) * (e / R) * 1.5 * Math.sin(a)
    );
  if (c.sp.under === 'pores') {
    const disc: Surf = {
      at: (a, v) => rimAt(a, 1 - v),
      u0: 0,
      u1: TAU,
      shade: () => 0,
    };
    const area = Math.PI * R * e;
    const want = Math.min(200, Math.round(area / (10.5 * scale * scale)));
    const pts = scatter(rng, disc, want, 2.7 * scale, 0.05, 0.93, 1600);
    for (const q of pts) {
      if (c.occ.some((poly) => inPoly(q.p, poly))) continue;
      // Stippled thickly on the dark side, thinning out toward the light.
      const dark = 0.5 + 0.5 * Math.cos(q.u);
      if (rng.next() > 0.5 + 0.5 * dark) continue;
      dot1(
        c.ink,
        rng.next() < 0.2 + 0.3 * dark ? 'dark' : 'mid',
        rng,
        q.p,
        rng.range(0.4, 0.75 + 0.25 * dark) * scale
      );
    }
    // The tube layer has a thickness: a second, broken line inside the far edge.
    const inner = arc(f, R * 0.955, e * 0.86, Math.PI * 0.1, Math.PI * 0.9);
    for (const run of outside(inner, c.occ)) {
      contour(c.ink, 'pale', rng, run, {
        w: 0.7,
        seg: [8, 20],
        gap: 0.7,
        gapMax: 4,
        drift: 0.3,
      });
    }
    return;
  }
  const dark = c.sp.under === 'dark gills';
  const n = Math.round((dark ? 58 : 40) * clamp(R / (55 * scale), 0.72, 1.25));
  const tone = gillTone(c);
  for (let i = 0; i < n; i++) {
    const a = ((i + rng.range(-0.32, 0.32)) / n) * TAU;
    const short = !dark ? rng.next() < 0.28 : rng.next() < 0.2;
    const pOut = rimAt(a, rng.range(0.955, 0.985));
    const inner = collarAt(a);
    const pIn = short ? mix(pOut, inner, rng.range(0.3, 0.6)) : inner;
    const len = dist(pIn, pOut);
    if (len < 1.2) continue;
    // Gills belly downward a little between stem and margin.
    const bow =
      len * 0.035 * (Math.cos(a) > 0 ? -1 : 1) * (Math.sin(a) > 0 ? 1 : 0.5);
    const g = bowed(pOut, pIn, bow);
    for (const run of outside(g, c.occ)) {
      if (pathLen(run) < 1.2) continue;
      line(c.ink, tone, rng, run, {
        w: dark ? 0.66 : 0.52,
        drift: 0.22,
        driftLen: 14,
        tremor: 0.05,
        tin: 1.2,
        inMin: 0.5,
        tout: len * 0.7,
        outMin: 0.12,
        press: 0.15,
      });
    }
  }
};

const washUnderBelow = (c: Ctx, k: Skel): void => {
  const { f, R, e } = k;
  const ellipse: Pt[] = rimArc(c, k, 0, TAU).slice(0, -1);
  const u = UNDER[c.sp.under];
  wash(c, ellipse, u.fill, u.op, 1.8, 1.1, 6);
  if (c.sp.under === 'dark gills') {
    // A second, wetter pass close under the cap edge.
    wash(
      c,
      arc(f, R * 0.96, e * 0.8, Math.PI * 0.95, TAU + Math.PI * 0.05, -e * 0.1),
      '#3f2c2a',
      0.4,
      1.5,
      0.6,
      6
    );
  }
};

type Body = { c: (s: number) => Pt; w: (s: number) => Pt; len: number };

/** Left and right silhouettes of a funnel paired at equal distance from the rim. */
const funnelBody = (gl: readonly Pt[], gr: readonly Pt[]): Body => {
  const len = Math.min(pathLen(gl), pathLen(gr));
  const n = 60;
  const l = resample(slice(gl, 0, len / pathLen(gl)), n);
  const r = resample(slice(gr, 0, len / pathLen(gr)), n);
  const pick = (s: number): [Pt, Pt] => {
    const x = clamp(s / len, 0, 1) * n;
    const i = Math.min(n - 1, Math.floor(x));
    const t = x - i;
    return [mix(nth(l, i), nth(l, i + 1), t), mix(nth(r, i), nth(r, i + 1), t)];
  };
  return {
    c: (s) => {
      const [a, b] = pick(s);
      return mix(a, b, 0.5);
    },
    w: (s) => {
      const [a, b] = pick(s);
      return mul(sub(b, a), 0.5);
    },
    len,
  };
};

const drawUnderFunnel = (c: Ctx, k: Skel, scale: number): void => {
  const rng = c.ri;
  const { f, R, e } = k;
  const flankLen = pathLen(k.flankL);
  const gl = [
    ...k.flankL,
    ...k.stemL.slice(1, Math.ceil(k.stemL.length * 0.45)),
  ];
  const gr = [
    ...k.flankR,
    ...k.stemR.slice(1, Math.ceil(k.stemR.length * 0.45)),
  ];
  const body = funnelBody(gl, gr);
  const at = (phi: number, s: number): Pt => {
    const w = body.w(s);
    const kk = (e / R) * hyp(w) * Math.cos(phi);
    return off(off(body.c(s), w, Math.sin(phi)), f.uy, kk);
  };
  // Wash over the flanks, running a little way down the stem.
  const region: Pt[] = [];
  const near = arc(f, R, e, Math.PI, 0);
  region.push(...near);
  const sEnd = Math.min(body.len, flankLen * c.rw.range(1.2, 1.45));
  // Past the foot of the funnel the colour runs out in a tongue down the stem.
  const reach = (s: number): number =>
    HALF * clamp((sEnd - s) / Math.max(1, sEnd - flankLen * 0.92), 0, 1) ** 0.6;
  for (let i = 1; i <= 12; i++)
    region.push(at(reach((i / 12) * sEnd), (i / 12) * sEnd));
  for (let i = 11; i >= 1; i--)
    region.push(at(-reach((i / 12) * sEnd), (i / 12) * sEnd));
  const u = UNDER[c.sp.under];
  wash(c, region, u.fill, u.op, 1.6, 1.2, 6);
  if (c.sp.under === 'pores') {
    const surf: Surf = {
      at: (phi, v) => at(phi, v * flankLen * 1.02),
      u0: -1.4,
      u1: 1.4,
      shade: () => 0,
    };
    const pts = scatter(rng, surf, 190, 2.8 * scale, 0.03, 1, 1600);
    for (const q of pts) {
      const dark = 0.5 + 0.5 * Math.sin(q.u);
      if (rng.next() > 0.5 + 0.5 * dark) continue;
      dot1(
        c.ink,
        rng.next() < 0.2 + 0.3 * dark ? 'dark' : 'mid',
        rng,
        q.p,
        rng.range(0.4, 0.75 + 0.25 * dark) * scale
      );
    }
    return;
  }
  const dark = c.sp.under === 'dark gills';
  const n = dark ? 36 + rng.int(5) : 25 + rng.int(4);
  for (let i = 0; i < n; i++) {
    const phi = -1.47 + ((i + rng.range(0.2, 0.8)) / n) * 2.94;
    const short = rng.next() < 0.22;
    const s0 = rng.range(0.6, 1.8) * scale;
    const s1 = short
      ? flankLen * rng.range(0.3, 0.6)
      : Math.min(body.len, flankLen * rng.range(0.92, 1.3));
    const g: Pt[] = [];
    const m = 12;
    for (let j = 0; j <= m; j++) g.push(at(phi, lerp(s0, s1, j / m)));
    line(c.ink, gillTone(c), rng, g, {
      w: dark ? 0.68 : 0.54,
      drift: 0.3,
      driftLen: 18,
      tremor: 0.05,
      tin: 1.2,
      inMin: 0.5,
      tout: (s1 - s0) * 0.6,
      outMin: 0.1,
    });
  }
};

// --- stem, ring, ground -----------------------------------------------------------

const drawStem = (c: Ctx, k: Skel, scale: number, funnel: boolean): void => {
  const rng = c.ri;
  const n = k.centre.length;
  const at = (i: number, across: number): Pt =>
    mix(nth(k.stemL, i), nth(k.stemR, i), across);
  // The stem is left as paper, with one thin wash down the side away from
  // the light and a soft shadow where the cap overhangs it.
  const shadeRegion: Pt[] = [];
  const nz = makeNoise(c.rw.int(0x7fffffff));
  const lo = c.rw.range(0.5, 0.66);
  for (let i = 0; i < n; i += 3) {
    shadeRegion.push(at(i, clamp(lo + 0.22 * nz(i / 11), 0.3, 0.88)));
  }
  for (let i = n - 1; i >= 0; i -= 3) shadeRegion.push(at(i, 0.97));
  wash(c, shadeRegion, STEM_SHADE, 0.34, 1.4, 1.2, 6);
  if (c.rw.next() < 0.45) {
    // Some stems take a faint flush of the cap's colour toward the foot.
    // Two thin passes with slanting, staggered upper edges, so the colour
    // comes on gradually instead of starting at a line.
    const slant =
      Math.round(n * c.rw.range(0.08, 0.16)) * (c.rw.next() < 0.5 ? -1 : 1);
    holdIn(c, [...k.stemL, ...[...k.stemR].reverse()]);
    for (const pass of [0, 1]) {
      const from = Math.round(n * (c.rw.range(0.42, 0.6) + pass * 0.17));
      const il = clamp(from - slant, 2, n - 4);
      const ir = clamp(from + slant, 2, n - 4);
      const flush: Pt[] = [];
      for (let i = il; i < n; i += 3) flush.push(at(i, -0.05));
      for (let i = n - 1; i >= ir; i -= 3) flush.push(at(i, 1.05));
      if (flush.length > 4)
        wash(c, flush, c.pal.light, 0.16, 1.5, 1, 6, 'soft', 2.5);
    }
    c.clip = -1;
  }
  if (!funnel) {
    const m = Math.min(
      n - 1,
      Math.round((n * (k.e * 1.9 + 11 * scale)) / pathLen(k.centre))
    );
    const top: Pt[] = [];
    // Deepest right under the cap and on the dark side, thinning to nothing.
    const up = mul(tangent(k.centre, 0), -4 * scale);
    top.push(add(at(0, 1.02), up), add(at(0, 0.02), up));
    for (let i = 0; i <= m; i += 2)
      top.push(at(i, 0.04 + 0.84 * Math.pow(i / m, 1.5)));
    for (let i = m; i >= 0; i -= 2) top.push(at(i, 1.02));
    holdIn(c, [...k.stemL, ...[...k.stemR].reverse()]);
    wash(c, top, STEM_SHADE, 0.5, 0.6, 0.4, 5, 'soft');
    if (c.sp.under === 'dark gills') {
      // Among dark gills the top of the stem is in their shadow and their colour.
      const m2 = Math.max(4, Math.round((n * k.e * 1.25) / pathLen(k.centre)));
      const deep: Pt[] = [add(at(0, 1.05), up), add(at(0, -0.05), up)];
      for (let i = 0; i <= m2; i += 2) deep.push(at(i, -0.05 + 0.5 * (i / m2)));
      for (let i = m2; i >= 0; i -= 2) deep.push(at(i, 1.05));
      wash(c, deep, UNDER['dark gills'].fill, 0.5, 0.5, 0.4, 4, 'soft');
    }
    c.clip = -1;
  }

  const ringPolys = k.ring ? [k.ring.poly] : [];
  const endL = 1 - rng.range(0.005, 0.03);
  const endR = 1 - rng.range(0.005, 0.03);
  // Lines run a little way up into the gills before they stop.
  const leftGuide = funnel
    ? [...k.flankL, ...slice(k.stemL, 0.01, endL)]
    : slice(k.stemL, rng.range(0, 0.015), endL);
  const rightGuide = funnel
    ? [...k.flankR, ...slice(k.stemR, 0.01, endR)]
    : slice(k.stemR, rng.range(0, 0.015), endR);
  for (const run of outside(leftGuide, ringPolys)) {
    contour(c.ink, 'dark', rng, run, {
      w: 1.1,
      drift: 0.7,
      driftLen: 30,
      tremor: 0.1,
      seg: [24, 62],
      gap: 0.5,
      gapMax: 3.4,
      weight: shadeWeight(1),
    });
  }
  for (const run of outside(rightGuide, ringPolys)) {
    contour(c.ink, 'dark', rng, run, {
      w: 1.15,
      drift: 0.7,
      driftLen: 30,
      tremor: 0.1,
      seg: [40, 90],
      gap: 0.14,
      weight: shadeWeight(-1),
    });
  }

  // Shading the engraver's way: fine broken lines running with the stem,
  // crowded toward the dark side.
  const stemType = c.sp.stem;
  const lines =
    stemType === 'stout'
      ? 3 + rng.int(3)
      : stemType === 'slender'
        ? 1 + rng.int(2)
        : 2 + rng.int(2);
  const gapW = stemType === 'stout' ? 0.085 : 0.15;
  let across = 1 - rng.range(gapW * 0.9, gapW * 1.4);
  const nzL = makeNoise(rng.int(0x7fffffff));
  for (let j = 0; j < lines; j++) {
    const t0 = rng.range(0.06, 0.3) + (funnel ? 0.05 : 0);
    const t1 = rng.range(0.6, 0.97) - 0.07 * j;
    const g: Pt[] = [];
    for (let i = Math.round(t0 * (n - 1)); i <= Math.round(t1 * (n - 1)); i++) {
      g.push(at(i, across + 0.025 * nzL(j * 9 + i / 10)));
    }
    for (const run of outside(g, ringPolys)) {
      contour(c.ink, j === 0 ? 'mid' : 'pale', rng, run, {
        w: 0.66 - 0.04 * j,
        drift: 0.3,
        driftLen: 16,
        tremor: 0.06,
        seg: [8 * scale, 30 * scale],
        gap: 0.75,
        gapMax: 5,
        tin: 2,
        tout: 7,
        outMin: 0.05,
      });
    }
    across -= rng.range(gapW * 0.8, gapW * 1.5);
  }
  // One or two stray fibres on the lit side.
  if (rng.next() < 0.7) {
    const a0 = rng.range(0.14, 0.4);
    const t0 = rng.range(0.3, 0.6);
    const t1 = Math.min(0.95, t0 + rng.range(0.1, 0.25));
    const g: Pt[] = [];
    for (let i = Math.round(t0 * (n - 1)); i <= Math.round(t1 * (n - 1)); i++) {
      g.push(at(i, a0));
    }
    for (const run of outside(g, ringPolys)) {
      line(c.ink, 'pale', rng, run, {
        w: 0.55,
        drift: 0.4,
        driftLen: 14,
        tin: 3,
        tout: 8,
        outMin: 0.05,
      });
    }
  }

  // Curved strokes across the stem where something overhangs it.
  const total = pathLen(k.centre);
  const tick = (i: number, reach: number): void => {
    const pr = nth(k.stemR, i);
    const pl = nth(k.stemL, i);
    const down = tangent(k.centre, i);
    const a = mix(pr, pl, rng.range(0.04, 0.1));
    const b = add(mix(pr, pl, reach), mul(down, rng.range(-1.4, -0.2) * scale));
    line(c.ink, 'mid', rng, bowed(a, b, -Math.min(1.5, dist(a, b) * 0.1)), {
      w: 0.7,
      drift: 0.2,
      tremor: 0.05,
      tin: 1,
      inMin: 0.5,
      tout: dist(a, b) * 0.8,
      outMin: 0.05,
    });
  };
  const span = (s0: number, len: number): void => {
    let s = s0 + rng.range(0.6, 1.6) * scale;
    let reach = rng.range(0.6, 0.85);
    while (s < Math.min(s0 + len, total * 0.95)) {
      tick(Math.round((s / total) * (n - 1)), clamp(reach, 0.15, 0.9));
      reach -= rng.range(0.08, 0.22);
      s += rng.range(2.4, 4) * scale;
    }
  };
  if (!funnel) span(k.e * 1.05, rng.range(7, 11) * scale);
  if (k.ring) {
    let exit = -1;
    let seen = false;
    for (let i = 0; i < n; i++) {
      const inside = inPoly(nth(k.centre, i), k.ring.poly);
      if (inside) seen = true;
      else if (seen) {
        exit = i;
        break;
      }
    }
    if (exit > 0) span((exit / (n - 1)) * total, rng.range(6, 10) * scale);
  }
};

const drawRing = (c: Ctx, r: Ring, scale: number): void => {
  const rng = c.ri;
  c.washes.push({
    d: polyD(r.poly),
    fill: '#ffffff',
    op: 1,
    kind: 'raw',
    clip: -1,
  });
  // Shadow the skirt throws on the stem beneath it.
  const hemMid = along(r.hem, 0.55);
  const hemL = along(r.hem, 0.3);
  const hemR = along(r.hem, 0.8);
  const dn = unit(sub(along(r.hem, 0.5), along(r.collar, 0.5)));
  wash(
    c,
    [
      hemL,
      hemMid,
      hemR,
      off(hemR, dn, 6 * scale),
      off(hemMid, dn, 8 * scale),
      off(hemL, dn, 5 * scale),
    ],
    STEM_SHADE,
    0.5,
    0.8,
    0.8,
    4
  );
  wash(
    c,
    [
      along(r.collar, 0.45),
      along(r.collar, 1),
      ...slice(r.right, 0.1, 1),
      along(r.hem, 0.5),
    ],
    STEM_SHADE,
    0.3,
    1,
    0.5,
    4
  );
  contour(c.ink, 'dark', rng, r.left, {
    w: 1.0,
    drift: 0.4,
    seg: [20, 40],
    weight: shadeWeight(1),
  });
  contour(c.ink, 'dark', rng, r.right, {
    w: 1.05,
    drift: 0.4,
    seg: [20, 40],
    weight: shadeWeight(-1),
  });
  contour(c.ink, 'dark', rng, r.hem, {
    w: 1.1,
    drift: 0.4,
    tremor: 0.14,
    seg: [9, 22],
    gap: 0.35,
    gapMax: 1.6,
    weight: shadeWeight(1, 0.75, 0.5),
  });
  contour(c.ink, 'mid', rng, r.collar, {
    w: 0.8,
    drift: 0.3,
    seg: [8, 18],
    gap: 0.6,
  });
  const folds = 3 + rng.int(3);
  for (let i = 0; i < folds; i++) {
    const u = (i + rng.range(0.25, 0.75)) / folds;
    const a = along(r.collar, lerp(0.12, 0.88, u));
    const b = along(r.hem, lerp(0.06, 0.94, u));
    const t0 = rng.range(0.1, 0.4);
    line(
      c.ink,
      'mid',
      rng,
      bowed(mix(a, b, t0), mix(a, b, rng.range(0.75, 0.97)), (u - 0.5) * 2.4),
      {
        w: 0.75,
        drift: 0.3,
        tin: 2,
        tout: 5,
      }
    );
  }
};

const drawGround = (c: Ctx, k: Skel, scale: number): void => {
  const rng = c.ri;
  const n = k.centre.length;
  const base = nth(k.centre, n - 1);
  const pl = nth(k.stemL, n - 1);
  const pr = nth(k.stemR, n - 1);
  const hw = dist(pl, pr) / 2;
  const kind = rng.int(4);
  const y = base.y;
  const spanL = hw + rng.range(9, 20);
  const spanR = hw + rng.range(12, 26);
  const soil = (
    i: number,
    x0: number,
    len: number,
    yy: number,
    w: number
  ): void => {
    line(
      c.ink,
      i < 2 ? 'dark' : 'mid',
      rng,
      bowed(
        P(x0, yy),
        P(x0 + len, yy + rng.range(-0.8, 1.1)),
        rng.range(-1.3, 1.3)
      ),
      { w, drift: 0.5, driftLen: 8, tremor: 0.16, tin: 1.5, tout: 6 }
    );
  };
  if (kind === 3) {
    // Pulled up and laid on the paper: closed base, threads of mycelium,
    // and the shadow it throws.
    const ca = off(pl, P(0, -1), 1.2);
    const cb = off(pr, P(0, -1), 1.2);
    line(c.ink, 'dark', rng, bowed(ca, cb, hw * rng.range(0.14, 0.24)), {
      w: 1.15,
      drift: 0.5,
      driftLen: 7,
      tremor: 0.2,
      tin: 2,
      tout: 3,
      outMin: 0.3,
    });

    const threads = 3 + rng.int(4);
    for (let i = 0; i < threads; i++) {
      const x0 = base.x + rng.range(-hw * 0.85, hw * 0.85);
      const p0 = P(x0, y + hw * 0.25);
      const dx = rng.range(-9, 9);
      const p1 = P(x0 + dx * 0.4 + rng.range(-2, 2), y + rng.range(3, 5));
      const p2 = P(x0 + dx, y + rng.range(5.5, 9));
      line(c.ink, 'mid', rng, spline([p0, p1, p2], false, 1), {
        w: 0.65,
        drift: 0.45,
        driftLen: 5,
        tin: 1,
        tout: 6,
        outMin: 0.05,
      });
    }
    for (let i = 0; i < 4 + rng.int(4); i++) {
      dot1(
        c.ink,
        'mid',
        rng,
        P(base.x + rng.range(-hw - 3, hw + 3), y + rng.range(1, 6)),
        rng.range(0.4, 0.9)
      );
    }
    const sh: Pt[] = [];
    const sx = base.x + hw * 0.4;
    const len = rng.range(16, 28);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU;
      sh.push(
        P(sx + len * 0.5 + Math.cos(a) * len * 0.55, y + 3 + Math.sin(a) * 2.6)
      );
    }
    wash(c, sh, EARTH, 0.4, 1, 1, 5, 'soft');
    for (let i = 0; i < 3 + rng.int(2); i++) {
      soil(
        i + 1,
        sx + rng.range(-2, 8),
        rng.range(7, 18),
        y + 2 + rng.range(0, 3.5),
        0.9
      );
    }
    return;
  }
  const earth: Pt[] = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    const rx = Math.cos(a) > 0 ? spanR : spanL;
    earth.push(
      P(base.x + Math.cos(a) * rx, y + 0.5 + Math.sin(a) * rng.range(2.2, 4.4))
    );
  }
  wash(c, earth, EARTH, 0.45, 1.5, 1.5, 5);
  // Earth drawn up against the foot of the stem on either side.
  for (const sgn of [-1, 1]) {
    const p = sgn < 0 ? pl : pr;
    const a = P(p.x - sgn * 0.3, p.y - rng.range(1.8, 3.6));
    const b = P(p.x + sgn * rng.range(5, 10), p.y + rng.range(0, 1.2));
    line(c.ink, 'dark', rng, bowed(a, b, sgn * rng.range(0.8, 1.8)), {
      w: 1.1,
      drift: 0.4,
      driftLen: 7,
      tremor: 0.14,
      tin: 1.5,
      tout: 5,
    });
  }
  const strokes = 2 + rng.int(3);
  for (let i = 0; i < strokes; i++) {
    const left = i % 2 === 0;
    const x0 = base.x + (left ? -1 : 1) * rng.range(hw + 3, hw + 10);
    soil(
      i + 1,
      x0,
      rng.range(6, 16) * (left ? -1 : 1),
      y + rng.range(0.6, 3.8),
      1.0
    );
  }
  if (rng.next() < 0.6) {
    soil(
      2,
      base.x - hw * rng.range(0.5, 0.9),
      hw * rng.range(1, 1.7),
      y + rng.range(0.4, 1.6),
      0.85
    );
  }
  const dots = 5 + rng.int(8);
  for (let i = 0; i < dots; i++) {
    dot1(
      c.ink,
      'mid',
      rng,
      P(base.x + rng.range(-spanL, spanR), y + rng.range(0.5, 4.5)),
      rng.range(0.4, 0.9)
    );
  }
  if (kind === 0 || kind === 1) {
    // Grass, in one or two tufts rather than a fence.
    const tufts = kind === 0 ? 1 : 2;
    for (let tIdx = 0; tIdx < tufts; tIdx++) {
      const sideSign = tIdx === 0 ? (rng.next() < 0.5 ? -1 : 1) : 0;
      const cx =
        base.x +
        (sideSign === 0 ? (rng.next() < 0.5 ? -1 : 1) : sideSign) *
          (hw + rng.range(3, 12));
      const blades = 2 + rng.int(4);
      const tuft: Pt[] = [];
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * TAU;
        tuft.push(
          P(
            cx + Math.cos(a) * rng.range(3, 5.5),
            y - 3.5 * scale + Math.sin(a) * rng.range(4, 7) * scale
          )
        );
      }
      wash(c, tuft, GRASS, 0.6, 1.5, 1.5, 4);
      for (let i = 0; i < blades; i++) {
        const h = rng.range(6, 20) * scale;
        const lean = rng.range(-0.6, 0.6);
        const p0 = P(cx + rng.range(-2.5, 2.5), y + rng.range(0.5, 2.5));
        const p2 = P(p0.x + lean * h, p0.y - h);
        const p1 = P(p0.x + lean * h * 0.2, p0.y - h * 0.55);
        line(
          c.ink,
          i % 3 === 0 ? 'mid' : 'dark',
          rng,
          spline([p0, p1, p2], false, 1),
          {
            w: 1.05,
            drift: 0.3,
            tin: 1,
            inMin: 0.7,
            tout: h * 0.8,
            outMin: 0.04,
          }
        );
      }
    }
  } else {
    // Moss and litter: little hooked strokes.
    const hooks = 5 + rng.int(6);
    for (let i = 0; i < hooks; i++) {
      const x0 = base.x + rng.range(-spanL, spanR);
      const yy = y + rng.range(-0.5, 3);
      const r = rng.range(1.2, 2.6);
      line(
        c.ink,
        'mid',
        rng,
        spline(
          [
            P(x0 - r, yy),
            P(x0, yy - r * rng.range(0.7, 1.3)),
            P(x0 + r, yy + 0.3),
          ],
          false,
          0.7
        ),
        {
          w: 0.85,
          drift: 0.15,
          tin: 1,
          tout: 2,
        }
      );
    }
    if (rng.next() < 0.5) {
      const sx = base.x + (rng.next() < 0.5 ? -1 : 1) * (hw + rng.range(7, 13));
      const rx = rng.range(3.2, 5.5);
      const stone: Pt[] = [];
      for (let i = 0; i <= 8; i++) {
        const a = Math.PI + (i / 8) * Math.PI;
        stone.push(
          P(
            sx + Math.cos(a) * rx * rng.range(0.85, 1.1),
            y + 1.8 + Math.sin(a) * rx * 0.62 * rng.range(0.8, 1.15)
          )
        );
      }
      contour(c.ink, 'dark', rng, spline(stone, false, 1), {
        w: 1.0,
        drift: 0.3,
        seg: [8, 16],
        gap: 0.4,
      });
    }
  }
};

// --- caps -----------------------------------------------------------------------

const drawCapBelow = (c: Ctx, k: Skel, scale: number): void => {
  const rng = c.ri;
  const { f, R, e, top } = k;
  const flat = c.sp.cap === 'flat';
  const s = flat ? bandSurf(top, f, R, e) : revSurf(top, f, R, e);
  const nearArc = rimArc(c, k, Math.PI, TAU);
  // The far edge is carried a little past each corner, as a pen overshoots.
  const farArc = rimArc(
    c,
    k,
    Math.PI + rng.range(0.02, 0.09),
    -rng.range(0.02, 0.09)
  );

  // Skin washes: a pale first wash, a second that leaves the lit side, a core shadow.
  const nearBack = [...nearArc].reverse();
  const skin = [...top, ...nearBack.slice(1, -1)];
  wash(c, skin, c.pal.light, 0.8, 3.3, 2.0, 6.5);
  holdIn(c, skin);
  const nzA = makeNoise(c.rw.int(0x7fffffff));
  const uB = c.rw.range(-0.62, -0.3);
  wash(
    c,
    skinRegionSide(s, (v) => uB + 0.22 * nzA(v * 3.1) + 0.5 * v, 0.93),
    c.pal.mid,
    0.62,
    1.4,
    0.8,
    6,
    'soft',
    0.6
  );
  const uC = c.rw.range(0.42, 0.7);
  wash(
    c,
    skinRegionSide(
      s,
      (v) => uC + 0.2 * nzA(9 + v * 3.4) + 0.25 * v,
      flat ? 0.9 : 0.74
    ),
    c.pal.deep,
    0.5,
    1.4,
    0.8,
    5.5,
    'soft',
    0.8
  );
  c.clip = -1;

  drawUnderBelow(c, k, scale);

  drawMarks(c, s, scale);
  hatchSkin(c, s, scale, c.sp.marks === 'plain' ? 1.25 : 0.7);

  // Outline, drawn last so the pen sits over the colour.
  // The lit side is drawn lightly and the pen lifts often; the dark side is
  // one or two firm strokes.
  const split = rng.range(0.4, 0.5);
  contour(c.ink, 'dark', rng, slice(top, 0, split + 0.02), {
    w: 1.2,
    drift: 0.8,
    driftLen: 34,
    tremor: 0.1,
    seg: [20, 52],
    gap: 0.55,
    gapMax: 4.2,
    weight: shadeWeight(-1),
  });
  contour(c.ink, 'dark', rng, slice(top, split - 0.02, 1), {
    w: 1.25,
    drift: 0.8,
    driftLen: 34,
    tremor: 0.1,
    seg: [45, 100],
    gap: 0.12,
    weight: shadeWeight(-1),
  });
  if (c.sp.marks === 'scaly') drawTufts(c, top, scale);
  for (const run of outside(farArc, c.occ)) {
    contour(c.ink, 'dark', rng, run, {
      w: 1.2,
      drift: 0.7,
      driftLen: 30,
      seg: [30, 70],
      gap: 0.25,
      weight: shadeWeight(1, 0.8, 0.45),
    });
  }
  contour(c.ink, 'dark', rng, nearArc, {
    w: 0.85,
    drift: 0.7,
    driftLen: 30,
    seg: [22, 55],
    gap: 0.45,
    gapMax: 3,
  });
};

const drawCapFunnel = (c: Ctx, k: Skel, scale: number): void => {
  const rng = c.ri;
  const { f, R, e } = k;
  const s = discSurf(f, R, e);
  // A living rim is never a clean ellipse.
  const nz = makeNoise(rng.int(0x7fffffff));
  const lobes = rng.range(1.6, 2.6);
  const rim = (a: number): Pt => {
    const m = 1 + 0.035 * nz(a * lobes) * Math.abs(Math.sin(a));
    const lift = 0.14 * e * nz(5 + a * lobes * 0.8) * Math.abs(Math.sin(a));
    return world(f, R * m * Math.cos(a), e * m * Math.sin(a) + lift);
  };
  const sample = (a0: number, a1: number): Pt[] => {
    const n = Math.ceil((Math.abs(a1 - a0) * R) / 1.3);
    const out: Pt[] = [];
    for (let i = 0; i <= n; i++) out.push(rim(lerp(a0, a1, i / n)));
    return out;
  };
  const far = sample(Math.PI, TAU);
  const near = sample(Math.PI, 0);
  const whole = sample(0, TAU).slice(0, -1);

  drawUnderFunnel(c, k, scale);

  wash(c, whole, c.pal.light, 0.8, 3, 1.9, 6.5);
  // Shade on the inner wall that faces away from the light, and down the throat.
  const wall: Pt[] = [];
  const a0 = Math.PI * c.rw.range(0.52, 0.66);
  const a1 = Math.PI * c.rw.range(1.42, 1.58);
  for (let i = 0; i <= 12; i++) wall.push(s.at(lerp(a0, a1, i / 12), 0.03));
  for (let i = 12; i >= 0; i--) {
    const t = i / 12;
    wall.push(s.at(lerp(a0, a1, t), 0.08 + 0.58 * Math.sin(t * Math.PI)));
  }
  holdIn(c, whole);
  wash(c, wall, c.pal.mid, 0.6, 1.2, 0.6, 6, 'soft', 0.6);
  const throat: Pt[] = [];
  const tv = c.rw.range(0.62, 0.72);
  for (let i = 0; i < 10; i++)
    throat.push(s.at((i / 10) * TAU, tv + 0.06 * Math.cos((i / 10) * TAU)));
  wash(c, throat, c.pal.deep, 0.55, 1, 1, 5, 'soft');
  c.clip = -1;

  drawMarks(c, s, scale);
  hatchSkin(c, s, scale, 1);

  contour(c.ink, 'dark', rng, far, {
    w: 1.1,
    drift: 0.7,
    driftLen: 30,
    seg: [40, 90],
    gap: 0.3,
    weight: shadeWeight(-1, 0.75, 0.5),
  });
  contour(c.ink, 'dark', rng, near, {
    w: 1.25,
    drift: 0.7,
    driftLen: 30,
    seg: [35, 80],
    gap: 0.2,
    weight: shadeWeight(1, 0.85, 0.4),
  });
  if (c.sp.marks === 'scaly') drawTufts(c, far, scale);
};

// --- assembly ---------------------------------------------------------------------

const buildSkel = (sp: Species, rng: Rng): Skel => {
  const plan = planCap(sp, rng);
  const funnel = sp.cap === 'funnel';
  const stem = planStem(sp, rng, plan.stemLen, plan.R * (funnel ? 0.3 : 0.56));
  const topPt = nth(stem.centre, 0);
  const up = mul(tangent(stem.centre, 0), -1);
  const lean = Math.atan2(up.x, -up.y);
  const wobble = sp.cap === 'funnel' ? 0.2 : sp.cap === 'flat' ? 0.14 : 0.12;
  const most = sp.cap === 'flat' ? 0.22 : 0.36;
  const tilt = clamp(lean * 0.8 + rng.range(-wobble, wobble), -most, most);
  const uy = rot(P(0, 1), tilt);
  const ux = P(uy.y, -uy.x);
  const o = off(topPt, uy, -plan.attach);
  const f: Frame = { o, ux, uy };
  let top = plan.top.map((p) => world(f, p.x, p.y));
  if (top.length > 0 && sp.cap !== 'button' && rng.next() < 0.3) {
    const at = rng.next() < 0.5 ? rng.range(0.1, 0.3) : rng.range(0.7, 0.9);
    top = nibble(rng, top, at, rng.range(4, 7.5), rng.range(2.2, 4.2), 1);
  }
  let flankL: Pt[] = [];
  let flankR: Pt[] = [];
  let centre = stem.centre;
  let hw = stem.hw;
  if (funnel) {
    const ws = nth(stem.hw, 0);
    const side = (sign: number): Pt[] => {
      const pw = plan.flankPow * rng.range(0.92, 1.1);
      const ctrl: Pt[] = [];
      for (const d of [0, 0.035, 0.12, 0.26, 0.44, 0.64, 0.84, 1]) {
        const x =
          ws +
          (plan.R - ws) *
            Math.pow(1 - d, pw) *
            (d === 0 || d === 1 ? 1 : rng.range(0.97, 1.03));
        ctrl.push(world(f, sign * x, d * plan.depth));
      }
      return spline(ctrl, false, 1.1);
    };
    flankL = side(-1);
    flankR = side(1);
    // The stem leaves the funnel along the cap's own axis.
    const blendN = Math.min(centre.length, 10);
    centre = centre.map((p, i) =>
      i < blendN ? mix(off(topPt, uy, dist(p, topPt)), p, i / blendN) : p
    );
    hw = [...stem.hw];
  }
  const sides = stemSides(rng, centre, hw);
  const ring =
    sp.ring === 'ringed'
      ? planRing(rng, centre, hw, sp.stem === 'stout', funnel)
      : undefined;
  return {
    centre,
    hw,
    stemL: sides.l,
    stemR: sides.r,
    f,
    R: plan.R,
    e: plan.e,
    top,
    flankL,
    flankR,
    ring,
  };
};

const mapSkel = (k: Skel, s: number, tx: number, ty: number): Skel => {
  const m = (p: Pt): Pt => P(tx + p.x * s, ty + p.y * s);
  const mm = (l: readonly Pt[]): Pt[] => l.map(m);
  return {
    centre: mm(k.centre),
    hw: k.hw.map((w) => w * s),
    stemL: mm(k.stemL),
    stemR: mm(k.stemR),
    f: { o: m(k.f.o), ux: k.f.ux, uy: k.f.uy },
    R: k.R * s,
    e: k.e * s,
    top: mm(k.top),
    flankL: mm(k.flankL),
    flankR: mm(k.flankR),
    ring: k.ring
      ? {
          left: mm(k.ring.left),
          right: mm(k.ring.right),
          hem: mm(k.ring.hem),
          collar: mm(k.ring.collar),
          poly: mm(k.ring.poly),
        }
      : undefined,
  };
};

const VIEW_W = 200;
const VIEW_H = 240;

const fitSkel = (k: Skel, rng: Rng): { k: Skel; scale: number } => {
  const rimPts = [...arc(k.f, k.R, k.e, 0, TAU)];
  const b = bbox([
    k.centre,
    k.stemL,
    k.stemR,
    k.top,
    k.flankL,
    k.flankR,
    rimPts,
    k.ring ? k.ring.poly : [],
  ]);
  const bw = b.x1 - b.x0;
  const bh = b.y1 - b.y0;
  const availW = VIEW_W - 24;
  const availH = VIEW_H - 14 - 22;
  const want = rng.range(0.8, 1);
  const scale = Math.min(availW / bw, (availH * want) / bh, 1.3);
  const slack = availW - bw * scale;
  const tx = 12 + slack * rng.range(0.3, 0.7) - b.x0 * scale;
  const ty = VIEW_H - 19 - b.y1 * scale;
  return { k: mapSkel(k, scale, tx, ty), scale };
};

const INK_FILL: Record<Tone, { fill: string; op: number }> = {
  dark: { fill: '#33251a', op: 0.93 },
  mid: { fill: '#3b2a1a', op: 0.84 },
  pale: { fill: '#56412b', op: 0.72 },
};

export const specimenSvg = (id: number, opts?: { uid?: string }): string => {
  const sp = species(id);
  const uid = opts?.uid ?? `m${id}`;
  const rs = makeRng(`pen:shape:${id}`);
  const fit = fitSkel(buildSkel(sp, rs), rs);
  const k = fit.k;
  const scale = clamp(fit.scale, 0.85, 1.15);
  const funnel = sp.cap === 'funnel';
  const c: Ctx = {
    sp,
    pal: PALS[sp.colour],
    ink: newInk(),
    ri: makeRng(`pen:ink:${id}`),
    rw: makeRng(`pen:wash:${id}`),
    washes: [],
    occ: [],
    slip: P(0, 0),
    rimM: () => 1,
    clips: [],
    clip: -1,
  };
  c.slip = P(c.rw.range(-1.1, 1.1), c.rw.range(-0.9, 0.9));
  const rimNz = makeNoise(rs.int(0x7fffffff));
  const rimPh = rs.range(0, 20);
  c.rimM = (a) => 1 + 0.1 * rimNz(rimPh + a * 1.6) * Math.sin(a) ** 2;
  const stemPoly = [...k.stemL, ...[...k.stemR].reverse()];
  c.occ = k.ring ? [stemPoly, k.ring.poly] : [stemPoly];

  if (funnel) {
    drawStem(c, k, scale, true);
    drawGround(c, k, scale);
    drawCapFunnel(c, k, scale);
  } else {
    // Underside first, then the stem in front of it, then the skin and outline.
    washUnderBelow(c, k);
    c.washes.push({
      d: polyD(stemPoly),
      fill: '#ffffff',
      op: 1,
      kind: 'raw',
      clip: -1,
    });
    drawStem(c, k, scale, false);
    drawGround(c, k, scale);
    drawCapBelow(c, k, scale);
  }
  if (k.ring) drawRing(c, k.ring, scale);

  const seed = 1 + (id % 97);
  const mottle = (bf: string, sd: number): string =>
    `<feTurbulence type="fractalNoise" baseFrequency="${bf}" numOctaves="4" seed="${sd}" result="a"/>` +
    `<feDisplacementMap in="SourceGraphic" in2="a" scale="5" xChannelSelector="R" yChannelSelector="G" result="d"/>`;
  // Wet wash: wandering edge, pigment pooled into a darker dried rim, mottled.
  const wet =
    `<filter id="${uid}w" x="-20%" y="-20%" width="140%" height="140%" color-interpolation-filters="sRGB">` +
    mottle('.045', seed) +
    `<feGaussianBlur in="d" stdDeviation="1.5" result="b"/>` +
    `<feColorMatrix in="b" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 -.85 1.5" result="m"/>` +
    `<feColorMatrix in="a" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 2.2 0 -.28" result="n"/>` +
    `<feComposite in="m" in2="n" operator="in" result="k"/>` +
    `<feComposite in="d" in2="k" operator="in"/>` +
    `</filter>`;
  // Soft glaze: laid into a damp wash, so it has no edge at all.
  const soft =
    `<filter id="${uid}s" x="-25%" y="-25%" width="150%" height="150%" color-interpolation-filters="sRGB">` +
    mottle('.06', seed + 7) +
    `<feGaussianBlur in="d" stdDeviation="2" result="b"/>` +
    `<feColorMatrix in="a" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 2.4 0 -.3" result="n"/>` +
    `<feComposite in="b" in2="n" operator="in"/>` +
    `</filter>`;
  const washSvg = c.washes
    .filter((w) => w.d !== '')
    .map((w) =>
      w.kind === 'raw'
        ? `<path d="${w.d}" fill="${w.fill}"/>`
        : `<path d="${w.d}" fill="${w.fill}" opacity="${w.op}" filter="url(#${uid}${w.kind === 'soft' ? 's' : 'w'})"${w.clip >= 0 ? ` clip-path="url(#${uid}c${w.clip})"` : ''}/>`
    )
    .join('');
  const clipSvg = c.clips
    .map((d, i) => `<clipPath id="${uid}c${i}"><path d="${d}"/></clipPath>`)
    .join('');
  const inkSvg = (['pale', 'mid', 'dark'] as const)
    .filter((t) => c.ink[t].length > 0)
    .map((t) => {
      const st = INK_FILL[t];
      return `<path d="${c.ink[t].join('')}" fill="${st.fill}" fill-opacity="${st.op}"/>`;
    })
    .join('');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VIEW_W} ${VIEW_H}">` +
    `<defs>${wet}${soft}${clipSvg}</defs>${washSvg}${inkSvg}</svg>`
  );
};

/** A sheet of laid paper: mottled tone, faint laid and chain lines, a few specks. */
export const paperTileSvg = (): string => {
  const rng = makeRng('pen:paper');
  let specks = '';
  for (let i = 0; i < 26; i++) {
    const x = rng.range(4, 252);
    const y = rng.range(4, 252);
    const r = rng.range(0.35, 0.9);
    specks += `M${x.toFixed(1)} ${y.toFixed(1)}l${r.toFixed(1)} ${(r * 0.4).toFixed(1)}l${(-r * 0.5).toFixed(1)} ${r.toFixed(1)}z`;
  }
  let fibres = '';
  for (let i = 0; i < 12; i++) {
    const x = rng.range(10, 240);
    const y = rng.range(10, 240);
    const dx = rng.range(-7, 7);
    const dy = rng.range(-7, 7);
    fibres += `M${x.toFixed(1)} ${y.toFixed(1)}q${(dx * 0.5 + rng.range(-2, 2)).toFixed(1)} ${(dy * 0.5 + rng.range(-2, 2)).toFixed(1)} ${dx.toFixed(1)} ${dy.toFixed(1)}`;
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">` +
    `<defs><filter id="p" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">` +
    `<feTurbulence type="fractalNoise" baseFrequency=".02 .035" numOctaves="5" seed="11" stitchTiles="stitch"/>` +
    `<feColorMatrix type="matrix" values="0 0 0 0 .45 0 0 0 0 .34 0 0 0 0 .2 0 0 0 .13 -.04"/>` +
    `</filter>` +
    `<pattern id="l" width="256" height="2.56" patternUnits="userSpaceOnUse"><rect width="256" height=".9" fill="#5a4326" opacity=".05"/></pattern>` +
    `<pattern id="c" width="64" height="256" patternUnits="userSpaceOnUse"><rect x="20" width="1.1" height="256" fill="#5a4326" opacity=".045"/></pattern></defs>` +
    `<rect width="256" height="256" filter="url(#p)"/>` +
    `<rect width="256" height="256" fill="url(#l)"/><rect width="256" height="256" fill="url(#c)"/>` +
    `<path d="${specks}" fill="#6b4f2c" opacity=".22"/>` +
    `<path d="${fibres}" fill="none" stroke="#7a5c36" stroke-width=".5" opacity=".13"/>` +
    `</svg>`
  );
};
