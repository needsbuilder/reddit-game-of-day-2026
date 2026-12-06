// Dealing: a player's hand of five, and the three specimens on the feed card.
// Server-only.
//
// A hand is dealt once, when a player's sitting begins, from the fold of the
// Log as it stands at that moment. The route stores it with the sitting and
// never deals it again: the Log moves on, and a fresh deal would be a
// different five.
//
// What a hand promises, in the order the dealer holds to it:
//
//   1. five distinct species, none of them already eaten in this flush (by
//      an old-timer or a player);
//   2. under EVERY theory standing at the deal, at least 2 of the five are
//      safe and at least 1 is deadly. The hidden rule is one of those
//      theories, so the plate always has something to fear and somewhere to
//      go;
//   3. it is not a dull plate: while more than one theory stands, at least
//      two of the five pay 3 dots or more;
//   4. late in a flush, with FINISH_UNDER (four) or fewer theories standing,
//      the plate can finish the job: whichever of those theories is the
//      rule, some three bites from this plate, in the right order, leave it
//      the only one standing. This is what lets one visitor crack a patch
//      the old-timers have worked down (flush.ts, the drip);
//   5. the five look different: no two differ in only one trait;
//   6. at least one shares 3 or more trait values with something in the Log,
//      so the Log already says something about the plate.
//
// The dealer never sees the hidden rule. dealHand takes a Fold, and a fold is
// made of public facts: the seeds, the rows, the barred list. So the five
// species are a function of what everybody can see plus the salt, and carry
// no news about the rule. That matters because of promises 2 and 4: a hand
// built to suit the hidden rule alone would refute, for anyone who knows how
// hands are made, every standing theory under which it holds no deadly
// mushroom or four of them, and twenty hands pooled in the comments would
// name the rule with nobody eating anything. Both promises are therefore
// kept under every standing theory alike.
//
// When all six promises cannot be kept together (the search below comes up
// empty), the dealer gives way from the bottom of the list, one step at a
// time, and says so in Deal.relaxed:
//
//   0  nothing given up
//   1  promise 6 (kin to the Log) dropped
//   2  promise 5 (looking different) dropped as well
//   3  promise 4 (able to finish the job) dropped
//   4  promise 3 weakened: one mushroom paying 2 dots or more will do
//   5  promise 3 dropped: the plate may be dull
//   6  promise 2 held under as many standing theories as could be managed
//
// Promise 1 is never given up. Step 6 still leaks nothing (the rule is not
// consulted), but under the hidden rule such a plate might hold no deadly
// mushroom, or fewer than two safe ones. In everything measured so far no
// step has ever been taken: the validator fails if one is, at the opening or
// on the way to a crack, and the simulator prints the count per step
// (tools/sim/balance.ts, HANDS).
//
// What a hand still gives away is ordinary: a guest hand is five mushrooms
// whose fates can be learned off the Log, because guest bites are not logged.
// Hence one guest plate per flush: deal it from the opening,
// dealHand(foldFlush(opened, []), { ...key, uid: GUEST_UID }), which never
// changes, and not from the Log of the moment.
//
// A side effect worth knowing. A plate that suits every standing theory
// often holds a mushroom that is safe under all of them: a certain point
// that teaches nothing. A crowd that only ever eats what is proven safe
// therefore stalls (see "all cautious" in the simulator); fold.idle and the
// stall-breaker exist for that.

import type { Rng } from '../../shared/prng.ts';
import { SPECIES_COUNT, traitIndices } from '../../shared/species.ts';
import { popcount32, testBit } from './bits.ts';
import { DRIP_UNTIL } from './flush.ts';
import type { FlushKey } from './flush.ts';
import type { Fold } from './fold.ts';
import { keyedRng, pickOne, shuffled } from './keyed.ts';
import { randomSpecies, relative, sharedTraits } from './kin.ts';
import { eatPay } from './scoring.ts';
import { standingIndices, theorySet } from './theories.ts';
import type { Standing } from './theories.ts';

export const HAND_SIZE = 5;
export const PLATE_SIZE = 3;

/** A mushroom worth eating for what it tells: this many dots or more. */
const RICH_PAY = 3;
const RICH_CARDS = 2;
/** The weaker promise of step 4: one mushroom paying this much or more. */
const SOME_PAY = 2;
/** Sharing this many trait values with a Log species makes a card its kin. */
const KIN_SHARED = 3;
/** Sharing this many makes two cards too alike to sit on one plate. */
const ALIKE_SHARED = 5;

/**
 * With this many theories standing or fewer, a plate is dealt so that it can
 * finish the job. It is where the old-timers' drip stops, so the visitor who
 * comes after them always gets such a plate.
 */
export const FINISH_UNDER = DRIP_UNTIL;
const MAX_BITES_TO_FINISH = 3;

