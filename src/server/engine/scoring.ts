// What a bite and a call are worth. Server-only: both depend on how many
// theories are standing, which the client is told only as a count.

import { killVotes } from './theories.ts';
import type { Standing } from './theories.ts';

/** Binary entropy in bits. 0 at p = 0 and p = 1, 1 at p = 0.5. */
export const binaryEntropy = (p: number): number => {
  if (p <= 0 || p >= 1) return 0;
  return -(p * Math.log2(p) + (1 - p) * Math.log2(1 - p));
};

/** 1..5 from the share of standing theories that say "deadly". */
export const payForShare = (p: number): number =>
  1 + Math.round(4 * binaryEntropy(p));

/**
 * What surviving this species pays right now: 1 + round(4 x H(p)), p being the
 * share of standing theories that kill it. A mushroom everyone already agrees
 * on (either way) pays 1; one the theories split evenly on pays 5. The number
 * is safe to show (as ink dots); the direction is not.
 */
export const eatPay = (speciesId: number, standing: Standing): number => {
  if (standing.count === 0) return 1;
  return payForShare(killVotes(standing, speciesId) / standing.count);
};

/** What a correct call pays: 5 + 3 x ceil(log2(theories standing)). */
export const callPay = (standing: number): number => {
  // Integer ceil(log2): the number of halvings needed to get down to one.
  let halvings = 0;
  for (let reach = 1; reach < standing; reach *= 2) halvings += 1;
  return 5 + 3 * halvings;
};
