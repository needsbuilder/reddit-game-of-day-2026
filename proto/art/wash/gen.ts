// "Wash" specimen generator: a field naturalist's colour study.
//
// The watercolour carries the form (layered washes, pooled edges, soft shadow
// glazes, bare paper on the light side). Ink is sparse and late: a broken sepia
// line for the margin, the gills, the ring and the dark side of the stem.
//
// Pure: no DOM, no Math.random, no Date. Same species id, same drawing.

import { makeRng, type Rng } from '../../../src/shared/prng.ts';
import { species, type Species } from '../../../src/shared/species.ts';
import {
  type Pt,
  add,
  area,
  at,
  bbox,
  bezier,
  blob,
  clamp,
  clipRuns,
  dist,
  dot,
  flick,
  inPoly,
  lerp,
  mix,
  mul,
  n1,
  nearestIdx,
  offset,
  port,
  pp,
  resample,
  resampleClosed,
  ribbon,
  sampler,
  smooth,
  spline,
  sub,
  tangentAt,
  unit,
  wobble,
} from './geom.ts';

// Direction towards the light: upper left, as in most plates.
const LIGHT: Pt = [-0.62, -0.78];
/** 1 = facing fully away from the light, -1 = facing it. */
const shadeOf = (outward: Pt): number => -dot(outward, LIGHT);

type Pigment = {
  /** dilute tint */ t: string;
  /** the colour */ a: string;
  /** shadow glaze */ b: string;
  /** deepest touch */ c: string;
  /** markings */ mark: string;
  /** a second pigment charged into the wet wash */ hint: string;
};

const CAP: Record<Species['colour'], Pigment> = {
  bone: {
    t: '#f0e6cf',
    a: '#e9dcbd',
    b: '#b3a283',
    c: '#857562',
    mark: '#8a6c48',
    hint: '#c39a78',
  },
  ochre: {
    t: '#ecc673',
    a: '#d99a2c',
    b: '#b4741f',
    c: '#7f4f18',
    mark: '#693f14',
    hint: '#b0522a',
  },
  madder: {
    t: '#d48392',
    a: '#a83853',
    b: '#84233d',
    c: '#5a182e',
    mark: '#4e172a',
    hint: '#6f3c74',
  },
  slate: {
    t: '#b7c6d5',
    a: '#7f9ab6',
    b: '#5e7894',
    c: '#384c63',
    mark: '#222f3d',
    hint: '#5a7868',
  },
};

// Neighbouring mixes each colour may lean towards, never out of its family.
const DRIFT: Record<Species['colour'], readonly [string, string]> = {
  bone: ['#e3d3b0', '#efe3d0'],
  ochre: ['#cf8a2e', '#e2b03c'],
  madder: ['#9a2f52', '#b4475c'],
  slate: ['#7799ad', '#8a97bc'],
};

type UnderPigment = { a: string; b: string; line: string; lineOp: number };

const UNDER: Record<Species['under'], UnderPigment> = {
  'pale gills': { a: '#eadcb8', b: '#aa9470', line: '#6a4f37', lineOp: 0.85 },
  'dark gills': { a: '#6a463c', b: '#3b2520', line: '#24150f', lineOp: 0.9 },
  pores: { a: '#c9b77c', b: '#8c7841', line: '#4f3d1c', lineOp: 0.9 },
};

const STEM = { a: '#eadfc4', b: '#a59375', c: '#6c5b48' };
const INK = '#3d2817';
const GRAPHITE = '#756c63';

// Right-hand half profiles, rim end first, apex last, in (R, Hh) units with y
// up negative. Three constructions per shape.
const PROFILES: Record<
  'button' | 'dome' | 'flat' | 'bell',
  readonly (readonly Pt[])[]
> = {
  button: [
    [
      [0.64, 0],
      [0.9, -0.2],
      [1, -0.62],
      [0.95, -1.1],
      [0.7, -1.5],
      [0.32, -1.72],
      [0, -1.78],
    ],
    [
      [0.61, 0],
      [0.86, -0.24],
      [0.96, -0.75],
      [0.92, -1.35],
      [0.7, -1.82],
      [0.34, -2.1],
      [0, -2.17],
    ],
    [
      [0.65, 0],
      [0.93, -0.18],
      [1.03, -0.55],
      [0.95, -0.98],
      [0.68, -1.32],
      [0.3, -1.56],
      [0.08, -1.68],
      [0, -1.72],
    ],
  ],
  dome: [
    [
      [1, 0],
      [0.99, -0.25],
      [0.9, -0.55],
      [0.7, -0.82],
      [0.38, -0.96],
      [0, -1],
    ],
    [
      [1, 0],
      [0.96, -0.2],
      [0.82, -0.5],
      [0.58, -0.76],
      [0.3, -0.94],
      [0.1, -1.04],
      [0, -1.07],
    ],
    [
      [0.96, 0],
      [1.01, -0.15],
      [0.96, -0.44],
      [0.78, -0.72],
      [0.45, -0.9],
      [0, -0.96],
    ],
  ],
  flat: [
    [
      [1, 0],
      [0.99, -0.45],
      [0.93, -0.8],
      [0.75, -0.95],
      [0.4, -1],
      [0.15, -1.08],
      [0, -1.12],
    ],
    [
      [1, 0],
      [0.985, -0.4],
      [0.92, -0.72],
      [0.72, -0.92],
      [0.38, -1],
      [0, -1.02],
    ],
    [
      [1, 0],
      [0.99, -0.5],
      [0.93, -0.88],
      [0.75, -1.03],
      [0.4, -0.97],
      [0, -0.9],
    ],
  ],
  bell: [
    [
      [1, 0],
      [0.86, -0.1],
      [0.7, -0.35],
      [0.56, -0.8],
      [0.4, -1.3],
      [0.2, -1.72],
      [0.07, -1.9],
      [0, -1.95],
    ],
    [
      [1, 0],
      [0.84, -0.08],
      [0.7, -0.3],
      [0.62, -0.75],
      [0.5, -1.2],
      [0.33, -1.58],
      [0.14, -1.8],
      [0, -1.87],
    ],
    [
      [1, 0],
      [0.8, -0.12],
      [0.62, -0.4],
      [0.52, -0.9],
      [0.4, -1.4],
      [0.22, -1.75],
      [0.1, -1.9],
      [0.06, -2.02],
      [0, -2.08],
    ],
  ],
};

// Funnel wall: (remaining flare 1..0, depth 0..1). Trumpet, wedge, goblet.
const WALLS: readonly (readonly Pt[])[] = [
  [
    [1, 0],
    [0.62, 0.1],
    [0.34, 0.3],
    [0.15, 0.55],
    [0.05, 0.8],
    [0, 1],
  ],
  [
    [1, 0],
    [0.75, 0.2],
    [0.5, 0.45],
    [0.26, 0.7],
    [0.08, 0.9],
    [0, 1],
  ],
  [
    [1, 0],
    [0.9, 0.22],
    [0.7, 0.5],
    [0.42, 0.76],
    [0.14, 0.93],
    [0, 1],
  ],
];

type Dims = {
  variant: number;
  R: number;
  Hh: number;
  e: number;
  D: number;
  Ls: number;
  bx: number;
  c1: number;
  c2: number;
  crook: number;
  form: number;
  kappa: number;
  lean: number;
  hw: number;
  ringT: number;
  shear: number;
  /** 0, or where along the outline a slug has been at the cap */
  bite: number;
};

const dims = (sp: Species, r: Rng): Dims => {
  const variant = r.int(3);
  const side = r.next() < 0.5 ? -1 : 1;
  let R = 56;
  let Hh = 46;
  let e = 0.25;
  let D = 0;
  let capH = 46;
  let room = 1;
  if (sp.cap === 'button') {
    R = r.range(34, 40);
    Hh = R * r.range(0.95, 1.08);
    e = r.range(0.46, 0.54);
    capH = Hh * 1.8;
    room = 0.86;
  } else if (sp.cap === 'dome') {
    R = r.range(52, 60);
    Hh = R * r.range(0.78, 0.92);
    e = r.range(0.22, 0.27);
    capH = Hh;
  } else if (sp.cap === 'flat') {
    R = r.range(72, 80);
    Hh = R * r.range(0.38, 0.45);
    e = r.range(0.12, 0.15);
    capH = Hh * 1.1;
  } else if (sp.cap === 'bell') {
    R = r.range(40, 46);
    Hh = R * r.range(0.92, 1.06);
    e = r.range(0.25, 0.3);
    capH = Hh * 2;
    room = 0.92;
  } else {
    R = r.range(60, 70);
    e = r.range(0.27, 0.33);
    D = R * r.range(0.62, 0.8);
    Hh = D;
    capH = D + e * R;
  }
  const span = (196 - capH) * room;
  let Ls = span;
  let hw = 5;
  let bx = 0;
  let c1 = 0;
  let c2 = 0;
  if (sp.stem === 'stout') {
    Ls = span * r.range(0.64, 0.8);
    hw = r.range(14.5, 18.5);
    bx = r.range(-10, 10);
    c1 = r.range(-7, 7);
    c2 = r.range(-6, 6);
  } else if (sp.stem === 'slender') {
    Ls = span * r.range(0.86, 1);
    hw = r.range(4.2, 5.4);
    bx = r.range(-12, 12);
    c1 = r.range(-5, 5);
    c2 = r.range(-5, 5);
  } else {
    Ls = span * r.range(0.8, 0.94);
    hw = r.range(5.6, 7);
    bx = side * r.range(32, 44);
    c1 = side * r.range(40, 52);
    c2 = r.range(-4, 4);
  }
  return {
    variant,
    R,
    Hh,
    e,
    D,
    Ls,
    bx,
    c1,
    c2,
    crook: r.int(3),
    form: r.int(3),
    kappa: r.range(-0.2, 0.2) * (sp.stem === 'crooked' ? 0.6 : 1),
    lean: r.range(-0.12, 0.12),
    hw,
    ringT: sp.cap === 'funnel' ? r.range(0.3, 0.46) : r.range(0.2, 0.34),
    shear: r.range(-0.1, 0.1) * (sp.cap === 'flat' ? 0.4 : 1),
    bite: r.next() < 0.2 ? r.range(0.1, 0.3) * (r.next() < 0.5 ? 1 : -1) : 0,
  };
};

const scaleDims = (g: Dims, s: number): Dims => ({
  ...g,
  R: g.R * s,
  Hh: g.Hh * s,
  D: g.D * s,
  Ls: g.Ls * s,
  bx: g.bx * s,
  c1: g.c1 * s,
  c2: g.c2 * s,
});

type ConvexCap = {
  kind: 'convex';
  top: Pt[];
  near: Pt[];
  far: Pt[];
  ro: number;
  surf: (u: number, v: number) => Pt;
  latHalf: (v: number) => number;
  rim: (th: number, k: number) => Pt;
};