/** How far the dealer gave way; index into this list is Deal.relaxed. */
export const RELAXATIONS = [
  'nothing given up',
  'not kin to the Log',
  'two look alike',
  'cannot finish the job',
  'one mushroom of 2 dots, not two of 3',
  'a dull plate',
  'does not suit every standing theory',
] as const;

const LAST_STEP = RELAXATIONS.length - 1;

/** The player a hand is for. */
export type HandKey = FlushKey & { uid: string };

/** What a hand is, measured against a fold. For tests, the validator, the simulator. */
export type HandFacts = {
  /** Five species, all different. */
  five: boolean;
  /** How many of them are already eaten in the Log (0 for a legal hand). */
  stale: number;
  /** Standing theories under which it does not hold 2 safe and 1 deadly. */
  unsuited: number;
  /** How many pay 3 dots or more. */
  rich: number;
  /** How many pay 2 dots or more. */
  paying: number;
  /**
   * With FINISH_UNDER or fewer theories standing: how many of them, were
   * they the rule, no three bites from this hand could single out. 0 when
   * more theories stand (nothing is promised then).
   */
  unfinishable: number;
  /** Pairs that differ in only one trait (or none). */
  alike: number;
  /** One of them shares 3 or more trait values with a Log species. */
  kin: boolean;
};

// The species eaten in a fold's Log, old-timers and players, voided rows
// left out (they are not shown, so they are not part of what anyone can see).
const eatenIn = (fold: Fold): number[] => {
  const eaten: number[] = [];
  for (const [i, entry] of fold.entries.entries()) {
    if (entry.kind === 'eat' && fold.steps[i]?.voided === false) {
      if (!eaten.includes(entry.species)) eaten.push(entry.species);
    }
  }
  return eaten;
};

// Standing theories under which a hand of five does not hold 1 to 3 deadly
// mushrooms (so at least 1 deadly and at least 2 safe). One pass over the
// theory bitset: a three-bit counter per theory, added up across the cards a
// word at a time. A theory is unsuited when its count is 0, or 4 or 5.
const unsuitedCount = (standing: Standing, hand: readonly number[]): number => {
  const { killers } = theorySet(standing.tier);
  let unsuited = 0;
  for (let w = 0; w < standing.bits.length; w++) {
    const alive = standing.bits[w] ?? 0;
    if (alive === 0) continue;
    let ones = 0;
    let twos = 0;
    let fours = 0;
    for (const id of hand) {
      const kill = killers[id]?.[w] ?? 0;
      const carry = ones & kill;
      ones ^= kill;
      fours |= twos & carry;
      twos ^= carry;
    }
    unsuited += popcount32((alive & (~(ones | twos | fours) | fours)) >>> 0);
  }
  return unsuited;
};

// Late in a flush: the standing theories, few enough to number 0, 1, 2, 3.
// null when too many stand for promise 4 to apply, or only one.
const fewStanding = (standing: Standing): number[] | null =>
  standing.count >= 2 && standing.count <= FINISH_UNDER
    ? standingIndices(standing)
    : null;

// Which of the few standing theories condemn a species, as a small bitmask.
const fewMask = (
  standing: Standing,
  few: readonly number[],
  id: number
): number => {
  const row = theorySet(standing.tier).killers[id];
  let mask = 0;
  if (row === undefined) return mask;
  for (const [bit, index] of few.entries()) {
    if (testBit(row, index)) mask |= 1 << bit;
  }
  return mask;
};

// How many of the few standing theories, were they the rule, could not be
// singled out by three bites from these cards. `masks` are the cards'
// fewMask values. With theory t as the rule, a card t spares can be eaten
// and survived, which rules out every theory that condemns it; a card t
// condemns can only be eaten last, and dying of it rules out every theory
// that spares it.
const unfinishableCount = (masks: readonly number[], few: number): number => {
  const all = (1 << few) - 1;
  let count = 0;
  for (let t = 0; t < few; t++) {
    const others = all & ~(1 << t);
    const safe = masks.filter((mask) => ((mask >>> t) & 1) === 0);
    // What dying can rule out, one entry per card t condemns; 0 for living.
    const ends = [0];
    for (const mask of masks) {
      if (((mask >>> t) & 1) === 1) ends.push(all & ~mask);
    }
    let found = false;
    for (const end of ends) {
      const bites = MAX_BITES_TO_FINISH - (end === 0 ? 0 : 1);
      // Every choice of up to `bites` cards that t spares.
      for (let pick = 0; pick < 1 << safe.length && !found; pick++) {
        let ruledOut = end;
        let eaten = 0;
        for (const [i, mask] of safe.entries()) {
          if (((pick >>> i) & 1) === 1) {
            ruledOut |= mask;
            eaten += 1;
          }
        }
        found = eaten <= bites && (ruledOut & others) === others;
      }
      if (found) break;
    }
    if (!found) count += 1;
  }
  return count;
};

