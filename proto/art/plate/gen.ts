// Probably Edible - specimen generator, "plate" technique.
//
// Authored cubic outlines (parts.ts) are assembled into one mushroom, drawn
// with a pen that swells, thins, lifts and restarts (geom.ts), and coloured
// with washes that are laid off register and pool at their edges (SVG
// filters). See NOTES.md.

import { makeRng } from '../../../src/shared/prng.ts';
import type { Rng } from '../../../src/shared/prng.ts';
import { species } from '../../../src/shared/species.ts';
import type { Species } from '../../../src/shared/species.ts';
import {
  add,
  along,
  at,
  blob,
  bounds,
  clamp,
  closed,
  contour,
  dist,
  dotsD,
  flick,
  hair,
  lerp,
  mix,
  mul,
  noise1,
  num,
  pathLength,
  perp,
  polyD,
  pt,
  resample,
  restate,
  samplePath,
  slice,
  smooth,
  stroke,
  sub,
  unit,
  washD,
} from './geom.ts';
import type { Pt } from './geom.ts';
import {
  CAP_OUTLINES,
  FUNNEL_WALLS,
  RINGS,
  STEM_LINES,
  STEM_PROFILES,
} from './parts.ts';

const INK = '#3b2a1b';

type Pigment = {
  /** First wash. */
  base: string;
  /** Second, shadow-side wash. */
  deep: string;
  /** Stripes, scale tips. */
  mark: string;
  a1: number;
  a2: number;
};

// Lightness steps down bone > ochre > slate > madder so the four survive
// without hue. Madder is a blue-leaning lake, well away from vermilion.
const PIGMENT: Record<Species['colour'], Pigment> = {
  bone: { base: '#cfc09c', deep: '#a08c68', mark: '#7a5a34', a1: 0.3, a2: 0.34 },
  ochre: {
    base: '#d3a236',
    deep: '#a06a1c',
    mark: '#6e3f10',
    a1: 0.62,
    a2: 0.4,
  },
  madder: {
    base: '#8f2240',
    deep: '#5e1431',
    mark: '#3a0a20',
    a1: 0.86,
    a2: 0.5,
  },
  slate: {
    base: '#5b768b',
    deep: '#3a5166',
    mark: '#1f2e3b',
    a1: 0.74,
    a2: 0.42,
  },
};

const STEM_PIG = { base: '#d4c59f', deep: '#9d8a66' };

const UNDER_PIG: Record<
  Species['under'],
  { base: string; deep: string; a1: number; a2: number }
> = {
  'pale gills': { base: '#dfcda6', deep: '#b59d76', a1: 0.26, a2: 0.34 },
  'dark gills': { base: '#4f3128', deep: '#2b1a17', a1: 0.78, a2: 0.5 },
  pores: { base: '#b59a3c', deep: '#7a6426', a1: 0.5, a2: 0.4 },
};

type Wash = { d: string; fill: string; o: number };
type Ink = {
  /** Contours: filled strokes at full strength. */
  main: string[];
  /** Tapered flicks, a little lighter. */
  fine: string[];
  /** Hair lines, stroked. */
  hairA: string[];
  /** The heavier first part of each hair line. */
  hairB: string[];
  dots: [Pt[], Pt[], Pt[]];
};
type Layer =
  | { kind: 'wash'; shapes: Wash[] }
  | { kind: 'soft'; shapes: Wash[] }
  | { kind: 'ink'; ink: Ink }
  | { kind: 'occ'; d: string };

const newInk = (): Ink => ({
  main: [],
  fine: [],
  hairA: [],
  hairB: [],
  dots: [[], [], []],
});

const hatch = (ink: Ink, pts: readonly Pt[], rng: Rng): void => {
  if (pts.length < 2 || pathLength(pts) < 1.2) return;
  const h = hair(pts, rng);
  ink.hairA.push(h.whole);
  ink.hairB.push(h.bite);
};

type Frame = { o: Pt; u: Pt; v: Pt };
const toWorld =
  (f: Frame) =>
  (p: Pt): Pt =>
    pt(f.o.x + f.u.x * p.x + f.v.x * p.y, f.o.y + f.u.y * p.x + f.v.y * p.y);

// --- plan: every choice that makes this specimen an individual ----------------

type Plan = {
  id: number;
  sp: Species;
  variant: number;
  stemVar: number;
  ringVar: number;
  groundVar: number;
  flip: number;
  lean: number;
  R: number;
  H: number;
  e1: number;
  e2: number;
  L: number;
  depth: number;
  tilt: number;
  skew: number;
  ringT: number;
  /** Position of a nibble in the margin, or -1. */
  notch: number;
  /** Position of a split in the cap, or -9. */
  split: number;
  /** Position of a dent in the cap outline, or -1. */
  bite: number;
  lobes: number;
  lobeAmp: number;
  lobePhase: number;
  /** How far round the far margin the rolled edge tucks in, radians. */
  roll: number;
};

const STEM_LEN: Record<
  Species['cap'],
  Record<Species['stem'], readonly [number, number]>
> = {
  button: { slender: [112, 134], stout: [78, 94], crooked: [108, 124] },
  dome: { slender: [118, 138], stout: [88, 104], crooked: [112, 128] },
  flat: { slender: [116, 140], stout: [86, 102], crooked: [108, 126] },
  bell: { slender: [96, 114], stout: [74, 88], crooked: [94, 110] },
  funnel: { slender: [84, 102], stout: [58, 72], crooked: [88, 102] },
};

const makePlan = (id: number): Plan => {
  const sp = species(id);
  const r = makeRng(`plate:${id}:plan`);
  let R = 50;
  let H = 40;
  let e1 = 0.06;
  let e2 = 0.22;
  let depth = 0;
  if (sp.cap === 'button') {
    R = sp.stem === 'stout' ? r.range(30, 34) : r.range(24, 28);
    H = R * (sp.stem === 'stout' ? r.range(0.76, 0.9) : r.range(0.94, 1.1));
    e1 = r.range(0.07, 0.13);
    e2 = r.range(0.38, 0.46);
  } else if (sp.cap === 'dome') {
    R = r.range(50, 58);
    H = R * r.range(0.8, 0.98);
    e1 = r.range(0.05, 0.13);
    e2 = r.range(0.21, 0.28);
  } else if (sp.cap === 'flat') {
    R = r.range(70, 80);
    H = R * r.range(0.27, 0.33);
    e1 = r.range(0.015, 0.06);
    e2 = r.range(0.17, 0.23);
  } else if (sp.cap === 'bell') {
    R = r.range(37, 43);
    H = R * r.range(1.85, 2.2);
    e1 = r.range(0.05, 0.1);
    e2 = r.range(0.27, 0.35);
  } else {
    R = r.range(58, 68);
    H = 0;
    e1 = r.range(0.25, 0.32);
    e2 = e1;
    depth = R * r.range(0.8, 1);
  }
  const [l0, l1] = STEM_LEN[sp.cap][sp.stem];
  return {
    id,
    sp,
    variant: r.int(3),
    stemVar: r.int(3),
    ringVar: r.int(3),
    groundVar: r.int(4),
    flip: r.next() < 0.5 ? -1 : 1,
    lean: sp.stem === 'crooked' ? r.range(-0.03, 0.03) : r.range(-0.11, 0.11),
    R,
    H,
    e1,
    e2,
    L: r.range(l0, l1),
    depth,
    tilt: r.gauss() * 0.09,
    skew: r.range(-0.08, 0.08),
    ringT: r.range(0.5, 0.72),
    notch: r.next() < 0.45 ? r.range(0.18, 0.82) : -1,
    split: r.next() < 0.3 ? r.range(-0.7, 0.7) : -9,
    bite: r.next() < 0.22 ? r.range(0.06, 0.94) : -1,
    lobes: 2 + r.int(3),
    lobeAmp: r.range(0.012, 0.045),
    lobePhase: r.range(0, 6.28),
    roll: r.range(0.1, 0.3),
  };
};

// --- stem ----------------------------------------------------------------------

type StemFrame = { p: Pt; t: Pt; n: Pt; l: number; r: number };
type Stem = {
  centre: Pt[];
  left: Pt[];
  right: Pt[];
  len: number;
  frame: (t: number) => StemFrame;
};

const profileAt = (
  keys: readonly (readonly [number, number])[],
  t: number
): number => {
  let prev = at(keys, 0);
  for (const key of keys) {
    if (t <= key[0]) {
      const span = key[0] - prev[0];
      return span < 1e-9
        ? key[1]
        : lerp(prev[1], key[1], smooth((t - prev[0]) / span));
    }
    prev = key;
  }
  return prev[1];
};

