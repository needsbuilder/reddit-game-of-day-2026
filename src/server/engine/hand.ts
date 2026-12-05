// Dealing: a player's hand of five, and the three specimens on the feed card.
// Server-only. A hand is a function of the opened flush and (salt, day, flush,
// uid) alone, so a refresh, a retry or a second device always shows the same
// five.
//
// A hand has
//   - five distinct species, none of them one the old-timers ate;
//   - at least 2 safe and at least 1 deadly under the hidden rule;
//   - at least one species sharing 3 or more trait values with a seed tasting,
//     so the Log already says something about the plate;
//   - no two species that differ in only one trait, so the five can be told
//     apart at a glance.
//
// The hand must not say anything about the rule that the Log does not. If it
// were dealt against the hidden rule alone, "one to three of these five are
// deadly" would refute about a fifth of the standing theories per hand, and
// twenty or thirty hands pooled in the comments would name the rule with
// nobody eating anything. So a hand is dealt to hold 2 safe and 1 deadly under
// EVERY theory still standing after the seeds. The hidden rule is one of
// them, so the promise above holds, and since the seeds and the theories they
// leave are public, the five species are a function of public facts and the
// salt: they carry no news. (Later evidence does not matter: the hand is
// fixed when the flush opens.)
//
// What a hand still gives away is ordinary: a guest hand is five mushrooms
// whose fates can be learned off the Log. Hence one shared guest plate per
// flush (GUEST_UID), and no hand shown before the sitting is recorded.
//
// A side effect worth knowing. Late in a flush, when two or three theories
// are left, a hand built to hold two safe mushrooms under each of them very
// often holds one that is safe under all of them: a certain point that
// teaches nothing. A crowd that only ever eats what is proven safe therefore
// stalls (see "all cautious" in tools/sim/balance.ts); fold.idle and the
// stall-breaker exist for that.

import type { EatEntry } from '../../shared/log.ts';
import { ruleKills } from '../../shared/rules.ts';
import type { Rule } from '../../shared/rules.ts';
import type { Rng } from '../../shared/prng.ts';
import { traitIndices } from '../../shared/species.ts';
import { testBit } from './bits.ts';
import type { FlushKey, OpenedFlush } from './flush.ts';
import { foldLog } from './fold.ts';
import { keyedRng, pickOne, shuffled } from './keyed.ts';
import { randomSpecies, relative, sharedTraits } from './kin.ts';
import { standingIndices, theoryAt } from './theories.ts';

export const HAND_SIZE = 5;
export const PLATE_SIZE = 3;

const MIN_SAFE = 2;
const MIN_DEADLY = 1;
// The search below restarts from a fresh draft this many times, improving
// each draft one card at a time for this many steps.
const DEAL_RESTARTS = 60;
const DEAL_STEPS = 200;
const LAST_RESORT_ATTEMPTS = 2000;

/** The player a hand is for. */
export type HandKey = FlushKey & { uid: string };

const structureFaults = (
  hand: readonly number[],
  seedSpecies: readonly number[]
): number => {
  let faults = hand.length === HAND_SIZE ? 0 : 1;
  let nearSeed = false;
  for (const [i, id] of hand.entries()) {
    if (seedSpecies.includes(id)) faults += 1;
    // Sharing all six is the same species; sharing five differs in one trait.
    for (const other of hand.slice(i + 1)) {
      if (sharedTraits(id, other) >= 5) faults += 1;
    }
    if (seedSpecies.some((seed) => sharedTraits(id, seed) >= 3)) {
      nearSeed = true;
    }
  }
  return nearSeed ? faults : faults + 1;
};

const deadlyCountOk = (deadly: number): boolean =>
  deadly >= MIN_DEADLY && HAND_SIZE - deadly >= MIN_SAFE;

/** Is this a legal hand for this one rule and these seed species? */
export const isLegalHand = (
  hand: readonly number[],
  rule: Rule,
  seedSpecies: readonly number[]
): boolean =>
  structureFaults(hand, seedSpecies) === 0 &&
  deadlyCountOk(hand.filter((id) => ruleKills(rule, id)).length);

