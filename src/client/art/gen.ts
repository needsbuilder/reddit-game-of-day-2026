// Probably Edible - specimen generator, final plate. Moved here from
// proto/art/final/ (kept there as the record); the drawing is unchanged. What
// is new is `specimen()`, which also says where the cap is, so the page can
// bite the rim and sprout the crown without guessing.
//
// Authored cubic outlines (parts.ts) are assembled into one mushroom, drawn
// with a pen that swells, thins, lifts and restarts (geom.ts), and coloured
// with a first wash that pools at its edge plus one or two glazes on the
// shaded side whose edges are lost in places and found in others (SVG
// filters). See NOTES.md.

import { makeRng } from '../../shared/prng.ts';
import type { Rng } from '../../shared/prng.ts';
import { species } from '../../shared/species.ts';
import type { Species } from '../../shared/species.ts';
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
  setMirror,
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
  STEM_LINES,
  STEM_PROFILES,
} from './parts.ts';

const INK = '#3b2a1b';

type Pigment = {
  /** First wash. */
  base: string;
  /** Second, shadow-side glaze. */
  deep: string;
  /** Stripes, scale tips. */
  mark: string;
  a1: number;
  a2: number;
};

// Lightness steps down bone > ochre > slate > madder so the four survive
// without hue. Madder is a faded rose crimson, well away from vermilion.
const PIGMENT: Record<Species['colour'], Pigment> = {
  bone: {
    base: '#d2c4a0',
    deep: '#a8926a',
    mark: '#70502c',
    a1: 0.34,
    a2: 0.42,
  },
  ochre: {
    base: '#cd9c38',
    deep: '#a36a1e',
    mark: '#663a10',
    a1: 0.68,
    a2: 0.4,
  },
  madder: {
    base: '#a23c4b',
    deep: '#74243a',
    mark: '#3d0f1f',
    a1: 0.8,
    a2: 0.38,
  },
  slate: {
    base: '#5f7688',
    deep: '#3c5266',
    mark: '#1e2c38',
    a1: 0.76,
    a2: 0.38,
  },
};

/** Scales on a slate cap: the cap's blue a step darker, not the ink. */
const SLATE_SCALE = '#24384b';

const STEM_PIG = { base: '#d6c8a3', deep: '#a08c66' };

const UNDER_PIG: Record<
  Species['under'],
  { base: string; deep: string; a1: number; a2: number }
> = {
  'pale gills': { base: '#e0cfa8', deep: '#b9a17a', a1: 0.26, a2: 0.34 },
  'dark gills': { base: '#3a2520', deep: '#1c110f', a1: 0.9, a2: 0.55 },
  pores: { base: '#b79c46', deep: '#84692a', a1: 0.56, a2: 0.42 },
};