/** Measure a hand against a fold. Uses nothing a client could not know. */
export const handFacts = (fold: Fold, hand: readonly number[]): HandFacts => {
  const eaten = eatenIn(fold);
  const pays = hand.map((id) => eatPay(id, fold.standing));
  const few = fewStanding(fold.standing);
  let alike = 0;
  for (const [i, id] of hand.entries()) {
    for (const other of hand.slice(i + 1)) {
      if (sharedTraits(id, other) >= ALIKE_SHARED) alike += 1;
    }
  }
  return {
    five: hand.length === HAND_SIZE && new Set(hand).size === HAND_SIZE,
    stale: hand.filter((id) => eaten.includes(id)).length,
    unsuited: unsuitedCount(fold.standing, hand),
    rich: pays.filter((pay) => pay >= RICH_PAY).length,
    paying: pays.filter((pay) => pay >= SOME_PAY).length,
    unfinishable:
      few === null
        ? 0
        : unfinishableCount(
            hand.map((id) => fewMask(fold.standing, few, id)),
            few.length
          ),
    alike,
    kin:
      eaten.length === 0 ||
      hand.some((id) =>
        eaten.some((other) => sharedTraits(id, other) >= KIN_SHARED)
      ),
  };
};

/** A dealt hand and how it was found. */
export type Deal = {
  hand: number[];
  /** 0 when every promise is kept; else the step reached (see RELAXATIONS). */
  relaxed: number;
};

// Everything the search needs to know about one fold, worked out as it goes.
type Table = {
  standing: Standing;
  eaten: readonly number[];
  /** 1 for a species already in the Log. */
  taken: Uint8Array;
  /** Dots by species id; 0 until asked for. */
  pays: Uint8Array;
  /** 1 kin to the Log, 2 not, 0 until asked for. */
  kin: Uint8Array;
  /** The standing theories when promise 4 applies, else null. */
  few: readonly number[] | null;
  /** fewMask + 1 by species id; 0 until asked for. */
  masks: Uint8Array;
};

// One table per fold: fifty players arriving at the same Log share it.
const TABLES = new WeakMap<Fold, Table>();

const tableFor = (fold: Fold): Table => {
  const cached = TABLES.get(fold);
  if (cached !== undefined) return cached;
  const eaten = eatenIn(fold);
  const taken = new Uint8Array(SPECIES_COUNT);
  for (const id of eaten) taken[id] = 1;
  const table: Table = {
    standing: fold.standing,
    eaten,
    taken,
    pays: new Uint8Array(SPECIES_COUNT),
    kin: new Uint8Array(SPECIES_COUNT),
    few: fewStanding(fold.standing),
    masks: new Uint8Array(SPECIES_COUNT),
  };
  TABLES.set(fold, table);
  return table;
};

const payOf = (table: Table, id: number): number => {
  let pay = table.pays[id] ?? 0;
  if (pay === 0) {
    pay = eatPay(id, table.standing);
    table.pays[id] = pay;
  }
  return pay;
};

const isKin = (table: Table, id: number): boolean => {
  let kin = table.kin[id] ?? 0;
  if (kin === 0) {
    kin = table.eaten.some((other) => sharedTraits(id, other) >= KIN_SHARED)
      ? 1
      : 2;
    table.kin[id] = kin;
  }
  return kin === 1;
};

const maskOf = (table: Table, few: readonly number[], id: number): number => {
  let stored = table.masks[id] ?? 0;
  if (stored === 0) {
    stored = fewMask(table.standing, few, id) + 1;
    table.masks[id] = stored;
  }
  return stored - 1;
};

// How far a hand is from what step `step` of the ladder still asks for. Zero
// means it will do. Promise 1 is always asked for.
const faults = (
  table: Table,
  hand: readonly number[],
  step: number
): number => {
  let count = 0;
  let alike = 0;
  for (const [i, id] of hand.entries()) {
    if (table.taken[id] === 1) count += 1;
    for (let j = i + 1; j < hand.length; j++) {
      const shared = sharedTraits(id, hand[j] ?? 0);
      if (shared === 6) count += 1;
      else if (shared >= ALIKE_SHARED) alike += 1;
    }
  }
  count += unsuitedCount(table.standing, hand);
  if (step >= LAST_STEP) return count;

  if (table.standing.count > 1 && step < 5) {
    let rich = 0;
    let paying = 0;
    for (const id of hand) {
      const pay = payOf(table, id);
      if (pay >= RICH_PAY) rich += 1;
      if (pay >= SOME_PAY) paying += 1;
    }
    if (step < 4) count += Math.max(0, RICH_CARDS - rich);
    else if (paying === 0) count += 1;
  }
  const { few } = table;
  if (few !== null && step < 3) {
    count += unfinishableCount(
      hand.map((id) => maskOf(table, few, id)),
      few.length
    );
  }
  if (step < 2) count += alike;
  if (step < 1 && table.eaten.length > 0) {
    if (!hand.some((id) => isKin(table, id))) count += 1;
  }
  return count;
};