type FunnelCap = {
  kind: 'funnel';
  farArc: Pt[];
  nearArc: Pt[];
  wallL: Pt[];
  wallR: Pt[];
  ro: number;
  inner: (th: number, v: number) => Pt;
  wall: (th: number, s: number) => Pt;
};

type Skel = {
  cap: ConvexCap | FunnelCap;
  O: Pt;
  capUp: Pt;
  capRight: Pt;
  stemC: Pt[];
  stemL: Pt[];
  stemR: Pt[];
  stemPoly: Pt[];
  hw0: number;
  base: Pt;
  groundHalf: number;
  ext: Pt[];
};

const STEM_N = 30;

const skeleton = (sp: Species, g: Dims, id: number, origin: Pt): Skel => {
  const jr = makeRng(`wash:${id}:sk`);
  const frame =
    (a: number) =>
    (p: Pt): Pt => [
      origin[0] + Math.cos(a) * p[0] - Math.sin(a) * p[1],
      origin[1] + Math.sin(a) * p[0] + Math.cos(a) * p[1],
    ];
  const ca = g.lean + g.kappa;
  const cv = frame(ca);
  const sv = frame(g.lean);
  const capRight: Pt = [Math.cos(ca), Math.sin(ca)];
  const capUp: Pt = [Math.sin(ca), -Math.cos(ca)];
  const ext: Pt[] = [];

  let cap: ConvexCap | FunnelCap;
  let hw0 = g.hw;

  if (sp.cap !== 'funnel') {
    const set = PROFILES[sp.cap];
    const prof = set[g.variant] ?? set[0] ?? [];
    const m = prof.length - 1;
    const ctrl: Pt[] = [];
    for (let k = 0; k < m; k++) {
      const c = at(prof, k);
      const jx = k === 0 ? 1 : 1 + jr.range(-0.05, 0.05);
      const jy = k === 0 ? 1 : 1 + jr.range(-0.06, 0.06);
      ctrl.push([-c[0] * g.R * jx, c[1] * g.Hh * jy]);
    }
    ctrl.push([
      jr.range(-0.06, 0.06) * g.R,
      at(prof, m)[1] * g.Hh * (1 + jr.range(-0.04, 0.04)),
    ]);
    for (let k = m - 1; k >= 0; k--) {
      const c = at(prof, k);
      const jx = k === 0 ? 1 : 1 + jr.range(-0.05, 0.05);
      const jy = k === 0 ? 1 : 1 + jr.range(-0.06, 0.06);
      ctrl.push([c[0] * g.R * jx, c[1] * g.Hh * jy]);
    }
    const sheared = spline(ctrl, 7).map((p): Pt => [
      p[0] - g.shear * p[1],
      p[1],
    ]);
    const wb = wobble(jr, 50, (0.9 * g.R) / 56);
    const topLocal = offset(
      sheared,
      (i, t) => wb(i * 2.4) * Math.sin(Math.PI * t)
    );
    if (g.bite !== 0 && sp.cap !== 'button') {
      const tb = g.bite > 0 ? g.bite : 1 + g.bite;
      const c = at(topLocal, Math.round(tb * (topLocal.length - 1)));
      const inward = unit(sub([0, -g.Hh * 0.35], c));
      const rb = g.R * (sp.cap === 'flat' ? 0.07 : 0.1);
      const bc = sub(c, mul(inward, rb * 0.3));
      for (let i = 0; i < topLocal.length; i++) {
        const q = at(topLocal, i);
        if (dist(q, bc) < rb) {
          topLocal[i] = add(
            bc,
            mul(unit(add(sub(q, bc), mul(inward, rb * 0.7))), rb)
          );
        }
      }
    }
    const ro = at(prof, 0)[0] * g.R;
    hw0 = Math.min(g.hw, 0.6 * ro);

    const wr = wobble(jr, 2.4, 0.025);
    const wv = wobble(jr, 1.7, (1.9 * g.R) / 56);
    const rim = (th: number, k: number): Pt => {
      const s = Math.sin(th);
      const env = s * s;
      const rr = ro * k * (1 + wr(th) * env);
      return [rr * Math.cos(th), -g.e * rr * s + wv(th) * env * k];
    };
    const nearLocal: Pt[] = [];
    const farLocal: Pt[] = [];
    for (let i = 0; i <= 30; i++) {
      nearLocal.push(rim(Math.PI * (1 - i / 30), 1));
      farLocal.push(rim(Math.PI * (1 + i / 30), 1));
    }
    let apex = 0;
    for (let i = 0; i < topLocal.length; i++) {
      if (at(topLocal, i)[1] < at(topLocal, apex)[1]) apex = i;
    }
    const sL = sampler(topLocal.slice(0, apex + 1));
    const sR = sampler(topLocal.slice(apex).reverse());
    const lat = (v: number): { c: Pt; h: number; dir: Pt } => {
      const a = sL.at(v * sL.total);
      const b = sR.at(v * sR.total);
      return { c: mix(a, b, 0.5), h: dist(a, b) / 2, dir: unit(sub(b, a)) };
    };
    const topAtX = (x: number): Pt => {
      for (let i = 1; i < topLocal.length; i++) {
        const a = at(topLocal, i - 1);
        const b = at(topLocal, i);
        if (b[0] >= x && b[0] > a[0]) {
          return mix(a, b, clamp((x - a[0]) / (b[0] - a[0]), 0, 1));
        }
      }
      return at(topLocal, topLocal.length - 1);
    };
    const surf = (u: number, v: number): Pt => {
      if (sp.cap === 'flat') {
        const lo: Pt = [ro * u, -g.e * ro * Math.sqrt(Math.max(0, 1 - u * u))];
        return cv(mix(lo, topAtX(ro * u * 0.992), v));
      }
      const l = lat(v);
      const arch = g.e * l.h * Math.sqrt(Math.max(0, 1 - u * u));
      return cv(
        add(
          add(l.c, mul(l.dir, u * l.h)),
          mul(port(l.dir), arch * (1 - 0.25 * v))
        )
      );
    };
    cap = {
      kind: 'convex',
      top: topLocal.map(cv),
      near: nearLocal.map(cv),
      far: farLocal.map(cv),
      ro,
      surf,
      latHalf: (v: number): number => (sp.cap === 'flat' ? ro : lat(v).h),
      rim: (th: number, k: number): Pt => cv(rim(th, k)),
    };
    ext.push(...cap.top, ...cap.far);
  } else {
    const R = g.R;
    const D = g.D;
    const lobed = g.variant === 1;
    const a3 = lobed ? 0.065 : 0.018;
    const wA = ((lobed ? 2.8 : 1) * R) / 65;
    const p3 = jr.range(0, 6.283);
    const p5 = jr.range(0, 6.283);
    const q2 = jr.range(0, 6.283);
    const q4 = jr.range(0, 6.283);
    const rimMod = (th: number): number =>
      1 + a3 * Math.sin(3 * th + p3) + a3 * 0.6 * Math.sin(5 * th + p5);
    const rimWave = (th: number): number =>
      wA * (Math.sin(2 * th + q2) + 0.5 * Math.sin(4 * th + q4));
    const rimLocal = (th: number): Pt => {
      const rr = R * rimMod(th);
      return [rr * Math.cos(th), -D - g.e * rr * Math.sin(th) + rimWave(th)];
    };
    const farLocal: Pt[] = [];
    const nearLocal: Pt[] = [];
    for (let i = 0; i <= 34; i++) {
      farLocal.push(rimLocal(Math.PI * (1 - i / 34)));
      nearLocal.push(rimLocal(Math.PI * (1 + i / 34)));
    }
    const neck = hw0 * 1.12;
    const fr = WALLS[g.variant] ?? WALLS[0] ?? [];
    const wallOf = (dir: number, end: Pt): Pt[] => {
      const ctrl: Pt[] = [end];
      for (let k = 1; k < fr.length - 1; k++) {
        const f = at(fr, k);
        const x =
          neck + (Math.abs(end[0]) - neck) * f[0] * (1 + jr.range(-0.07, 0.07));
        ctrl.push([dir * x, end[1] + (0 - end[1]) * f[1]]);
      }
      ctrl.push([dir * neck, 0]);
      return spline(ctrl, 6);
    };
    const wallRLocal = wallOf(1, rimLocal(0));
    const wallLLocal = wallOf(-1, rimLocal(Math.PI));
    const swL = sampler(wallLLocal);
    const swR = sampler(wallRLocal);
    const pit: Pt = [jr.range(-0.05, 0.05) * R, -D + g.e * R * 0.4];
    cap = {
      kind: 'funnel',
      farArc: farLocal.map(cv),
      nearArc: nearLocal.map(cv),
      wallL: wallLLocal.map(cv),
      wallR: wallRLocal.map(cv),
      ro: R,
      inner: (th: number, v: number): Pt => cv(mix(rimLocal(th), pit, v)),
      wall: (th: number, s: number): Pt => {
        const a = swL.at(s * swL.total);
        const b = swR.at(s * swR.total);
        const c = mix(a, b, 0.5);
        const h = dist(a, b) / 2;
        const k = lerp(rimMod(th), 1, Math.min(1, s * 1.5));
        const w = rimWave(th) * (1 - Math.min(1, s)) ** 2;
        return cv([
          c[0] + h * k * Math.cos(th),
          c[1] - g.e * h * k * Math.sin(th) * (1 - 0.35 * s) + w,
        ]);
      },
    };
    ext.push(...cap.farArc, ...cap.nearArc);
  }

  // Stem centreline, in the stem frame, top to bottom.
  const Ls = g.Ls;
  let cl: Pt[];
  if (sp.stem === 'crooked') {
    if (g.crook === 0) {
      cl = bezier(
        [0, 0],
        [0, 0.45 * Ls],
        [g.bx, 0.5 * Ls],
        [g.bx, Ls],
        STEM_N - 1
      );
    } else if (g.crook === 1) {
      cl = bezier(
        [0, 0],
        [g.c1, 0.28 * Ls],
        [g.c1, 0.76 * Ls],
        [g.bx * 0.2, Ls],
        STEM_N - 1
      );
    } else {
      cl = resample(
        spline(
          [
            [0, 0],
            [0, 0.28 * Ls],
            [0.05 * g.bx, 0.5 * Ls],
            [0.62 * g.bx, 0.72 * Ls],
            [1.25 * g.bx, Ls],
          ],
          8
        ),
        Ls / (STEM_N - 2)
      );
    }
  } else {
    cl = bezier(
      [0, 0],
      [g.c1, 0.33 * Ls],
      [g.bx + g.c2, 0.66 * Ls],
      [g.bx, Ls],
      STEM_N - 1
    );
  }
  const stemC = cl.map(sv);
  const hwAt = (t: number): number => {
    const flare =
      sp.cap === 'funnel'
        ? 0.12 * Math.exp(-t / 0.05)
        : 0.24 * Math.exp(-t / 0.06);
    let k = 1 + 0.2 * t;
    if (sp.stem === 'stout') {
      k =
        g.form === 0
          ? 0.86 + 0.6 * t * t * t
          : g.form === 1
            ? 0.88 + 0.3 * Math.sin(Math.PI * t * 0.85) ** 1.5
            : 1.12 - 0.3 * t;
    } else if (g.form === 2) {
      k = 1.08 - 0.12 * t;
    }
    return hw0 * (k + flare);
  };
  const wl = wobble(
    jr,
    sp.stem === 'stout' ? 70 : 40,
    sp.stem === 'stout' ? 1.3 : 0.7
  );
  const wr2 = wobble(
    jr,
    sp.stem === 'stout' ? 56 : 31,
    sp.stem === 'stout' ? 1.3 : 0.7
  );
  const stemL: Pt[] = [];
  const stemR: Pt[] = [];
  for (let i = 0; i < stemC.length; i++) {
    const t = i / (stemC.length - 1);
    const n = port(tangentAt(stemC, i, false));
    const s = t * Ls;
    stemL.push(sub(at(stemC, i), mul(n, hwAt(t) + wl(s) * Math.min(1, t * 6))));
    stemR.push(
      add(at(stemC, i), mul(n, hwAt(t) + wr2(s) * Math.min(1, t * 6)))
    );
  }
  const last = stemC.length - 1;
  const baseT = tangentAt(stemC, last, false);
  const base = at(stemC, last);
  const tip = add(base, mul(baseT, hwAt(1) * 0.5));
  const stemPoly = [
    ...stemL,
    mix(at(stemL, last), tip, 0.6),
    tip,
    mix(at(stemR, last), tip, 0.6),
    ...[...stemR].reverse(),
  ];
  const groundHalf = 28 + hw0 * 1.2;
  ext.push(...stemL, ...stemR);
  ext.push(
    [base[0] - groundHalf, base[1] + 9],
    [base[0] + groundHalf, base[1] + 9]
  );
  if (sp.ring === 'ringed') {
    const c = at(stemC, Math.round(g.ringT * last));
    ext.push([c[0] - hw0 - 13, c[1]], [c[0] + hw0 + 13, c[1]]);
  }

  return {
    cap,
    O: origin,
    capUp,
    capRight,
    stemC,
    stemL,
    stemR,
    stemPoly,
    hw0,
    base,
    groundHalf,
    ext,
  };
};