const buildStem = (plan: Plan, k: number, base: Pt): Stem => {
  const { sp } = plan;
  const L = plan.L * k;
  const line =
    sp.stem === 'crooked'
      ? at(STEM_LINES.crooked, plan.stemVar)
      : at(STEM_LINES.straight, plan.stemVar);
  const r = makeRng(`plate:${plan.id}:stem`);
  // No stem grows along a drawn curve: add a slow sway of its own.
  const sway = noise1(r);
  const swayAmp =
    sp.stem === 'crooked' ? 0.028 : sp.stem === 'stout' ? 0.008 : 0.014;
  const raw = samplePath(line, 18).map((p) => {
    const t = -p.y;
    const s = sway(t * 3.1) * swayAmp * Math.sqrt(Math.sin(Math.PI * clamp(t)));
    return pt(
      base.x + (p.x * plan.flip - p.y * plan.lean + s) * L,
      base.y + p.y * L
    );
  });
  const centre = resample(raw, pathLength(raw) / 46);
  const keys = at(STEM_PROFILES[sp.stem], (plan.stemVar + plan.variant) % 3);
  const nl = noise1(r);
  const nr = noise1(r);
  const wob = sp.stem === 'stout' ? 0.08 : 0.1;
  // A stout stem narrows under a button so that the opening still shows.
  // A thin stem flares a little where it enters the cap.
  const neck = (t: number): number =>
    sp.stem === 'stout'
      ? sp.cap === 'button'
        ? lerp(1, 0.7, smooth((t - 0.5) / 0.5))
        : 1
      : sp.cap === 'funnel'
        ? 1
        : 1 + 0.3 * smooth((t - 0.9) / 0.1);
  const n = centre.length;
  const hwl = (t: number): number =>
    profileAt(keys, t) * neck(t) * k * (1 + wob * nl(t * 4.3));
  const hwr = (t: number): number =>
    profileAt(keys, t) * neck(t) * k * (1 + wob * nr(t * 3.7));
  const frame = (t: number): StemFrame => {
    const a = along(centre, t);
    return { p: a.p, t: a.t, n: perp(a.t), l: hwl(t), r: hwr(t) };
  };
  const left: Pt[] = [];
  const right: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const tan = unit(sub(at(centre, i + 1), at(centre, i - 1)));
    const nn = perp(tan);
    const c = at(centre, i);
    left.push(sub(c, mul(nn, hwl(t))));
    right.push(add(c, mul(nn, hwr(t))));
  }
  return { centre, left, right, len: pathLength(centre), frame };
};

// --- geometry of the whole specimen --------------------------------------------

/** A cap surface: u across (-1..1), t from centre (0) to margin (1). */
type Surface = {
  at: (u: number, t: number) => Pt;
  /** How much a mark at u is squeezed sideways / vertically by the view. */
  squeeze: (u: number, t: number) => { x: number; y: number };
  wraps: boolean;
};

type Ring = {
  left: Pt[];
  right: Pt[];
  hem: Pt[];
  top: Pt[];
  /** Stem fractions hidden by the skirt. */
  t0: number;
  t1: number;
};

type Geo = {
  stem: Stem;
  frame: Frame;
  R: number;
  /** Closed boundary of the coloured cap surface. */
  capArea: Pt[];
  /** Outer silhouette of the cap surface, drawn heavy. */
  outline: Pt[];
  /** Cap margin towards the viewer. */
  near: Pt[];
  /** The far margin (dome types) or the back rim (funnel). */
  far: Pt[];
  /** Closed boundary of the visible underside. */
  underArea: Pt[];
  wallL: Pt[];
  wallR: Pt[];
  surf: Surface;
  ring: Ring | null;
  topHw: number;
};

const rotate = (v: Pt, a: number): Pt =>
  pt(
    v.x * Math.cos(a) - v.y * Math.sin(a),
    v.x * Math.sin(a) + v.y * Math.cos(a)
  );

const buildRing = (plan: Plan, stem: Stem, k: number, tr: number): Ring => {
  const r = makeRng(`plate:${plan.id}:ring`);
  const f = stem.frame(tr);
  const hw = (f.l + f.r) / 2;
  const drop = Math.min(
    Math.max(10 * k, hw * 0.85) * r.range(0.92, 1.22),
    stem.len * 0.17
  );
  const ext = Math.max(7 * k, hw * 0.36) * r.range(0.95, 1.22);
  const part = at(RINGS, plan.ringVar);
  // The skirt rarely hangs square to the stem.
  const slant = r.range(-0.16, 0.16);
  const down = mul(f.t, -1);
  const w = (x: number, y: number): Pt =>
    add(add(f.p, mul(f.n, x)), mul(down, y + x * slant));
  const left = samplePath(part.left, 8).map((p) =>
    w(-(f.l + p.x * ext), p.y * drop)
  );
  const right = samplePath(part.right, 8).map((p) =>
    w(f.r + p.x * ext, p.y * drop)
  );
  const hem = samplePath(part.hem, 8).map((p) =>
    w(p.x < 0 ? p.x * (f.l + ext) : p.x * (f.r + ext), p.y * drop)
  );
  const top: Pt[] = [];
  for (let i = 0; i <= 8; i++) {
    const a = Math.PI * (1 - i / 8);
    const x = Math.cos(a);
    top.push(w(x < 0 ? x * f.l : x * f.r, -Math.sin(a) * hw * 0.22));
  }
  return { left, right, hem, top, t0: tr - (drop * 0.8) / stem.len, t1: tr };
};