type Wash = {
  d: string;
  fill: string;
  o: number;
  /** Cut by the edge of the cap (the clip path written by draw). */
  clip?: true;
};
type Box = { x0: number; y0: number; x1: number; y1: number };
type Ink = {
  /** Body colour laid under the line: warts and other reserved lights. */
  lift: Wash[];
  /** Light lines left in a dark ground, stroked. */
  pale: string[];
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
  | { kind: 'glaze'; shapes: Wash[] }
  | { kind: 'ink'; ink: Ink }
  | { kind: 'occ'; d: string };

const newInk = (): Ink => ({
  lift: [],
  pale: [],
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

const quadPts = (a: Pt, c: Pt, b: Pt, n: number): Pt[] => {
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    out.push(
      pt(
        u * u * a.x + 2 * u * t * c.x + t * t * b.x,
        u * u * a.y + 2 * u * t * c.y + t * t * b.y
      )
    );
  }
  return out;
};

const pickW = <T>(r: Rng, items: readonly (readonly [T, number])[]): T => {
  let total = 0;
  for (const it of items) total += it[1];
  let x = r.next() * total;
  for (const it of items) {
    x -= it[1];
    if (x < 0) return it[0];
  }
  return at(items, items.length - 1)[0];
};

type Frame = { o: Pt; u: Pt; v: Pt };
const toWorld =
  (f: Frame) =>
  (p: Pt): Pt =>
    pt(f.o.x + f.u.x * p.x + f.v.x * p.y, f.o.y + f.u.y * p.x + f.v.y * p.y);

// --- plan: every choice that makes this specimen an individual ----------------

type RingKind = 'skirt' | 'collar' | 'sleeve' | 'torn';
type GroundKind = 'bare' | 'earth' | 'grass' | 'moss' | 'leaves';
type FootKind = 'round' | 'cut' | 'roots';
type StemShade = 'none' | 'hoops' | 'fibres' | 'hatch' | 'stipple';
type CapShade = 'lat' | 'mer' | 'stipple' | 'none';

type Plan = {
  id: number;
  sp: Species;
  variant: number;
  stemVar: number;
  profVar: number;
  ringKind: RingKind;
  ground: GroundKind;
  foot: FootKind;
  stemShade: StemShade;
  stemGlaze: boolean;
  capShade: CapShade;
  /** Light from the right instead of the left: the drawing is mirrored. */
  mirror: boolean;
  /** The one restated passage: 0 none, 1 on the cap, 2 on the stem. */
  restate: number;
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
  /** Where a stout stem starts to neck in under a button, and how far. */
  neckT: number;
  neckK: number;
};

const STEM_LEN: Record<
  Species['cap'],
  Record<Species['stem'], readonly [number, number]>
> = {
  button: { slender: [98, 120], stout: [70, 86], crooked: [96, 114] },
  dome: { slender: [118, 138], stout: [88, 104], crooked: [112, 128] },
  flat: { slender: [116, 140], stout: [86, 102], crooked: [108, 126] },
  bell: { slender: [96, 114], stout: [74, 88], crooked: [94, 110] },
  funnel: { slender: [84, 102], stout: [60, 74], crooked: [88, 102] },
};

const makePlan = (id: number): Plan => {
  const sp = species(id);
  const r = makeRng(`plate:${id}:plan`);
  const stout = sp.stem === 'stout';
  let R: number;
  let H: number;
  let e1: number;
  let e2: number;
  let depth = 0;
  if (sp.cap === 'button') {
    // One ball for every stem. R is the radius of the opening, in final
    // drawing units (it is not scaled with the specimen, see buildGeo): the
    // ball is about 3.3 of that across and three high (parts.ts) and H
    // stretches it, so every button is an egg a little taller than wide,
    // about 80 units across: room for its markings, and still well under
    // the width of a dome.
    R = r.range(23.2, 25.2);
    H = R * r.range(1.05, 1.15);
    e1 = r.range(0.14, 0.22);
    e2 = r.range(0.56, 0.66);
  } else if (sp.cap === 'dome') {
    R = r.range(50, 58);
    H = R * r.range(0.74, 0.94);
    e1 = r.range(0.05, 0.13);
    e2 = r.range(0.22, 0.29);
  } else if (sp.cap === 'flat') {
    R = r.range(70, 80);
    H = R * r.range(0.27, 0.33);
    e1 = r.range(0.015, 0.05);
    // A shallow lens: a deep one reads as the wall of a funnel.
    e2 = r.range(0.15, 0.19);
  } else if (sp.cap === 'bell') {
    R = r.range(37, 43);
    H = R * r.range(1.85, 2.2);
    e1 = r.range(0.05, 0.1);
    e2 = r.range(0.33, 0.42);
  } else {
    R = r.range(58, 68);
    H = 0;
    e1 = r.range(0.25, 0.32);
    e2 = e1;
    depth = R * r.range(0.8, 1);
  }
  const [l0, l1] = STEM_LEN[sp.cap][sp.stem];
  const profVar = r.int(STEM_PROFILES[sp.stem].length);
  const ground = pickW<GroundKind>(r, [
    ['bare', stout ? 0.13 : 0.2],
    ['earth', 0.28],
    ['grass', 0.24],
    ['moss', 0.15],
    ['leaves', 0.13],
  ]);
  const foot: FootKind =
    ground === 'bare'
      ? pickW<FootKind>(r, [
          ['round', 0.3],
          ['cut', 0.35],
          ['roots', 0.35],
        ])
      : 'round';
  const marked = sp.marks === 'striped' || sp.marks === 'scaly';
  return {
    id,
    sp,
    variant: r.int(3),
    stemVar: r.int(sp.stem === 'crooked' ? 4 : 3),
    profVar,
    ringKind: pickW<RingKind>(r, [
      ['skirt', stout ? 0.6 : 0.4],
      ['collar', stout ? 0 : 0.2],
      ['sleeve', stout ? 0 : 0.2],
      ['torn', stout ? 0.4 : 0.2],
    ]),
    ground,
    foot,
    stemShade: pickW<StemShade>(r, [
      ['none', 0.24],
      ['hoops', sp.cap === 'funnel' ? 0 : 0.1],
      ['fibres', 0.22],
      ['hatch', 0.26],
      ['stipple', 0.14],
    ]),
    stemGlaze: r.next() < 0.68,
    capShade: pickW<CapShade>(r, [
      ['lat', marked ? 0.35 : 0.38],
      ['mer', marked ? 0 : 0.28],
      ['stipple', sp.marks === 'scaly' ? 0.05 : 0.22],
      ['none', marked ? 0.4 : 0.12],
    ]),
    mirror: r.next() < 0.3,
    restate: r.next() < 0.3 ? 1 + r.int(2) : 0,
    flip: r.next() < 0.5 ? -1 : 1,
    lean: sp.stem === 'crooked' ? r.range(-0.03, 0.03) : r.range(-0.11, 0.11),
    R,
    H,
    e1,
    e2,
    L: r.range(l0, l1) * (stout && profVar === 3 ? 0.88 : 1),
    depth,
    tilt: r.gauss() * 0.09,
    skew: r.range(-0.08, 0.08),
    ringT: r.range(0.5, 0.8),
    notch: r.next() < 0.45 ? r.range(0.18, 0.82) : -1,
    split: r.next() < 0.3 ? r.range(-0.7, 0.7) : -9,
    bite: r.next() < 0.22 ? r.range(0.06, 0.94) : -1,
    lobes: 2 + r.int(3),
    lobeAmp: r.range(0.012, 0.045),
    lobePhase: r.range(0, 6.28),
    roll: r.range(0.1, 0.3),
    neckT: r.range(0.52, 0.68),
    neckK: r.range(0.44, 0.52),
  };
};

// --- stem ----------------------------------------------------------------------

type StemFrame = { p: Pt; t: Pt; n: Pt; l: number; r: number };
type Stem = {
  centre: Pt[];
  left: Pt[];
  right: Pt[];
  len: number;
  /** Half width of the widest part of the foot. */
  footHalf: number;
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
  const stout = sp.stem === 'stout';
  const line =
    sp.stem === 'crooked'
      ? at(STEM_LINES.crooked, plan.stemVar)
      : at(STEM_LINES.straight, plan.stemVar);
  const r = makeRng(`plate:${plan.id}:stem`);
  // No stem grows along a drawn curve: add a slow sway of its own.
  const sway = noise1(r);
  const swayAmp = sp.stem === 'crooked' ? 0.028 : stout ? 0.008 : 0.014;
  const raw = samplePath(line, 18).map((p) => {
    const t = -p.y;
    const s = sway(t * 3.1) * swayAmp * Math.sqrt(Math.sin(Math.PI * clamp(t)));
    return pt(
      base.x + (p.x * plan.flip - p.y * plan.lean + s) * L,
      base.y + p.y * L
    );
  });
  const centre = resample(raw, pathLength(raw) / 46);
  const keys = at(STEM_PROFILES[sp.stem], plan.profVar);
  const nl = noise1(r);
  const nr = noise1(r);
  const wob = stout ? 0.06 : 0.1;
  // A stout stem narrows into a button so that the opening still shows.
  // A thin stem flares a little where it enters the cap.
  // The neck is finished before the stem passes behind the margin, so the
  // underside shows either side of it.
  const neckEnd = 1 - (plan.e2 * plan.R + 6) / L;
  const neckFrom = Math.min(plan.neckT, neckEnd - 0.14);
  const neck = (t: number): number =>
    stout
      ? sp.cap === 'button'
        ? lerp(1, plan.neckK, smooth((t - neckFrom) / (neckEnd - neckFrom)))
        : 1
      : sp.cap === 'funnel'
        ? 1
        : 1 + (sp.cap === 'button' ? 0.12 : 0.3) * smooth((t - 0.9) / 0.1);
  const n = centre.length;
  // The foot is rounded under like a bulb unless it was cut with a knife.
  const footLen = clamp(
    (at(keys, 0)[1] * (stout ? 0.5 : 0.7)) / plan.L,
    0.02,
    0.1
  );
  // A foot that is already drawn in to a point is not rounded any further.
  const footK = clamp(
    (stout ? 12.5 : 4.4) / at(keys, 0)[1],
    stout ? 0.5 : 0.62,
    1
  );
  const foot = (t: number): number => {
    if (plan.foot === 'cut' || t >= footLen) return 1;
    const d = 1 - t / footLen;
    return lerp(footK, 1, Math.sqrt(1 - d * d));
  };
  // Under a button a stout stem is a little slimmer, so the ball stays the
  // wider of the two.
  const girth = stout && sp.cap === 'button' ? 0.88 * k : k;
  const hwl = (t: number): number =>
    profileAt(keys, t) * neck(t) * foot(t) * girth * (1 + wob * nl(t * 2.6));
  const hwr = (t: number): number =>
    profileAt(keys, t) * neck(t) * foot(t) * girth * (1 + wob * nr(t * 2.2));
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
  let footHalf = 0;
  for (let i = 0; i <= 6; i++) {
    footHalf = Math.max(footHalf, hwl(i * 0.02), hwr(i * 0.02));
  }
  return { centre, left, right, len: pathLength(centre), footHalf, frame };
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
  kind: RingKind;
  /** Closed boundary of the membrane. */
  area: Pt[];
  left: Pt[];
  right: Pt[];
  hem: Pt[];
  top: Pt[];
  /** The upper edge of a thick collar's rim, or empty. */
  lip: Pt[];
  pleats: Pt[][];
  /** Stem fractions down to which each side is hidden by the membrane. */
  hideL: number;
  hideR: number;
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

/**
 * A ring is a thin membrane hanging from one attachment line. The stem does
 * not change width at it; the membrane overhangs the stem on both sides and
 * ends in a ragged hem. Four habits: a frilled skirt, a short thick collar,
 * a long sleeve, and a skirt torn away on one side. Stout stems get only the
 * skirt and the torn skirt, both cut down to a cuff.
 */
const buildRing = (plan: Plan, stem: Stem, k: number, tr: number): Ring => {
  const r = makeRng(`plate:${plan.id}:ring`);
  const f = stem.frame(tr);
  const hw = (f.l + f.r) / 2;
  const kind = plan.ringKind;
  // On a stout stem the membrane is a short skirt: it stands off the stem by
  // a sixth to a quarter of the stem's width a side and hangs less than the
  // stem is wide, so the stem is seen to run through it. (Cut down to a
  // tenth it lay against the stem like a ribbon tied round it.) On a thin
  // stem the overhang has a floor so it still tells.
  const stout = plan.sp.stem === 'stout';
  let over = stout
    ? hw * r.range(0.27, 0.44)
    : Math.max(8 * k, hw * r.range(0.36, 0.64));
  let drop = stout
    ? hw * r.range(0.5, 0.78)
    : Math.max(11.5 * k, hw * r.range(0.55, 1));
  // A stout skirt leaves the stem at the attachment and flares all the way
  // down; a thin one hangs close and flares at the hem.
  let cx = stout ? 0.46 : 0.12;
  let cy = stout ? 0.4 : 0.62;
  if (kind === 'collar') {
    over = Math.max(9 * k, hw * 0.7);
    drop = Math.max(7 * k, hw * 0.5);
    cx = 0.72;
    cy = 0.12;
  } else if (kind === 'sleeve') {
    over = Math.max(6.5 * k, hw * 0.36);
    drop = Math.max(18 * k, hw * 1.7);
    cx = 0.3;
    cy = 0.45;
  }
  drop = Math.min(
    drop * r.range(0.9, 1.25),
    stem.len * (kind === 'sleeve' ? 0.3 : stout ? 0.15 : 0.2)
  );
  over *= r.range(0.92, 1.2);
  let oL = over * r.range(0.82, 1.15);
  let oR = over * r.range(0.82, 1.15);
  let dL = drop * r.range(0.8, 1.15);
  let dR = drop * r.range(0.8, 1.15);
  if (kind === 'torn') {
    // On a stout stem the torn side keeps half its width: with less it lies
    // on the stem's own contour and the stem seems to show through.
    const keepO = stout ? 0.52 : 0.3;
    const keepD = stout ? 0.56 : 0.42;
    if (r.next() < 0.5) {
      oL *= keepO;
      dL *= keepD;
    } else {
      oR *= keepO;
      dR *= keepD;
    }
  }
  if (stout) {
    // The overhang is measured from the widest the stem gets behind the
    // membrane, not from its width at the attachment: where the stem swells
    // below the ring its contour would otherwise stand outside the skirt.
    let wideL = f.l;
    let wideR = f.r;
    for (let i = 1; i <= 6; i++) {
      const g = stem.frame(
        tr - ((Math.max(dL, dR) * 1.15) / stem.len) * (i / 6)
      );
      wideL = Math.max(wideL, g.l);
      wideR = Math.max(wideR, g.r);
    }
    // Where it does swell, the membrane lies on the swelling and stands
    // off it by about half as much again, or the skirt becomes a parasol.
    oL = Math.max(oL, wideL - f.l + oL * 0.55);
    oR = Math.max(oR, wideR - f.r + oR * 0.55);
  }
  // The membrane rarely hangs square to the stem.
  const slant = stout ? r.range(-0.06, 0.06) : r.range(-0.12, 0.12);
  const down = mul(f.t, -1);
  const w = (x: number, y: number): Pt =>
    add(add(f.p, mul(f.n, x)), mul(down, y + x * slant));
  const left = quadPts(
    w(-f.l, 0),
    w(-f.l - oL * cx, dL * cy),
    w(-f.l - oL, dL),
    8
  );
  const right = quadPts(
    w(f.r, 0),
    w(f.r + oR * cx, dR * cy),
    w(f.r + oR, dR),
    8
  );
  const frill = noise1(r);
  const scallops = kind === 'collar' ? 0 : 3 + r.int(4);
  const ph = r.range(0, 6.28);
  const amp =
    drop * (kind === 'collar' ? 0.05 : kind === 'sleeve' ? 0.09 : 0.14);
  const sag = over * (kind === 'collar' ? 0.5 : 0.36);
  const notchAt =
    kind === 'sleeve' || kind === 'torn' || r.next() < 0.35
      ? r.range(0.22, 0.78)
      : -1;
  const notchDepth = drop * r.range(0.3, 0.55);
  const N = 30;
  const hemLocal: Pt[] = [];
  for (let i = 0; i <= N; i++) {
    const s = i / N;
    const env = smooth(s / 0.08) * smooth((1 - s) / 0.08);
    let y =
      lerp(dL, dR, s) +
      sag * Math.sin(Math.PI * s) +
      env *
        (amp * (Math.abs(Math.sin(scallops * Math.PI * s + ph)) - 0.5) +
          frill(s * 5) * amp * 0.7);
    if (notchAt >= 0) {
      const d = (s - notchAt) / 0.075;
      if (Math.abs(d) < 1) y -= (1 - Math.abs(d)) * notchDepth * env;
    }
    hemLocal.push(pt(lerp(-f.l - oL, f.r + oR, s), y));
  }
  const hem = hemLocal.map((q) => w(q.x, q.y));
  const top: Pt[] = [];
  for (let i = 0; i <= 8; i++) {
    const s = i / 8;
    top.push(w(lerp(-f.l, f.r, s), -Math.sin(Math.PI * s) * hw * 0.16));
  }
  const lip: Pt[] = [];
  if (kind === 'collar') {
    const th = clamp(drop * 0.3, 2 * k, 4 * k);
    for (const q of hemLocal) {
      const s = (q.x + f.l + oL) / Math.max(1, f.l + oL + f.r + oR);
      lip.push(w(q.x, q.y - th * Math.pow(Math.sin(Math.PI * clamp(s)), 0.5)));
    }
  }
  const pleats: Pt[][] = [];
  const m = kind === 'collar' ? 2 + r.int(2) : 3 + r.int(4);
  for (let i = 0; i < m; i++) {
    const u = (i + r.range(0.15, 0.85)) / m;
    const a = along(top, lerp(0.08, 0.92, u)).p;
    const h = along(lip.length > 0 ? lip : hem, lerp(0.06, 0.94, u)).p;
    const b = mix(a, h, r.range(0.45, 0.92));
    pleats.push([a, add(mix(a, b, 0.5), mul(f.n, r.range(-0.8, 0.8))), b]);
  }
  // How far down each side of the stem the membrane reaches.
  const hemYAt = (x: number): number => {
    for (let i = 1; i < hemLocal.length; i++) {
      const a = at(hemLocal, i - 1);
      const b = at(hemLocal, i);
      if (x <= b.x) {
        return lerp(a.y, b.y, clamp((x - a.x) / Math.max(1e-6, b.x - a.x)));
      }
    }
    return at(hemLocal, hemLocal.length - 1).y;
  };
  const hideL = tr - (hemYAt(-f.l) - f.l * slant) / stem.len - 0.006;
  const hideR = tr - (hemYAt(f.r) + f.r * slant) / stem.len - 0.006;
  return {
    kind,
    area: [...top, ...right, ...[...hem].reverse(), ...[...left].reverse()],
    left,
    right,
    hem,
    top,
    lip,
    pleats,
    hideL,
    hideR,
    t1: tr,
  };
};

const buildGeo = (plan: Plan, k: number, base: Pt): Geo => {
  const { sp } = plan;
  const stem = buildStem(plan, k, base);
  const top = stem.frame(1);
  // A button is one size whatever the specimen's scale.
  const ck = sp.cap === 'button' ? 1 : k;
  const R = plan.R * ck;
  const up = pt(0, -1);
  const flat = sp.cap === 'flat';
  const axis0 = unit(mix(up, top.t, sp.stem === 'crooked' ? 0.5 : 0.8));
  // A flat cap that tips far shows its top like the inside of a dish and is
  // taken for a funnel, so it stays within about eight degrees of level. On
  // a crooked stem it follows the stem a little further, to about fourteen
  // degrees: its plain margin and shallow lens keep it a flat cap, and a
  // sheet of them is not all set down level.
  const crooked = sp.stem === 'crooked';
  const maxTilt = flat ? (crooked ? 0.24 : 0.13) : 0.42;
  const lean0 = Math.atan2(axis0.x, -axis0.y);
  const ang = clamp(
    (flat && crooked ? lean0 * 0.7 : lean0) + plan.tilt * (flat ? 0.6 : 1),
    -maxTilt,
    maxTilt
  );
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
    // The rim is never a clean ellipse: lobes, a slow wander of its own, and
    // a flutter up and down as the margin waves.
    const wave = (a: number): number =>
      1 +
      plan.lobeAmp * 2 * Math.sin(plan.lobes * a + plan.lobePhase) +
      0.035 * lump(a * 1.4 + 20);
    const flutter = (a: number): number =>
      R *
      (0.01 + plan.lobeAmp * 0.3) *
      Math.sin((plan.lobes + 1) * a + plan.lobePhase * 1.7);
    const rimPt = (a: number): Pt => {
      const m = wave(a);
      let y = e * R * Math.sin(a) * m + flutter(a);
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
    const wallOf = (d: string, tip: Pt, endX: number, ph: number): Pt[] =>
      resample(
        samplePath(d, 14).map((p, i, all) => {
          const f = i / (all.length - 1);
          return pt(
            tip.x +
              p.x * (endX - tip.x) +
              lump(ph + f * 3.2) * R * 0.022 * Math.sin(Math.PI * f),
            tip.y + p.y * (D - tip.y)
          );
        }),
        2.4
      );
    const wallL = wallOf(walls[0], tipL, -top.l, 31);
    const wallR = wallOf(walls[1], tipR, top.r, 37);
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
              flutter(a) * t * t * t +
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
    // Gills and pores run a little way down the stem and end raggedly.
    const dec = (t: number, q: number): Pt => {
      const fr = stem.frame(t);
      return add(fr.p, mul(fr.n, q * (q < 0 ? fr.l : fr.r)));
    };
    const d0 = r.range(0.04, 0.1);
    const d1 = r.range(0.03, 0.08);
    const run = [
      dec(1 - d0, -1),
      dec(1 - d0 - r.range(0.02, 0.07), -0.4),
      dec(1 - Math.max(d0, d1) - r.range(0.01, 0.04), 0),
      dec(1 - d1 - r.range(0.02, 0.07), 0.35),
      dec(1 - d1, 1),
    ];
    geo = {
      stem,
      frame: lift,
      R,
      capArea: [...farW, ...[...nearW].reverse()],
      outline: nearW,
      near: nearW,
      far: farW,
      underArea: [...wl, ...run, ...[...wr].reverse(), ...[...nearW].reverse()],
      wallL: wl,
      wallR: wr,
      surf,
      ring: null,
      topHw,
    };
  } else {
    const H = plan.H * ck;
    const src = at(CAP_OUTLINES[sp.cap], plan.variant);
    const base0 = resample(
      samplePath(src, 18).map((p) =>
        pt(p.x * R + plan.skew * R * -p.y * (flat ? 0.4 : 1), p.y * H)
      ),
      2.2
    );
    // Slow lumps so two caps from the same construction still differ, and
    // now and then a dent where something has been at it.
    const amp = flat ? 0.8 : clamp(R * 0.024, 0.6, 1.6);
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
    // The margin of a flat cap is one plain ellipse: lobes and waves there
    // are what a funnel has.
    const lobe = (a: number): number =>
      flat
        ? 1
        : 1 +
          plan.lobeAmp *
            Math.sin(plan.lobes * a + plan.lobePhase) *
            Math.sin(a);
    const farPt = (a: number): Pt => {
      let y = e2 * R * Math.sin(a) * lobe(a);
      if (plan.notch >= 0 && !flat) {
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
            (flat ? 0 : plan.lobeAmp * 4) *
              Math.sin((plan.lobes + 1) * a + plan.lobePhase * 2))
      );
      const wavy = pt(
        open.x,
        open.y +
          lump(7 + a * 1.9) *
            (flat ? 0.35 : clamp(R * 0.02, 0.5, 1.6)) *
            Math.sin(a)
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
    const topY = Math.min(...outline.map((p) => p.y));
    outline.forEach((p, i) => {
      const score =
        Math.abs(p.x - plan.skew * R * (-topY / Math.max(H, 1))) +
        (p.y > topY * 0.6 ? 1e6 : 0);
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
    // Somewhere between the middle and the upper third, clear of the cap.
    const clear =
      sp.cap === 'funnel' ? 0.18 : (plan.e2 * R + 13 * k) / stem.len;
    // Under a button a stout stem necks in, and a ring on the neck would
    // read as a second tier, so there it hangs lower, on the full width.
    // On a stout stem it sits high enough that at least as much stem shows
    // below the hem as above the attachment.
    const stout = sp.stem === 'stout';
    const wantT =
      sp.cap === 'button' && stout
        ? Math.min(
            lerp(0.46, 0.56, (plan.ringT - 0.5) / 0.3),
            plan.neckT - 0.03
          )
        : stout
          ? lerp(0.62, 0.8, (plan.ringT - 0.5) / 0.3)
          : plan.ringT + (sp.cap === 'funnel' ? 0.1 : 0);
    geo.ring = buildRing(
      plan,
      stem,
      k,
      Math.max(0.46, Math.min(wantT, 1 - clear))
    );
  }
  return geo;
};

const geoPoints = (g: Geo, k: number): Pt[] => {
  const b = at(g.stem.centre, 0);
  const reach = g.stem.footHalf + 16 * k;
  const pts = [
    ...g.stem.left,
    ...g.stem.right,
    ...g.capArea,
    ...g.underArea,
    pt(b.x - reach, b.y + 4.5 * k),
    pt(b.x + reach, b.y + 4.5 * k),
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
  /** Size of a typical mark on this cap. */
  scale: number;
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

/** Corner cutting, so a brush shape never shows the polygon it came from. */
const rounded = (pts: readonly Pt[], times = 2): Pt[] => {
  let cur = [...pts];
  for (let n = 0; n < times; n++) {
    const next: Pt[] = [];
    for (let i = 0; i < cur.length; i++) {
      const a = at(cur, i);
      const b = at(cur, (i + 1) % cur.length);
      next.push(mix(a, b, 0.25), mix(a, b, 0.75));
    }
    cur = next;
  }
  return cur;
};

/**
 * A glaze: one brush load, rounded, laid up to or just over the line. The
 * glaze filter gives it its edge, crisp with a tide line in places and lost
 * in others.
 */
const glazeOf = (
  p: Paint,
  boundary: readonly Pt[],
  fill: string,
  o: number,
  inset = 0
): Wash => washOf(p, rounded(boundary), fill, o, 0.7, inset);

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

const EARTHS = ['#8a6a44', '#765638', '#9a7c50'] as const;

/**
 * What the specimen stands on. Five habits, so the feet of a page do not
 * repeat: lifted and bare, a scrap of earth, grass, moss, dead leaves.
 */
const paintGround = (p: Paint, ink: Ink, wash: Wash[], glaze: Wash[]): void => {
  const { geo, k, rng, plan } = p;
  const b = at(geo.stem.centre, 0);
  const half = geo.stem.footHalf;
  const reach = half + rng.range(8, 13) * k;
  const scratch = (x0: number, x1: number, y: number, w: number): void => {
    if (x1 - x0 < 2) return;
    const pts: Pt[] = [];
    for (let i = 0; i <= 4; i++) {
      pts.push(pt(lerp(x0, x1, i / 4), y + rng.range(-0.5, 0.5)));
    }
    ink.main.push(stroke(pts, { rng, w, tin: 2, tout: 6, wob: 0.4 }));
  };
  if (plan.ground === 'bare') {
    // A lifted specimen: only the scratch of shadow it lies on.
    const x0 = b.x + half * rng.range(-0.3, 0.4);
    scratch(
      x0,
      x0 + rng.range(9, 15) * k,
      b.y + rng.range(2.2, 3.4),
      rng.range(0.6, 0.9)
    );
    if (rng.next() < 0.5) {
      const x1 = x0 + rng.range(2, 6);
      scratch(x1, x1 + rng.range(5, 9) * k, b.y + rng.range(3.8, 4.5), 0.55);
    }
    return;
  }

  // Earth: two or three strokes of brown, no two the same.
  const dabs = 2 + rng.int(2);
  for (let i = 0; i < dabs; i++) {
    const rx = reach * rng.range(0.45, 0.9);
    const cx = b.x + rng.range(-1, 1) * (reach - rx);
    wash.push({
      d: polyD(
        blob(
          pt(cx, b.y + rng.range(-1.2, 1.6)),
          rx,
          rng.range(2.4, 4.2),
          rng.range(-0.05, 0.05),
          rng,
          0.2
        ),
        true
      ),
      fill: at(EARTHS, rng.int(3)),
      o: rng.range(0.5, 0.72),
    });
  }
  // The ground line: a few unequal scratches with gaps.
  let x = b.x - reach * rng.range(0.7, 1);
  const xEnd = b.x + reach * rng.range(0.7, 1);
  while (x < xEnd - 3) {
    const len = rng.range(8, 24);
    if (rng.next() < 0.72) {
      scratch(
        x,
        Math.min(x + len, xEnd),
        b.y + rng.range(1, 3.4),
        rng.range(0.6, 1)
      );
    }
    x += len + rng.range(3, 11);
  }

  if (plan.ground === 'earth') {
    if (rng.next() < 0.6) {
      const sgn = rng.next() < 0.5 ? -1 : 1;
      const c = pt(
        b.x + sgn * (half + rng.range(3, 8) * k),
        b.y + rng.range(0.4, 1.8)
      );
      const shape = blob(
        c,
        rng.range(2.4, 4) * k,
        rng.range(1.6, 2.5) * k,
        rng.range(-0.3, 0.3),
        rng,
        0.18
      );
      wash.push({ d: shifted(p, shape), fill: '#8b8573', o: 0.5 });
      const loop = closed(shape);
      const len = pathLength(loop);
      ink.main.push(
        stroke(slice(loop, 0, len * rng.range(0.7, 0.9)), {
          rng,
          w: 0.75,
          tin: 2,
          tout: 3,
          wob: 0.2,
        })
      );
    }
    const n = 5 + rng.int(9);
    for (let i = 0; i < n; i++) {
      const dx = rng.gauss() * reach * 0.45 + reach * 0.12;
      const dot = pt(b.x + clamp(dx, -reach, reach), b.y + rng.range(2, 4.6));
      at(ink.dots, rng.int(3) === 0 ? 1 : 0).push(dot);
    }
  }

  if (plan.ground === 'grass') {
    const tufts = rng.next() < 0.45 ? 2 : 1;
    const firstSide = rng.next() < 0.5 ? -1 : 1;
    for (let ti = 0; ti < tufts; ti++) {
      const sgn = ti === 0 ? firstSide : -firstSide;
      const cx = b.x + sgn * (half * rng.range(0.7, 1) + rng.range(2, 5) * k);
      const blades = ti === 0 ? 4 + rng.int(4) : 2 + rng.int(3);
      wash.push({
        d: polyD(
          blob(
            pt(cx, b.y + 1),
            rng.range(4, 6.5) * k,
            rng.range(2, 3.2),
            0,
            rng,
            0.2
          ),
          true
        ),
        fill: '#7b8a4a',
        o: 0.5,
      });
      for (let i = 0; i < blades; i++) {
        const x0 = cx + rng.range(-4, 4) * k;
        const h = rng.range(7, 21) * k;
        const sway = clamp(
          (x0 - cx) * rng.range(0.4, 1.6) + sgn * rng.range(0, 4),
          -6,
          6
        );
        const y0 = b.y + rng.range(0.5, 2.6);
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
        if (rng.next() < 0.6) {
          const wb = rng.range(0.9, 1.5);
          const tip = at(pts, 5);
          const mid = at(pts, 3);
          glaze.push({
            d: shifted(p, [
              pt(x0 - wb, y0),
              pt(mid.x - wb * 0.6, mid.y),
              tip,
              pt(mid.x + wb * 0.6, mid.y),
              pt(x0 + wb, y0),
            ]),
            fill: '#6f8244',
            o: 0.55,
          });
        }
      }
    }
  }

  if (plan.ground === 'moss') {
    const n = 5 + rng.int(5);
    for (let i = 0; i < n; i++) {
      const sgn = rng.next() < 0.5 ? -1 : 1;
      const r0 = rng.range(2.2, 4.4) * k;
      const c = pt(
        b.x + sgn * (half * rng.range(0.3, 1) + rng.range(-2, 7) * k),
        b.y + rng.range(-1.5, 1.8)
      );
      const shape = blob(
        c,
        r0 * 1.25,
        r0 * 0.8,
        rng.range(-0.3, 0.3),
        rng,
        0.25
      );
      wash.push({
        d: shifted(p, shape),
        fill: i % 2 === 0 ? '#7d8a48' : '#93934e',
        o: rng.range(0.45, 0.65),
      });
      if (rng.next() < 0.6) {
        const loop = closed(shape);
        const len = pathLength(loop);
        ink.fine.push(
          stroke(
            slice(
              loop,
              len * rng.range(0.5, 0.62),
              len * rng.range(0.85, 0.98)
            ),
            {
              rng,
              w: 0.65,
              tin: 2,
              tout: 3,
              wob: 0.2,
            }
          )
        );
      }
      const dotsN = 1 + rng.int(4);
      for (let j = 0; j < dotsN; j++) {
        at(ink.dots, 0).push(
          pt(c.x + rng.range(-1, 1) * r0, c.y + rng.range(-0.5, 0.6) * r0)
        );
      }
    }
  }

  if (plan.ground === 'leaves') {
    const n = 1 + rng.int(2);
    const firstSide = rng.next() < 0.5 ? -1 : 1;
    for (let i = 0; i < n; i++) {
      const sgn = i === 0 ? firstSide : -firstSide;
      const len = rng.range(11, 15) * k;
      const wid = len * rng.range(0.3, 0.42);
      const rot = sgn * rng.range(-0.22, 0.08);
      const bow = rng.range(-0.1, 0.16) * len;
      const c = pt(
        b.x + sgn * (half * 0.9 + len / 2 - 1.5),
        b.y + rng.range(-0.5, 1.2)
      );
      const edge = noise1(rng);
      const upper: Pt[] = [];
      const lower: Pt[] = [];
      const rib: Pt[] = [];
      for (let j = 0; j <= 10; j++) {
        const s = j / 10;
        const ax = (s - 0.5) * len;
        const ay = -bow * Math.sin(Math.PI * s);
        const hwid =
          (wid / 2) *
          Math.pow(Math.sin(Math.PI * s), 0.8) *
          (1 + 0.2 * edge(s * 4));
        const q = (yy: number): Pt => add(c, rotate(pt(ax, ay + yy), rot));
        upper.push(q(-hwid));
        lower.push(q(hwid * 0.8));
        rib.push(q(0));
      }
      wash.push({
        d: shifted(p, [...upper, ...[...lower].reverse()]),
        fill: '#96693a',
        o: 0.5,
      });
      glaze.push({
        d: shifted(p, [...rib, ...[...lower].reverse()]),
        fill: '#6f4a26',
        o: 0.4,
      });
      ink.main.push(
        stroke(upper, { rng, w: 0.75, tin: 2, tout: 4, wob: 0.3 }),
        stroke(lower, { rng, w: 1, tin: 2, tout: 4, wob: 0.3 })
      );
      hatch(ink, rib.slice(1, 10), rng);
      const veins = 2 + rng.int(2);
      for (let v = 0; v < veins; v++) {
        const j = 2 + Math.round(((v + rng.range(0.2, 0.8)) / veins) * 6);
        const a = at(rib, j);
        const e = mix(a, at(rng.next() < 0.5 ? upper : lower, j + 1), 0.8);
        ink.hairA.push(hair([a, e], rng).whole);
      }
    }
  }
};

const paintFoot = (p: Paint, ink: Ink, wash: Wash[]): void => {
  const { geo, k, rng, plan } = p;
  const { stem } = geo;
  const fl = at(stem.left, 0);
  const fr = at(stem.right, 0);
  const f0 = stem.frame(0);
  const downV = mul(f0.t, -1);
  const arc = (sag: number): Pt[] => {
    const out: Pt[] = [];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      out.push(add(mix(fl, fr, t), mul(downV, Math.sin(Math.PI * t) * sag)));
    }
    return out;
  };
  if (plan.foot === 'cut') {
    // Cut across with a knife: the face shows as a narrow ellipse.
    const sag = dist(fl, fr) * rng.range(0.1, 0.16);
    ink.main.push(
      stroke(arc(sag), { rng, w: 0.95, tin: 2, tout: 3, side: 1, shade: 0.4 })
    );
    ink.fine.push(
      stroke(arc(-sag * 0.5), { rng, w: 0.55, tin: 2, tout: 3, wob: 0.2 })
    );
    const dotsN = Math.round(dist(fl, fr) / 5);
    for (let i = 0; i < dotsN; i++) {
      const t = rng.range(0.2, 0.8);
      at(ink.dots, 0).push(
        add(mix(fl, fr, t), mul(downV, rng.range(-0.2, 0.6) * sag))
      );
    }
    return;
  }
  const sag = rng.range(1.5, 4) * k;
  if (plan.ground === 'bare') {
    ink.main.push(
      stroke(arc(sag), { rng, w: 0.9, tin: 3, tout: 5, side: 1, shade: 0.4 })
    );
  } else {
    // Standing in the ground: the underside of the foot is mostly lost in
    // it. Only the shaded end of the curve is drawn, and earth is laid over.
    const under = arc(sag);
    const len = pathLength(under);
    ink.main.push(
      stroke(slice(under, len * rng.range(0.45, 0.7), len), {
        rng,
        w: 0.85,
        tin: 4,
        tout: 3,
        side: 1,
        shade: 0.4,
      })
    );
    const half = dist(fl, fr) / 2;
    const mid = mix(fl, fr, 0.5);
    const dabs = half > 12 * k ? 2 : 1;
    for (let i = 0; i < dabs; i++) {
      const rx =
        (half * rng.range(0.7, 1.05) + 3 * k) / dabs + (dabs - 1) * 3 * k;
      wash.push({
        d: polyD(
          blob(
            pt(
              mid.x +
                (dabs === 1 ? rng.range(-0.3, 0.3) : i === 0 ? -0.55 : 0.5) *
                  half,
              mid.y + sag * 0.5 + rng.range(0.4, 1.8)
            ),
            rx,
            rng.range(2.3, 3.6),
            rng.range(-0.06, 0.06),
            rng,
            0.24
          ),
          true
        ),
        fill:
          plan.ground === 'moss' || plan.ground === 'grass'
            ? i === 0
              ? '#7f8648'
              : at(EARTHS, rng.int(3))
            : at(EARTHS, rng.int(3)),
        o: rng.range(0.46, 0.64),
      });
    }
    // A few crumbs and a short stroke or two in front of the foot.
    const crumbs = 2 + rng.int(4);
    for (let i = 0; i < crumbs; i++) {
      at(ink.dots, rng.int(3) === 0 ? 1 : 0).push(
        pt(
          mid.x + rng.range(-1, 1) * half,
          mid.y + sag * 0.5 + rng.range(0.5, 3.2)
        )
      );
    }
    if (rng.next() < 0.7) {
      const x0 = mid.x + rng.range(-0.9, 0.1) * half;
      const x1 = x0 + rng.range(0.5, 1) * half;
      const y = mid.y + sag * 0.6 + rng.range(1, 2.4);
      ink.main.push(
        stroke(
          [
            pt(x0, y),
            pt((x0 + x1) / 2, y + rng.range(-0.5, 0.5)),
            pt(x1, y + rng.range(-0.4, 0.4)),
          ],
          { rng, w: rng.range(0.6, 0.9), tin: 2, tout: 5, wob: 0.4 }
        )
      );
    }
  }
  if (plan.foot === 'roots') {
    // Mycelium threads and a crumb of soil left on a lifted specimen.
    const n = 3 + rng.int(3);
    for (let i = 0; i < n; i++) {
      const a = mix(fl, fr, rng.range(0.15, 0.85));
      const len = rng.range(5, 9) * k;
      const dir = rng.range(-0.9, 0.9);
      const wig = noise1(rng);
      const pts: Pt[] = [];
      for (let j = 0; j <= 5; j++) {
        const t = j / 5;
        pts.push(
          pt(
            a.x + dir * len * t + wig(t * 2.5) * 1.4,
            a.y + sag * 0.6 + Math.min(len * t, 4.5 * k)
          )
        );
      }
      ink.fine.push(flick(pts, rng.range(0.55, 0.85), rng));
    }
  }
};

const paintStem = (p: Paint, ink: Ink, wash: Wash[], glaze: Wash[]): void => {
  const { geo, k, rng, plan } = p;
  const { stem, ring } = geo;
  const n = stem.left.length;
  const stout = plan.sp.stem === 'stout';
  const funnel = plan.sp.cap === 'funnel';
  const body = [...stem.left, ...[...stem.right].reverse()];
  wash.push(washOf(p, body, STEM_PIG.base, 0.3, 1.1, 0.5));

  const hideLo = ring ? Math.min(ring.hideL, ring.hideR) - 0.012 : 2;
  const hideHi = ring ? ring.t1 + 0.008 : 2;
  const hidden = (t: number): boolean => t > hideLo && t < hideHi;
  const clear = (t0: number, t1: number): boolean =>
    !hidden(t0) && !hidden(t1) && !hidden((t0 + t1) / 2);

  // Shadow side: one flat glaze with a wandering inner edge, pointed at both
  // ends like a single stroke of the brush. No gradient.
  // An end that meets the ring is left blunt, so the tone reads as passing
  // behind the membrane and coming out again: one stem, not two pieces.
  const strip = (
    ta: number,
    tb: number,
    q0: number,
    o: number,
    bluntA = false,
    bluntB = false
  ): void => {
    if (tb - ta < 0.05) return;
    const inner = noise1(rng);
    const a: Pt[] = [];
    const b: Pt[] = [];
    const m = Math.max(4, Math.round((tb - ta) * 26));
    for (let j = 0; j <= m; j++) {
      const u = j / m;
      const fr = stem.frame(lerp(ta, tb, u));
      const end =
        (bluntA ? 1 : smooth(u / 0.14)) * (bluntB ? 1 : smooth((1 - u) / 0.14));
      const q = lerp(
        0.97,
        clamp(q0 + 0.14 * inner(lerp(ta, tb, u) * 5), -0.3, 0.9),
        end
      );
      a.push(add(fr.p, mul(fr.n, q * fr.r)));
      b.push(add(fr.p, mul(fr.n, fr.r * 1.03)));
    }
    glaze.push(glazeOf(p, [...a, ...b.reverse()], STEM_PIG.deep, o));
  };
  if (plan.stemGlaze) {
    const q0 = stout ? rng.range(0.3, 0.6) : rng.range(0, 0.35);
    const ta = rng.range(0.03, 0.2);
    const tb = funnel ? 0.97 : rng.range(0.8, 0.95);
    const o = rng.range(0.4, 0.52);
    if (ring) {
      strip(ta, ring.hideR, q0, o, false, true);
      strip(ring.t1 - 0.004, tb, q0, o, true, false);
    } else {
      strip(ta, tb, q0, o);
    }
  }
  // A band of tone across the stem, deeper on the shaded side.
  const band = (tTop: number, depthT: number, o: number): void => {
    const lower: Pt[] = [];
    const upper: Pt[] = [];
    const sl = rng.range(0.25, 0.6);
    for (let j = 0; j <= 6; j++) {
      const u = j / 6;
      const t =
        tTop -
        depthT * (sl + (1 - sl) * u) * (1 - 0.25 * Math.sin(Math.PI * u));
      const fr = stem.frame(clamp(t, 0.02, 1));
      const ft = stem.frame(clamp(tTop, 0.02, 1));
      lower.push(add(fr.p, mul(fr.n, lerp(-fr.l, fr.r, u))));
      upper.push(add(ft.p, mul(ft.n, lerp(-ft.l, ft.r, u))));
    }
    glaze.push(glazeOf(p, [...upper, ...lower.reverse()], STEM_PIG.deep, o));
  };
  // Cast shadow of the cap at the top of the stem.
  if (!funnel && rng.next() < 0.8) {
    band(1, rng.range(0.08, 0.15), rng.range(0.4, 0.5));
  }
  // And of the ring below its hem.
  if (ring && hideLo > 0.16) {
    band(hideLo + 0.02, rng.range(0.06, 0.1), rng.range(0.36, 0.46));
  }

  // Sides. The membrane of a ring hides the stem behind it.
  const cut = (t: number): number => clamp(Math.round(t * (n - 1)), 1, n - 1);
  const sides: [Pt[], number, number, number][] = [
    [stem.left, 0.95, -1, ring ? ring.hideL : 2],
    [stem.right, 1.2, 1, ring ? ring.hideR : 2],
  ];
  for (const [side, w, sgn, hide] of sides) {
    const parts = ring
      ? [side.slice(0, cut(hide) + 1), side.slice(cut(ring.t1))]
      : [side];
    for (const part of parts) {
      if (part.length < 3) continue;
      ink.main.push(
        contour(part, {
          rng,
          w,
          side: sgn,
          shade: 0.75,
          gap: 0.5,
          tin: 2.5,
          run: stout ? [44, 96] : [56, 130],
        })
      );
    }
  }
  if (plan.restate === 2) {
    ink.fine.push(
      restate(stem.right, rng, -1, {
        from: rng.range(0.08, 0.3),
        to: rng.range(0.4, 0.62),
        off: rng.range(0.8, 1.3),
        w: 0.5,
      })
    );
  }
  paintFoot(p, ink, wash);

  /** A hair line running with the stem at lateral position q (-1..1). */
  const along1 = (q: number, t0: number, t1: number): void => {
    if (!clear(t0, t1)) return;
    const pts: Pt[] = [];
    const nseg = Math.max(2, Math.round(((t1 - t0) * stem.len) / 9));
    for (let j = 0; j <= nseg; j++) {
      const fr = stem.frame(lerp(t0, t1, j / nseg));
      pts.push(add(fr.p, mul(fr.n, q * (q < 0 ? fr.l : fr.r))));
    }
    hatch(ink, pts, rng);
  };
  /** One orderly course of hoop lines below tTop, opening out as it goes. */
  const hoops = (tTop: number, count: number, rr: Rng = rng): void => {
    const gap0 = rr.range(1.3, 1.9) / stem.len;
    const grow = rr.range(0.14, 0.24);
    const reach0 = rr.range(0.55, 0.8);
    for (let i = 0; i < count; i++) {
      const t = tTop - gap0 * (i + 1 + i * i * grow) + rr.range(-0.002, 0.002);
      if (t < 0.05 || hidden(t)) continue;
      const fr = stem.frame(t);
      const full = fr.l + fr.r;
      const frac = lerp(reach0, 0.28, i / count) * rr.range(0.88, 1.08);
      const a = add(fr.p, mul(fr.n, fr.r * 0.95));
      const b = add(a, mul(fr.n, -full * clamp(frac, 0.15, 0.96)));
      const bow = mul(fr.t, full * frac * 0.12);
      hatch(ink, [a, add(mix(a, b, 0.5), bow), b], rr);
    }
  };

  const shade = plan.stemShade;
  if (shade === 'fibres') {
    // Fibres drawn down the length of the stem, each broken once or twice.
    const lines = stout ? 4 + rng.int(4) : 2 + rng.int(2);
    for (let i = 0; i < lines; i++) {
      const q = 0.88 - Math.pow(rng.next(), 1.4) * (stout ? 1.4 : 1.1);
      let t = rng.range(0.05, 0.3);
      while (t < 0.9) {
        const t1 = Math.min(0.93, t + rng.range(0.14, 0.4));
        along1(q, t, t1);
        t = t1 + rng.range(0.04, 0.2);
      }
    }
  } else if (shade === 'hoops') {
    hoops(0.985, 5 + rng.int(5));
  } else if (shade === 'hatch') {
    // A course of short strokes leaning off the shaded edge. The hand keeps
    // a rhythm but not a ruler: the spacing closes up and opens out, the
    // angle drifts, a stroke is skipped, the course pauses and resumes.
    const tA = rng.range(0.14, 0.32);
    const tB = rng.range(0.66, 0.9);
    const lenN = noise1(rng);
    const gapN = noise1(rng);
    const leanN = noise1(rng);
    const lean = rng.range(0.45, 0.8);
    const pause = rng.next() < 0.5 ? rng.range(tA + 0.1, tB - 0.1) : -1;
    let t = tA;
    while (t < tB) {
      if (pause > 0 && t > pause && t < pause + 0.07) {
        t = pause + rng.range(0.07, 0.11);
        continue;
      }
      if (!hidden(t) && rng.next() > 0.07) {
        const fr = stem.frame(t);
        const len =
          (fr.r * (stout ? 0.5 : 0.95) * (0.7 + 0.5 * lenN(t * 5)) + 0.6 * k) *
          rng.range(0.82, 1.18);
        const ln = lean + 0.22 * leanN(t * 3);
        const a = add(fr.p, mul(fr.n, fr.r * rng.range(0.9, 0.98)));
        const b = add(a, add(mul(fr.n, -len), mul(fr.t, -len * ln)));
        const bowed = add(
          mix(a, b, 0.5),
          mul(fr.t, len * rng.range(-0.04, 0.1))
        );
        hatch(ink, [a, bowed, b], rng);
      }
      t +=
        (rng.range(2, 3) * (0.95 + 0.45 * gapN(t * 4)) * Math.sqrt(k)) /
        stem.len;
    }
  } else if (shade === 'stipple') {
    const count = stout ? 70 + rng.int(40) : 26 + rng.int(14);
    for (let i = 0; i < count; i++) {
      const t = rng.range(0.05, 0.95);
      if (hidden(t)) continue;
      const fr = stem.frame(t);
      const q = clamp(0.9 - Math.abs(rng.gauss()) * 0.5, -0.5, 0.92);
      at(ink.dots, q > 0.6 && rng.next() < 0.3 ? 1 : 0).push(
        add(fr.p, mul(fr.n, q * fr.r))
      );
    }
  } else if (stout && rng.next() < 0.6) {
    // Nothing but a stray fibre or two.
    const q = rng.range(-0.3, 0.7);
    const t = rng.range(0.15, 0.5);
    along1(q, t, t + rng.range(0.15, 0.3));
  }
  // Under a ring the pen sometimes adds a few hoops of its own.
  if (ring && hideLo > 0.2 && shade !== 'hoops' && rng.next() < 0.45) {
    hoops(hideLo + 0.004, 3 + rng.int(3));
  }

  // A second, lesser passage of pen work, of another kind than the first
  // and somewhere else on the stem, so that few stems are left to the wash
  // alone: plates of the period model a stem with the pen before the colour
  // goes on. Drawn from a stream of its own; everything above is as it was.
  const pr = makeRng(`plate:${plan.id}:pen`);
  /** A fibre down the stem at lateral position q, broken once or twice. */
  const fibre = (q: number, from: number, to: number): void => {
    let t = from;
    while (t < to - 0.05) {
      const t1 = Math.min(to, t + pr.range(0.12, 0.3));
      if (clear(t, t1)) {
        const pts: Pt[] = [];
        const nseg = Math.max(2, Math.round(((t1 - t) * stem.len) / 9));
        for (let j = 0; j <= nseg; j++) {
          const fr = stem.frame(lerp(t, t1, j / nseg));
          pts.push(add(fr.p, mul(fr.n, q * (q < 0 ? fr.l : fr.r))));
        }
        // A tapered stroke with some weight to it: a hair line down a
        // thin stem is lost at the size the plate is seen.
        ink.fine.push(flick(pts, pr.range(0.55, 0.82), pr, 0.2));
      }
      t = t1 + pr.range(0.03, 0.12);
    }
  };
  /** A short course of strokes leaning off the shaded edge. */
  const course = (tA: number, tB: number, reach: number): void => {
    const lenN = noise1(pr);
    const lean = pr.range(0.4, 0.85);
    let t = tA;
    while (t < tB) {
      if (!hidden(t) && pr.next() > 0.08) {
        const fr = stem.frame(t);
        const len =
          (fr.r * reach * (0.7 + 0.5 * lenN(t * 6)) + 0.6 * k) *
          pr.range(0.8, 1.2);
        const a = add(fr.p, mul(fr.n, fr.r * pr.range(0.9, 0.98)));
        const b = add(a, add(mul(fr.n, -len), mul(fr.t, -len * lean)));
        hatch(ink, [a, add(mix(a, b, 0.5), mul(fr.t, len * 0.05)), b], pr);
      }
      t += (pr.range(1.9, 3.1) * Math.sqrt(k)) / stem.len;
    }
  };
  const fibres = (count: number, from: number, to: number): void => {
    for (let i = 0; i < count; i++) {
      // Most keep to the shaded half; one may stray across to the light.
      const q = 0.82 - Math.pow(pr.next(), 1.3) * (stout ? 1.45 : 1.15);
      const t0 = lerp(from, to, pr.range(0, 0.35));
      fibre(q, t0, lerp(from, to, pr.range(0.7, 1)));
    }
  };
  const reach = stout ? 0.5 : 0.9;
  const low = pr.next() < 0.5;
  if (shade === 'none') {
    // A stem that had nothing: nearly all now get one passage.
    const pick = pr.next();
    if (pick < 0.5) {
      const tA = low ? pr.range(0.08, 0.2) : pr.range(0.42, 0.6);
      course(tA, tA + pr.range(0.24, 0.4), reach);
    } else if (pick < 0.94) {
      fibres(stout ? 3 + pr.int(3) : 2 + pr.int(2), 0.08, 0.9);
    }
  } else if (shade === 'fibres') {
    if (pr.next() < 0.85) {
      const tA = low ? pr.range(0.06, 0.16) : pr.range(0.6, 0.72);
      course(tA, tA + pr.range(0.16, 0.26), reach);
    }
  } else if (shade === 'hatch') {
    if (pr.next() < 0.85)
      fibres(stout ? 2 + pr.int(3) : 2 + pr.int(2), 0.06, 0.9);
  } else if (shade === 'stipple') {
    if (pr.next() < 0.75)
      fibres(stout ? 2 + pr.int(2) : 1 + pr.int(2), 0.1, 0.88);
  } else if (pr.next() < 0.75) {
    // Below a course of hoops, fibres on the lower half.
    fibres(stout ? 2 + pr.int(2) : 1 + pr.int(2), 0.06, 0.6);
  }
  // Now and then a few hoop lines in the shadow under the cap, where there
  // was no course of them already. Not on every stem: on every stem it is
  // a motif.
  if (!funnel && shade !== 'hoops' && pr.next() < 0.35) {
    hoops(0.985, 3 + pr.int(3), pr);
  }
};

const paintRing = (p: Paint, ink: Ink, wash: Wash[], glaze: Wash[]): void => {
  const { geo, rng } = p;
  const ring = geo.ring;
  if (!ring) return;
  // On a stout stem the membrane is painted on clean paper (draw lifts the
  // stem's colour from under it), so it takes about the stem's own strength
  // and reads as one opaque piece in front of the stem, not as a band of
  // tone laid across it.
  const opaque = p.plan.sp.stem === 'stout';
  wash.push(
    washOf(p, ring.area, STEM_PIG.base, opaque ? 0.35 : 0.42, 0.6, 0.2)
  );
  // The shaded third of the membrane.
  const topR = at(ring.top, ring.top.length - 1);
  const s0 = rng.range(0.5, 0.68);
  const hemPart = slice(
    ring.hem,
    pathLength(ring.hem) * s0,
    pathLength(ring.hem)
  );
  glaze.push(
    glazeOf(
      p,
      [
        along(ring.top, s0 + 0.08).p,
        topR,
        ...ring.right,
        ...[...hemPart].reverse(),
      ],
      STEM_PIG.deep,
      0.46
    )
  );
  ink.main.push(
    stroke(ring.left, {
      rng,
      w: 0.85,
      side: -1,
      shade: 0.6,
      tin: 2,
      tout: 3,
    }),
    stroke(ring.right, {
      rng,
      w: 1.05,
      side: 1,
      shade: 0.8,
      tin: 2,
      tout: 3,
    }),
    contour(ring.hem, {
      rng,
      w: 1,
      side: 1,
      shade: 0.7,
      run: [18, 46],
      gap: 0.3,
    })
  );
  if (ring.lip.length > 2) {
    ink.fine.push(
      contour(ring.lip, { rng, w: 0.6, run: [14, 36], gap: 0.6, side: 1 })
    );
  }
  // The attachment: only part of it is drawn.
  const from = rng.range(0.25, 0.55);
  ink.fine.push(
    stroke(ring.top.slice(Math.floor(ring.top.length * from)), {
      rng,
      w: 0.6,
      tin: 4,
      tout: 3,
      wob: 0.3,
    })
  );
  for (const pleat of ring.pleats) hatch(ink, pleat, rng);
};

/** First wash and glazes of the coloured cap surface. */
const capWashes = (
  p: Paint,
  wash: Wash[],
  glaze: Wash[],
  pig: Pigment
): void => {
  const { geo, rng, plan } = p;
  const { surf } = geo;
  const { sp } = plan;
  // Under stripes the ground colour is laid thinner so the bands tell.
  const a1 = sp.marks === 'striped' ? pig.a1 * 0.85 : pig.a1;
  // In one or two places the brush runs a hair over the line.
  const over: [number, number][] = [];
  const nOver = rng.int(3);
  for (let i = 0; i < nOver; i++) over.push([rng.next(), rng.range(1.1, 2)]);
  // On most caps the first wash stops short of the line where the light
  // strikes, leaving a sliver of paper.
  wash.push({
    d: washD(geo.capArea, rng, {
      loose: 1.5,
      inset: 0.3,
      dx: p.off.x,
      dy: p.off.y,
      lit: rng.next() < 0.75 ? rng.range(1.2, 3.4) : 0,
      over,
    }),
    fill: pig.base,
    o: a1,
  });
  const tone = (o: number): number => (sp.colour === 'bone' ? o * 0.8 : o);

  if (!surf.wraps) {
    // The flank turned from the light: one glaze cut to the form, and often
    // a second, narrower load of the same colour inside it.
    const crescent = (uIn0: number, tA: number, o: number): void => {
      const nz = noise1(rng);
      const inner: Pt[] = [];
      const outer: Pt[] = [];
      for (let j = 0; j <= 9; j++) {
        const s = j / 9;
        const t = lerp(tA, 1, s);
        const u = lerp(
          0.975,
          clamp(uIn0 + 0.17 * nz(s * 4.5), -0.6, 0.95),
          smooth(s / 0.3)
        );
        inner.push(surf.at(u, t));
        outer.push(surf.at(1, t));
      }
      glaze.push(glazeOf(p, [...inner, ...outer.reverse()], pig.deep, o, -0.7));
    };
    const uIn = rng.range(0.46, 0.68);
    const tA = rng.range(0.08, 0.3);
    crescent(uIn, tA, tone(pig.a2));
    // A plain button always gets the second load: it has only its shading.
    const second = rng.next() < 0.45;
    if (second || (sp.cap === 'button' && sp.marks === 'plain')) {
      crescent(
        uIn + rng.range(0.14, 0.22),
        tA + rng.range(0.18, 0.34),
        tone(pig.a2 * 0.85)
      );
    }
    // Pigment pooled along the lower margin.
    if (rng.next() < 0.7) {
      const nz = noise1(rng);
      const uA = rng.range(-0.85, -0.2);
      const tB = rng.range(0.84, 0.92);
      const upper: Pt[] = [];
      const lower: Pt[] = [];
      for (let j = 0; j <= 10; j++) {
        const s = j / 10;
        const u = lerp(uA, 0.97, s);
        upper.push(
          surf.at(u, lerp(0.995, tB + 0.03 * nz(s * 4), smooth(s / 0.25)))
        );
        lower.push(surf.at(u, 1));
      }
      glaze.push(
        glazeOf(
          p,
          [...upper, ...lower.reverse()],
          pig.deep,
          tone(pig.a2 * 0.8),
          -0.4
        )
      );
    }
    // Now and then a darker disc at the crown.
    if (rng.next() < 0.22 && sp.marks !== 'spotted') {
      glaze.push({
        d: shifted(
          p,
          blob(
            surf.at(rng.range(-0.15, 0.15), 0.2),
            p.scale * rng.range(0.14, 0.2),
            p.scale * rng.range(0.05, 0.075),
            0,
            rng,
            0.2
          )
        ),
        fill: pig.deep,
        o: tone(pig.a2 * 0.75),
      });
    }
  } else {
    // Inside a cup: one shaded hollow. It lies against the wall on the side
    // of the light and runs out past the navel, and a second, smaller load
    // of the same colour deepens the middle of it. Both are whole shapes
    // around the navel, so nothing is left over as a patch of its own.
    const hollow = (t0: number, t1: number, o: number): void => {
      const nz = noise1(rng);
      const peak = rng.range(0.36, 0.54);
      const ring: Pt[] = [];
      for (let j = 0; j < 22; j++) {
        const u = -1 + (2 * j) / 22;
        const w = Math.pow(0.5 + 0.5 * Math.cos(Math.PI * (u - peak)), 1.4);
        ring.push(
          surf.at(u, clamp(lerp(t0, t1, w) + 0.05 * nz(j * 0.45), 0.06, 0.95))
        );
      }
      glaze.push(glazeOf(p, ring, pig.deep, o));
    };
    hollow(rng.range(0.26, 0.36), rng.range(0.84, 0.93), tone(pig.a2 * 0.9));
    hollow(rng.range(0.1, 0.16), rng.range(0.4, 0.56), tone(pig.a2 * 0.8));
  }
};

/** Markings and pen modelling on the coloured cap surface. */
const paintSurface = (p: Paint, ink: Ink, wash: Wash[], pig: Pigment): void => {
  const { geo, rng, plan, k, scale } = p;
  const { surf } = geo;
  const { sp } = plan;
  const span = surf.wraps ? 1 : 0.94;
  const bone = sp.colour === 'bone';

  if (sp.marks === 'striped') {
    // Bands of dark pigment, no two the same width. On a dome they climb
    // from the margin and thin towards the crown. On a flat cap or in a cup
    // they are streaks that start at the margin and die before the disc.
    const radial = surf.wraps || sp.cap === 'flat';
    const count = surf.wraps
      ? 10 + rng.int(4)
      : sp.cap === 'flat'
        ? 7 + rng.int(3)
        : sp.cap === 'button'
          ? 5 + rng.int(2)
          : 6 + rng.int(3);
    // On a button the bands are set out as they are drawn, not round the
    // ball: spaced evenly round it, the outer two are seen edge on and only
    // three thin ones are left. They are broad, and none stops short.
    const ball = sp.cap === 'button';
    // On a dome or a bell every band is one stroke of the brush from near
    // the crown to the margin: it comes to a point at the crown, runs out
    // over the margin and is cut there by the edge of the cap, as the
    // ground colour is. None starts half way down. (One that did was a
    // short slab with a peaked top and a straight lower end, floating in
    // the middle of the cap like a clipping error.)
    const whole = !radial && !ball;
    const reach = ball ? 0.9 : span;
    const across = (v: number): number =>
      ball ? (Math.asin(clamp(v, -0.985, 0.985)) * 2) / Math.PI : v;
    const slot = (2 * reach) / count;
    for (let i = 0; i < count; i++) {
      const u = -reach + (i + 0.5 + rng.range(-0.26, 0.26)) * slot;
      const broad = rng.next() < 0.5;
      const share = broad ? rng.range(0.52, 0.74) : rng.range(0.26, 0.42);
      const half =
        (slot / 2) * (ball ? lerp(0.5, 0.8, (share - 0.26) / 0.48) : share);
      const short = rng.next() < 0.18 && !ball;
      const t0 = radial
        ? short
          ? rng.range(0.55, 0.7)
          : sp.cap === 'flat'
            ? rng.range(0.14, 0.34)
            : rng.range(0.24, 0.46)
        : short
          ? whole
            ? // What used to be a short band is a whole one that starts a
              // little lower than its neighbours, never past a third.
              lerp(0.16, 0.34, (rng.range(0.5, 0.65) - 0.5) / 0.15)
            : rng.range(0.5, 0.65)
          : rng.range(0.1, 0.28);
      const t1 = rng.range(0.98, 1.02);
      const edge = noise1(rng);
      const bend = radial ? rng.range(-0.05, 0.05) : 0;
      const a: Pt[] = [];
      const b: Pt[] = [];
      for (let j = 0; j <= 7; j++) {
        const s = j / 7;
        const t = lerp(t0, t1, s);
        const taper = radial
          ? 0.14 + 0.86 * Math.pow(s, 0.7)
          : ball
            ? 0.46 + 0.54 * smooth(j / 4)
            : // A point at the crown, full width by the shoulder; a band
              // that was to be short stays the narrower of its kind.
              (0.07 + 0.93 * smooth(j / 4.6)) * (short ? 0.74 : 1);
        const w = half * taper * (1 + 0.25 * edge(j / 2));
        const uc = u + bend * (1 - s) * (1 - s);
        a.push(surf.at(across(uc - w), t));
        b.push(surf.at(across(uc + w), t));
      }
      if (whole) {
        // Carried on past the margin the way each edge was going, and cut
        // by the cap's own edge (see capClip in draw).
        const past = 5 * Math.sqrt(k);
        for (const edge of [a, b]) {
          const end = at(edge, edge.length - 1);
          const dir = unit(sub(end, at(edge, edge.length - 3)));
          edge.push(add(end, mul(dir, past)));
        }
        wash.push({
          d: shifted(p, [...a, ...b.reverse()]),
          fill: pig.mark,
          o: bone ? 0.62 : 0.8,
          clip: true,
        });
      } else {
        wash.push({
          d: shifted(p, [...a, ...b.reverse()]),
          fill: pig.mark,
          o: bone ? 0.62 : 0.8,
        });
      }
      // The pen follows one edge of some bands for part of the way.
      if (rng.next() < 0.5) {
        const t2 = Math.max(t0 + 0.08, rng.range(0.3, 0.55));
        const t3 = rng.range(0.78, 1);
        const pts: Pt[] = [];
        const uu = across(u + half * (rng.next() < 0.5 ? -1 : 1));
        for (let j = 0; j <= 4; j++) {
          pts.push(surf.at(uu, lerp(t3, t2, j / 4)));
        }
        hatch(ink, pts, rng);
      }
    }
  }

  if (sp.marks === 'spotted') {
    // Warts: reserved lights, large and few at the crown, small, crowded and
    // squashed towards the margin. Half of them get a pen crescent on the
    // shaded side, some a fuller outline, some nothing at all. On bone,
    // where there is no colour to reserve from, a few large brown patches.
    const want = bone
      ? 4 + rng.int(3)
      : sp.cap === 'button'
        ? 7 + rng.int(3)
        : 8 + rng.int(5);
    const big = bone ? want : 2 + rng.int(2);
    const lim = surf.wraps ? 1 : bone ? 0.7 : 0.86;
    const placed: { c: Pt; r: number }[] = [];
    let tries = 0;
    while (placed.length < want && tries++ < 320) {
      const first = placed.length < big && tries < 50;
      const t = first
        ? bone
          ? Math.sqrt(rng.range(0.03, 0.62))
          : rng.range(0.08, 0.4)
        : Math.sqrt(rng.range(0.12, 0.96));
      const u = rng.range(-lim, lim) * (first && !bone ? 0.6 : 1);
      const c = surf.at(u, t);
      const r =
        scale *
        (first
          ? rng.range(0.105, 0.15)
          : lerp(0.09, 0.052, Math.pow(t, 1.6)) * rng.range(0.85, 1.3)) *
        (sp.cap === 'button' || sp.cap === 'flat' ? 1.25 : 1);
      if (placed.some((q) => dist(q.c, c) < (q.r + r) * 1.06)) continue;
      placed.push({ c, r });
      const sq = surf.squeeze(u, t);
      const shape = blob(
        c,
        r * sq.x,
        r * sq.y * lerp(1, 0.72, t),
        rng.range(-0.5, 0.5),
        rng,
        bone ? 0.14 : 0.26
      );
      if (bone) {
        wash.push({ d: shifted(p, shape), fill: '#8c6a3c', o: 0.6 });
      } else {
        ink.lift.push({ d: polyD(shape, true), fill: '#fff', o: 0.88 });
      }
      const loop = closed(shape);
      const len = pathLength(loop);
      const mode = bone ? 0.7 : first ? rng.next() : rng.next() * 0.88;
      if (mode < 0.9) {
        const from = rng.range(0, 0.06);
        const to = mode < 0.5 ? rng.range(0.3, 0.5) : rng.range(0.62, 0.88);
        ink.main.push(
          stroke(slice(loop, from * len, to * len), {
            rng,
            w: rng.range(0.6, 0.85),
            tin: 1.5,
            tout: 4,
            wob: 0.25,
          })
        );
      }
    }
  }

  if (sp.marks === 'scaly') {
    // Scales in loose offset rows, larger at the centre. No two are made the
    // same way: a whole flake, one with a torn lower edge, a pair grown
    // together, or only the tick of the pen under a scale that was not
    // filled in. Each specimen leans to one habit. On madder and ochre a
    // few are lifted lighter than the ground with a dark tick beneath. On
    // slate, on buttons and on dark flat caps every one is a filled dark
    // flake (see below). A few stand off the silhouette as tufts.
    type ScaleKind = 'flake' | 'torn' | 'tick' | 'pair';
    const habit = rng.int(3);
    const coarse = habit === 0 ? 1.22 : habit === 1 ? 0.86 : 1;
    const slate = sp.colour === 'slate';
    const button = sp.cap === 'button';
    // A flat cap in one of the two dark colours: its flakes are laid on the
    // face that is seen. (Bone and ochre flat caps told as they were.)
    const faceOn = sp.cap === 'flat' && (slate || sp.colour === 'madder');
    // Caps on which every scale is a filled dark flake: no bare ticks of the
    // pen and none left lighter than the ground.
    const solid = slate || button || faceOn;
    // Caps on which the flakes are spaced evenly as drawn, not evenly round
    // the cap: round a ball or a flat cap most of them would be crowded,
    // edge on, into the two sides and the middle left bare.
    const asDrawn = faceOn || button;
    // Choices added after the second critic draw from their own stream, so
    // the caps that were already right keep every other stroke they had.
    const xr = makeRng(`plate:${plan.id}:scales`);
    // No flake is drawn wider than this, whatever the surface does under
    // it: past it a flake stops being a scale and becomes a blot or a hole.
    // On a flat cap and in a cup, where a flake is seen foreshortened, the
    // limit is wider.
    const maxW =
      (sp.cap === 'flat' || surf.wraps
        ? slate
          ? 10.5
          : faceOn
            ? 12
            : 16
        : slate
          ? 8.2
          : 9.5) * Math.sqrt(k);
    // On slate a flake is the cap's own blue taken a step down, the step
    // madder and bone take to their scales: paint, not ink. (Filled almost
    // with the ink it was the heaviest mark on the page and read as a scrap
    // of black paper stuck to the cap.)
    const darkFill = slate ? SLATE_SCALE : pig.mark;
    let filled = 0;
    // The drawn extent of every flake laid so far on slate. A new one that
    // would touch any of them is not drawn: two dark flakes that run
    // together make one W or bat shape, which no scale has.
    const laid: Box[] = [];
    const touches = (shape: readonly Pt[]): boolean => {
      const b = bounds(shape);
      const gap = 1.1 * Math.sqrt(k);
      return laid.some(
        (q) =>
          b.x0 - gap < q.x1 &&
          b.x1 + gap > q.x0 &&
          b.y0 - gap < q.y1 &&
          b.y1 + gap > q.y0
      );
    };
    // Where flakes already lie. On slate and on a dark flat cap, where
    // every flake is dark, a new one keeps clear of them, so two never run
    // together into one blot; a flat cap's are wider than high.
    const placed: Pt[] = [];
    const spaced = slate || faceOn;
    const crowded = (c: Pt): boolean =>
      placed.some(
        (q) =>
          Math.hypot(
            (q.x - c.x) / (maxW * (faceOn ? 0.95 : 0.64)),
            (q.y - c.y) / (maxW * (faceOn ? 0.5 : 0.64))
          ) < 1
      );
    const lightShare =
      sp.colour === 'slate'
        ? rng.range(0.42, 0.62)
        : sp.colour === 'madder'
          ? rng.range(0.1, 0.3)
          : sp.colour === 'ochre'
            ? rng.range(0, 0.2)
            : 0;
    const rows = surf.wraps
      ? [0.4, 0.64, 0.84]
      : sp.cap === 'flat'
        ? [0.3, 0.6, 0.88]
        : sp.cap === 'button'
          ? [0.18, 0.33, 0.48, 0.63, 0.77]
          : [0.2, 0.42, 0.62, 0.8, 0.94];
    const tall = rows.length <= 3 ? 1.3 : 1;
    const flake = (
      u: number,
      tt: number,
      du0: number,
      size: number,
      kind: ScaleKind,
      light: boolean
    ): void => {
      let du = du0 * rng.range(0.5, 0.74) * size * (kind === 'tick' ? 0.85 : 1);
      // On slate, where every flake is the same dark, they differ in build
      // instead: narrow or broad, shallow or deep, pointed or blunt.
      const broad = slate ? xr.range(0.78, 1.3) : 1;
      const deepK = slate ? xr.range(0.62, 1.08) : 1;
      const blunt = slate && xr.next() < 0.5;
      du *= broad;
      const one = rng.range(0.6, 1.4);
      const drawn = dist(surf.at(u - du * one, tt), surf.at(u + du * one, tt));
      if (drawn > maxW) du *= maxW / drawn;
      // A scale is a shingle, broader than long, whatever the cap does to
      // the surface under it: its length is set from its drawn width.
      const wide = Math.max(Math.min(drawn, maxW), 4.2 * Math.sqrt(k));
      const perT =
        dist(surf.at(u, tt - 0.03), surf.at(u, tt + 0.03)) / 0.06 + 1e-6;
      // The face of a flat cap is seen edge on and is short from crown to
      // margin, so there a flake is allowed more of it.
      // Nor is it drawn longer than about its limit of width.
      const dt =
        Math.min(
          clamp(
            (wide * rng.range(0.5, 0.9)) / perT,
            0.045 * tall,
            0.12 * tall * (faceOn ? 1.3 : 1)
          ),
          (maxW * 0.62) / perT
        ) * deepK;
      const lop = rng.range(-0.4, 0.4);
      const a = surf.at(u - du * one, tt - dt * (0.5 + lop));
      const b = surf.at(u + du * one, tt - dt * (0.5 - lop));
      if (dist(a, b) < 1.5) return;
      const belly = surf.at(
        u + rng.range(-0.6, 0.6) * du,
        tt + dt * rng.range(0.6, 1)
      );
      const mid = mix(a, b, 0.5);
      // Horns up, belly towards the margin.
      let outer = quadPts(a, mix(mid, belly, 2), b, 8);
      if (blunt) {
        // A tongue with a blunt lower edge, not a tooth.
        const drop = sub(belly, mid);
        outer = outer.map((_, j) =>
          add(
            mix(a, b, j / 8),
            mul(drop, Math.pow(Math.sin((Math.PI * j) / 8), 0.5))
          )
        );
      }
      if (kind === 'torn') {
        // The lower edge comes away in two or three points. On slate, where
        // the whole flake is dark, the tears are shallow nicks: deep ones
        // cut the silhouette into a bat.
        const phase = rng.int(2);
        const deep = slate ? 0.42 : 1;
        outer = outer.map((q, j) =>
          j > 0 && j < 8 && j % 2 === phase
            ? mix(q, mid, rng.range(0.3, 0.62) * deep)
            : q
        );
      }
      const len = pathLength(outer);
      if (kind === 'tick') {
        // Only the pen: the shadow under a scale, the scale left as ground.
        const from = rng.range(0, 0.35);
        ink.main.push(
          stroke(
            slice(
              outer,
              from * len,
              Math.min(len, (from + rng.range(0.5, 0.75)) * len)
            ),
            {
              rng,
              w: rng.range(1, 1.5),
              tin: len * 0.3,
              tout: len * 0.4,
              wob: 0.2,
              tip: 0.2,
              step: 1.7,
            }
          )
        );
        return;
      }
      // The upper edge is nearly straight or bulges: a shingle, not a
      // crescent with horns, which reads as a bird in flight.
      const innerC = mix(
        mid,
        belly,
        light ? rng.range(-0.25, 0.1) : rng.range(-0.2, 0.3)
      );
      const shape = [...outer, ...quadPts(b, innerC, a, 4).slice(1, 4)];
      if (slate) {
        if (touches(shape)) return;
        laid.push(bounds(shape));
      }
      const load = rng.next();
      const liftO = lerp(0.27, 0.4, load);
      const darkO = bone ? lerp(0.72, 0.86, load) : lerp(0.68, 0.84, load);
      if (light && !solid) {
        ink.lift.push({ d: polyD(shape, true), fill: '#f6efdc', o: liftO });
      } else {
        wash.push({
          d: shifted(p, shape),
          fill: darkFill,
          o: slate
            ? lerp(0.8, 0.9, (darkO - 0.68) / 0.16)
            : faceOn
              ? darkO + 0.1
              : darkO,
        });
        filled++;
        if (light && slate) {
          // The edge of the flake curls up off the cap and catches the
          // light: a sliver of paper colour under the dark, below the line.
          const down = unit(sub(belly, mid));
          const h = xr.range(1.5, 2.3) * Math.sqrt(k);
          const lip = outer.map((q, j) =>
            add(q, mul(down, h * Math.sin((Math.PI * j) / (outer.length - 1))))
          );
          ink.lift.push({
            d: polyD([...outer, ...lip.reverse()], true),
            fill: '#f6efdc',
            o: xr.range(0.7, 0.86),
          });
        }
      }
      // The pen takes the lower edge, and not always all of it. Under a
      // lifted scale it is heavier: that line is its shadow.
      const from =
        kind === 'torn'
          ? rng.range(0.35, 0.6)
          : rng.next() < 0.3
            ? rng.range(0.2, 0.45)
            : 0;
      const to = !light && rng.next() < 0.3 ? rng.range(0.6, 0.8) : 1;
      ink.main.push(
        stroke(slice(outer, from * len, to * len), {
          rng,
          // On slate every flake is dark already; a heavy line under it
          // as well turns it black.
          w:
            (light ? rng.range(1.3, 1.8) : rng.range(0.8, 1.3)) *
            (slate ? (light ? 0.62 : 0.85) : 1),
          tin: len * 0.35,
          tout: len * 0.45,
          wob: 0.2,
          tip: 0.2,
          step: 1.7,
        })
      );
    };
    rows.forEach((row, ri) => {
      const t = row + rng.range(-0.03, 0.03);
      const girth =
        dist(surf.at(-0.5, t), surf.at(0.5, t)) * (surf.wraps ? 2.4 : 1.7);
      const pitch =
        (sp.cap === 'flat' || surf.wraps
          ? 15
          : sp.cap === 'button'
            ? 8.5
            : sp.cap === 'bell'
              ? 10.5
              : 12.5) *
        Math.sqrt(k) *
        coarse *
        rng.range(0.9, 1.15);
      const count = button
        ? Math.max(
            2,
            Math.round(
              (dist(surf.at(-1, t), surf.at(1, t)) * 0.9) / (pitch * 1.5)
            )
          )
        : Math.max(3, Math.round(girth / pitch));
      const size = lerp(1.3, 0.9, row) * Math.sqrt(coarse);
      for (let i = 0; i < count; i++) {
        // A place in the row is left empty now and then, but not on a
        // button, where there are few places to begin with.
        if (rng.next() < 0.12 && !button) continue;
        const across =
          (i + (ri % 2 === 0 ? 0.25 : 0.75) + rng.range(-0.34, 0.34)) / count;
        // Spaced evenly as drawn, they stop short of the tips of a flat cap
        // and of the sides of a ball: they lie on the face that is seen.
        const u = asDrawn
          ? (Math.asin(clamp(2 * across - 1, -1, 1) * 0.9) * 2) / Math.PI
          : -span + across * 2 * span;
        const tt = t + rng.range(-0.06, 0.06);
        const du0 = span / count;
        const picked = pickW<ScaleKind>(rng, [
          ['flake', habit === 1 ? 0.3 : 0.42],
          ['torn', habit === 0 ? 0.3 : 0.14],
          ['tick', habit === 1 ? 0.2 : 0.1],
          ['pair', 0.13],
        ]);
        // A bare tick of the pen is lost on slate, and a button has no room
        // to spend on marks that do not tell: there every scale is filled.
        const kind: ScaleKind = picked === 'tick' && solid ? 'flake' : picked;
        const light = rng.next() < lightShare;
        const centre = surf.at(u, tt);
        if (spaced && crowded(centre)) continue;
        placed.push(centre);
        if (kind === 'pair') {
          const gap = du0 * rng.range(0.34, 0.46);
          flake(
            u - gap,
            tt + rng.range(-0.015, 0.015),
            du0,
            size * rng.range(0.55, 0.7),
            'flake',
            light
          );
          flake(
            u + gap,
            tt + rng.range(-0.015, 0.015),
            du0,
            size * rng.range(0.5, 0.66),
            'flake',
            light
          );
        } else {
          flake(u, tt, du0, size * rng.range(0.78, 1.25), kind, light);
        }
      }
    });
    // However the rows fell out, a cap carries at least six filled flakes
    // (eight on slate), set down between the rows.
    const least = slate ? 12 : faceOn ? 8 : 6;
    for (let n = 0; filled < least && n < (slate ? 90 : 40); n++) {
      const t = xr.range(0.24, button ? 0.78 : 0.86);
      const v = xr.range(-0.8, 0.8);
      const u = asDrawn ? (Math.asin(v * 0.9) * 2) / Math.PI : v * span;
      const c = surf.at(u, t);
      if (crowded(c)) continue;
      placed.push(c);
      flake(
        u,
        t,
        0.2,
        lerp(1.2, 0.9, t),
        xr.next() < 0.3 ? 'torn' : 'flake',
        slate && xr.next() < 0.5
      );
    }
    const tuftsOn = (
      line: readonly Pt[],
      sideSign: number,
      count: number,
      size: number
    ): void => {
      for (let i = 0; i < count; i++) {
        const o = along(
          line,
          lerp(0.1, 0.9, (i + rng.range(0.2, 0.8)) / count)
        );
        const out = mul(perp(o.t), sideSign);
        const h = rng.range(1.5, 3.5) * clamp(scale / 48, 0.7, 1.1) * size;
        const wd = h * rng.range(0.6, 1.1);
        // Curled over to one side, a tooth and not a thorn.
        const tipP = add(
          add(o.p, mul(out, h)),
          mul(o.t, h * rng.range(0.3, 0.9) * (rng.next() < 0.5 ? -1 : 1))
        );
        const a = sub(o.p, mul(o.t, wd));
        const b = add(o.p, mul(o.t, wd));
        // One in four is only a flick of the pen.
        if (rng.next() < 0.25) {
          ink.main.push(flick([tipP, mix(tipP, a, 0.5), a], 1.1, rng));
          continue;
        }
        wash.push({ d: shifted(p, [a, tipP, b]), fill: pig.mark, o: 0.6 });
        ink.main.push(
          flick([tipP, mix(tipP, a, 0.5), a], 1, rng),
          flick([tipP, mix(tipP, b, 0.5), b], 0.85, rng)
        );
      }
    };
    if (surf.wraps) {
      tuftsOn(geo.near, 1, 4 + rng.int(3), 0.9);
    } else {
      tuftsOn(geo.outline, -1, 3 + rng.int(3), 1);
      tuftsOn(geo.near, 1, 2 + rng.int(2), 0.7);
    }
  }

  // Form told with the pen: one orderly course of short lines on the shaded
  // side, or stipple, or nothing. A pale cap gets a little more.
  const busy = bone ? 1.3 : 1;
  // A plain button has nothing else on it: left without the pen it is a
  // coloured disc with a line round it. It always gets a course of lines,
  // and they run further in from the edge, where the ball turns away fast.
  const plainBall = sp.cap === 'button' && sp.marks === 'plain';
  const mode =
    plainBall && plan.capShade !== 'stipple'
      ? plan.capShade === 'mer'
        ? 'ballMer'
        : 'ball'
      : plan.capShade;
  if (!surf.wraps) {
    if (mode === 'lat') {
      // Lines that follow the roundness in from the shaded edge.
      const groups = 1 + rng.int(2);
      let t = rng.range(0.24, 0.4);
      for (let gi = 0; gi < groups && t < 0.97; gi++) {
        const gEnd = Math.min(0.985, t + rng.range(0.22, 0.4));
        const gap = rng.range(0.03, 0.046) / busy;
        const reach = rng.range(0.16, 0.34);
        const lenN = noise1(rng);
        const tiltT = rng.range(-0.02, 0.03);
        while (t < gEnd) {
          const u0 = rng.range(0.95, 0.985);
          const u1 = u0 - reach * (0.8 + 0.5 * lenN(t * 7)) * (0.5 + t * 0.8);
          const pts: Pt[] = [];
          for (let j = 0; j <= 3; j++) {
            pts.push(surf.at(lerp(u0, u1, j / 3), t + (tiltT * j) / 3));
          }
          if (rng.next() > 0.06) hatch(ink, pts, rng);
          t += gap * rng.range(0.75, 1.3) * (1 + 0.4 * lenN(t * 3 + 9));
        }
        t += rng.range(0.03, 0.09);
      }
    } else if (mode === 'ball' || mode === 'ballMer') {
      // One or two courses of lines that follow the roundness in from the
      // shaded edge. Their length is set as drawn, six to fourteen units:
      // set round the ball they would be a third of that, lost against the
      // outline. They are flicks at the pen's full weight, so they tell on
      // madder and slate as well as on bone.
      const dark = sp.colour === 'madder' || sp.colour === 'slate';
      // Two courses at most where the plan asked for lines of this kind;
      // otherwise one short one.
      const brief = plan.capShade !== 'lat';
      const groups = brief ? 1 : 1 + rng.int(2);
      const lenN = noise1(rng);
      const slant = rng.range(-0.02, 0.05);
      let t = brief ? rng.range(0.42, 0.6) : rng.range(0.3, 0.44);
      for (let gi = 0; gi < groups && t < 0.9; gi++) {
        const gEnd = Math.min(
          0.92,
          t + (brief ? rng.range(0.2, 0.28) : rng.range(0.3, 0.46))
        );
        const gap = rng.range(0.034, 0.05);
        while (t < gEnd) {
          const halfW = dist(surf.at(-1, t), surf.at(1, t)) / 2 + 1e-6;
          const len =
            (9.5 + 3.5 * lenN(t * 9)) * (0.55 + 0.6 * Math.sin(Math.PI * t));
          const v0 = rng.range(0.95, 0.985);
          const v1 = v0 - len / halfW;
          const pts: Pt[] = [];
          for (let j = 0; j <= 3; j++) {
            const v = clamp(lerp(v0, v1, j / 3), -0.985, 0.985);
            pts.push(
              surf.at((Math.asin(v) * 2) / Math.PI, t + (slant * j) / 3)
            );
          }
          if (rng.next() > 0.08) {
            ink.fine.push(
              flick(
                pts,
                dark ? rng.range(0.9, 1.15) : rng.range(0.78, 1.02),
                rng
              )
            );
          }
          t += gap * rng.range(0.75, 1.3) * (1 + 0.4 * lenN(t * 3 + 9));
        }
        t += rng.range(0.04, 0.1);
      }
    }
    if (mode === 'ballMer') {
      // And where the plan asked for strokes that climb from the margin, a
      // plain button gets those as well: side by side under the shaded
      // flank, eight to fourteen units long as drawn, set out across the
      // ball as it is seen.
      const dark = sp.colour === 'madder' || sp.colour === 'slate';
      const lenN = noise1(rng);
      let v = rng.range(0.2, 0.4);
      while (v < 0.9) {
        const u = (Math.asin(v) * 2) / Math.PI;
        const t0 = rng.range(0.8, 0.86);
        const perT = dist(surf.at(u, t0 - 0.06), surf.at(u, t0)) / 0.06 + 1e-6;
        const len = (12 + 3.5 * lenN(v * 9)) * (0.7 + 0.4 * v);
        const lean = rng.range(-0.012, 0.012);
        const pts: Pt[] = [];
        for (let j = 0; j <= 3; j++) {
          pts.push(surf.at(u + (lean * j) / 3, t0 - ((len / perT) * j) / 3));
        }
        if (rng.next() > 0.08) {
          ink.fine.push(
            flick(pts, dark ? rng.range(0.9, 1.15) : rng.range(0.78, 1.02), rng)
          );
        }
        v += rng.range(0.045, 0.075) * (1 + 0.3 * lenN(v * 4 + 5));
      }
    } else if (mode === 'mer') {
      // Short strokes up from the margin, side by side round the flank.
      const lenN = noise1(rng);
      let u = rng.range(0.38, 0.56);
      while (u < 0.95) {
        const t0 = rng.range(0.955, 0.985);
        const len =
          (0.2 + 0.1 * lenN(u * 7)) * (0.55 + u * 0.5) * rng.range(0.85, 1.15);
        const du = rng.range(-0.012, 0.012);
        const pts: Pt[] = [];
        for (let j = 0; j <= 3; j++) {
          pts.push(surf.at(u + (du * j) / 3, t0 - (len * j) / 3));
        }
        if (rng.next() > 0.06) hatch(ink, pts, rng);
        u += (rng.range(0.03, 0.054) * (1 + 0.4 * lenN(u * 4 + 5))) / busy;
      }
    } else if (mode === 'stipple') {
      const count = Math.round(scale * 1.25 * busy);
      for (let i = 0; i < count; i++) {
        const u = clamp(0.97 - Math.abs(rng.gauss()) * 0.3, -0.2, 0.97);
        const t = Math.sqrt(rng.range(0.06, 1));
        at(ink.dots, rng.next() < 0.22 ? 1 : 0).push(surf.at(u, t));
      }
    }
    // Where the margin turns under: one loose cluster of short strokes.
    if (rng.next() < 0.45 && sp.marks !== 'scaly') {
      const uc = rng.range(-0.7, 0.6);
      const count = Math.round((3 + rng.int(3)) * busy);
      for (let i = 0; i < count; i++) {
        const u = uc + (i - count / 2) * rng.range(0.035, 0.06);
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
    if (mode === 'lat' || mode === 'mer') {
      // Lines running down into the cup on its dark side.
      const lenN = noise1(rng);
      let u = rng.range(0.14, 0.3);
      const uEnd = rng.range(0.8, 0.98);
      while (u < uEnd) {
        const t0 = rng.range(0.9, 0.96);
        const t1 = t0 - (0.22 + 0.12 * lenN(u * 6));
        const pts: Pt[] = [];
        for (let j = 0; j <= 3; j++) pts.push(surf.at(u, lerp(t0, t1, j / 3)));
        hatch(ink, pts, rng);
        u += rng.range(0.04, 0.07) / busy;
      }
    } else if (mode === 'stipple') {
      const count = Math.round(scale * 1.1 * busy);
      for (let i = 0; i < count; i++) {
        const u = clamp(0.55 + rng.gauss() * 0.22, 0.05, 1);
        const t = clamp(0.95 - Math.abs(rng.gauss()) * 0.25, 0.3, 0.95);
        at(ink.dots, rng.next() < 0.22 ? 1 : 0).push(surf.at(u, t));
      }
    }
    // The navel.
    const c = surf.at(0, 0);
    for (let i = 0; i < 2; i++) {
      const r0 = (2.2 + i * 2.4) * k;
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
      pts.push(surf.at(u + drift * s * s, 1 - depthT * s));
    }
    ink.main.push(flick(pts, rng.range(1.1, 1.6), rng, 0.08));
  }
};

/** Gills or pores between the margin and the stem. */
const paintUnderside = (
  p: Paint,
  ink: Ink,
  wash: Wash[],
  glaze: Wash[]
): void => {
  const { geo, rng, plan, k } = p;
  const { sp } = plan;
  const up = UNDER_PIG[sp.under];
  const dark = sp.under === 'dark gills';
  wash.push(washOf(p, geo.underArea, up.base, up.a1, 1.1, 0.3));
  const W = toWorld(geo.frame);
  const R = geo.R;
  // Dark gills are a near-black ground with light lines left in it; pale
  // gills are fine dark lines on cream. Pores are dots, never lines.
  const gill = (pts: readonly Pt[], heavy: boolean): void => {
    if (dark) {
      if (rng.next() < 0.62) ink.pale.push(polyD(pts, false));
      else ink.fine.push(flick(pts, rng.range(0.5, 0.75), rng, 0.2));
      return;
    }
    ink.fine.push(
      flick(
        pts,
        rng.range(0.5, 0.8) *
          (heavy ? 1.12 : 1) *
          (sp.cap === 'button' ? 1.3 : 1),
        rng,
        0.2
      )
    );
  };
  const poreDot = (q: Pt, heavy: boolean): void => {
    const big = heavy ? 0.5 : 0.16;
    at(ink.dots, rng.next() < big ? 2 : rng.next() < 0.6 ? 1 : 0).push(q);
  };

  if (sp.cap === 'funnel') {
    const D = plan.depth * k;
    const wl = geo.wallL;
    const wr = geo.wallR;
    // Shadow under the lip and down the right-hand wall: one flat glaze
    // whose edge wanders across the wall as it falls.
    const mid: Pt[] = [];
    const wander = noise1(rng);
    const qR = rng.range(0.6, 0.76);
    const q0 = rng.range(0.2, 0.5);
    for (let j = 0; j <= 12; j++) {
      const f = j / 12;
      mid.push(
        mix(
          along(wl, f).p,
          along(wr, f).p,
          clamp(
            lerp(q0, qR, smooth(f / 0.4)) + 0.16 * wander(f * 3.6),
            0.05,
            0.9
          )
        )
      );
    }
    glaze.push(
      glazeOf(p, [...mid, ...[...wr].reverse()], up.deep, up.a2, -0.5)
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
      const want = Math.round(clamp((R * D) / (10 * k * k), 70, 170));
      const got: Pt[] = [];
      let tries = 0;
      while (got.length < want && tries++ < want * 6) {
        const y = lerp(plan.e1 * R * 0.2, D * 1.04, Math.pow(rng.next(), 0.8));
        const yy = Math.min(y, D);
        const c = rng.range(0.04, 0.96);
        // Thinner towards the stem and on the lit side.
        if (rng.next() > lerp(1, 0.4, clamp(y / D))) continue;
        if (c < 0.4 && rng.next() < 0.3) continue;
        const q = W(pt(lerp(wallX(wl, yy), wallX(wr, yy), c), y));
        // Stay below the lip.
        const lip = along(geo.near, clamp(0.5 + (xOf(q) / R) * 0.5)).p;
        if (yOf(q) < yOf(lip) + 1.6) continue;
        if (got.some((g) => dist(g, q) < 2.5 * Math.sqrt(k))) continue;
        got.push(q);
        poreDot(q, c > 0.55);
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
        gill(pts, s > 0.55);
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
  const small = sp.cap === 'button';
  wash.push(
    washOf(p, band, up.deep, up.a2 * (small && !dark ? 0.55 : 1), 0.9, 0.1)
  );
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
  if (!small) glaze.push(glazeOf(p, rightEnd, up.deep, up.a2 * 0.8));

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
    const want = Math.round(clamp(area / (9.5 * k * k), 26, 170));
    const got: Pt[] = [];
    let tries = 0;
    while (got.length < want && tries++ < want * 6) {
      const a = rng.range(-Math.PI, Math.PI);
      const rho = Math.sqrt(rng.range(0.03, 0.93));
      // Thinner towards the stem and on the lit side.
      if (rng.next() > lerp(0.4, 1, rho)) continue;
      if (Math.cos(a) < -0.2 && rng.next() < 0.3) continue;
      const q = W(
        pt(
          rho * R * Math.cos(a),
          (a >= 0 ? e2 : plan.e1) * R * rho * Math.sin(a)
        )
      );
      if (got.some((g) => dist(g, q) < 2.4 * Math.sqrt(k))) continue;
      got.push(q);
      poreDot(q, Math.cos(a) > 0.2);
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

  const count = Math.round(clamp((R / k) * rng.range(0.66, 0.8), 22, 62));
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
    gill(quadPts(s, m, e, Math.max(2, Math.round(len / 7))), Math.cos(a) > 0.3);
  }
};

const paintCapLines = (p: Paint, ink: Ink): void => {
  const { geo, rng, plan } = p;
  if (plan.sp.cap === 'funnel') {
    // Front lip heavy, back rim lighter; the lip has thickness.
    ink.main.push(
      contour(geo.near, {
        rng,
        w: 1.15,
        side: 1,
        shade: 0.6,
        run: [44, 100],
        gap: 0.3,
      }),
      contour(geo.far, {
        rng,
        w: 0.9,
        side: 1,
        shade: 0.9,
        run: [36, 84],
        gap: 0.8,
      })
    );
    if (rng.next() < 0.6) {
      ink.fine.push(
        restate(geo.near, rng, 1, {
          off: rng.range(1.4, 2.2),
          from: rng.range(0.08, 0.3),
          to: rng.range(0.6, 0.94),
          w: 0.55,
        })
      );
    }
    return;
  }
  // One committed line round the cap, lifting only where the light strikes.
  ink.main.push(
    contour(extend(geo.outline, rng.range(0, 0.5), rng.range(0, 0.5)), {
      rng,
      w: 1.15,
      side: -1,
      shade: 1,
      run: [48, 120],
      gap: 0.8,
    })
  );
  if (plan.restate === 1) {
    ink.fine.push(
      restate(geo.outline, rng, 1, {
        from: rng.range(0.55, 0.68),
        to: rng.range(0.8, 0.94),
        off: rng.range(0.7, 1.1),
        w: 0.5,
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
      run: [26, 66],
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
    // First wash: a ragged edge with pigment pooled along it, and inside it
    // the colour lies a little thinner in streaks, as a loaded brush leaves
    // it. The streaks have soft limits and stay within a fifth of the tone.
    `<filter id="${uid}w" ${region}>` +
    `<feTurbulence type="fractalNoise" baseFrequency=".03" numOctaves="3" seed="${s1}" result="n"/>` +
    `<feDisplacementMap in="SourceGraphic" in2="n" scale="5" xChannelSelector="R" yChannelSelector="G" result="d"/>` +
    `<feGaussianBlur in="d" stdDeviation="1.7" result="b"/>` +
    `<feComposite in="d" in2="b" operator="arithmetic" k2="1" k3="-1" result="e"/>` +
    `<feTurbulence type="fractalNoise" baseFrequency=".016 .03" numOctaves="2" seed="${s2}" result="g"/>` +
    `<feColorMatrix in="g" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 .7 0 0 0 .56" result="m"/>` +
    `<feComposite in="d" in2="m" operator="in" result="c"/>` +
    `<feComposite in="e" in2="c" operator="arithmetic" k2="1.5" k3="1"/>` +
    `</filter>` +
    // Glaze: a second colour over the dry first one. Where the brush was
    // wet its edge is lost, where it had run dry the edge is found again
    // with a tide line; the density wanders a little inside. Nothing is
    // blurred by more than a couple of units.
    `<filter id="${uid}g" ${region}>` +
    `<feTurbulence type="fractalNoise" baseFrequency=".04" numOctaves="3" seed="${s2}" result="n"/>` +
    `<feDisplacementMap in="SourceGraphic" in2="n" scale="7" xChannelSelector="G" yChannelSelector="B" result="d"/>` +
    `<feMorphology in="d" operator="erode" radius="1.5" result="r"/>` +
    `<feGaussianBlur in="r" stdDeviation="1.5" result="b"/>` +
    `<feComposite in="d" in2="b" operator="arithmetic" k2="1" k3="-1" result="e"/>` +
    `<feComposite in="d" in2="e" operator="arithmetic" k2=".84" k3=".5" result="t"/>` +
    `<feTurbulence type="fractalNoise" baseFrequency=".016 .03" numOctaves="2" seed="${s1}" result="g"/>` +
    `<feColorMatrix in="g" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 5 0 0 0 -1.8" result="m"/>` +
    `<feComposite in="t" in2="m" operator="in" result="tc"/>` +
    `<feComposite in="b" in2="m" operator="out" result="bs"/>` +
    `<feComposite in="tc" in2="bs" operator="arithmetic" k2="1" k3="1" result="x"/>` +
    `<feColorMatrix in="g" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 .8 0 0 .54" result="q"/>` +
    `<feComposite in="x" in2="q" operator="in"/>` +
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

const washPaths = (shapes: readonly Wash[], uid: string): string =>
  shapes
    .map(
      (s) =>
        `<path fill="${s.fill}" fill-opacity="${s.o.toFixed(2)}"${
          s.clip ? ` clip-path="url(#${uid}c)"` : ''
        } d="${s.d}"/>`
    )
    .join('');

const emit = (uid: string, layers: readonly Layer[]): string =>
  layers
    .map((layer) => {
      if (layer.kind === 'occ') return `<path fill="#fff" d="${layer.d}"/>`;
      if (layer.kind === 'wash' || layer.kind === 'glaze') {
        if (layer.shapes.length === 0) return '';
        const f = layer.kind === 'wash' ? 'w' : 'g';
        return `<g filter="url(#${uid}${f})">${washPaths(layer.shapes, uid)}</g>`;
      }
      const { lift, pale, main, fine, hairA, hairB, dots } = layer.ink;
      const widths = ['.9', '1.35', '1.9'];
      const line = (w: string, d: string, extra = ''): string =>
        d === ''
          ? ''
          : `<path fill="none" stroke="${INK}" stroke-linecap="round" stroke-linejoin="round" stroke-width="${w}"${extra} d="${d}"/>`;
      return (
        `<g filter="url(#${uid}i)" fill="${INK}">` +
        washPaths(lift, uid) +
        (pale.length
          ? `<path fill="none" stroke="#f4ead2" stroke-opacity=".62" stroke-linecap="round" stroke-width=".85" d="${pale.join('')}"/>`
          : '') +
        `<path d="${main.join('')}"/>` +
        (fine.length ? `<path fill-opacity=".8" d="${fine.join('')}"/>` : '') +
        line('.5', hairA.join('')) +
        line('.8', hairB.join('')) +
        dots.map((list, i) => line(at(widths, i), dotsD(list))).join('') +
        `</g>`
      );
    })
    .join('');

const mergeInk = (into: Ink, from: Ink): void => {
  into.lift.push(...from.lift);
  into.pale.push(...from.pale);
  into.main.push(...from.main);
  into.fine.push(...from.fine);
  into.hairA.push(...from.hairA);
  into.hairB.push(...from.hairB);
  from.dots.forEach((list, i) => at(into.dots, i).push(...list));
};

// --- public --------------------------------------------------------------------

/**
 * Where a drawing's cap is, in the 200 by 240 box of the SVG as written
 * (mirroring applied), so a page can bite the rim and sprout the crown
 * without guessing. `bites` are three points on the cap's outline along its
 * right shoulder (the first at the rim), each to be the centre of a bite of
 * radius `r`; `top` is the crown.
 */
export type SpecimenShape = {
  bites: { x: number; y: number }[];
  r: number;
  top: { x: number; y: number };
  /** The cap's outline as a box, in the drawing's 200 by 240 units. */
  cap: { x0: number; y0: number; x1: number; y1: number };
};

/** One drawing: the SVG text and where its cap is. */
export type Specimen = { svg: string; shape: SpecimenShape };

/** The drawing and its shape in one run of the generator. */
export const specimen = (id: number, opts?: { uid?: string }): Specimen => {
  const plan = makePlan(id);
  // A minority are lit from the right: the same drawing, written mirrored.
  setMirror(plan.mirror);
  try {
    return draw(plan, opts?.uid ?? `pe${id}`);
  } finally {
    setMirror(false);
  }
};

/**
 * How a species' cap will be drawn, from its plan alone (no drawing is
 * made, so it costs next to nothing): its radius and height, how far it
 * tilts and skews, the stem's lean, and whether the drawing is mirrored.
 * Two species with close looks read as the same mushroom.
 */
export const capLook = (id: number): readonly number[] => {
  const plan = makePlan(id);
  return [
    plan.R,
    plan.H,
    plan.tilt * 100,
    plan.skew * 100,
    plan.lean * 100,
    plan.mirror ? 40 : 0,
  ];
};

export const specimenSvg = (id: number, opts?: { uid?: string }): string =>
  specimen(id, opts).svg;

const shapeOf = (plan: Plan, capArea: readonly Pt[]): SpecimenShape => {
  const pts = capArea.map((q) => pt(plan.mirror ? 200 - q.x : q.x, q.y));
  const n = pts.length;
  const box = bounds(pts);
  const c = pt((box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2);
  const r = clamp((box.x1 - box.x0) * 0.13, 9, 20);
  // The first bite is at the rim: the outermost point a little above level
  // on the right.
  const want = (10 * Math.PI) / 180;
  let start = 0;
  let bestScore = -Infinity;
  for (let i = 0; i < n; i++) {
    const q = at(pts, i);
    const angle = Math.atan2(c.y - q.y, q.x - c.x);
    const score = dist(q, c) - Math.abs(angle - want) * 60;
    if (score > bestScore) {
      bestScore = score;
      start = i;
    }
  }
  // The next two follow it up the outline, each about a bite further on.
  const ahead = at(pts, (start + 1) % n);
  const behind = at(pts, (start - 1 + n) % n);
  const step = ahead.y < behind.y ? 1 : -1;
  const bites: { x: number; y: number }[] = [at(pts, start)];
  let walked = 0;
  let i = start;
  for (let guard = 0; guard < n && bites.length < 3; guard++) {
    const next = (i + step + n) % n;
    walked += dist(at(pts, i), at(pts, next));
    i = next;
    if (walked >= r * 1.25 * bites.length) bites.push(at(pts, i));
  }
  while (bites.length < 3) bites.push(at(pts, start));
  let top = at(pts, 0);
  for (const q of pts) if (q.y < top.y) top = q;
  return {
    bites: bites.map((q) => ({ x: q.x, y: q.y })),
    r,
    top: { x: top.x, y: top.y },
    cap: { x0: box.x0, y0: box.y0, x1: box.x1, y1: box.y1 },
  };
};

const draw = (plan: Plan, uid: string): Specimen => {
  const { id } = plan;
  const { sp } = plan;
  const fit = makeRng(`plate:${id}:fit`);

  // Measure at unit scale, then scale and place so the specimen fills the box.
  const probe = bounds(geoPoints(buildGeo(plan, 1, pt(0, 0)), 1));
  const k =
    clamp(
      Math.min(178 / (probe.x1 - probe.x0), 206 / (probe.y1 - probe.y0)),
      0.84,
      1.3
    ) * fit.range(0.94, 1);
  const sized = bounds(geoPoints(buildGeo(plan, k, pt(0, 0)), k));
  const cx = (sized.x0 + sized.x1) / 2;
  const slack = Math.max(0, (178 - (sized.x1 - sized.x0)) / 2);
  const wantX = 100 - cx + fit.range(-1, 1) * Math.min(slack, 5);
  const base = pt(
    clamp(wantX, 11 - sized.x0, Math.max(11 - sized.x0, 189 - sized.x1)),
    227 - sized.y1
  );
  const geo = buildGeo(plan, k, base);
  const box = bounds(geoPoints(geo, k));
  const capBox = bounds(geo.capArea);

  const mis = fit.range(0, Math.PI * 2);
  const misLen = fit.range(0.7, 1.5);
  const p: Paint = {
    plan,
    geo,
    k,
    rng: makeRng(`plate:${id}:paint`),
    off: pt(Math.cos(mis) * misLen, Math.sin(mis) * misLen),
    scale: clamp(
      Math.sqrt((capBox.x1 - capBox.x0) * (capBox.y1 - capBox.y0)) * 0.72,
      24,
      62
    ),
  };
  const pig = PIGMENT[sp.colour];
  const layers: Layer[] = [];
  // The skirt on a stout stem is opaque: the stem's wash and glaze are
  // lifted from under it (a hair inside its edge, so no rim of bare paper
  // is left where the wash wanders) and it is painted on the clean paper.
  const skirt = sp.stem === 'stout' && geo.ring !== null;
  const skirtLayers = (ringWash: Wash[], ringGlaze: Wash[]): Layer[] =>
    skirt && geo.ring
      ? [
          {
            kind: 'occ',
            d: washD(geo.ring.area, makeRng(`plate:${id}:skirt`), {
              loose: 0.3,
              inset: 1.1,
              dx: p.off.x,
              dy: p.off.y,
            }),
          },
          { kind: 'wash', shapes: ringWash },
          { kind: 'glaze', shapes: ringGlaze },
        ]
      : [];

  if (sp.cap === 'funnel') {
    const wash: Wash[] = [];
    const glaze: Wash[] = [];
    const ink = newInk();
    paintGround(p, ink, wash, glaze);
    paintStem(p, ink, wash, glaze);
    paintUnderside(p, ink, wash, glaze);
    // Walls, drawn through into the stem.
    ink.main.push(
      contour(geo.wallL, {
        rng: p.rng,
        w: 1,
        side: 1,
        shade: 0.8,
        run: [40, 96],
        gap: 0.5,
      }),
      contour(geo.wallR, {
        rng: p.rng,
        w: 1.2,
        side: -1,
        shade: 0.8,
        run: [40, 96],
        gap: 0.3,
      })
    );
    const ringWash: Wash[] = [];
    const ringGlaze: Wash[] = [];
    paintRing(p, ink, skirt ? ringWash : wash, skirt ? ringGlaze : glaze);
    const capWash: Wash[] = [];
    const capGlaze: Wash[] = [];
    const capInk = newInk();
    capWashes(p, capWash, capGlaze, pig);
    paintSurface(p, capInk, capWash, pig);
    paintCapLines(p, capInk);
    layers.push(
      { kind: 'wash', shapes: wash },
      { kind: 'glaze', shapes: glaze },
      ...skirtLayers(ringWash, ringGlaze),
      { kind: 'ink', ink },
      { kind: 'occ', d: polyD(geo.capArea, true) },
      { kind: 'wash', shapes: capWash },
      { kind: 'glaze', shapes: capGlaze },
      { kind: 'ink', ink: capInk }
    );
  } else {
    const under: Wash[] = [];
    const underGlaze: Wash[] = [];
    const underInk = newInk();
    const groundInk = newInk();
    paintGround(p, groundInk, under, underGlaze);
    paintUnderside(p, underInk, under, underGlaze);
    underInk.main.push(
      contour(geo.far, {
        rng: p.rng,
        w: 0.95,
        side: 1,
        shade: 0.7,
        run: [36, 90],
        gap: 0.4,
      })
    );
    const wash: Wash[] = [];
    const glaze: Wash[] = [];
    const ink = newInk();
    paintStem(p, ink, wash, glaze);
    // With a skirt, the stem is finished first and the skirt and the cap
    // are painted after it; otherwise all three go down together.
    const wash2: Wash[] = skirt ? [] : wash;
    const glaze2: Wash[] = skirt ? [] : glaze;
    paintRing(p, ink, wash2, glaze2);
    capWashes(p, wash2, glaze2, pig);
    paintSurface(p, ink, wash2, pig);
    paintCapLines(p, ink);
    mergeInk(ink, groundInk);
    // The stem stands in front of the far gills.
    const stemBody = [...geo.stem.left, ...[...geo.stem.right].reverse()];
    layers.push(
      { kind: 'wash', shapes: under },
      { kind: 'glaze', shapes: underGlaze },
      { kind: 'ink', ink: underInk },
      { kind: 'occ', d: polyD(stemBody, true) },
      { kind: 'wash', shapes: wash },
      { kind: 'glaze', shapes: glaze },
      ...skirtLayers(wash2, glaze2),
      { kind: 'ink', ink }
    );
  }

  const pad = 7;
  const x = Math.max(0, box.x0 - pad);
  const y = Math.max(0, box.y0 - pad);
  const w = Math.min(200, box.x1 + pad) - x;
  const region = {
    x: plan.mirror ? 200 - x - w : x,
    y,
    w,
    h: Math.min(240, box.y1 + pad + 4) - y,
  };
  // The edge of the cap as the brush kept to it: bands that run out over the
  // margin are cut here. Only written where something is cut by it.
  const clipped = layers.some(
    (layer) =>
      (layer.kind === 'wash' || layer.kind === 'glaze') &&
      layer.shapes.some((s) => s.clip === true)
  );
  const capClip = clipped
    ? `<clipPath id="${uid}c"><path d="${washD(
        geo.capArea,
        makeRng(`plate:${id}:clip`),
        { loose: 0.5, inset: 0.45, dx: p.off.x, dy: p.off.y }
      )}"/></clipPath>`
    : '';
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 240">` +
    `<defs>${filters(uid, id * 7919 + 13, region)}${capClip}</defs>` +
    emit(uid, layers) +
    `</svg>`;
  return { svg, shape: shapeOf(plan, geo.capArea) };
};

/** Wove paper: a fine tooth and a slow unevenness, no laid lines. Tiles at 240px. */
export const paperTileSvg = (): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240">` +
  `<filter id="pf" x="0" y="0" width="100%" height="100%">` +
  `<feTurbulence type="fractalNoise" baseFrequency=".7" numOctaves="3" seed="11" stitchTiles="stitch"/>` +
  `<feColorMatrix type="matrix" values="0 0 0 0 .4 0 0 0 0 .3 0 0 0 0 .17 0 0 0 .27 -.095"/>` +
  `</filter>` +
  `<filter id="pg" x="0" y="0" width="100%" height="100%">` +
  `<feTurbulence type="fractalNoise" baseFrequency=".0125" numOctaves="2" seed="5" stitchTiles="stitch"/>` +
  `<feColorMatrix type="matrix" values="0 0 0 0 .42 0 0 0 0 .32 0 0 0 0 .18 0 0 0 .16 -.06"/>` +
  `</filter>` +
  `<rect width="240" height="240" filter="url(#pf)"/>` +
  `<rect width="240" height="240" filter="url(#pg)"/>` +
  `</svg>`;