// --- marks of the hand ------------------------------------------------------

type PenOpts = {
  w: number;
  /** chance that a run is drawn at all, before the shadow bias */
  cover: number;
  /** 1: port side is outward, -1: starboard is outward, 0: no light sense */
  out?: number;
  bias?: number;
  run?: number;
  step?: number;
};

/** A broken pen line: runs that swell, thin, stop and restart. */
const pen = (r: Rng, pts: readonly Pt[], o: PenOpts): string => {
  const sm = sampler(pts);
  if (sm.total < 3) return '';
  const run = o.run ?? 30;
  const out = o.out ?? 0;
  const mOf = (q: number): number =>
    out === 0 ? 0.25 : shadeOf(mul(port(sm.tan(q)), out));
  let d = '';
  let s = -r.range(0.5, 2);
  for (let guard = 0; guard < 40 && s < sm.total - 2; guard++) {
    const e = Math.min(sm.total + r.range(0.3, 2), s + run * r.range(0.6, 1.5));
    const p = o.cover + (o.bias ?? 0.45) * mOf((s + e) / 2);
    if (r.next() < p) {
      const n = Math.max(3, Math.round((e - s) / (o.step ?? 5.8)) + 1);
      const off = r.range(-0.3, 0.3);
      const ph = r.range(0, 6.283);
      const cl: Pt[] = [];
      const ws: number[] = [];
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1);
        const q = s + (e - s) * t;
        const nrm = port(sm.tan(q));
        cl.push(add(sm.at(q), mul(nrm, off + 0.3 * Math.sin(ph + q * 0.09))));
        const env =
          Math.min(1, 0.5 + t / 0.1) * Math.min(1, 0.14 + (1 - t) / 0.3);
        ws.push(
          o.w *
            env *
            clamp(
              0.7 +
                0.5 * Math.max(0, mOf(q)) +
                0.2 * Math.sin(ph * 1.7 + q * 0.27),
              0.35,
              1.6
            )
        );
      }
      d += ribbon(cl, ws);
      s = e - r.range(0.5, 3);
    } else {
      s = e + r.range(1, 5);
    }
  }
  return d;
};

/** A light graphite line that wanders off the true contour. */
const pencil = (r: Rng, pts: readonly Pt[], amp: number): string => {
  const rs = resample(pts, 7);
  if (rs.length < 3) return '';
  const wb = wobble(r, 42, amp * 1.35);
  const sh = r.range(-0.6, 0.6);
  const moved = offset(rs, (i) => sh + wb(i * 7));
  const cut = rs.length > 9 ? 3 + r.int(rs.length - 6) : -1;
  if (cut < 0) return smooth(moved, false);
  return (
    smooth(moved.slice(0, cut + 1), false) +
    smooth(
      moved.slice(cut).map((p): Pt => [p[0] + 0.5, p[1] - 0.4]),
      false
    )
  );
};

type WashOpts = {
  inset?: number;
  amp?: number;
  lit?: number;
  step?: number;
  shift?: Pt;
};

/** A brushed shape: misses the line on the lit side, spills on the other. */
const wash = (r: Rng, poly: readonly Pt[], o: WashOpts = {}): string => {
  const step = o.step ?? 6;
  const rs = resampleClosed(poly, step);
  if (rs.length < 4) return '';
  const sgn = area(rs) >= 0 ? 1 : -1;
  const wb = wobble(r, 44, o.amp ?? 1.3);
  const wl = wobble(r, 30, 0.5);
  const sh = o.shift ?? [r.range(-0.7, 0.7), r.range(-0.7, 0.7)];
  const out = rs.map((p, i): Pt => {
    const nrm = mul(port(tangentAt(rs, i, true)), sgn);
    const lit = Math.max(0, -shadeOf(nrm));
    const d =
      -(o.inset ?? 0.4) +
      wb(i * step) -
      (o.lit ?? 0) * lit * lit * (0.6 + wl(i * step));
    return add(add(p, mul(nrm, d)), sh);
  });
  return smooth(out, true);
};

/** One shaggy scale pointing down the slope. No two come out alike. */
const flake = (
  r: Rng,
  p: Pt,
  dn: Pt,
  sz: number,
  squash: number
): { body: string; tick: string } => {
  const rot = r.range(-0.5, 0.5);
  const d: Pt = [
    dn[0] * Math.cos(rot) - dn[1] * Math.sin(rot),
    dn[0] * Math.sin(rot) + dn[1] * Math.cos(rot),
  ];
  const n = port(d);
  const ln = sz * r.range(0.7, 1.5);
  const wd = sz * r.range(0.3, 0.62) * squash;
  const top = sub(p, mul(d, ln * 0.4));
  const tip = add(p, mul(d, ln * 0.6));
  const kind = r.int(3);
  let body = '';
  if (kind === 0) {
    body = `M${pp(top)}Q${pp(add(p, mul(n, wd)))} ${pp(tip)} ${pp(sub(p, mul(n, wd)))} ${pp(top)}Z`;
  } else if (kind === 1) {
    // a broad torn flake: wide shoulders, ragged lower edge
    const a = add(top, mul(n, wd * r.range(0.8, 1.3)));
    const b = sub(top, mul(n, wd * r.range(0.8, 1.3)));
    body = smooth(
      [
        a,
        add(mix(a, tip, r.range(0.55, 0.8)), mul(n, wd * r.range(0.3, 0.8))),
        add(tip, mul(n, wd * r.range(-0.2, 0.4))),
        sub(mix(b, tip, r.range(0.45, 0.7)), mul(n, wd * r.range(0.2, 0.7))),
        b,
        add(mix(top, tip, 0.12), mul(n, r.range(-0.3, 0.3) * wd)),
      ],
      true
    );
  } else {
    const sd = r.next() < 0.5 ? 1 : -1;
    body = flick(top, add(p, mul(n, sd * wd * 0.7)), tip, wd * 0.9);
  }
  const back = mul(d, -ln * 0.3);
  const tick =
    r.next() < 0.5
      ? flick(
          add(tip, add(back, mul(n, wd))),
          add(tip, mul(d, ln * 0.12)),
          add(tip, sub(back, mul(n, wd))),
          r.range(0.5, 0.9)
        )
      : '';
  return { body, tick };
};

/** Pull any point of a soft touch back inside the shape it belongs to. */
const keepIn = (pts: readonly Pt[], c: Pt, poly: readonly Pt[]): Pt[] =>
  pts.map((p) => {
    let q = p;
    for (
      let i = 0;
      i < 5 && !inPoly(add(q, mul(unit(sub(q, c)), 2.5)), poly);
      i++
    ) {
      q = mix(q, c, 0.35);
    }
    return q;
  });

const n2 = (v: number): string => {
  const s = String(Math.round(v * 100) / 100);
  return s.startsWith('0.') ? s.slice(1) : s;
};

const hexMix = (a: string, b: string, t: number): string => {
  let out = '#';
  for (let i = 0; i < 3; i++) {
    const ca = parseInt(a.slice(1 + i * 2, 3 + i * 2), 16);
    const cb = parseInt(b.slice(1 + i * 2, 3 + i * 2), 16);
    out += Math.round(lerp(ca, cb, t))
      .toString(16)
      .padStart(2, '0');
  }
  return out;
};

const fill = (d: string, c: string, o = 1, evenodd = false): string =>
  d
    ? `<path d="${d}" fill="${c}"${o < 1 ? ` opacity="${n2(o)}"` : ''}${evenodd ? ' fill-rule="evenodd"' : ''}/>`
    : '';

const dotsPath = (pts: readonly Pt[]): string =>
  pts.map((p) => `M${pp(p)}h0`).join('');

// --- drawing ----------------------------------------------------------------