const buildGeo = (plan: Plan, k: number, base: Pt): Geo => {
  const { sp } = plan;
  const stem = buildStem(plan, k, base);
  const top = stem.frame(1);
  const R = plan.R * k;
  const up = pt(0, -1);
  const axis0 = unit(mix(up, top.t, sp.stem === 'crooked' ? 0.5 : 0.8));
  const ang = clamp(Math.atan2(axis0.x, -axis0.y) + plan.tilt, -0.42, 0.42);
  const axis = rotate(up, ang);
  const frame: Frame = { o: top.p, u: perp(axis), v: mul(axis, -1) };
  const W = toWorld(frame);
  const topHw = (top.l + top.r) / 2;
  const r = makeRng(`plate:${plan.id}:geo`);
  const lump = noise1(r);

  let geo: Geo;
  if (sp.cap === 'funnel') {
    const e = plan.e1;
    const D = plan.depth * k;
    const wave = (a: number): number =>
      1 + plan.lobeAmp * 1.5 * Math.sin(plan.lobes * a + plan.lobePhase);
    const rimPt = (a: number): Pt => {
      const m = wave(a);
      let y = e * R * Math.sin(a) * m;
      if (plan.notch >= 0) {
        const d = (a - Math.PI * plan.notch) / 0.09;
        if (Math.abs(d) < 1) y -= (1 - d * d) * 3.4 * k;
      }
      return pt(R * Math.cos(a) * m, y);
    };
    const near: Pt[] = [];
    const far: Pt[] = [];
    for (let i = 0; i <= 44; i++) {
      const a = Math.PI * (1 - i / 44);
      near.push(rimPt(a));
      far.push(rimPt(-a));
    }
    const tipL = at(near, 0);
    const tipR = at(near, near.length - 1);
    const walls = at(FUNNEL_WALLS, plan.variant);
    const wallL = resample(
      samplePath(walls[0], 14).map((p) =>
        pt(tipL.x + p.x * (-top.l - tipL.x), tipL.y + p.y * (D - tipL.y))
      ),
      2.4
    );
    const wallR = resample(
      samplePath(walls[1], 14).map((p) =>
        pt(tipR.x + p.x * (top.r - tipR.x), tipR.y + p.y * (D - tipR.y))
      ),
      2.4
    );
    // The stem starts at the bottom of the funnel, so the rim sits one wall
    // depth above the top of the stem.
    const lift: Frame = {
      o: add(frame.o, mul(frame.v, -D)),
      u: frame.u,
      v: frame.v,
    };
    const WL = toWorld(lift);
    const sink = e * R * 0.42;
    const surf: Surface = {
      at: (u, t) => {
        const a = Math.PI / 2 + u * Math.PI;
        const m = wave(a);
        return WL(
          pt(
            t * R * Math.cos(a) * m,
            t * e * R * Math.sin(a) * m +
              Math.pow(Math.max(0, 1 - t), 1.3) * sink
          )
        );
      },
      squeeze: () => ({ x: 1, y: clamp(e * 1.9, 0.45, 0.75) }),
      wraps: true,
    };
    const nearW = near.map(WL);
    const farW = far.map(WL);
    const wl = wallL.map(WL);
    const wr = wallR.map(WL);
    geo = {
      stem,
      frame: lift,
      R,
      capArea: [...farW, ...[...nearW].reverse()],
      outline: nearW,
      near: nearW,
      far: farW,
      underArea: [...wl, ...[...wr].reverse(), ...[...nearW].reverse()],
      wallL: wl,
      wallR: wr,
      surf,
      ring: null,
      topHw,
    };
  } else {
    const H = plan.H * k;
    const src = at(CAP_OUTLINES[sp.cap], plan.variant);
    // On a stout stem a button swells less beyond its margin.
    const bulge = (x: number): number =>
      sp.cap === 'button' && sp.stem === 'stout' && Math.abs(x) > 1
        ? Math.sign(x) * (1 + (Math.abs(x) - 1) * 0.72)
        : x;
    const base0 = resample(
      samplePath(src, 18).map((p) =>
        pt(bulge(p.x) * R + plan.skew * R * -p.y, p.y * H)
      ),
      2.2
    );
    // Slow lumps so two caps from the same construction still differ, and
    // now and then a dent where something has been at it.
    const amp = clamp(R * 0.024, 0.6, 1.6);
    const outline = base0.map((p, i) => {
      const f = i / (base0.length - 1);
      const tan = unit(sub(at(base0, i + 1), at(base0, i - 1)));
      const nn = perp(tan);
      let push = lump(f * 5.5) * amp * Math.pow(Math.sin(Math.PI * f), 0.6);
      if (plan.bite >= 0) {
        const d = (f - plan.bite) / 0.045;
        if (Math.abs(d) < 1) push += (1 - d * d) * clamp(R * 0.05, 1.6, 3.4);
      }
      return add(p, mul(nn, push));
    });
    const e2 = plan.e2 * (sp.under === 'pores' ? 1.18 : 1);
    const lobe = (a: number): number =>
      1 +
      plan.lobeAmp * Math.sin(plan.lobes * a + plan.lobePhase) * Math.sin(a);
    const farPt = (a: number): Pt => {
      let y = e2 * R * Math.sin(a) * lobe(a);
      if (plan.notch >= 0) {
        const a0 = Math.PI * plan.notch;
        const d = (a - a0) / (4.6 / (R / k) + 0.03);
        if (Math.abs(d) < 1 && Math.abs(Math.cos(a0)) * R > topHw + 5 * k) {
          y -= (1 - d * d) * Math.min(4.4 * k, e2 * R * 0.42);
        }
      }
      return pt(R * Math.cos(a), y);
    };
    // The margin is rolled: near each tip the edge towards us turns down
    // and runs into the far margin instead of meeting it at a point.
    const nearPt = (a: number): Pt => {
      const open = pt(
        R * Math.cos(a),
        -plan.e1 *
          R *
          Math.sin(a) *
          (1 +
            plan.lobeAmp *
              4 *
              Math.sin((plan.lobes + 1) * a + plan.lobePhase * 2))
      );
      const wavy = pt(
        open.x,
        open.y + lump(7 + a * 1.9) * clamp(R * 0.02, 0.7, 1.6) * Math.sin(a)
      );
      const roll = smooth((Math.abs(Math.cos(a)) - 0.78) / 0.22);
      const tuck = farPt(Math.cos(a) > 0 ? plan.roll : Math.PI - plan.roll);
      return mix(wavy, tuck, roll * roll);
    };
    const near: Pt[] = [];
    const far: Pt[] = [];
    const steps = Math.round(clamp(R / 1.4, 24, 60));
    for (let i = 0; i <= steps; i++) {
      const a = Math.PI * (1 - i / steps);
      near.push(nearPt(a));
      far.push(farPt(a));
    }
    // Split the outline at the crown for the surface map.
    let ia = 0;
    let best = Infinity;
    outline.forEach((p, i) => {
      const score = Math.abs(p.x - plan.skew * R) + (p.y > -H * 0.5 ? 1e6 : 0);
      if (score < best) {
        best = score;
        ia = i;
      }
    });
    const crown = at(outline, ia);
    const spread = sp.cap === 'flat' ? 0.85 : 0;
    const leftHalf = outline.slice(0, ia + 1).reverse();
    const rightHalf = outline.slice(ia);
    const surf: Surface = {
      at: (u, t) => {
        const lam = clamp(u, -1, 1) * (Math.PI / 2);
        const q = along(u < 0 ? leftHalf : rightHalf, t).p;
        const sn = Math.abs(Math.sin(lam));
        // A flat cap shows its face as a narrow band; spread the surface
        // down that band instead of crowding everything on the top edge.
        const y = lerp(q.y, crown.y * (1 - clamp(t)), spread * Math.cos(lam));
        return W(
          pt(
            crown.x + (q.x - crown.x) * sn,
            y - plan.e1 * R * Math.cos(lam) * Math.pow(clamp(t), 1.6)
          )
        );
      },
      squeeze: (u) => ({
        x: clamp(Math.cos((u * Math.PI) / 2), 0.4, 1),
        y: sp.cap === 'flat' ? 0.7 : 0.86,
      }),
      wraps: false,
    };
    const outW = outline.map(W);
    const nearW = near.map(W);
    const farW = far.map(W);
    geo = {
      stem,
      frame,
      R,
      capArea: [...outW, ...[...nearW].reverse()],
      outline: outW,
      near: nearW,
      far: farW,
      underArea: [...nearW, ...[...farW].reverse()],
      wallL: [],
      wallR: [],
      surf,
      ring: null,
      topHw,
    };
  }

  if (sp.ring === 'ringed') {
    // Keep the skirt clear of the cap's far margin.
    const clear =
      sp.cap === 'funnel' ? 0.14 : (plan.e2 * R + 15 * k) / stem.len;
    const tr = Math.min(
      plan.ringT + (sp.cap === 'funnel' ? 0.2 : 0.1),
      1 - clear
    );
    geo.ring = buildRing(plan, stem, k, Math.max(0.42, tr));
  }
  return geo;
};

const geoPoints = (g: Geo, k: number): Pt[] => {
  const b = at(g.stem.centre, 0);
  const f = g.stem.frame(0);
  const reach = Math.max(f.l, f.r) + 16 * k;
  const pts = [
    ...g.stem.left,
    ...g.stem.right,
    ...g.capArea,
    ...g.underArea,
    pt(b.x - reach, b.y + 3 * k),
    pt(b.x + reach, b.y + 3 * k),
  ];
  if (g.ring) pts.push(...g.ring.left, ...g.ring.right, ...g.ring.hem);
  return pts;
};

// --- painting --------------------------------------------------------------------

type Paint = {
  plan: Plan;
  geo: Geo;
  k: number;
  rng: Rng;
  /** Misregistration of every wash against the ink. */
  off: Pt;
};

const washOf = (
  p: Paint,
  boundary: readonly Pt[],
  fill: string,
  o: number,
  loose = 1.3,
  inset = 0.4
): Wash => ({
  d: washD(boundary, p.rng, { loose, inset, dx: p.off.x, dy: p.off.y }),
  fill,
  o,
});

const shifted = (p: Paint, pts: readonly Pt[]): string =>
  polyD(
    pts.map((q) => add(q, p.off)),
    true
  );

const extend = (pts: readonly Pt[], a: number, b: number): Pt[] => {
  const t0 = unit(sub(at(pts, 0), at(pts, 1)));
  const t1 = unit(sub(at(pts, pts.length - 1), at(pts, pts.length - 2)));
  return [
    add(at(pts, 0), mul(t0, a)),
    ...pts,
    add(at(pts, pts.length - 1), mul(t1, b)),
  ];
};

const paintGround = (p: Paint, ink: Ink, wash: Wash[]): void => {
  const { geo, k, rng, plan } = p;
  const b = at(geo.stem.centre, 0);
  const f = geo.stem.frame(0);
  const half = Math.max(f.l, f.r);
  const reach = half + rng.range(8, 13) * k;
  // A loose stain of earth.
  wash.push({
    d: polyD(
      blob(
        pt(b.x + rng.range(-3, 3), b.y + 1.5),
        reach * rng.range(0.9, 1.1),
        rng.range(3.5, 6),
        rng.range(-0.08, 0.08),
        rng,
        0.2
      ),
      true
    ),
    fill: plan.groundVar === 0 ? '#7f8048' : '#8a6f47',
    o: 0.4,
  });
  // The ground line: a few unequal scratches, never one ruled line.
  let x = b.x - reach * rng.range(0.85, 1.05);
  const xEnd = b.x + reach * rng.range(0.85, 1.05);
  while (x < xEnd) {
    const len = rng.range(6, 20);
    const y0 = b.y + rng.range(0.8, 3.4);
    const pts: Pt[] = [];
    for (let i = 0; i <= 4; i++) {
      pts.push(pt(x + (len * i) / 4, y0 + rng.range(-0.6, 0.6)));
    }
    ink.main.push(
      stroke(pts, { rng, w: rng.range(0.6, 1), tin: 2, tout: 6, wob: 0.4 })
    );
    // Shorter scratches under it.
    if (rng.next() < 0.6) {
      const a = pt(x + rng.range(0, len * 0.5), y0 + rng.range(1.6, 3.5));
      hatch(
        ink,
        [a, pt(a.x + rng.range(3, 9), a.y + rng.range(-0.5, 0.5))],
        rng
      );
    }
    x += len + rng.range(1.5, 7);
  }
  if (plan.groundVar === 0 || plan.groundVar === 3) {
    // Grass: blades of unequal height that lean away from the stem.
    const blades = 5 + rng.int(5);
    for (let i = 0; i < blades; i++) {
      const sgn = rng.next() < 0.5 ? -1 : 1;
      const x0 = b.x + sgn * (half * rng.range(0.6, 1) + rng.range(0, 9) * k);
      const h = rng.range(7, 22) * k;
      const sway = sgn * rng.range(1, 9) + rng.range(-3, 3);
      const y0 = b.y + rng.range(0.5, 3);
      const pts: Pt[] = [];
      for (let j = 0; j <= 5; j++) {
        const t = j / 5;
        pts.push(pt(x0 + sway * t * t, y0 - h * t));
      }
      ink.main.push(
        stroke(pts, {
          rng,
          w: rng.range(0.8, 1.3),
          tin: 0.5,
          tout: h * 0.85,
          tip: 0.1,
          wob: 0.3,
        })
      );
    }
  }
  if (plan.groundVar === 1 || plan.groundVar === 3) {
    // Soil: stipple thrown under the ground line, heavier on the shaded side.
    const n = 10 + rng.int(12);
    for (let i = 0; i < n; i++) {
      const dx = rng.gauss() * reach * 0.5 + reach * 0.15;
      const dot = pt(b.x + dx, b.y + rng.range(2.5, 7.5));
      at(ink.dots, rng.int(3) === 0 ? 2 : 1).push(dot);
    }
  }
  if (plan.groundVar === 2) {
    // Mycelium threads from a lifted specimen.
    const n = 3 + rng.int(3);
    for (let i = 0; i < n; i++) {
      const x0 = b.x + rng.range(-half, half) * 0.8;
      const len = rng.range(7, 14) * k;
      const dir = rng.range(-0.9, 0.9);
      const wig = noise1(rng);
      const pts: Pt[] = [];
      for (let j = 0; j <= 5; j++) {
        const t = j / 5;
        pts.push(
          pt(x0 + dir * len * t + wig(t * 2.5) * 1.6, b.y + 1.5 + len * t)
        );
      }
      ink.fine.push(flick(pts, rng.range(0.55, 0.85), rng));
    }
  }
};