const draftCard = (rng: Rng, table: Table): number => {
  for (let tries = 0; tries < 6; tries++) {
    const id =
      table.eaten.length > 0 && rng.next() < 0.3
        ? relative(rng, pickOne(rng, table.eaten), 2 + rng.int(2))
        : randomSpecies(rng);
    if (table.taken[id] !== 1) return id;
  }
  return randomSpecies(rng);
};

const draftHand = (rng: Rng, table: Table): number[] => {
  // One certain relative of something in the Log (1 to 3 traits changed, so
  // 3 to 5 shared), a fair chance of more, and the rest from anywhere in the
  // book.
  const hand =
    table.eaten.length > 0
      ? [relative(rng, pickOne(rng, table.eaten), 1 + rng.int(3))]
      : [];
  while (hand.length < HAND_SIZE) hand.push(draftCard(rng, table));
  return hand;
};

/**
 * How long the dealer looks at each step of the ladder: fresh drafts, and
 * moves to improve each one.
 */
export type DealEffort = { restarts: number; moves: number };

const USUAL_EFFORT: DealEffort = { restarts: 40, moves: 160 };

// Five fresh species and nothing more: what is dealt if even the last step
// of the ladder turned up no usable draft.
const anyFresh = (rng: Rng, table: Table): number[] => {
  const hand: number[] = [];
  const start = randomSpecies(rng);
  for (let step = 0; hand.length < HAND_SIZE && step < SPECIES_COUNT; step++) {
    // 7 shares no factor with 1,440, so this walks the whole book.
    const id = (start + step * 7) % SPECIES_COUNT;
    if (table.taken[id] !== 1) hand.push(id);
  }
  return hand;
};

/**
 * dealHand, with a note of how far the dealer had to give way. `effort` is
 * for tests, to starve the search and see the ladder work; routes leave it
 * out.
 */
export const dealHandReport = (
  fold: Fold,
  key: HandKey,
  effort: DealEffort = USUAL_EFFORT
): Deal => {
  if (fold.contradicted) {
    throw new Error('this Log contradicts itself; no hand can be dealt');
  }
  const table = tableFor(fold);
  const rng = keyedRng(key.salt, 'hand', key.day, key.flush, key.uid);

  let nearest: number[] | null = null;
  let nearestFaults = Number.POSITIVE_INFINITY;
  for (let step = 0; step <= LAST_STEP; step++) {
    for (let restart = 0; restart < effort.restarts; restart++) {
      let hand = draftHand(rng, table);
      let score = faults(table, hand, step);
      for (let move = 0; move < effort.moves && score > 0; move++) {
        const next = [...hand];
        next[rng.int(HAND_SIZE)] = draftCard(rng, table);
        const nextScore = faults(table, next, step);
        // Sideways moves are taken too, so the search does not sit still.
        if (nextScore <= score) {
          hand = next;
          score = nextScore;
        }
      }
      // Shuffled so the Log's relative does not always sit first on the plate.
      if (score === 0) return { hand: shuffled(rng, hand), relaxed: step };
      if (step === LAST_STEP && score < nearestFaults) {
        // Promise 1 must hold even here: five fresh, distinct species.
        const fresh =
          new Set(hand).size === HAND_SIZE &&
          hand.every((id) => table.taken[id] !== 1);
        if (fresh) {
          nearest = hand;
          nearestFaults = score;
        }
      }
    }
  }
  return {
    hand: shuffled(rng, nearest ?? anyFresh(rng, table)),
    relaxed: LAST_STEP,
  };
};

/**
 * The five species for a player whose sitting begins now. `fold` is the fold
 * of the flush at this moment (foldFlush(opened, rows)); the hand is built
 * from it and the salt alone. Deal once and store the result: a later fold
 * gives a different hand. Throws on a contradicted fold.
 */
export const dealHand = (fold: Fold, key: HandKey): number[] =>
  dealHandReport(fold, key).hand;

/**
 * Strict validator for a stored hand read back from Redis (after
 * JSON.parse): five distinct species ids, or null.
 */
export const parseHand = (x: unknown): number[] | null => {
  if (!Array.isArray(x) || x.length !== HAND_SIZE) return null;
  const hand: number[] = [];
  for (const id of x) {
    if (typeof id !== 'number' || !Number.isInteger(id)) return null;
    if (id < 0 || id >= SPECIES_COUNT || hand.includes(id)) return null;
    hand.push(id + 0);
  }
  return hand;
};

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