const draw = (
  sp: Species,
  g: Dims,
  sk: Skel,
  id: number,
  uid: string
): string => {
  const r = makeRng(`wash:${id}:draw`);
  // every tube of paint is mixed afresh: drift a little, stay in the family
  const base = CAP[sp.colour];
  const drift = DRIFT[sp.colour];
  const toward = r.next() < 0.5 ? drift[0] : drift[1];
  const dt = r.range(0, 0.3);
  const pig: Pigment = {
    t: hexMix(base.t, toward, dt * 0.6),
    a: hexMix(base.a, toward, dt),
    b: hexMix(base.b, toward, dt * 0.5),
    c: base.c,
    mark: base.mark,
    hint: base.hint,
  };
  const strength = r.range(0.86, 1.1);
  // some studies are carried further than others
  const finish = r.range(0.7, 1.15);
  const und = UNDER[sp.under];
  const pale = sp.colour === 'bone';
  const { stemC, stemL, stemR, stemPoly, cap } = sk;
  const last = stemC.length - 1;

  const ground: string[] = [];
  const stemW: string[] = [];
  const underW: string[] = [];
  const capW: string[] = [];
  const wet: string[] = [];
  const paint: string[] = [];
  let pencilD = '';
  let inkD = '';
  let fineD = '';
  let gillD = '';
  let grassD = '';
  let grassD2 = '';
  const poreS: Pt[] = [];
  const poreM: Pt[] = [];
  const poreL: Pt[] = [];
  const specks: Pt[] = [];
  const mossA: Pt[] = [];
  const mossB: Pt[] = [];

  // ----- ground: a few loaded strokes of earth, not a shadow -----
  const earth = (cx: number, cy: number, half: number, th: number): string => {
    const up: Pt[] = [];
    const dn: Pt[] = [];
    const n = Math.max(5, Math.round(half / 5));
    const ph = r.range(0, 6.283);
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const env = Math.sin(Math.PI * clamp(t * 0.94 + 0.03, 0, 1)) ** 0.6;
      const x = cx + lerp(-half, half, t) + r.range(-1.2, 1.2);
      up.push([
        x,
        cy -
          th * env * (0.55 + 0.45 * Math.sin(ph + t * 9) ** 2) -
          r.range(0, 0.8),
      ]);
      dn.push([x + r.range(-1, 1), cy + th * 0.45 * env + r.range(-0.4, 0.4)]);
    }
    return smooth([...up, ...dn.reverse()], true);
  };
  {
    const b = sk.base;
    const gh = sk.groundHalf;
    const cx = b[0] + r.range(-6, 6);
    ground.push(
      fill(
        earth(cx, b[1] + 3.4, gh * r.range(0.78, 1), r.range(4.2, 6.8)),
        '#8a6a44',
        0.85
      )
    );
    const sgn = r.next() < 0.5 ? -1 : 1;
    ground.push(
      fill(
        earth(
          cx + sgn * gh * r.range(0.25, 0.5),
          b[1] + r.range(1.5, 4.5),
          gh * r.range(0.34, 0.56),
          r.range(3, 5)
        ),
        '#777a48',
        0.8
      )
    );
    ground.push(
      fill(
        earth(
          b[0] + sk.hw0 * 0.6 + r.range(5, 10),
          b[1] + 4,
          gh * r.range(0.22, 0.34),
          r.range(2, 3)
        ),
        '#4c3a29',
        0.75
      )
    );
    if (r.next() < 0.5) {
      ground.push(
        fill(
          earth(
            cx - sgn * gh * r.range(0.4, 0.7),
            b[1] + r.range(4, 6),
            gh * r.range(0.16, 0.26),
            r.range(1.4, 2.4)
          ),
          '#8a6a44',
          0.7
        )
      );
    }
    // what grows or lies round the foot differs from one study to the next
    const litter = r.int(4);
    const blades = litter === 0 ? 4 + r.int(5) : 1 + r.int(3);
    for (let i = 0; i < blades; i++) {
      const sideX = r.next() < 0.5 ? -1 : 1;
      const x =
        b[0] + sideX * (sk.hw0 * r.range(0.3, 1) + r.range(1, gh * 0.8));
      const y = b[1] + r.range(1, 5);
      const h = r.range(9, 26);
      const leanX = r.range(-0.6, 0.6) * h;
      const tipP: Pt = [x + leanX, y - h];
      const via: Pt = [x + leanX * 0.2 + r.range(-2.5, 2.5), y - h * 0.55];
      const d = flick([x, y], via, tipP, r.range(1, 2));
      if (i % 3 === 2) grassD2 += d;
      else grassD += d;
    }
    const sd = r.next() < 0.5 ? -1 : 1;
    if (litter === 1) {
      // a cushion of moss, dabbed
      const n = 9 + r.int(8);
      const mx = b[0] + sd * (sk.hw0 + gh * 0.3);
      for (let i = 0; i < n; i++) {
        const q: Pt = [
          mx + r.gauss() * gh * 0.2,
          b[1] + 1.5 - Math.abs(r.gauss()) * 2.6,
        ];
        (i % 3 === 0 ? mossB : mossA).push(q);
        if (i % 4 === 0)
          fineD += flick(
            q,
            add(q, [r.range(-1, 1), -2.5]),
            add(q, [r.range(-2, 2), -r.range(4, 6.5)]),
            0.4
          );
      }
    } else if (litter === 2) {
      // a dead leaf lying against the foot
      const a0: Pt = [
        b[0] + sd * (sk.hw0 + r.range(1, 5)),
        b[1] + r.range(2.5, 4.5),
      ];
      const ln = r.range(17, 27);
      const a1: Pt = [a0[0] + sd * ln, a0[1] - r.range(1, 6)];
      const mid = add(mix(a0, a1, 0.5), [0, -r.range(1.5, 3.5)]);
      paint.push(fill(flick(a0, mid, a1, r.range(4, 6)), '#a47a3a', 0.85));
      inkD += flick(a0, add(mid, [0, 0.8]), a1, 0.55);
      for (const t of [0.3, 0.5, 0.7]) {
        const m = mix(mix(a0, mid, t), mix(mid, a1, t), t);
        fineD += flick(
          m,
          add(m, [sd * 1.5, -1.6]),
          add(m, [sd * 3.2, -r.range(2.2, 3.4)]),
          0.35
        );
      }
    } else if (litter === 3) {
      // a pebble or two
      const n = 1 + r.int(2);
      for (let i = 0; i < n; i++) {
        const c: Pt = [
          b[0] + (i ? -sd : sd) * (sk.hw0 + r.range(6, gh * 0.7)),
          b[1] + r.range(2, 4),
        ];
        const rx = r.range(3.5, 6.5);
        const ry = rx * r.range(0.55, 0.75);
        paint.push(
          fill(smooth(blob(r, c, rx, ry, 0.14, 7), true), '#8f8b82', 0.8)
        );
        inkD += flick(
          [c[0] - rx * 0.8, c[1] + ry * 0.5],
          [c[0] + rx * 0.2, c[1] + ry * 1.05],
          [c[0] + rx, c[1] + ry * 0.1],
          0.8
        );
      }
    }
    const nSpeck = 5 + r.int(8);
    for (let i = 0; i < nSpeck; i++) {
      specks.push([b[0] + r.range(-1, 1) * gh * 0.9, b[1] + r.range(0, 6.5)]);
    }
    // one quick stroke of the pen under the shaded foot
    const gx = b[0] + sk.hw0 * 0.4;
    inkD += pen(
      r,
      [
        [gx - r.range(2, 6), b[1] + 5.2],
        [gx + 6, b[1] + 5.6 + r.range(-0.6, 0.6)],
        [gx + r.range(12, 22), b[1] + 5 + r.range(-0.8, 0.8)],
      ],
      { w: 1.1, cover: 0.9, run: 14 }
    );
  }

  // ----- ring geometry (needed to clip the stem line) -----
  let ringPoly: Pt[] = [];
  const ringParts: { hem: Pt[]; sideL: Pt[]; sideR: Pt[]; topC: Pt[] } = {
    hem: [],
    sideL: [],
    sideR: [],
    topC: [],
  };
  let ringLoc = (x: number, y: number): Pt => [x, y];
  let ringHw = sk.hw0;
  let ringLen = 12;
  if (sp.ring === 'ringed') {
    const idx = Math.round(g.ringT * last);
    const c = at(stemC, idx);
    const d = tangentAt(stemC, idx, false);
    const n = port(d);
    ringHw = dist(at(stemL, idx), at(stemR, idx)) / 2;
    ringLoc = (x: number, y: number): Pt => add(add(c, mul(n, x)), mul(d, y));
    const thin = sp.stem === 'stout' ? 0 : 2;
    const fl = r.range(7, 12) + thin;
    const fr2 = r.range(7, 12) + thin;
    // the side that flares widest hangs shortest
    const LL = clamp(r.range(11, 18) - (fl - 9) * 0.6, 9, 19);
    const LR = clamp(r.range(11, 18) - (fr2 - 9) * 0.6, 9, 19);
    ringLen = (LL + LR) / 2;
    const a = ringHw + fl;
    const b = ringHw + fr2;
    const sag = r.range(1, 3.5);
    const wh = wobble(r, 0.42, 1.5);
    const tear = r.range(0.15, 0.85);
    const hem: Pt[] = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      const torn = -r.range(1.5, 4.5) * Math.exp(-(((t - tear) / 0.09) ** 2));
      hem.push(
        ringLoc(
          lerp(-a, b, t) * (1 - 0.06 * Math.sin(Math.PI * t)),
          lerp(LL, LR, t) +
            sag * Math.sin(Math.PI * t) +
            wh(t) +
            torn +
            r.range(-0.4, 0.4)
        )
      );
    }
    const tl = ringLoc(-ringHw - 0.5, 0);
    const tr = ringLoc(ringHw + 0.5, 0);
    const sideL = spline(
      [
        tl,
        ringLoc(-ringHw - fl * r.range(0.3, 0.85), LL * r.range(0.35, 0.55)),
        at(hem, 0),
      ],
      4
    );
    const sideR = spline(
      [
        tr,
        ringLoc(ringHw + fr2 * r.range(0.3, 0.85), LR * r.range(0.35, 0.55)),
        at(hem, 12),
      ],
      4
    );
    const topC = spline([tl, ringLoc(0, -1.8), tr], 4);
    ringPoly = [
      ...topC,
      ...sideR,
      ...[...hem].reverse(),
      ...[...sideL].reverse(),
    ];
    ringParts.hem = hem;
    ringParts.sideL = sideL;
    ringParts.sideR = sideR;
    ringParts.topC = topC;
  }
  const offRing = (p: Pt): boolean =>
    ringPoly.length === 0 || !inPoly(p, ringPoly);

  // ----- stem -----
  {
    stemW.push(
      fill(wash(r, stemPoly, { inset: 0.2, lit: 1.8, amp: 0.9 }), STEM.a, 0.95)
    );
    // the shaded side: two or three loaded strokes, each tapering out
    const nSeg = 2 + r.int(2);
    let i0 = 1;
    for (let q = 0; q < nSeg && i0 < last - 3; q++) {
      const i1 =
        q === nSeg - 1
          ? last
          : Math.min(last, i0 + Math.round((last / nSeg) * r.range(0.8, 1.25)));
      const e0 = r.range(0.3, 0.6);
      const inner: Pt[] = [];
      const outer: Pt[] = [];
      for (let i = i0; i <= i1; i += 2) {
        const t = (i - i0) / Math.max(1, i1 - i0);
        const k = Math.sqrt(Math.sin(Math.PI * clamp(t, 0.03, 0.97)));
        inner.push(mix(at(stemR, i), at(stemC, i), (1 - e0) * k));
        outer.push(add(at(stemR, i), [0.4, 0]));
      }
      stemW.push(
        fill(
          smooth([...inner, ...outer.reverse()], true),
          STEM.b,
          r.range(0.48, 0.64)
        )
      );
      i0 = i1 - 1 - r.int(3);
    }
    // some stems take a flush of the cap colour, some go brown and fibrous below
    const habit = r.int(3);
    if (habit === 1) {
      const k2 = Math.round(last * r.range(0.3, 0.5));
      wet.push(
        fill(
          smooth(
            [
              ...stemL.slice(1, k2).filter((_, i) => i % 2 === 0),
              at(stemC, Math.min(last, k2 + 5)),
              ...stemR
                .slice(1, k2 + 2)
                .filter((_, i) => i % 2 === 0)
                .reverse(),
            ],
            true
          ),
          pale ? '#c9b88f' : pig.t,
          0.36
        )
      );
    } else if (habit === 2) {
      const k2 = Math.round(last * r.range(0.45, 0.62));
      wet.push(
        fill(
          smooth(
            [
              at(stemC, Math.max(1, k2 - 6)),
              ...stemL.slice(k2).filter((_, i) => i % 2 === 0),
              ...stemR
                .slice(k2)
                .filter((_, i) => i % 2 === 0)
                .reverse(),
            ],
            true
          ),
          '#a3835a',
          0.36
        )
      );
    }
    // softened once more with a wet brush
    const strip2: Pt[] = [];
    const edge2: Pt[] = [];
    for (let i = 0; i <= last; i += 3) {
      strip2.push(mix(at(stemC, i), at(stemR, i), 0.05));
      edge2.push(at(stemR, i));
    }
    wet.push(fill(smooth([...strip2, ...edge2.reverse()], true), STEM.b, 0.4));
    // earth staining the foot
    wet.push(
      fill(
        smooth(
          keepIn(
            blob(
              r,
              add(sk.base, [r.range(-2, 2), -r.range(3, 7)]),
              sk.hw0 * 1.1 + 2,
              r.range(7, 13),
              0.3,
              8
            ),
            add(sk.base, [0, -5]),
            stemPoly
          ),
          true
        ),
        '#8a6a44',
        r.range(0.25, 0.4)
      )
    );
    // long fibres dragged with a nearly dry brush
    const nd = (sp.stem === 'stout' ? 5 : 2) + r.int(3);
    let fibreD = '';
    for (let i = 0; i < nd; i++) {
      const x = r.range(-0.7, 0.75);
      const i0 = 2 + r.int(Math.max(1, last - 12));
      const i1 = Math.min(last - 1, i0 + 4 + r.int(9));
      const pts: Pt[] = [];
      for (let q = i0; q <= i1; q++) {
        const sd = x > 0 ? at(stemR, q) : at(stemL, q);
        pts.push(mix(at(stemC, q), sd, Math.abs(x)));
      }
      const ok = pts.every(offRing);
      if (ok) {
        fibreD += ribbon(
          pts,
          pts.map(
            (_, q) =>
              r.range(0.5, 1.1) * Math.sin((Math.PI * (q + 0.5)) / pts.length)
          )
        );
      }
    }
    stemW.push(fill(fibreD, STEM.b, 0.55));

    const endI = Math.round(last * r.range(0.9, 0.96));
    for (const run of clipRuns(stemR.slice(0, endI + 1), offRing)) {
      inkD += pen(r, run, { w: 1.35, cover: 0.88, out: 1, bias: 0.2, run: 40 });
    }
    for (const run of clipRuns(stemL.slice(0, endI), offRing)) {
      inkD += pen(r, run, {
        w: 0.85,
        cover: 0.4 * finish,
        out: -1,
        bias: 0.2,
        run: 22,
      });
    }
    pencilD += pencil(r, stemL.slice(1), 0.7) + pencil(r, stemR.slice(1), 0.5);
    // short pen fibres
    const nf = (sp.stem === 'stout' ? 4 : 2) + r.int(3);
    for (let i = 0; i < nf; i++) {
      const t0 = r.range(0.14, 0.82);
      const x = r.range(-0.3, 0.85);
      const i0 = Math.round(t0 * last);
      const i1 = Math.min(last, i0 + 1 + r.int(3));
      const a = mix(
        at(stemC, i0),
        x > 0 ? at(stemR, i0) : at(stemL, i0),
        Math.abs(x)
      );
      const b = mix(
        at(stemC, i1),
        x > 0 ? at(stemR, i1) : at(stemL, i1),
        Math.abs(x)
      );
      if (offRing(a) && offRing(b)) {
        fineD += flick(a, add(mix(a, b, 0.5), [r.range(-0.5, 0.5), 0]), b, 0.5);
      }
    }
  }

  // ----- ring -----
  if (sp.ring === 'ringed') {
    const { hem, sideL, sideR, topC } = ringParts;
    stemW.push(
      fill(wash(r, ringPoly, { inset: 0, amp: 0.5, step: 4 }), '#efe3c6', 1)
    );
    // cast shadow on the stem below the hem
    wet.push(
      fill(
        smooth(
          [
            ringLoc(-ringHw * 0.9, ringLen + 2),
            ringLoc(ringHw, ringLen + 2),
            ringLoc(ringHw, ringLen + r.range(9, 13)),
            ringLoc(-ringHw * 0.6, ringLen + r.range(6, 9)),
          ],
          true
        ),
        STEM.c,
        0.55
      )
    );
    wet.push(
      fill(
        smooth(
          [ringLoc(ringHw * 0.1, 1), at(sideR, 0), at(hem, 12), at(hem, 7)],
          true
        ),
        STEM.b,
        0.5
      )
    );
    inkD += pen(r, hem, { w: 1.5, cover: 0.95, out: -1, bias: 0.1, run: 14 });
    inkD += pen(r, sideR, { w: 1.2, cover: 0.9, out: 1, run: 20 });
    inkD += pen(r, sideL, { w: 0.85, cover: 0.75, out: -1, run: 20 });
    inkD += pen(r, topC, { w: 0.7, cover: 0.7, run: 20 });
    const np = 3 + r.int(3);
    for (let i = 0; i < np; i++) {
      const t = (i + r.range(0.2, 0.8)) / np;
      const a = ringLoc(lerp(-ringHw, ringHw, t) * 0.9, r.range(0.5, 2));
      const b = mix(a, at(hem, Math.round(t * 12)), r.range(0.55, 0.9));
      fineD += flick(a, add(mix(a, b, 0.5), [r.range(-0.6, 0.6), 0]), b, 0.4);
    }
  }

  // ----- cap -----
  if (cap.kind === 'convex') {
    const { top, near, far, surf } = cap;
    const capPoly = [...top, ...[...near].reverse()];
    const ellipse = [...near, ...[...far].reverse()];

    // visible underside: the rim ellipse minus the stem in front of it
    let iL = stemL.findIndex((p) => !inPoly(p, ellipse));
    let iR = stemR.findIndex((p) => !inPoly(p, ellipse));
    if (iL < 1) iL = 3;
    if (iR < 1) iR = 3;
    const jL = nearestIdx(far, at(stemL, iL));
    const jR = Math.max(jL + 1, nearestIdx(far, at(stemR, iR)));
    const a0 = at(stemL, 0);
    const b0 = at(stemR, 0);
    const hwTop = dist(a0, b0) / 2;
    const topArc: Pt[] = [0.75, 0.5, 0.25].map((t) =>
      add(mix(a0, b0, t), mul(sk.capUp, g.e * hwTop * Math.sin(Math.PI * t)))
    );
    const underPoly: Pt[] = [
      ...near,
      ...far.slice(jR).reverse(),
      ...stemR.slice(0, iR).reverse(),
      ...topArc,
      ...stemL.slice(0, iL),
      ...far.slice(0, jL + 1).reverse(),
    ];
    underW.push(
      fill(wash(r, underPoly, { inset: 0.5, amp: 0.7, step: 5 }), und.a, 1)
    );
    // deeper tone round the stem and on the far right
    const ka = Math.min(0.5, (hwTop * 1.15) / cap.ro);
    const occl: Pt[] = [];
    for (let i = 0; i <= 8; i++) occl.push(cap.rim(lerp(0.2, 2.94, i / 8), ka));
    for (let i = 8; i >= 0; i--) {
      occl.push(
        cap.rim(
          lerp(0.2, 2.94, i / 8),
          Math.min(0.9, ka + 0.3 + 0.08 * Math.sin(i * 1.7))
        )
      );
    }
    const uOp = sp.under === 'dark gills' ? 0.7 : 0.5;
    wet.push(fill(smooth(occl, true), und.b, uOp));
    const side: Pt[] = [];
    for (let i = 0; i <= 5; i++)
      side.push(cap.rim(lerp(5.45, 6.45, i / 5), 0.97));
    for (let i = 5; i >= 0; i--)
      side.push(cap.rim(lerp(5.6, 6.45, i / 5), Math.max(ka + 0.1, 0.45)));
    wet.push(fill(smooth(side, true), und.b, uOp));
    // cast shadow of the cap on the top of the stem
    const kS = Math.max(iR + 1, Math.round(last * r.range(0.1, 0.16)));
    wet.push(
      fill(
        smooth(
          [
            ...stemL.slice(0, Math.max(2, kS - 2)),
            ...stemR.slice(0, kS).reverse(),
          ],
          true
        ),
        STEM.c,
        0.5
      )
    );

    // gills or pores
    const stemTest = (p: Pt): boolean => inPoly(p, stemPoly);
    if (sp.under === 'pores') {
      const bb = bbox(ellipse);
      let row = 0;
      for (let y = bb.y0 + 1.6; y < bb.y1; y += 3.1) {
        row++;
        for (let x = bb.x0 + (row % 2) * 1.9; x < bb.x1; x += 3.8) {
          const p: Pt = [x + r.range(-1.2, 1.2), y + r.range(-1, 1)];
          const k = r.next();
          if (!inPoly(p, ellipse) || stemTest(p)) continue;
          if (
            !inPoly(add(p, [1.6, 0]), ellipse) ||
            !inPoly(add(p, [-1.6, 0]), ellipse) ||
            !inPoly(add(p, [0, 1.2]), ellipse) ||
            !inPoly(add(p, [0, -1.2]), ellipse)
          ) {
            continue;
          }
          if (k < 0.12) continue;
          (k < 0.5 ? poreS : k < 0.9 ? poreM : poreL).push(p);
        }
      }
    } else {
      const dark = sp.under === 'dark gills';
      const nG = Math.round(((cap.ro * 6.283) / (dark ? 4.6 : 5.6)) * 1);
      const ra = (hwTop * 1.2) / cap.ro;
      let th = r.range(0, 0.1);
      for (let i = 0; i < nG; i++) {
        th += (6.283 / nG) * r.range(0.6, 1.4);
        const sn = Math.abs(Math.sin(th));
        if (r.next() > sn / 0.3 + 0.3) continue;
        const short = i % 2 === 1 && r.next() < 0.8;
        let k0 = short ? r.range(0.5, 0.78) : ra * r.range(1, 1.15);
        const k1 = r.range(0.965, 1);
        if (Math.sin(th) < 0) {
          // far half: starts where it comes out from behind the stem
          let found = -1;
          for (let q = 0; q <= 8; q++) {
            const kk = lerp(k0, k1, q / 8);
            if (!stemTest(cap.rim(th, kk))) {
              found = kk;
              break;
            }
          }
          if (found < 0) continue;
          k0 = Math.min(found + 0.03, k1 - 0.05);
        }
        const a = cap.rim(th, k0);
        const b = cap.rim(th, k1);
        if (dist(a, b) < 1.6) continue;
        const via = add(mix(a, b, 0.55), [
          r.range(-0.5, 0.5),
          r.range(-0.35, 0.35),
        ]);
        gillD += flick(
          a,
          via,
          b,
          dark ? r.range(0.75, 1.15) : r.range(0.5, 0.8)
        );
      }
    }

    // ---- cap washes ----
    const markInk: string[] = [];
    const hRef = Math.max(6, dist(surf(0, 0), surf(0, 1)));
    const wide = Math.max(cap.ro, cap.latHalf(0.3));
    const fy = sp.cap === 'flat' ? 0.6 : 0.85;

    if (sp.marks === 'spotted') {
      const want =
        (sp.cap === 'button' ? 7 : sp.cap === 'flat' ? 8 : 9) + r.int(3);
      const placed: { p: Pt; rad: number }[] = [];
      for (let tries = 0; tries < 600 && placed.length < want; tries++) {
        const u = r.range(-0.86, 0.86);
        const v = r.range(0.08, 0.9);
        const fx = Math.max(0.5, Math.sqrt(1 - u * u));
        const big = placed.length < want * 0.6;
        const rad =
          Math.min(
            wide * (big ? r.range(0.11, 0.17) : r.range(0.06, 0.09)),
            hRef * (sp.cap === 'flat' ? 0.3 : 0.22),
            cap.latHalf(v) * 0.5
          ) *
          (1 - 0.3 * v);
        if (rad < 1.5) continue;
        const p = surf(u, v);
        if (placed.some((q) => dist(q.p, p) < (q.rad + rad) * 1.3)) continue;
        const shape = blob(r, p, rad * fx, rad * fy, 0.2, 8);
        if (shape.some((q) => !inPoly(mix(p, q, 0.45), capPoly))) continue;
        placed.push({ p, rad });
        const d = smooth(shape, true);
        // warts in body colour over the wash; tan scurf on a bone cap
        if (pale) capW.push(fill(d, pig.mark, 0.8));
        else
          paint.push(
            fill(
              d,
              hexMix(
                '#f5eedc',
                pig.t,
                0.15 + 0.45 * clamp((u + 0.3) / 1.2, 0, 1)
              ),
              1
            )
          );
        // a crescent of line on the shaded side of each wart
        const pa: Pt = [p[0] + rad * fx * 0.95, p[1] - rad * fy * 0.35];
        const pv: Pt = [p[0] + rad * fx * 0.78, p[1] + rad * fy * 0.78];
        const pb: Pt = [p[0] - rad * fx * 0.3, p[1] + rad * fy * 1.02];
        if (r.next() < 0.85)
          markInk.push(flick(pa, pv, pb, r.range(0.5, 0.85)));
      }
    }

    // tint over the whole cap: crisp edge, misses the line on the light side
    capW.unshift(
      fill(
        wash(r, capPoly, { inset: 0.3, lit: pale ? 1.4 : 3, amp: 2.1 }),
        pig.t,
        0.95
      )
    );
    const shade = (
      uStart: number,
      k: number,
      vTop: number,
      jit: number
    ): Pt[] => {
      const out: Pt[] = [];
      for (let i = 0; i <= 7; i++) {
        const v = (vTop * i) / 7;
        out.push(
          surf(clamp(uStart + k * v + r.range(-jit, jit), -0.985, 0.97), v)
        );
      }
      for (let i = 7; i >= 0; i--) out.push(surf(0.985, (vTop * i) / 7));
      for (let i = 1; i < 5; i++)
        out.push(surf(lerp(0.985, uStart, i / 5), 0.004));
      return out;
    };
    // a lifted light on the lit shoulder
    let liftD = '';
    if (sp.cap !== 'flat' && r.next() < 0.75) {
      const lv = r.range(0.5, 0.68);
      const lp = surf(r.range(-0.52, -0.36), lv);
      liftD = smooth(
        blob(
          r,
          lp,
          cap.latHalf(lv) * r.range(0.16, 0.24),
          hRef * r.range(0.06, 0.1),
          0.25,
          7
        ),
        true
      );
    }
    // the colour itself, in three glazes stepping round to the shaded side
    const steps: readonly (readonly [number, number, number])[] = [
      [-0.99, 0.12, 0.99],
      [r.range(-0.75, -0.55), 0.6, 0.97],
      [r.range(-0.3, -0.05), 0.75, 0.94],
    ];
    steps.forEach(([u0, k, vt], j) => {
      const base =
        j === 0
          ? wash(r, capPoly, { inset: 0.7, lit: pale ? 2.2 : 5, amp: 1.5 })
          : smooth(shade(u0, k, vt, 0.06), true);
      capW.push(
        fill(
          base + (j < 2 ? liftD : ''),
          pale ? pig.b : pig.a,
          (pale ? 0.3 : 0.55) * strength,
          true
        )
      );
    });
    // shadow, wet
    wet.push(
      fill(smooth(shade(0, 0.8, 0.9, 0.03), true), pig.b, pale ? 0.45 : 0.6)
    );
    wet.push(
      fill(smooth(shade(0.4, 0.55, 0.7, 0.03), true), pig.c, pale ? 0.35 : 0.55)
    );
    // a second pigment charged in while the wash was wet, and a darker disc
    {
      const cv2 = r.range(0.3, 0.75);
      const cp = surf(r.range(-0.5, 0.6), cv2);
      wet.push(
        fill(
          smooth(
            keepIn(
              blob(
                r,
                cp,
                cap.latHalf(cv2) * r.range(0.3, 0.45),
                hRef * r.range(0.14, 0.22),
                0.3,
                7
              ),
              cp,
              capPoly
            ),
            true
          ),
          pig.hint,
          pale ? 0.3 : 0.38
        )
      );
      if (sp.cap !== 'flat' && r.next() < 0.6) {
        const dp = surf(r.range(-0.15, 0.2), 0.8);
        wet.push(
          fill(
            smooth(
              keepIn(
                blob(r, dp, wide * 0.24, hRef * 0.09, 0.25, 7),
                dp,
                capPoly
              ),
              true
            ),
            pig.b,
            0.4
          )
        );
      }
    }
    // pigment pooled along the lower margin
    const pool: Pt[] = [];
    for (let i = 0; i <= 10; i++)
      pool.push(surf(lerp(-0.7, 0.97, i / 10), 0.01));
    for (let i = 10; i >= 0; i--) {
      const u = lerp(-0.7, 0.97, i / 10);
      pool.push(surf(u, 0.05 + 0.1 * ((u + 0.7) / 1.67)));
    }
    wet.push(fill(smooth(pool, true), pig.c, pale ? 0.35 : 0.5));
    // colour creeping over the margin into the gills
    const bu = r.range(0.1, 0.6);
    const bp = surf(bu, 0);
    wet.push(
      fill(
        smooth(
          blob(r, add(bp, mul(sk.capUp, -1.5)), cap.ro * 0.16, 2.6, 0.3, 7),
          true
        ),
        pig.b,
        0.4
      )
    );

    if (sp.marks === 'striped') {
      const nb = sp.cap === 'flat' ? 2 : sp.cap === 'bell' ? 4 : 3;
      for (let k = 0; k < nb; k++) {
        const vc = (k + 0.62 + r.range(-0.1, 0.1)) / (nb + 0.45);
        const dv =
          (0.19 / nb) * r.range(0.8, 1.25) * (sp.cap === 'flat' ? 1.25 : 1);
        const w1 = wobble(r, 0.9, 0.02);
        const wT = wobble(r, 0.7, 0.4);
        const gap = r.next() < 0.6 ? r.range(-0.65, 0.65) : 9;
        const gw = r.range(0.04, 0.1);
        const spans: readonly (readonly [number, number])[] =
          gap < 1
            ? [
                [-0.975, gap - gw],
                [gap + gw, 0.975],
              ]
            : [[-0.975, 0.975]];
        let d = '';
        for (const [ua, ub] of spans) {
          const n = Math.max(3, Math.round((ub - ua) * 8));
          const upper: Pt[] = [];
          const lower: Pt[] = [];
          for (let i = 0; i <= n; i++) {
            const t = i / n;
            const u = lerp(ua, ub, t);
            const ends = Math.sqrt(Math.min(1, 5 * t, 5 * (1 - t)));
            const th =
              dv *
              (0.45 + 0.55 * Math.sqrt(Math.max(0, 1 - u * u))) *
              (1 + wT(u)) *
              (0.3 + 0.7 * ends);
            const c = vc + w1(u);
            upper.push(
              surf(u, clamp(c + th + r.range(-0.006, 0.006), 0.02, 0.93))
            );
            lower.push(
              surf(u, clamp(c - th + r.range(-0.006, 0.006), 0.02, 0.93))
            );
          }
          d += smooth([...upper, ...lower.reverse()], true);
        }
        capW.push(
          fill(d, pig.mark, (pale ? 0.72 : 0.78) * r.range(0.85, 1.05))
        );
      }
    }
    if (sp.marks === 'scaly') {
      // a darker crown where the scales crowd together
      const crown: Pt[] = [];
      const wc = wobble(r, 0.8, 0.035);
      if (sp.cap === 'flat') {
        for (let i = 0; i <= 8; i++)
          crown.push(
            surf(
              lerp(-0.36, 0.36, i / 8),
              0.5 + 0.3 * Math.abs(i / 4 - 1) + wc(i)
            )
          );
        for (let i = 8; i >= 0; i--)
          crown.push(surf(lerp(-0.36, 0.36, i / 8), 0.99));
      } else {
        for (let i = 0; i <= 8; i++)
          crown.push(surf(lerp(-0.93, 0.93, i / 8), 0.8 + wc(i)));
        for (let i = 8; i >= 0; i--)
          crown.push(surf(lerp(-0.93, 0.93, i / 8), 0.992));
      }
      capW.push(fill(smooth(crown, true), pig.mark, 0.6));
      const want = sp.cap === 'flat' ? 24 : sp.cap === 'button' ? 28 : 36;
      const base = Math.min(
        wide * 0.16,
        hRef * (sp.cap === 'flat' ? 0.38 : 0.22)
      );
      const placed: { p: Pt; sz: number }[] = [];
      let scaleD = '';
      let scaleD2 = '';
      for (let tries = 0; tries < 700 && placed.length < want; tries++) {
        const u = r.range(-0.98, 0.98);
        const v = r.range(0.03, 0.97);
        const fx = Math.max(0.45, Math.sqrt(1 - u * u));
        const sz = base * r.range(0.7, 1.2) * (1.2 - 0.55 * v);
        const p = surf(u, v);
        if (placed.some((q) => dist(q.p, p) < (q.sz + sz) * 0.62)) continue;
        placed.push({ p, sz });
        const dn = unit(sub(surf(u, Math.max(0, v - 0.06)), p));
        const f = flake(r, p, dn, sz, fx);
        if (r.next() < 0.45) scaleD2 += f.body;
        else scaleD += f.body;
        if (f.tick) markInk.push(f.tick);
      }
      paint.push(fill(scaleD, pig.mark, 0.95), fill(scaleD2, pig.mark, 0.55));
    }
    inkD += markInk.join('');

    // now and then the margin has split
    if (sp.cap !== 'button' && r.next() < 0.22) {
      const us = r.range(0.2, 0.75) * (r.next() < 0.5 ? -1 : 1);
      const w = r.range(0.035, 0.06);
      const tipS = surf(
        us + r.range(-0.05, 0.05),
        r.range(0.14, 0.26) * (sp.cap === 'flat' ? 1.8 : 1)
      );
      const l = surf(us - w, 0);
      const rr = surf(us + w, 0);
      paint.push(fill(`M${pp(l)}L${pp(tipS)}L${pp(rr)}Z`, und.b, 0.9));
      inkD +=
        flick(l, mix(l, tipS, 0.5), tipS, 0.7) +
        flick(rr, mix(rr, tipS, 0.5), tipS, 0.9);
    }

    // ---- cap line ----
    inkD += pen(r, near, { w: 1.1, cover: 0.82, run: 34 });
    inkD += pen(r, near.slice(Math.round(near.length * r.range(0.55, 0.7))), {
      w: 1.7,
      cover: 0.8,
      run: 16,
    });
    for (const run of clipRuns(far, (p) => !stemTest(p))) {
      inkD += pen(r, run, {
        w: 1.15,
        cover: 0.62,
        out: -1,
        bias: 0.3,
        run: 30,
      });
    }
    inkD += pen(r, top, {
      w: 1.25,
      cover: (pale ? 0.62 : 0.14) * finish,
      out: 1,
      bias: 0.6,
      run: 30,
    });
    // two dark touches where the stem goes up into the gills
    inkD += flick(
      add(b0, [0.6, 0.5]),
      add(at(stemR, 1), [0.9, 0]),
      at(stemR, 3),
      1.1
    );
    if (r.next() < 0.6)
      inkD += flick(add(a0, [-0.4, 0.5]), at(stemL, 1), at(stemL, 2), 0.7);
    pencilD += pencil(r, top, 0.8);
    // where the stem meets the gills
    fineD += flick(a0, at(topArc, 1), b0, 0.4);
  } else {
    const { farArc, nearArc, wallL, wallR } = cap;
    const innerPoly = [...farArc, ...[...nearArc].reverse()];
    const k = Math.min(last, 2 + r.int(3));
    const underPoly: Pt[] = [
      ...nearArc,
      ...wallR,
      ...stemR.slice(1, k + 1),
      mix(at(stemC, k + 1), at(stemR, k + 1), 0.3),
      at(stemC, Math.min(last, k + 2)),
      mix(at(stemC, k + 1), at(stemL, k + 1), 0.4),
      ...stemL.slice(1, k + 1).reverse(),
      ...[...wallL].reverse(),
    ];
    underW.push(
      fill(wash(r, underPoly, { inset: 0.3, amp: 0.8, step: 5 }), und.a, 1)
    );
    // the dark side of the trumpet and the shade under the lip
    const dk: Pt[] = [];
    for (let i = 0; i <= 8; i++)
      dk.push(cap.wall(lerp(5.2, 5.6, i / 8), i / 8));
    for (let i = 8; i >= 0; i--) dk.push(cap.wall(6.25, i / 8));
    wet.push(
      fill(smooth(dk, true), und.b, sp.under === 'dark gills' ? 0.7 : 0.55)
    );
    const lip: Pt[] = [];
    for (let i = 0; i <= 10; i++)
      lip.push(cap.wall(lerp(3.3, 6.1, i / 10), 0.01));
    for (let i = 10; i >= 0; i--)
      lip.push(cap.wall(lerp(3.3, 6.1, i / 10), 0.1 + 0.08 * (i / 10)));
    wet.push(fill(smooth(lip, true), und.b, 0.5));

    if (sp.under === 'pores') {
      const bb = bbox(underPoly);
      let row = 0;
      for (let y = bb.y0 + 1.6; y < bb.y1; y += 3.3) {
        row++;
        for (let x = bb.x0 + (row % 2) * 1.9; x < bb.x1; x += 3.8) {
          const p: Pt = [x + r.range(-1.2, 1.2), y + r.range(-1, 1)];
          const q = r.next();
          if (!inPoly(p, underPoly)) continue;
          if (
            !inPoly(add(p, [1.7, 0]), underPoly) ||
            !inPoly(add(p, [-1.7, 0]), underPoly)
          )
            continue;
          if (!inPoly(add(p, [0, -1.6]), underPoly)) continue;
          if (q < 0.12) continue;
          (q < 0.5 ? poreS : q < 0.9 ? poreM : poreL).push(p);
        }
      }
    } else {
      const dark = sp.under === 'dark gills';
      const nG = Math.round((cap.ro * 3.14) / (dark ? 4.4 : 5.4));
      let th = Math.PI + r.range(0.05, 0.12);
      for (let i = 0; i < nG; i++) {
        th += ((Math.PI - 0.16) / nG) * r.range(0.65, 1.35);
        if (th > 6.2) break;
        const short = i % 3 === 1 && r.next() < 0.7;
        const s1 = short ? r.range(0.35, 0.65) : r.range(1, 1.22);
        const a = cap.wall(th, 0.012);
        const b = cap.wall(th, s1);
        const via = add(cap.wall(th, s1 * 0.5), [r.range(-0.4, 0.4), 0]);
        gillD += flick(
          a,
          via,
          b,
          dark ? r.range(0.75, 1.15) : r.range(0.5, 0.8)
        );
      }
    }

    // ---- the inside of the funnel carries the cap colour ----
    const markInk: string[] = [];
    const ringOf = (v: number, n: number, wig: (t: number) => number): Pt[] => {
      const out: Pt[] = [];
      for (let i = 0; i < n; i++) {
        const t = (i / n) * 6.283;
        out.push(cap.inner(t, clamp(v + wig(t), 0, 0.97)));
      }
      return out;
    };
    if (sp.marks === 'spotted') {
      const want = 8 + r.int(3);
      const placed: { p: Pt; rad: number }[] = [];
      for (let tries = 0; tries < 260 && placed.length < want; tries++) {
        const th = r.range(0, 6.283);
        const v = r.range(0.14, 0.72);
        const big = placed.length < want * 0.6;
        const rad =
          cap.ro *
          (big ? r.range(0.085, 0.125) : r.range(0.05, 0.075)) *
          (1 - 0.35 * v);
        const p = cap.inner(th, v);
        if (placed.some((q) => dist(q.p, p) < (q.rad + rad) * 1.3)) continue;
        const shape = blob(r, p, rad, rad * 0.58, 0.2, 8);
        if (shape.some((q) => !inPoly(mix(p, q, 0.8), innerPoly))) continue;
        placed.push({ p, rad });
        const d = smooth(shape, true);
        if (pale) capW.push(fill(d, pig.mark, 0.8));
        else
          paint.push(
            fill(
              d,
              hexMix(
                '#f5eedc',
                pig.t,
                0.2 + 0.4 * clamp(0.5 - Math.cos(th - 0.7) * 0.5, 0, 1)
              ),
              1
            )
          );
        const pa: Pt = [p[0] + rad * 0.95, p[1] - rad * 0.2];
        const pv: Pt = [p[0] + rad * 0.75, p[1] + rad * 0.46];
        const pb: Pt = [p[0] - rad * 0.3, p[1] + rad * 0.6];
        if (r.next() < 0.85) markInk.push(flick(pa, pv, pb, r.range(0.5, 0.8)));
      }
    }
    capW.unshift(
      fill(
        wash(r, innerPoly, { inset: 0.5, lit: pale ? 1 : 2, amp: 1.2 }),
        pig.t,
        0.95
      )
    );
    // glazes: each leaves a wider crescent of the lit far wall
    const thL = r.range(0.5, 1);
    [0.16, 0.42, 0.7].forEach((lj, j) => {
      const wg = wobble(r, 1.4, 0.035);
      const pts: Pt[] = [];
      for (let i = 0; i < 26; i++) {
        const t = (i / 26) * 6.283;
        const lit = Math.max(0, Math.cos(t - thL));
        pts.push(
          cap.inner(
            t,
            clamp(0.03 + lj * lit * lit + wg(t) * (j ? 1 : 0.3), 0.02, 0.9)
          )
        );
      }
      capW.push(
        fill(
          smooth(pts, true),
          pale ? pig.b : pig.a,
          (pale ? 0.3 : 0.55) * strength
        )
      );
    });
    const hp = cap.inner(r.range(0, 6.283), r.range(0.3, 0.5));
    wet.push(
      fill(
        smooth(
          keepIn(
            blob(
              r,
              hp,
              cap.ro * r.range(0.22, 0.34),
              cap.ro * g.e * r.range(0.2, 0.3),
              0.3,
              7
            ),
            hp,
            innerPoly
          ),
          true
        ),
        pig.hint,
        pale ? 0.3 : 0.38
      )
    );
    // the pit and the near inner wall in shadow
    wet.push(
      fill(
        smooth(ringOf(0.62, 10, wobble(r, 2, 0.06)), true),
        pig.c,
        pale ? 0.45 : 0.6
      )
    );
    const nearShade: Pt[] = [];
    for (let i = 0; i <= 10; i++)
      nearShade.push(cap.inner(lerp(2.9, 5.6, i / 10), 0.03));
    for (let i = 10; i >= 0; i--)
      nearShade.push(cap.inner(lerp(2.9, 5.6, i / 10), 0.5));
    wet.push(fill(smooth(nearShade, true), pig.b, pale ? 0.5 : 0.6));

    if (sp.marks === 'striped') {
      for (const v of [0.17, 0.42, 0.62]) {
        const vv = v + r.range(-0.03, 0.03);
        const dv = r.range(0.04, 0.062) * (1 - v * 0.4);
        const wT = wobble(r, 1.7, 0.4);
        const w1 = wobble(r, 1.3, 0.016);
        const cut = r.range(0, 6.283);
        const gapN = r.next() < 0.6 ? 2 : 1;
        let d = '';
        for (let q = 0; q < gapN; q++) {
          const t0 = cut + (q * 6.283) / gapN + r.range(0.1, 0.3);
          const t1 = cut + ((q + 1) * 6.283) / gapN - r.range(0.05, 0.25);
          const n = Math.max(6, Math.round((t1 - t0) * 4));
          const outer: Pt[] = [];
          const innerR: Pt[] = [];
          for (let i = 0; i <= n; i++) {
            const t = i / n;
            const th = lerp(t0, t1, t);
            const ends = Math.sqrt(Math.min(1, 6 * t, 6 * (1 - t)));
            const m = dv * (1 + wT(th)) * (0.3 + 0.7 * ends);
            outer.push(cap.inner(th, clamp(vv - m + w1(th), 0.02, 0.95)));
            innerR.push(cap.inner(th, clamp(vv + m + w1(th), 0.02, 0.95)));
          }
          d += smooth([...outer, ...innerR.reverse()], true);
        }
        capW.push(
          fill(d, pig.mark, (pale ? 0.72 : 0.78) * r.range(0.85, 1.05))
        );
      }
    }
    if (sp.marks === 'scaly') {
      capW.push(
        fill(smooth(ringOf(0.7, 10, wobble(r, 1.6, 0.06)), true), pig.mark, 0.6)
      );
      const placed: { p: Pt; sz: number }[] = [];
      let scaleD = '';
      let scaleD2 = '';
      for (let tries = 0; tries < 700 && placed.length < 38; tries++) {
        const th = r.range(0, 6.283);
        const v = r.range(0.05, 0.82);
        const p = cap.inner(th, v);
        const dn = unit(sub(cap.inner(th, Math.max(0, v - 0.08)), p));
        const sq = 0.5 + 0.5 * Math.abs(dn[0]);
        const sz =
          cap.ro *
          0.115 *
          r.range(0.7, 1.2) *
          (1.1 - 0.6 * v) *
          (0.55 + 0.45 * Math.abs(dn[1]) + 0.3 * Math.abs(dn[0]));
        if (placed.some((q) => dist(q.p, p) < (q.sz + sz) * 0.6)) continue;
        if (!inPoly(add(p, mul(dn, sz * 0.5)), innerPoly)) continue;
        placed.push({ p, sz });
        const f = flake(r, p, dn, sz, sq);
        if (r.next() < 0.45) scaleD2 += f.body;
        else scaleD += f.body;
        if (f.tick) markInk.push(f.tick);
      }
      paint.push(fill(scaleD, pig.mark, 0.95), fill(scaleD2, pig.mark, 0.55));
    }
    inkD += markInk.join('');

    // ---- line ----
    inkD += pen(r, nearArc, { w: 1.2, cover: 0.9, run: 34 });
    inkD += pen(
      r,
      nearArc.slice(Math.round(nearArc.length * r.range(0.55, 0.7))),
      { w: 1.7, cover: 0.8, run: 16 }
    );
    inkD += pen(r, farArc, {
      w: 0.95,
      cover: pale ? 0.7 : 0.3,
      out: 1,
      bias: 0.4,
      run: 30,
    });
    inkD += pen(r, wallR, { w: 1.3, cover: 0.85, out: -1, bias: 0.2, run: 30 });
    inkD += pen(r, wallL, { w: 0.85, cover: 0.4, out: 1, bias: 0.2, run: 24 });
    pencilD += pencil(r, farArc, 0.7) + pencil(r, wallL, 0.5);
  }

  // ----- assemble -----
  const bb = bbox(sk.ext);
  const fx = Math.max(0, Math.floor(bb.x0 - 8));
  const fyy = Math.max(0, Math.floor(bb.y0 - 8));
  const fw = Math.min(200, Math.ceil(bb.x1 + 8)) - fx;
  const fh = Math.min(240, Math.ceil(bb.y1 + 6)) - fyy;
  const reg = `filterUnits="userSpaceOnUse" x="${fx}" y="${fyy}" width="${fw}" height="${fh}" color-interpolation-filters="sRGB"`;
  const seed = 1 + (id % 997);
  const alphaFrom = (ch: number, gain: number, bias: number): string => {
    const row = [0, 0, 0, 0];
    row[ch] = gain;
    return `0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 ${row.join(' ')} ${bias}`;
  };
  const defs =
    `<filter id="${uid}w" ${reg}>` +
    `<feTurbulence type="fractalNoise" baseFrequency=".034" numOctaves="3" seed="${seed}" result="n"/>` +
    `<feDisplacementMap in="SourceGraphic" in2="n" scale="4.6" xChannelSelector="R" yChannelSelector="G" result="d"/>` +
    `<feGaussianBlur in="d" stdDeviation="1.7" result="b"/>` +
    `<feComposite in="d" in2="b" operator="arithmetic" k1="0" k2="1.5" k3="-.72" k4="0" result="e"/>` +
    `<feColorMatrix in="n" type="matrix" values="${alphaFrom(2, 1.5, 0.2)}" result="m"/>` +
    `<feComposite in="e" in2="m" operator="in" result="f"/>` +
    `<feTurbulence type="fractalNoise" baseFrequency=".33" numOctaves="2" seed="${seed + 3}" result="g"/>` +
    `<feColorMatrix in="g" type="matrix" values="${alphaFrom(0, 1.5, 0.22)}" result="h"/>` +
    `<feComposite in="f" in2="h" operator="in"/>` +
    `</filter>` +
    `<filter id="${uid}s" ${reg}>` +
    `<feTurbulence type="fractalNoise" baseFrequency=".021" numOctaves="2" seed="${seed + 7}" result="n"/>` +
    `<feDisplacementMap in="SourceGraphic" in2="n" scale="6" xChannelSelector="R" yChannelSelector="G" result="d"/>` +
    `<feGaussianBlur in="d" stdDeviation="1.5" result="b"/>` +
    `<feColorMatrix in="n" type="matrix" values="${alphaFrom(1, 2.4, -0.3)}" result="m"/>` +
    `<feComposite in="b" in2="m" operator="in"/>` +
    `</filter>` +
    `<filter id="${uid}i" ${reg}>` +
    `<feTurbulence type="fractalNoise" baseFrequency=".5" numOctaves="2" seed="${seed + 11}" result="t"/>` +
    `<feDisplacementMap in="SourceGraphic" in2="t" scale=".9" xChannelSelector="R" yChannelSelector="G" result="d"/>` +
    `<feColorMatrix in="t" type="matrix" values="${alphaFrom(2, 1.8, 0.1)}" result="m"/>` +
    `<feComposite in="d" in2="m" operator="in"/>` +
    `</filter>`;

  const grp = (f: string, parts: readonly string[]): string => {
    const body = parts.join('');
    return body ? `<g filter="url(#${uid}${f})">${body}</g>` : '';
  };
  const strokeDots = (
    pts: readonly Pt[],
    w: number,
    c: string,
    o: number
  ): string =>
    pts.length
      ? `<path d="${dotsPath(pts)}" fill="none" stroke="${c}" stroke-width="${n1(w)}" stroke-linecap="round" opacity="${n2(o)}"/>`
      : '';

  const lineLayer =
    (pencilD
      ? `<path d="${pencilD}" fill="none" stroke="${GRAPHITE}" stroke-width=".6" stroke-linecap="round" opacity=".6"/>`
      : '') +
    fill(gillD, und.line, und.lineOp) +
    strokeDots(poreS, 1.3, und.line, 0.8) +
    strokeDots(poreM, 1.8, und.line, 0.85) +
    strokeDots(poreL, 2.4, und.line, 0.8) +
    strokeDots(specks, 1.1, INK, 0.6) +
    fill(fineD, INK, 0.65) +
    fill(inkD, INK, 0.9);

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 240">` +
    `<defs>${defs}</defs>` +
    grp('w', ground) +
    grp('w', stemW) +
    grp('w', underW) +
    grp('w', capW) +
    grp('s', wet) +
    grp('w', [
      ...paint,
      strokeDots(mossA, 3.4, '#667040', 0.85),
      strokeDots(mossB, 2.6, '#8a8a4c', 0.85),
      fill(grassD, '#59643a', 0.9),
      fill(grassD2, '#7d7c46', 0.85),
    ]) +
    `<g filter="url(#${uid}i)">${lineLayer}</g>` +
    `</svg>`
  );
};