const paintStem = (p: Paint, ink: Ink, wash: Wash[], soft: Wash[]): void => {
  const { geo, k, rng, plan } = p;
  const { stem, ring } = geo;
  const n = stem.left.length;
  const stout = plan.sp.stem === 'stout';
  const funnel = plan.sp.cap === 'funnel';
  const body = [...stem.left, ...[...stem.right].reverse()];
  wash.push(washOf(p, body, STEM_PIG.base, 0.3, 1.1, 0.5));
  // Shadow side: a soft strip of the second wash down the right flank.
  const strip: Pt[] = [];
  const inner = noise1(rng);
  for (let i = 0; i < n; i += 2) {
    const c = at(stem.centre, i);
    const r = at(stem.right, i);
    strip.push(mix(c, r, 0.2 + 0.25 * inner(i / 7)));
  }
  const flank = [...strip];
  for (let i = n - 1; i >= 0; i -= 2) flank.push(at(stem.right, i));
  soft.push(washOf(p, flank, STEM_PIG.deep, 0.38, 0.8, 0.8));
  // Cast shadow of the cap at the top of the stem.
  if (!funnel) {
    const i0 = Math.round(n * 0.86);
    const cast = [
      ...stem.left.slice(i0),
      ...[...stem.right.slice(i0)].reverse(),
    ];
    soft.push(washOf(p, cast, STEM_PIG.deep, 0.46, 0.8, 0.3));
  }

  // Sides. The skirt of a ring hides the stem behind it.
  const iA = ring ? Math.max(1, Math.floor(ring.t0 * (n - 1))) : n;
  const iB = ring ? Math.min(n - 1, Math.ceil(ring.t1 * (n - 1))) : n;
  const sides: [Pt[], number, number][] = [
    [stem.left, 0.95, -1],
    [stem.right, 1.2, 1],
  ];
  for (const [side, w, sgn] of sides) {
    const parts = ring ? [side.slice(0, iA + 1), side.slice(iB)] : [side];
    for (const part of parts) {
      if (part.length < 3) continue;
      ink.main.push(
        contour(part, {
          rng,
          w,
          side: sgn,
          shade: 0.75,
          gap: 0.55,
          tin: 2.5,
          run: stout ? [30, 70] : [40, 110],
        })
      );
    }
  }
  if (rng.next() < 0.8) {
    ink.fine.push(
      restate(stem.right, rng, -1, {
        from: rng.range(0.05, 0.3),
        to: rng.range(0.45, 0.8),
        off: rng.range(0.9, 1.6),
        w: 0.5,
      })
    );
  }
  // Foot: rounded off, a little under the ground line.
  const fl = at(stem.left, 0);
  const fr = at(stem.right, 0);
  const downV = mul(stem.frame(0).t, -1);
  const sag = rng.range(1.5, 4) * k;
  const foot: Pt[] = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    foot.push(add(mix(fl, fr, t), mul(downV, Math.sin(Math.PI * t) * sag)));
  }
  ink.main.push(
    stroke(foot, { rng, w: 0.9, tin: 3, tout: 5, side: -1, shade: 0.4 })
  );

  const hidden = (t: number): boolean =>
    ring !== null && t > ring.t0 - 0.01 && t < ring.t1 + 0.005;

  // Form, engraver's way: hair lines running with the stem on its dark side,
  // closer together towards the edge, each broken somewhere different.
  const lines = stout ? 7 + rng.int(5) : 2 + rng.int(2);
  for (let i = 0; i < lines; i++) {
    const q = 1 - Math.pow(rng.next(), 2.1) * (stout ? 0.66 : 0.55) - 0.07;
    let t = rng.range(0.04, 0.3);
    while (t < 0.9) {
      const t1 = Math.min(0.93, t + rng.range(0.1, 0.34));
      if (!hidden(t) && !hidden(t1) && !hidden((t + t1) / 2)) {
        const pts: Pt[] = [];
        const nseg = Math.max(2, Math.round(((t1 - t) * stem.len) / 9));
        for (let j = 0; j <= nseg; j++) {
          const f = stem.frame(lerp(t, t1, j / nseg));
          pts.push(add(f.p, mul(f.n, q * f.r)));
        }
        hatch(ink, pts, rng);
      }
      t = t1 + rng.range(0.03, 0.2);
    }
  }
  // A few on the lit side so the stem reads as fibrous, not as a tube.
  const lit = stout ? 2 + rng.int(3) : rng.int(2);
  for (let i = 0; i < lit; i++) {
    const q = rng.range(-0.7, 0.1);
    const t0 = rng.range(0.08, 0.6);
    const t1 = t0 + rng.range(0.08, 0.2);
    if (hidden(t0) || hidden(t1)) continue;
    const pts: Pt[] = [];
    for (let j = 0; j <= 3; j++) {
      const f = stem.frame(lerp(t0, t1, j / 3));
      pts.push(add(f.p, mul(f.n, q * (q < 0 ? f.l : f.r))));
    }
    ink.hairA.push(hair(pts, rng).whole);
  }
  // Hoop-wise hatching in the shadow of the cap and of the ring.
  if (!funnel) {
    const count = stout ? 8 + rng.int(4) : 6 + rng.int(3);
    for (let i = 0; i < count; i++) {
      const t = lerp(0.82, 0.985, (i + rng.range(0.1, 0.9)) / count);
      const f = stem.frame(t);
      const full = f.l + f.r;
      const depthF = Math.pow((t - 0.82) / 0.165, 1.4);
      const frac = clamp(rng.range(0.3, 0.6) + depthF * 0.6, 0.2, 0.97);
      const a = add(f.p, mul(f.n, f.r * 0.96));
      const b = add(a, mul(f.n, -full * frac));
      const bow = mul(f.t, full * 0.06 + rng.range(-0.3, 0.6));
      hatch(ink, [a, add(mix(a, b, 0.5), bow), b], rng);
    }
  }
  if (ring) {
    const span = Math.min(0.12, ring.t0 - 0.05);
    if (span > 0.03) {
      // Under the hem, densest right below it.
      const count = stout ? 6 + rng.int(3) : 4 + rng.int(3);
      for (let i = 0; i < count; i++) {
        const t = ring.t0 - 0.004 - Math.pow(rng.next(), 1.5) * span;
        const f = stem.frame(t);
        const full = f.l + f.r;
        const a = add(f.p, mul(f.n, f.r * 0.96));
        const b = add(a, mul(f.n, -full * rng.range(0.12, 0.4)));
        hatch(ink, [a, add(mix(a, b, 0.5), mul(f.t, full * 0.05)), b], rng);
      }
    }
  }
};

const paintRing = (p: Paint, ink: Ink, wash: Wash[], soft: Wash[]): void => {
  const { geo, rng } = p;
  const ring = geo.ring;
  if (!ring) return;
  const area = [
    ...ring.top,
    ...ring.right,
    ...[...ring.hem].reverse(),
    ...[...ring.left].reverse(),
  ];
  wash.push(washOf(p, area, STEM_PIG.base, 0.4, 0.7, 0.3));
  const hemMid = at(ring.hem, Math.floor(ring.hem.length / 2));
  const topR = at(ring.top, ring.top.length - 1);
  soft.push(
    washOf(
      p,
      [mix(at(ring.top, 4), topR, 0.3), topR, ...ring.right, hemMid],
      STEM_PIG.deep,
      0.5,
      0.6,
      0.4
    )
  );
  ink.main.push(
    stroke(extend(ring.left, 0, 1), {
      rng,
      w: 0.85,
      side: 1,
      shade: 0.6,
      tin: 2,
      tout: 4,
    }),
    stroke(extend(ring.right, 0, 1.4), {
      rng,
      w: 1,
      side: -1,
      shade: 0.8,
      tin: 2,
      tout: 3,
    }),
    contour(ring.hem, {
      rng,
      w: 0.95,
      side: 1,
      shade: 0.7,
      run: [16, 40],
      gap: 0.35,
    })
  );
  // The attachment: only the shaded half of it is drawn.
  ink.fine.push(
    stroke(ring.top.slice(Math.floor(ring.top.length * rng.range(0.3, 0.55))), {
      rng,
      w: 0.6,
      tin: 4,
      tout: 3,
      wob: 0.3,
    })
  );
  // Folds fanning from the attachment.
  const folds = 4 + rng.int(4);
  for (let i = 0; i < folds; i++) {
    const u = (i + rng.range(0.15, 0.85)) / folds;
    const a = mix(at(ring.top, 0), topR, lerp(0.1, 0.9, u));
    const hemPt = along(ring.hem, lerp(0.05, 0.95, u)).p;
    const b = mix(a, hemPt, rng.range(0.5, 0.92));
    hatch(ink, [a, mix(a, b, 0.5), b], rng);
  }
};

