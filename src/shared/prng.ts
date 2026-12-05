// Small deterministic PRNG helpers. No Math.random anywhere in game logic or art:
// the same seed must give the same day, hand and drawing on every device.

/** FNV-1a over a string, folded to an unsigned 32-bit integer. */
export const hashString = (text: string): number => {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
};

export type Rng = {
  /** Uniform float in [0, 1). */
  next: () => number;
  /** Uniform integer in [0, n). */
  int: (n: number) => number;
  /** Uniform float in [lo, hi). */
  range: (lo: number, hi: number) => number;
  /** Roughly normal, mean 0, standard deviation 1. */
  gauss: () => number;
};

/** mulberry32. Seed with a number or any string. */
export const makeRng = (seed: number | string): Rng => {
  let a = (typeof seed === 'string' ? hashString(seed) : seed) >>> 0;
  const next = (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n: number): number => Math.floor(next() * n);
  const range = (lo: number, hi: number): number => lo + next() * (hi - lo);
  const gauss = (): number => {
    const u = Math.max(next(), 1e-9);
    const v = next();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  return { next, int, range, gauss };
};