export const specimenSvg = (id: number, opts?: { uid?: string }): string => {
  const uid = opts?.uid ?? `pe${id}`;
  const sp = species(id);
  const g0 = dims(sp, makeRng(`wash:${id}:dims`));
  const fr = makeRng(`wash:${id}:fit`);
  const b0 = bbox(skeleton(sp, g0, id, [0, 0]).ext);
  let s = clamp(
    Math.min(178 / (b0.x1 - b0.x0), 206 / (b0.y1 - b0.y0)) * fr.range(0.88, 1),
    0.75,
    sp.cap === 'button' ? 1.12 : 1.42
  );
  let g = scaleDims(g0, s);
  let b1 = bbox(skeleton(sp, g, id, [0, 0]).ext);
  const over = Math.max((b1.x1 - b1.x0) / 178, (b1.y1 - b1.y0) / 208);
  if (over > 1) {
    s /= over;
    g = scaleDims(g0, s);
    b1 = bbox(skeleton(sp, g, id, [0, 0]).ext);
  }
  const slack = Math.max(0, 178 - (b1.x1 - b1.x0));
  const ox =
    100 - (b1.x0 + b1.x1) / 2 + fr.range(-0.5, 0.5) * Math.min(slack, 14);
  const oy = 228 - b1.y1 - fr.range(0, 3);
  return draw(sp, g, skeleton(sp, g, id, [ox, oy]), id, uid);
};

/** A small tileable sheet of warm paper: fine tooth only, no cloud pattern. */
export const paperTileSvg = (): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160">` +
  `<filter id="a" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">` +
  `<feTurbulence type="fractalNoise" baseFrequency="1.1" numOctaves="2" seed="4" stitchTiles="stitch"/>` +
  `<feColorMatrix type="matrix" values="0 0 0 0 .4 0 0 0 0 .3 0 0 0 0 .18 0 0 0 .22 -.075"/>` +
  `</filter>` +
  `<rect width="160" height="160" filter="url(#a)"/>` +
  `</svg>`;