/** Markings and form shading on the coloured cap surface. */
const paintSurface = (
  p: Paint,
  ink: Ink,
  wash: Wash[],
  lift: Wash[],
  pig: Pigment
): void => {
  const { geo, rng, plan, k } = p;
  const { surf } = geo;
  const { sp } = plan;
  const span = surf.wraps ? 1 : 0.94;
  const scale = clamp(
    Math.sqrt(geo.R * (plan.H > 0 ? plan.H * k : geo.R * 0.5)),
    36,
    62
  );

  if (sp.marks === 'striped') {
    // Broad bands of dark pigment from crown to margin, no two alike.
    const count = surf.wraps
      ? 8 + rng.int(3)
      : sp.cap === 'button' || sp.cap === 'flat'
        ? 5 + rng.int(2)
        : 6 + rng.int(3);
    for (let i = 0; i < count; i++) {
      const u = -span + ((i + 0.5 + rng.range(-0.2, 0.2)) / count) * 2 * span;
      const half = (span / count) * rng.range(0.36, 0.56);
      const t0 = rng.range(0.1, 0.24);
      const t1 = rng.range(0.98, 1.03);
      const edge = noise1(rng);
      const a: Pt[] = [];
      const b: Pt[] = [];
      for (let j = 0; j <= 7; j++) {
        const t = lerp(t0, t1, j / 7);
        const w = half * (0.3 + 0.7 * smooth(j / 4)) * (1 + 0.25 * edge(j / 2));
        a.push(surf.at(u - w, t));
        b.push(surf.at(u + w, t));
      }
      wash.push({
        d: shifted(p, [...a, ...b.reverse()]),
        fill: pig.mark,
        o: sp.colour === 'bone' ? 0.62 : 0.8,
      });
      // The pen follows one edge of most bands for part of the way.
      if (rng.next() < 0.75) {
        const t2 = rng.range(0.25, 0.5);
        const t3 = rng.range(0.75, 1);
        const pts: Pt[] = [];
        const uu = u + half * (rng.next() < 0.5 ? -1 : 1);
        for (let j = 0; j <= 4; j++) {
          pts.push(surf.at(uu, lerp(t3, t2, j / 4)));
        }
        hatch(ink, pts, rng);
      }
    }
  }

  if (sp.marks === 'spotted') {
    // Warts: irregular patches, each its own shape, outlined on the dark side.
    const want = sp.cap === 'button' ? 6 + rng.int(4) : 8 + rng.int(5);
    const placed: { c: Pt; r: number }[] = [];
    let tries = 0;
    while (placed.length < want && tries++ < 260) {
      // Walk across the cap in unequal steps so the warts cover it, rather
      // than trusting luck to put some in the middle.
      const slot = ((placed.length * 5 + 2) % want) + rng.range(0.1, 0.9);
      const lim = surf.wraps ? 1 : 0.84;
      const u = tries > want * 6 ? rng.range(-lim, lim) : lerp(-lim, lim, slot / want);
      const t = surf.wraps
        ? Math.sqrt(rng.range(0.08, 0.8))
        : Math.sqrt(rng.range(0.04, 0.8));
      const c = surf.at(u, t);
      const r =
        scale *
        rng.range(0.08, 0.145) *
        (placed.length < 2 ? 1.2 : 1) *
        (sp.cap === 'button' ? 1.4 : sp.cap === 'flat' ? 1.12 : 1);
      if (placed.some((q) => dist(q.c, c) < (q.r + r) * 1.08)) continue;
      placed.push({ c, r });
      const sq = surf.squeeze(u, t);
      const shape = blob(
        c,
        r * sq.x,
        r * sq.y,
        rng.range(-0.5, 0.5),
        rng,
        0.24
      );
      if (sp.colour === 'bone') {
        wash.push({ d: shifted(p, shape), fill: '#8c6a3c', o: 0.6 });
      } else {
        lift.push({ d: polyD(shape, true), fill: '#fff', o: 0.9 });
      }
      // Outline: start on the upper left, go round the shadow side, stop.
      const loop = closed(shape);
      const len = pathLength(loop);
      const from = rng.range(0.02, 0.22);
      const to = rng.range(0.6, 0.9);
      ink.main.push(
        stroke(slice(loop, from * len, to * len), {
          rng,
          w: rng.range(0.6, 0.85),
          tin: 2,
          tout: 4,
          wob: 0.25,
          side: -1,
          shade: 0.7,
        })
      );
      // A tick of shadow inside the larger ones.
      if (r > scale * 0.11 && rng.next() < 0.7) {
        const a = add(c, pt(r * sq.x * 0.25, r * sq.y * 0.1));
        hatch(ink, [a, add(a, pt(r * 0.3, r * 0.34))], rng);
      }
    }
  }

  if (sp.marks === 'scaly') {
    // Shaggy scales in rough rings, crowded at the crown: each a curled
    // flick with a dab of dark wash caught under it.
    const rows = surf.wraps
      ? [0.3, 0.5, 0.68, 0.84, 0.95]
      : [0.15, 0.31, 0.46, 0.6, 0.72, 0.83, 0.93];
    rows.forEach((row, ri) => {
      const t = row + rng.range(-0.03, 0.03);
      const girth =
        dist(surf.at(-0.5, t), surf.at(0.5, t)) * (surf.wraps ? 2.4 : 1.7);
      const count = Math.max(
        3,
        Math.round(girth / (rng.range(8, 10.5) * Math.sqrt(k)))
      );
      for (let i = 0; i < count; i++) {
        if (rng.next() < 0.14) continue;
        const u =
          -span +
          ((i + (ri % 2 === 0 ? 0.25 : 0.75) + rng.range(-0.22, 0.22)) /
            count) *
            2 *
            span;
        const tt = t + rng.range(-0.03, 0.03);
        const du = (span / count) * rng.range(0.4, 0.72);
        const dt = rng.range(0.03, 0.058);
        const lop = rng.range(-0.3, 0.3);
        const a = surf.at(u - du, tt - dt * (0.5 + lop));
        const tipPt = surf.at(u + rng.range(-0.012, 0.012), tt + dt);
        const b = surf.at(u + du, tt - dt * (0.5 - lop));
        if (dist(a, b) < 1.4) continue;
        const pts: Pt[] = [];
        for (let j = 0; j <= 6; j++) {
          const s = j / 6;
          const m = 1 - s;
          pts.push(
            pt(
              m * m * a.x + 2 * m * s * tipPt.x + s * s * b.x,
              m * m * a.y + 2 * m * s * tipPt.y + s * s * b.y
            )
          );
        }
        ink.main.push(
          stroke(pts, {
            rng,
            w: rng.range(0.85, 1.3),
            tin: pathLength(pts) * 0.45,
            tout: pathLength(pts) * 0.5,
            wob: 0.2,
            tip: 0.2,
            step: 1.7,
          })
        );
        if (rng.next() < 0.7) {
          const c = mix(mix(a, b, 0.5), tipPt, 0.2);
          wash.push({
            d: polyD(
              blob(
                add(c, p.off),
                dist(a, b) * 0.52,
                dist(a, b) * 0.34,
                0,
                rng,
                0.25
              ),
              true
            ),
            fill: pig.mark,
            o: 0.55,
          });
        }
      }
    });
  }

  // Form shading with the pen. Dome types: hair lines that follow the
  // roundness in from the shaded edge, in two or three unequal groups.
  // A pale cap has little wash to model it, so the pen does more.
  const busy =
    (sp.marks === 'scaly' || sp.marks === 'spotted' ? 0.6 : 1) *
    (sp.colour === 'bone' ? 1.35 : 1);
  if (!surf.wraps) {
    const groups = 2 + rng.int(2);
    let t = rng.range(0.2, 0.3);
    for (let gi = 0; gi < groups && t < 0.97; gi++) {
      const gEnd = Math.min(0.985, t + rng.range(0.2, 0.42));
      const gap = rng.range(0.028, 0.046) / busy;
      const reach = rng.range(0.16, 0.4);
      const tiltT = rng.range(-0.02, 0.03);
      while (t < gEnd) {
        const u0 = rng.range(0.93, 0.99);
        const u1 = u0 - reach * rng.range(0.35, 1.5) * (0.5 + t * 0.8);
        const pts: Pt[] = [];
        for (let j = 0; j <= 3; j++) {
          pts.push(surf.at(lerp(u0, u1, j / 3), t + (tiltT * j) / 3));
        }
        hatch(ink, pts, rng);
        t += gap * rng.range(0.6, 1.5);
      }
      t += rng.range(0.01, 0.06);
    }
    // Where the margin turns under: a couple of loose clusters of short
    // strokes up from the edge, not a fringe all the way round.
    const clusters = 1 + rng.int(2);
    for (let c = 0; c < clusters; c++) {
      const uc = c === 0 ? rng.range(0.25, 0.75) : rng.range(-0.8, -0.1);
      const n = Math.round((3 + rng.int(4)) * busy);
      for (let i = 0; i < n; i++) {
        const u = uc + (i - n / 2) * rng.range(0.035, 0.06);
        const t0 = rng.range(0.955, 1);
        const a = surf.at(u, t0);
        const b = surf.at(
          u + rng.range(-0.012, 0.012),
          t0 - rng.range(0.035, 0.085)
        );
        ink.hairA.push(hair([a, b], rng).whole);
      }
    }
  } else {
    // Funnel: lines running down into the cup on its dark side, and the navel.
    const lines = Math.round((12 + rng.int(6)) * busy);
    for (let i = 0; i < lines; i++) {
      const u = rng.range(0.36, 0.98) * (rng.next() < 0.85 ? 1 : -1);
      const t0 = rng.range(0.84, 0.97);
      const t1 = t0 - rng.range(0.16, 0.42);
      const pts: Pt[] = [];
      for (let j = 0; j <= 3; j++) pts.push(surf.at(u, lerp(t0, t1, j / 3)));
      hatch(ink, pts, rng);
    }
    const c = surf.at(0, 0);
    for (let i = 0; i < 3; i++) {
      const r0 = (2 + i * 2) * k;
      const pts: Pt[] = [];
      const a0 = rng.range(2.6, 3.6);
      const a1 = a0 + rng.range(1.4, 2.4);
      for (let j = 0; j <= 5; j++) {
        const a = lerp(a0, a1, j / 5);
        pts.push(
          pt(c.x + Math.cos(a) * r0 * 2.2, c.y + Math.sin(a) * r0 * 0.8)
        );
      }
      hatch(ink, pts, rng);
    }
  }

  // A split in the margin.
  if (plan.split > -2 && sp.marks !== 'striped') {
    const u = plan.split;
    const pts: Pt[] = [];
    const drift = rng.range(-0.05, 0.05);
    const depthT = rng.range(0.16, 0.3);
    for (let j = 0; j <= 4; j++) {
      const s = j / 4;
      pts.push(surf.at(u + drift * s * s, 1.01 - depthT * s));
    }
    ink.main.push(flick(pts, rng.range(1.1, 1.6), rng, 0.08));
  }
};

