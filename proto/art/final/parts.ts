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
    // a closed globe, fuller on the left, margin tucked right under
    'M-1,0 C-1.5,-0.1 -1.74,-0.86 -1.62,-1.56 C-1.46,-2.5 -0.62,-2.96 0.05,-2.95 C0.8,-2.94 1.5,-2.44 1.6,-1.5 C1.67,-0.84 1.45,-0.13 1,0',
    // a little taller, the crown leaning right
    'M-1,0 C-1.48,-0.13 -1.68,-0.92 -1.55,-1.66 C-1.4,-2.6 -0.68,-3.14 -0.02,-3.16 C0.66,-3.17 1.36,-2.66 1.52,-1.7 C1.62,-0.94 1.43,-0.15 1,0',
    // a ball sat low: widest below the middle, blunt crown
    'M-1,0 C-1.56,-0.08 -1.78,-0.76 -1.66,-1.4 C-1.52,-2.2 -0.9,-2.78 -0.12,-2.84 C0.72,-2.9 1.48,-2.36 1.62,-1.5 C1.71,-0.86 1.46,-0.14 1,0',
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
    // a plane with a broad low boss; the centre is the highest point
    'M-1,0 C-1,-0.34 -0.82,-0.6 -0.46,-0.72 C-0.3,-0.78 -0.18,-1 0.02,-1 C0.2,-1 0.3,-0.8 0.46,-0.73 C0.8,-0.6 1.01,-0.3 1,0',
    // a pancake: a long low arch, never dished
    'M-1,0 C-1.03,-0.46 -0.86,-0.78 -0.5,-0.9 C-0.3,-0.96 -0.14,-1 0.04,-1 C0.24,-1 0.42,-0.95 0.6,-0.87 C0.9,-0.74 1.04,-0.42 1,0',
    // low and lopsided, thick on the right, crown a little right of centre
    'M-1,0 C-0.97,-0.34 -0.7,-0.7 -0.3,-0.88 C-0.1,-0.97 0.14,-1.02 0.36,-0.94 C0.72,-0.8 1.03,-0.36 1,0',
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
  // trumpet: long concave sweep that runs into the stem
  ['M0,0 C0.3,0.05 0.86,0.3 1,1', 'M0,0 C0.36,0.09 0.9,0.36 1,1'],
  // an S: stands out under the lip, tucks in, then falls
  [
    'M0,0 C0.12,0.2 0.52,0.2 0.7,0.48 C0.84,0.68 0.96,0.8 1,1',
    'M0,0 C0.16,0.16 0.6,0.26 0.76,0.52 C0.88,0.7 0.97,0.84 1,1',
  ],
  // a vase: full shoulder, then pinched in
  [
    'M0,0 C0.04,0.3 0.5,0.48 0.8,0.64 C0.93,0.72 0.98,0.86 1,1',
    'M0,0 C0.08,0.26 0.58,0.44 0.84,0.62 C0.95,0.72 0.99,0.88 1,1',
  ],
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
    // swollen foot, easing in upward
    [
      [0, 23],
      [0.09, 28],
      [0.32, 22],
      [0.7, 17.5],
      [1, 15.5],
    ],
    // a club: narrow under the cap, broad rounded base
    [
      [0, 21],
      [0.09, 29],
      [0.26, 26],
      [0.6, 18],
      [1, 14],
    ],
    // rooting: a spindle, widest above the middle, drawn out into the ground
    [
      [0, 9],
      [0.12, 13],
      [0.38, 19.5],
      [0.64, 21.5],
      [1, 16],
    ],
    // a bulb with a shoulder, then nearly a cylinder
    [
      [0, 21],
      [0.06, 27.5],
      [0.15, 26.5],
      [0.25, 19.5],
      [0.6, 17.5],
      [1, 16.5],
    ],
    // a belly in the middle, drawn in at the foot
    [
      [0, 13.5],
      [0.2, 21],
      [0.42, 23],
      [0.75, 18],
      [1, 15],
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
 * length. The crooked ones are an elbow at the ground, an S, a nodding head
 * and a knee half way up.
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
    'M0,0 C0,-0.2 -0.04,-0.36 0.07,-0.47 C0.22,-0.6 0.3,-0.72 0.26,-1',
  ],
} as const;
