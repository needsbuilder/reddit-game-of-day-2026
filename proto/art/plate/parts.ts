// Hand-authored parts. Every outline here was drawn as cubic curves in a
// normalised box and is deliberately lopsided: the left and right halves of a
// cap are different curves, not a mirrored one.
//
// Caps seen from slightly below (button, dome, flat, bell):
//   x runs -1 (left margin tip) .. 1 (right margin tip), y is 0 at the margin
//   and negative upward. Dome, flat and bell are drawn to height 1 and scaled
//   by the cap height; the button is drawn in margin radii because it is wider
//   above its margin than at it.
//
// Funnel walls: unit box from the margin tip (0,0) to where the wall becomes
// the stem (1,1); x is how far in from the tip, y how far down.

export const CAP_OUTLINES = {
  button: [
    // a globe, a touch fuller on the left
    'M-1,0 C-1.44,-0.3 -1.52,-1.05 -1.04,-1.5 C-0.6,-1.9 0.55,-1.93 1,-1.52 C1.48,-1.08 1.4,-0.32 1,0',
    // squat, heavy below the middle, flattened crown
    'M-1,0 C-1.5,-0.2 -1.6,-0.85 -1.22,-1.3 C-0.86,-1.7 0.7,-1.76 1.16,-1.33 C1.58,-0.9 1.5,-0.24 1,0',
    // a taller egg with a narrower crown leaning right
    'M-1,0 C-1.38,-0.35 -1.36,-1.2 -0.9,-1.7 C-0.52,-2.1 0.46,-2.12 0.9,-1.72 C1.36,-1.26 1.42,-0.42 1,0',
  ],
  dome: [
    // plain hemisphere, left shoulder higher
    'M-1,0 C-1.04,-0.44 -0.7,-0.97 -0.04,-1 C0.6,-1.02 0.99,-0.52 1,0',
    // a bun: rolled margins, broad low crown
    'M-1,0 C-1.09,-0.3 -0.93,-0.72 -0.55,-0.9 C-0.28,-1.02 0.3,-1.03 0.58,-0.88 C0.94,-0.7 1.08,-0.28 1,0',
    // parabolic with the hint of an umbo set left of centre
    'M-1,0 C-0.99,-0.38 -0.66,-0.76 -0.26,-0.93 C-0.14,-0.99 0.02,-1.03 0.14,-0.97 C0.64,-0.76 1.01,-0.4 1,0',
  ],
  flat: [
    // a plane with a low central boss
    'M-1,0 C-1,-0.34 -0.8,-0.62 -0.44,-0.7 C-0.28,-0.74 -0.17,-1 0.02,-1 C0.2,-1 0.3,-0.74 0.46,-0.69 C0.8,-0.6 1.01,-0.3 1,0',
    // a pancake, crown very slightly dished
    'M-1,0 C-1.03,-0.5 -0.87,-0.92 -0.5,-0.98 C-0.22,-1.02 -0.1,-0.86 0.06,-0.86 C0.2,-0.86 0.34,-1 0.6,-0.95 C0.9,-0.88 1.04,-0.45 1,0',
    // low and lopsided, thick on the right
    'M-1,0 C-0.97,-0.34 -0.7,-0.74 -0.3,-0.9 C0,-1.02 0.35,-1 0.62,-0.84 C0.87,-0.68 1.03,-0.36 1,0',
  ],
  bell: [
    // campanulate: round crown, flared lip
    'M-1,0 C-0.74,-0.06 -0.64,-0.2 -0.58,-0.42 C-0.5,-0.78 -0.34,-1 0,-1 C0.36,-1 0.5,-0.76 0.6,-0.4 C0.66,-0.2 0.76,-0.05 1,0',
    // witch-hat with a nipple
    'M-1,0 C-0.8,-0.08 -0.62,-0.22 -0.5,-0.45 C-0.36,-0.7 -0.2,-0.84 -0.1,-0.9 C-0.06,-0.96 -0.03,-1 0.02,-1 C0.07,-1 0.08,-0.95 0.12,-0.9 C0.24,-0.8 0.42,-0.66 0.54,-0.42 C0.64,-0.22 0.8,-0.06 1,0',
    // thimble: straight sides, short lip
    'M-1,0 C-0.82,-0.04 -0.74,-0.12 -0.7,-0.3 C-0.64,-0.62 -0.5,-0.95 -0.05,-1 C0.42,-1.02 0.6,-0.66 0.68,-0.32 C0.73,-0.12 0.84,-0.03 1,0',
  ],
} as const;