const capWashes = (
  p: Paint,
  wash: Wash[],
  soft: Wash[],
  pig: Pigment
): void => {
  const { geo, rng, plan } = p;
  const { surf } = geo;
  // Under stripes the ground colour is laid thinner so the bands tell.
  const a1 = plan.sp.marks === 'striped' ? pig.a1 * 0.82 : pig.a1;
  // On most caps the first wash stops short of the line where the light
  // strikes, leaving a sliver of paper. (A bare patch inside the cap was
  // tried and read as a glossy highlight, so there is none.)
  const first: Wash = {
    d: washD(geo.capArea, rng, {
      loose: 1.5,
      inset: 0.3,
      dx: p.off.x,
      dy: p.off.y,
      lit: rng.next() < 0.75 ? rng.range(1.2, 3.4) : 0,
    }),
    fill: pig.base,
    o: a1,
  };
  wash.push(first);
  // Shadow side: not one shape but a handful of overlapping brush loads,
  // each a patch that follows the form, so the tone builds unevenly.
  const patch = (
    u0: number,
    u1: number,
    t0: number,
    t1: number,
    o: number
  ): void => {
    const pts: Pt[] = [];
    for (let j = 0; j <= 4; j++) pts.push(surf.at(lerp(u0, u1, j / 4), t0));
    for (let j = 1; j <= 4; j++) pts.push(surf.at(u1, lerp(t0, t1, j / 4)));
    for (let j = 1; j <= 4; j++) pts.push(surf.at(lerp(u1, u0, j / 4), t1));
    for (let j = 1; j < 4; j++) pts.push(surf.at(u0, lerp(t1, t0, j / 4)));
    soft.push(
      washOf(p, pts, pig.deep, plan.sp.colour === 'bone' ? o * 0.7 : o, 1.6, 0.9)
    );
  };
  if (!surf.wraps) {
    // The flank turned from the light, and the band under the margin.
    patch(rng.range(0.5, 0.68), 0.97, rng.range(0.14, 0.3), 0.99, pig.a2 + 0.1);
    patch(rng.range(-0.9, -0.3), 0.9, rng.range(0.8, 0.9), 0.99, pig.a2);
    const loads = 3 + rng.int(3);
    for (let i = 0; i < loads; i++) {
      const uc = rng.range(0.2, 0.85);
      const tc = rng.range(0.35, 0.9);
      const du = rng.range(0.1, 0.24);
      const dt = rng.range(0.08, 0.2);
      patch(
        uc - du,
        Math.min(0.97, uc + du),
        tc - dt,
        Math.min(0.99, tc + dt),
        pig.a2 * rng.range(0.5, 0.9)
      );
    }
  } else {
    // Inside a cup the shadow lies under the near-left lip and in the navel.
    patch(-0.92, rng.range(0.1, 0.35), rng.range(0.5, 0.66), 0.96, pig.a2 + 0.1);
    const loads = 2 + rng.int(3);
    for (let i = 0; i < loads; i++) {
      const uc = rng.range(-0.8, 0.2);
      const tc = rng.range(0.4, 0.85);
      patch(
        uc - rng.range(0.1, 0.22),
        uc + rng.range(0.1, 0.22),
        tc - rng.range(0.1, 0.2),
        Math.min(0.96, tc + rng.range(0.1, 0.2)),
        pig.a2 * rng.range(0.5, 0.9)
      );
    }
    soft.push({
      d: polyD(
        blob(
          add(surf.at(0, 0), p.off),
          geo.R * 0.3,
          geo.R * plan.e1 * 0.34,
          0,
          rng,
          0.2
        ),
        true
      ),
      fill: pig.deep,
      o: pig.a2 + 0.2,
    });
  }
};