const draftCard = (rng: Rng, seedSpecies: readonly number[]): number =>
  rng.next() < 0.3
    ? relative(rng, pickOne(rng, seedSpecies), 2 + rng.int(2))
    : randomSpecies(rng);

const draftHand = (rng: Rng, seedSpecies: readonly number[]): number[] => {
  // One certain relative of a seed tasting (1 to 3 traits changed, so 3 to 5
  // shared), a fair chance of more, and the rest from anywhere in the book.
  const hand = [relative(rng, pickOne(rng, seedSpecies), 1 + rng.int(3))];
  while (hand.length < HAND_SIZE) hand.push(draftCard(rng, seedSpecies));
  return hand;
};

/** A dealt hand and how it was found. For tests and the validator. */
export type Deal = {
  hand: number[];
  /**
   * The search for a hand that suits every standing theory failed and the
   * hand was dealt against the hidden rule alone. Such a hand says a little
   * about the rule; the validator checks it does not happen.
   */
  lastResort: boolean;
};

/** dealHand, with a note of how the hand was found. Not public surface. */
export const dealHandReport = (opened: OpenedFlush, key: HandKey): Deal => {
  const { tier, rule, seeds, barred } = opened;
  const seedSpecies = seeds.map((seed: EatEntry) => seed.species);
  const kills = standingIndices(foldLog(tier, seeds, barred).standing).map(
    (index) => theoryAt(tier, index).kills
  );
  // How far a hand is from legal: its structural faults plus the standing
  // theories under which it would not hold 2 safe and 1 deadly.
  const faults = (hand: readonly number[]): number => {
    let count = structureFaults(hand, seedSpecies);
    for (const killSet of kills) {
      let deadly = 0;
      for (const id of hand) if (testBit(killSet, id)) deadly += 1;
      if (!deadlyCountOk(deadly)) count += 1;
    }
    return count;
  };

  const rng = keyedRng(key.salt, 'hand', key.day, key.flush, key.uid);
  for (let restart = 0; restart < DEAL_RESTARTS; restart++) {
    let hand = draftHand(rng, seedSpecies);
    let score = faults(hand);
    for (let step = 0; step < DEAL_STEPS && score > 0; step++) {
      const next = [...hand];
      next[rng.int(HAND_SIZE)] = draftCard(rng, seedSpecies);
      const nextScore = faults(next);
      // Sideways moves are taken too, so the search does not sit still.
      if (nextScore <= score) {
        hand = next;
        score = nextScore;
      }
    }
    // Shuffled so the seed relative does not always sit first on the plate.
    if (score === 0) return { hand: shuffled(rng, hand), lastResort: false };
  }

  for (let attempt = 0; attempt < LAST_RESORT_ATTEMPTS; attempt++) {
    const hand = draftHand(rng, seedSpecies);
    if (isLegalHand(hand, rule, seedSpecies)) {
      return { hand: shuffled(rng, hand), lastResort: true };
    }
  }
  // A random draft is legal for one rule about half the time, so this is
  // unreachable in practice; it is here so a failure is loud, not silent.
  throw new Error('could not deal a legal hand');
};

/**
 * The five species on a player's plate for this flush. `opened` is the stored
 * record of the flush, so a hand always suits the rule its tastings will be
 * judged by.
 */
export const dealHand = (opened: OpenedFlush, key: HandKey): number[] =>
  dealHandReport(opened, key).hand;

/**
 * Three specimens for the feed card. Public: chosen from the salt and the day
 * only, with no reference to any rule, and picked to look different from one
 * another (three cap shapes, three colours).
 */
export const platePreview = (ref: { salt: string; day: number }): number[] => {
  if (!Number.isInteger(ref.day) || ref.day < 1) {
    throw new RangeError(`day must be a positive integer: ${ref.day}`);
  }
  const rng = keyedRng(ref.salt, 'plate', ref.day);
  const plate: number[] = [];
  while (plate.length < PLATE_SIZE) {
    const id = randomSpecies(rng);
    const [cap, colour] = traitIndices(id);
    const clashes = plate.some((other) => {
      const [otherCap, otherColour] = traitIndices(other);
      return cap === otherCap || colour === otherColour;
    });
    if (!clashes) plate.push(id);
  }
  return plate;
};