/** [left wall, right wall] for each funnel construction. */
export const FUNNEL_WALLS = [
  // trumpet: long concave sweep
  ['M0,0 C0.34,0.08 0.8,0.42 1,1', 'M0,0 C0.4,0.12 0.84,0.5 1,1'],
  // cone: nearly straight
  ['M0,0 C0.3,0.26 0.72,0.62 1,1', 'M0,0 C0.26,0.3 0.68,0.7 1,1'],
  // goblet: stands out, then pinches in
  ['M0,0 C0.08,0.36 0.56,0.72 1,1', 'M0,0 C0.12,0.3 0.66,0.66 1,1'],
] as const;

/**
 * Stem half-width profiles as [t, halfWidth] keys, t = 0 at the ground and 1
 * under the cap, widths in drawing units before scaling.
 */
export const STEM_PROFILES: Record<
  'slender' | 'stout' | 'crooked',
  readonly (readonly (readonly [number, number])[])[]
> = {
  slender: [
    [
      [0, 7.6],
      [0.1, 6.4],
      [0.3, 5.3],
      [0.7, 4.9],
      [1, 5.2],
    ],
    [
      [0, 8.4],
      [0.05, 10.4],
      [0.13, 7.2],
      [0.3, 5.5],
      [0.8, 5],
      [1, 5.6],
    ],
    [
      [0, 4.6],
      [0.12, 6.2],
      [0.4, 5.6],
      [0.8, 4.8],
      [1, 5],
    ],
  ],
  stout: [
    [
      [0, 23],
      [0.1, 26],
      [0.35, 21],
      [0.7, 17],
      [1, 15],
    ],
    [
      [0, 17],
      [0.2, 22],
      [0.4, 23.5],
      [0.75, 18],
      [1, 14.5],
    ],
    [
      [0, 24],
      [0.07, 28.5],
      [0.18, 22],
      [0.3, 18],
      [0.7, 16.5],
      [1, 15.5],
    ],
  ],
  crooked: [
    [
      [0, 9.6],
      [0.15, 8],
      [0.5, 7.2],
      [1, 6.8],
    ],
    [
      [0, 8],
      [0.1, 9.4],
      [0.3, 7.6],
      [0.7, 7],
      [1, 7.4],
    ],
    [
      [0, 10.2],
      [0.2, 7.8],
      [0.6, 7.4],
      [1, 7],
    ],
  ],
};

/**
 * Stem centre lines, base (0,0) to cap (dx,-1) with x in units of the stem
 * length. The crooked ones are an elbow at the ground, an S and a nodding head.
 */
export const STEM_LINES = {
  straight: [
    'M0,0 C0.03,-0.35 -0.02,-0.7 0.02,-1',
    'M0,0 C-0.04,-0.3 0.05,-0.62 0.04,-1',
    'M0,0 C0.05,-0.4 0.06,-0.75 -0.03,-1',
  ],
  crooked: [
    'M0,0 C0.1,-0.14 0.34,-0.2 0.34,-0.44 C0.34,-0.64 0.3,-0.82 0.3,-1',
    'M0,0 C0.36,-0.3 -0.32,-0.66 0.05,-1',
    'M0,0 C-0.14,-0.3 -0.17,-0.66 0.26,-0.95',
  ],
} as const;

/**
 * Ring skirts. Each edge runs from the stem (0,0) outward to (1, about 1);
 * the hem runs from the left edge's foot to the right edge's foot with x in
 * -1..1 across the whole skirt.
 */
export const RINGS = [
  {
    // a full skirt
    left: 'M0,0 C0.04,0.36 0.3,0.72 1,0.9',
    right: 'M0,0 C0.1,0.32 0.42,0.74 1,1',
    hem: 'M-1,0.9 C-0.6,1.16 -0.3,1 0,1.12 C0.3,1.22 0.65,1.1 1,1',
  },
  {
    // a short thick collar
    left: 'M0,0 C0.3,0.1 0.7,0.3 1,0.7',
    right: 'M0,0 C0.35,0.15 0.75,0.42 1,0.8',
    hem: 'M-1,0.7 C-0.5,1 0.4,1.08 1,0.8',
  },
  {
    // torn, longer on the left
    left: 'M0,0 C0.05,0.4 0.4,0.8 0.8,1',
    right: 'M0,0 C0.25,0.2 0.8,0.35 1,0.6',
    hem: 'M-0.8,1 C-0.5,1.26 -0.25,0.9 0,1.05 C0.2,1.15 0.4,0.8 0.6,0.9 C0.75,0.95 0.9,0.76 1,0.6',
  },
] as const;