/** Gills or pores between the margin and the stem. */
const paintUnderside = (
  p: Paint,
  ink: Ink,
  wash: Wash[],
  soft: Wash[]
): void => {
  const { geo, rng, plan, k } = p;
  const { sp } = plan;
  const up = UNDER_PIG[sp.under];
  const dark = sp.under === 'dark gills';
  wash.push(washOf(p, geo.underArea, up.base, up.a1, 1.1, 0.3));
  const W = toWorld(geo.frame);
  const R = geo.R;
  const gillW = (): number =>
    dark ? rng.range(0.75, 1.15) : rng.range(0.5, 0.8);

  if (sp.cap === 'funnel') {
    const D = plan.depth * k;
    const wl = geo.wallL;
    const wr = geo.wallR;
    // Shadow down the right-hand wall, floated in wet with a wandering edge
    // so the funnel does not read as two flat facets.
    const mid: Pt[] = [];
    const wander = noise1(rng);
    for (let j = 0; j <= 10; j++) {
      const f = j / 10;
      mid.push(
        mix(
          along(wl, f).p,
          along(wr, f).p,
          lerp(0.66, 0.56, f) + 0.12 * wander(f * 3.2)
        )
      );
    }
    soft.push(
      washOf(p, [...mid, ...[...wr].reverse()], up.deep, up.a2 + 0.12, 1.4, 0.8)
    );
    const yOf = (q: Pt): number => {
      const d = sub(q, geo.frame.o);
      return d.x * geo.frame.v.x + d.y * geo.frame.v.y;
    };
    const xOf = (q: Pt): number => {
      const d = sub(q, geo.frame.o);
      return d.x * geo.frame.u.x + d.y * geo.frame.u.y;
    };
    const wallX = (wall: readonly Pt[], y: number): number => {
      for (let i = 1; i < wall.length; i++) {
        const a = at(wall, i - 1);
        const b = at(wall, i);
        const ya = yOf(a);
        const yb = yOf(b);
        if (y <= yb) {
          const f = yb - ya < 1e-6 ? 0 : clamp((y - ya) / (yb - ya));
          return lerp(xOf(a), xOf(b), f);
        }
      }
      return xOf(at(wall, wall.length - 1));
    };
    const lineFrom = (start: Pt, reach: number): Pt[] => {
      const y0 = yOf(start);
      const x0 = xOf(start);
      const l0 = wallX(wl, y0);
      const r0 = wallX(wr, y0);
      const c = clamp((x0 - l0) / Math.max(1, r0 - l0), 0.03, 0.97);
      const pts: Pt[] = [start];
      const y1 = lerp(y0, D, reach);
      for (let j = 1; j <= 6; j++) {
        const y = lerp(y0, y1, j / 6);
        const yy = Math.min(y, D);
        pts.push(W(pt(lerp(wallX(wl, yy), wallX(wr, yy), c), y)));
      }
      return pts;
    };
    if (sp.under === 'pores') {
      const want = Math.round(clamp((R * D) / (7 * k * k), 110, 240));
      const got: Pt[] = [];
      let tries = 0;
      while (got.length < want && tries++ < want * 5) {
        const y = lerp(plan.e1 * R * 0.2, D * 1.06, Math.pow(rng.next(), 0.8));
        const yy = Math.min(y, D);
        const c = rng.range(0.03, 0.97);
        const q = W(pt(lerp(wallX(wl, yy), wallX(wr, yy), c), y));
        // Stay below the lip.
        const lip = along(geo.near, clamp(0.5 + (xOf(q) / R) * 0.5)).p;
        if (yOf(q) < yOf(lip) + 1.2) continue;
        if (got.some((g) => dist(g, q) < 2 * Math.sqrt(k))) continue;
        got.push(q);
        const heavy = c > 0.55 ? 0.45 : 0.12;
        at(ink.dots, rng.next() < heavy ? 2 : rng.next() < 0.55 ? 1 : 0).push(
          q
        );
      }
    } else {
      const count = Math.round((R / k) * rng.range(0.5, 0.62));
      for (let i = 0; i < count; i++) {
        const f = clamp((i + rng.range(0.1, 0.9)) / count, 0.02, 0.98);
        // Even in angle around the rim, so they crowd towards the sides.
        const s = 0.5 - 0.5 * Math.cos(Math.PI * f);
        const start = along(geo.near, s).p;
        const short = rng.next() < 0.3;
        const pts = lineFrom(
          start,
          short ? rng.range(0.3, 0.6) : rng.range(1.02, 1.22)
        );
        ink.fine.push(flick(pts, gillW() * (s > 0.55 ? 1.12 : 1), rng, 0.18));
      }
    }
    return;
  }

  // Dome types: shadow under the overhang, then lines from margin to stem.
  const e2 = plan.e2 * (sp.under === 'pores' ? 1.18 : 1);
  const band: Pt[] = [...geo.near];
  const sagN = noise1(rng);
  for (let i = geo.near.length - 1; i >= 0; i--) {
    const f = i / (geo.near.length - 1);
    const a = Math.PI * (1 - f);
    band.push(
      W(
        pt(
          R * Math.cos(a) * 0.97,
          e2 * R * Math.sin(a) * (0.42 + 0.14 * sagN(f * 5)) - plan.e1 * R * 0.4
        )
      )
    );
  }
  wash.push(washOf(p, band, up.deep, up.a2, 0.9, 0.1));
  // And the right-hand end, turned away from the light.
  const rightEnd: Pt[] = [];
  for (let j = 0; j <= 8; j++) {
    const a = lerp(-0.5, 1.1, j / 8);
    rightEnd.push(
      W(pt(R * Math.cos(a), (a < 0 ? plan.e1 : e2) * R * Math.sin(a)))
    );
  }
  rightEnd.push(
    W(pt(R * 0.52, e2 * R * 0.5)),
    W(pt(R * 0.6, -plan.e1 * R * 0.5))
  );
  wash.push(washOf(p, rightEnd, up.deep, up.a2 * 0.8, 0.9, 0.1));

  const rimAt = (a: number): Pt => {
    // a in 0..pi is the far margin (below), -pi..0 the near one.
    if (a >= 0) return along(geo.far, 1 - a / Math.PI).p;
    return along(geo.near, 1 + a / Math.PI).p;
  };
  const hubX = geo.topHw * 1.08;
  const hub = (a: number): Pt =>
    W(pt(hubX * Math.cos(a), (a >= 0 ? e2 : plan.e1) * R * 0.2 * Math.sin(a)));

  if (sp.under === 'pores') {
    const area = Math.PI * R * ((plan.e1 + e2) * R) * 0.5;
    const want = Math.round(clamp(area / (6.5 * k * k), 60, 250));
    const got: Pt[] = [];
    let tries = 0;
    while (got.length < want && tries++ < want * 5) {
      const a = rng.range(-Math.PI, Math.PI);
      const rho = Math.sqrt(rng.range(0.03, 0.93));
      const q = W(
        pt(
          rho * R * Math.cos(a),
          (a >= 0 ? e2 : plan.e1) * R * rho * Math.sin(a)
        )
      );
      if (got.some((g) => dist(g, q) < 1.9 * Math.sqrt(k))) continue;
      got.push(q);
      const heavy = Math.cos(a) > 0.2 || rho < 0.4 ? 0.45 : 0.12;
      at(ink.dots, rng.next() < heavy ? 2 : rng.next() < 0.55 ? 1 : 0).push(q);
    }
    // The tube layer shows as a lip just inside the margin.
    const lip: Pt[] = [];
    for (let j = 0; j <= 16; j++) {
      const a = lerp(0.12, 0.88, j / 16) * Math.PI;
      lip.push(W(pt(R * 0.93 * Math.cos(a), e2 * R * 0.86 * Math.sin(a))));
    }
    ink.fine.push(
      contour(lip, { rng, w: 0.55, run: [14, 40], gap: 0.9, side: 1 })
    );
    return;
  }

  const count = Math.round(clamp((R / k) * rng.range(0.66, 0.8), 24, 62));
  let a = -Math.PI + rng.range(0, 0.1);
  const stepA = (2 * Math.PI) / count;
  for (let i = 0; i < count; i++) {
    a += stepA * rng.range(0.6, 1.4);
    if (a > Math.PI) break;
    // Hidden behind the stem.
    if (a > 0 && Math.abs(Math.cos(a)) * R < geo.topHw * 0.8) continue;
    // The near margin is so foreshortened that only some gills show there.
    if (a < 0 && rng.next() < 0.45) continue;
    const s = rimAt(a);
    const short = rng.next() < 0.3;
    const e = short ? mix(s, hub(a), rng.range(0.3, 0.6)) : hub(a);
    const len = dist(s, e);
    if (len < 1.5) continue;
    const m = add(
      mix(s, e, 0.5),
      mul(geo.frame.v, (a >= 0 ? 0.07 : -0.03) * len)
    );
    const pts: Pt[] = [];
    const n = Math.max(2, Math.round(len / 7));
    for (let j = 0; j <= n; j++) {
      const t = j / n;
      const u = 1 - t;
      pts.push(
        pt(
          u * u * s.x + 2 * u * t * m.x + t * t * e.x,
          u * u * s.y + 2 * u * t * m.y + t * t * e.y
        )
      );
    }
    ink.fine.push(
      flick(pts, gillW() * (Math.cos(a) > 0.3 ? 1.12 : 1), rng, 0.2)
    );
  }
};

const paintCapLines = (p: Paint, ink: Ink): void => {
  const { geo, rng, plan } = p;
  if (plan.sp.cap === 'funnel') {
    // Front lip heavy, back rim lighter; the lip has thickness.
    ink.main.push(
      contour(extend(geo.near, 1.5, 1.5), {
        rng,
        w: 1.15,
        side: 1,
        shade: 0.6,
        run: [34, 80],
        gap: 0.3,
      }),
      contour(geo.far, {
        rng,
        w: 0.9,
        side: 1,
        shade: 0.9,
        run: [30, 70],
        gap: 0.8,
      })
    );
    ink.fine.push(
      restate(geo.near, rng, 1, {
        off: rng.range(1.4, 2.2),
        from: rng.range(0.08, 0.3),
        to: rng.range(0.6, 0.94),
        w: 0.55,
      })
    );
    return;
  }
  ink.main.push(
    contour(extend(geo.outline, rng.range(0.5, 2.6), rng.range(0.5, 2.6)), {
      rng,
      w: 1.15,
      side: -1,
      shade: 1,
      run: [36, 90],
      gap: 0.85,
    })
  );
  ink.fine.push(
    restate(geo.outline, rng, -1, {
      from: rng.range(0.52, 0.66),
      to: rng.range(0.84, 0.97),
      w: 0.55,
    })
  );
  if (rng.next() < 0.5) {
    ink.fine.push(
      restate(geo.outline, rng, 1, {
        from: rng.range(0.05, 0.2),
        to: rng.range(0.3, 0.45),
        off: 0.9,
        w: 0.45,
      })
    );
  }
  // The margin towards us: lighter, and left open here and there.
  ink.main.push(
    contour(geo.near, {
      rng,
      w: 0.8,
      side: 1,
      shade: 0.3,
      run: [22, 58],
      gap: 0.6,
    })
  );
};

// --- filters -------------------------------------------------------------------

