// Seeded randomness keyed by the installation's secret salt. Internal.
//
// Every random choice in the engine (the hidden rule, the seeds, a hand) draws
// from its own stream, seeded by HMAC-SHA256(salt, purpose). The source is
// public, so the salt is the only secret. Each purpose has an unrelated seed,
// so working out one stream tells nothing about another.
//
// The generator is sfc32 seeded with 128 bits of the digest. The shared
// mulberry32 (src/shared/prng.ts) has 32 bits of state, and a stream whose
// output is public (the seed tastings, a player's own hand) could then be
// found by trying all 2^32 states offline, which narrows the hidden rule.
// With 128 bits there is nothing to try.

import { createHmac } from 'node:crypto';
import type { Rng } from '../../shared/prng.ts';

/**
 * Shortest salt the engine accepts. An empty or guessable salt would make
 * every rule computable from the public source, so a missing one must fail
 * loudly rather than quietly read as ''. Generate it once per installation
 * with randomBytes(32).toString('hex') (64 characters) and store it with a
 * set-if-absent.
 */
export const MIN_SALT_LENGTH = 32;

export const checkSalt = (salt: unknown): void => {
  if (typeof salt !== 'string' || salt.length < MIN_SALT_LENGTH) {
    throw new RangeError(
      `salt must be a secret string of at least ${MIN_SALT_LENGTH} characters`
    );
  }
};

// sfc32 (Chris Doty-Humphrey's Small Fast Counting generator): 96 bits of
// chaotic state plus a 32-bit counter.
const sfc32 = (seed: readonly [number, number, number, number]): Rng => {
  let [a, b, c, d] = seed;
  const next = (): number => {
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
  // Let the seed words mix before the first value is used.
  for (let i = 0; i < 15; i++) next();
  const int = (n: number): number => Math.floor(next() * n);
  const range = (lo: number, hi: number): number => lo + next() * (hi - lo);
  const gauss = (): number => {
    const u = Math.max(next(), 1e-9);
    const v = next();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  return { next, int, range, gauss };
};

/** The stream for one purpose. Throws RangeError on a missing or short salt. */
export const keyedRng = (
  salt: string,
  ...purpose: readonly (string | number)[]
): Rng => {
  checkSalt(salt);
  // Joined with NUL so that (1, 12) and (11, 2) are different purposes.
  const digest = createHmac('sha256', salt)
    .update(purpose.join('\u0000'))
    .digest();
  return sfc32([
    digest.readUInt32BE(0),
    digest.readUInt32BE(4),
    digest.readUInt32BE(8),
    digest.readUInt32BE(12),
  ]);
};

/**
 * A salt of its own for one purpose, derived from the installation's:
 * HMAC-SHA256(salt, purpose) as 64 hex characters. Everything keyed by it is
 * unrelated to everything keyed by the salt itself.
 */
export const derivedSalt = (salt: string, purpose: string): string => {
  checkSalt(salt);
  return createHmac('sha256', salt).update(purpose).digest('hex');
};

/** One uniformly chosen element. */
export const pickOne = <T>(rng: Rng, items: readonly T[]): T => {
  const item = items[rng.int(items.length)];
  if (item === undefined) throw new RangeError('cannot pick from nothing');
  return item;
};

/** A shuffled copy (Fisher-Yates). */
export const shuffled = <T>(rng: Rng, items: readonly T[]): T[] => {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    const a = out[i];
    const b = out[j];
    if (a !== undefined && b !== undefined) {
      out[i] = b;
      out[j] = a;
    }
  }
  return out;
};