const filters = (
  uid: string,
  seed: number,
  box: { x: number; y: number; w: number; h: number }
): string => {
  const region = `filterUnits="userSpaceOnUse" x="${num(box.x)}" y="${num(box.y)}" width="${num(box.w)}" height="${num(box.h)}" color-interpolation-filters="sRGB"`;
  const s1 = seed % 997;
  const s2 = (seed >> 3) % 991;
  const s3 = (seed >> 7) % 983;
  return (
    // Crisp wash: ragged edge, pigment pooled along it, mottled body, and
    // specks where the brush skipped the hollows of the paper.
    `<filter id="${uid}w" ${region}>` +
    `<feTurbulence type="fractalNoise" baseFrequency=".03" numOctaves="3" seed="${s1}" result="n"/>` +
    `<feDisplacementMap in="SourceGraphic" in2="n" scale="5" xChannelSelector="R" yChannelSelector="G" result="d"/>` +
    `<feGaussianBlur in="d" stdDeviation="1.4" result="b"/>` +
    `<feComposite in="d" in2="b" operator="arithmetic" k2="1" k3="-1" result="e"/>` +
    `<feTurbulence type="fractalNoise" baseFrequency=".55" numOctaves="1" seed="${s2}" result="g"/>` +
    `<feColorMatrix in="n" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1.3 0 .1" result="m"/>` +
    `<feColorMatrix in="g" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1.4 0 0 0 .4" result="q"/>` +
    `<feComposite in="m" in2="q" operator="arithmetic" k1="1" result="a"/>` +
    `<feComposite in="d" in2="a" operator="in" result="c"/>` +
    `<feComposite in="e" in2="c" operator="arithmetic" k2=".9" k3="1"/>` +
    `</filter>` +
    // Soft wash: a second layer floated in while the first was damp.
    `<filter id="${uid}s" ${region}>` +
    `<feTurbulence type="fractalNoise" baseFrequency=".024" numOctaves="2" seed="${s2}" result="n"/>` +
    `<feDisplacementMap in="SourceGraphic" in2="n" scale="4.5" xChannelSelector="G" yChannelSelector="B" result="d"/>` +
    `<feGaussianBlur in="d" stdDeviation="1.7" result="b"/>` +
    `<feColorMatrix in="n" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 3 0 0 0 -.8" result="m"/>` +
    `<feComposite in="b" in2="m" operator="in"/>` +
    `</filter>` +
    // Ink: the bite of the paper on the line, and uneven loading of the pen.
    `<filter id="${uid}i" ${region}>` +
    `<feTurbulence type="fractalNoise" baseFrequency=".16" numOctaves="2" seed="${s3}" result="n"/>` +
    `<feDisplacementMap in="SourceGraphic" in2="n" scale="1" xChannelSelector="R" yChannelSelector="G" result="d"/>` +
    `<feColorMatrix in="n" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1.5 0 .22" result="a"/>` +
    `<feComposite in="d" in2="a" operator="in"/>` +
    `</filter>`
  );
};

const washPaths = (shapes: readonly Wash[]): string =>
  shapes
    .map(
      (s) =>
        `<path fill="${s.fill}" fill-opacity="${s.o.toFixed(2)}" d="${s.d}"/>`
    )
    .join('');

const emit = (uid: string, layers: readonly Layer[]): string =>
  layers
    .map((layer) => {
      if (layer.kind === 'occ') return `<path fill="#fff" d="${layer.d}"/>`;
      if (layer.kind === 'wash' || layer.kind === 'soft') {
        if (layer.shapes.length === 0) return '';
        const f = layer.kind === 'wash' ? 'w' : 's';
        return `<g filter="url(#${uid}${f})">${washPaths(layer.shapes)}</g>`;
      }
      const { main, fine, hairA, hairB, dots } = layer.ink;
      const widths = ['.75', '1.1', '1.55'];
      const line = (w: string, d: string): string =>
        d === ''
          ? ''
          : `<path fill="none" stroke="${INK}" stroke-linecap="round" stroke-linejoin="round" stroke-width="${w}" d="${d}"/>`;
      return (
        `<g filter="url(#${uid}i)" fill="${INK}">` +
        `<path d="${main.join('')}"/>` +
        (fine.length ? `<path fill-opacity=".8" d="${fine.join('')}"/>` : '') +
        line('.5', hairA.join('')) +
        line('.8', hairB.join('')) +
        dots.map((list, i) => line(at(widths, i), dotsD(list))).join('') +
        `</g>`
      );
    })
    .join('');

// --- public --------------------------------------------------------------------

export const specimenSvg = (id: number, opts?: { uid?: string }): string => {
  const plan = makePlan(id);
  const { sp } = plan;
  const uid = opts?.uid ?? `pe${id}`;
  const fit = makeRng(`plate:${id}:fit`);

  // Measure at unit scale, then scale and place so the specimen fills the box.
  const probe = bounds(geoPoints(buildGeo(plan, 1, pt(0, 0)), 1));
  const k =
    clamp(
      Math.min(182 / (probe.x1 - probe.x0), 208 / (probe.y1 - probe.y0)),
      0.84,
      1.3
    ) * fit.range(0.94, 1);
  const sized = bounds(geoPoints(buildGeo(plan, k, pt(0, 0)), k));
  const cx = (sized.x0 + sized.x1) / 2;
  const slack = Math.max(0, (182 - (sized.x1 - sized.x0)) / 2);
  const wantX = 100 - cx + fit.range(-1, 1) * Math.min(slack, 5);
  const base = pt(
    clamp(wantX, 9 - sized.x0, Math.max(9 - sized.x0, 191 - sized.x1)),
    229 - sized.y1
  );
  const geo = buildGeo(plan, k, base);
  const box = bounds(geoPoints(geo, k));

  const mis = fit.range(0, Math.PI * 2);
  const misLen = fit.range(0.7, 1.5);
  const p: Paint = {
    plan,
    geo,
    k,
    rng: makeRng(`plate:${id}:paint`),
    off: pt(Math.cos(mis) * misLen, Math.sin(mis) * misLen),
  };
  const pig = PIGMENT[sp.colour];
  const layers: Layer[] = [];

  if (sp.cap === 'funnel') {
    const wash: Wash[] = [];
    const soft: Wash[] = [];
    const ink = newInk();
    paintGround(p, ink, wash);
    paintStem(p, ink, wash, soft);
    paintUnderside(p, ink, wash, soft);
    // Walls, drawn through into the stem.
    ink.main.push(
      contour(geo.wallL, {
        rng: p.rng,
        w: 1,
        side: 1,
        shade: 0.8,
        run: [30, 80],
        gap: 0.5,
      }),
      contour(geo.wallR, {
        rng: p.rng,
        w: 1.2,
        side: -1,
        shade: 0.8,
        run: [30, 80],
        gap: 0.3,
      })
    );
    paintRing(p, ink, wash, soft);
    const capWash: Wash[] = [];
    const capSoft: Wash[] = [];
    const lift: Wash[] = [];
    const capInk = newInk();
    capWashes(p, capWash, capSoft, pig);
    paintSurface(p, capInk, capWash, lift, pig);
    paintCapLines(p, capInk);
    layers.push(
      { kind: 'wash', shapes: wash },
      { kind: 'soft', shapes: soft },
      { kind: 'ink', ink },
      { kind: 'occ', d: polyD(geo.capArea, true) },
      { kind: 'wash', shapes: capWash },
      { kind: 'soft', shapes: capSoft },
      { kind: 'wash', shapes: lift },
      { kind: 'ink', ink: capInk }
    );
  } else {
    const under: Wash[] = [];
    const underSoft: Wash[] = [];
    const underInk = newInk();
    const groundInk = newInk();
    paintGround(p, groundInk, under);
    paintUnderside(p, underInk, under, underSoft);
    underInk.main.push(
      contour(extend(geo.far, 1, 1), {
        rng: p.rng,
        w: 0.95,
        side: 1,
        shade: 0.7,
        run: [30, 80],
        gap: 0.4,
      })
    );
    const wash: Wash[] = [];
    const soft: Wash[] = [];
    const lift: Wash[] = [];
    const ink = newInk();
    paintStem(p, ink, wash, soft);
    paintRing(p, ink, wash, soft);
    capWashes(p, wash, soft, pig);
    paintSurface(p, ink, wash, lift, pig);
    paintCapLines(p, ink);
    ink.main.push(...groundInk.main);
    ink.fine.push(...groundInk.fine);
    ink.hairA.push(...groundInk.hairA);
    ink.hairB.push(...groundInk.hairB);
    groundInk.dots.forEach((list, i) => at(ink.dots, i).push(...list));
    // The stem stands in front of the far gills.
    const stemBody = [...geo.stem.left, ...[...geo.stem.right].reverse()];
    layers.push(
      { kind: 'wash', shapes: under },
      { kind: 'soft', shapes: underSoft },
      { kind: 'ink', ink: underInk },
      { kind: 'occ', d: polyD(stemBody, true) },
      { kind: 'wash', shapes: wash },
      { kind: 'soft', shapes: soft },
      { kind: 'wash', shapes: lift },
      { kind: 'ink', ink }
    );
  }

  const pad = 7;
  const x = Math.max(0, box.x0 - pad);
  const y = Math.max(0, box.y0 - pad);
  const region = {
    x,
    y,
    w: Math.min(200, box.x1 + pad) - x,
    h: Math.min(240, box.y1 + pad + 4) - y,
  };
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 240">` +
    `<defs>${filters(uid, id * 7919 + 13, region)}</defs>` +
    emit(uid, layers) +
    `</svg>`
  );
};

/** Laid paper: a fine tooth and faint laid lines. Tiles at 240px. */
export const paperTileSvg = (): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240">` +
  `<filter id="pf" x="0" y="0" width="100%" height="100%">` +
  `<feTurbulence type="fractalNoise" baseFrequency=".7" numOctaves="3" seed="11" stitchTiles="stitch"/>` +
  `<feColorMatrix type="matrix" values="0 0 0 0 .4 0 0 0 0 .3 0 0 0 0 .17 0 0 0 .27 -.095"/>` +
  `</filter>` +
  `<rect width="240" height="240" filter="url(#pf)"/>` +
  `<path stroke="#6b5233" stroke-opacity=".035" stroke-width=".7" d="${Array.from({ length: 48 }, (_, i) => `M0 ${i * 5 + 2.5}h240`).join('')}"/>` +
  `</svg>`;
