// The fold: everything a flush knows, recomputed from its Log in seq order.
// Nothing derived is ever stored, so there is nothing to get out of step.
//
//   - a tasting removes every theory that predicted the other fate;
//   - a wrong call removes the theory it named (matched by kill set, so any
//     phrasing of the same rule counts; a guess that was never a theory, or is
//     already dead, removes nothing);
//   - a correct call removes nothing and reveals nothing.
//
// The Log's seq order is also the referee. Requests race and Redis has no
// transactions here, so rows the game forbids can reach the Log; the fold
// voids them where they stand. A voided entry counts in no tally, rules
// nothing out, pays nothing and wins nothing:
//
//   - a bite by a forager who has already died in this flush;
//   - a second bite of the same species by the same forager;
//   - a fourth bite by a player (old-timers have no limit);
//   - a second call by the same forager;
//   - any call made once the flush is cracked (the rule is published by then).
//
// A flush starts from its tier's theories minus the `barred` ones: rules that
// everybody can already tell it does not hide (see flush.ts). Leaving them in
// would overstate how much is unknown, and with it every pay.
//
// Cost: one AND and popcount over a few words per entry. A hundred entries
// against a few hundred theories fold in well under a tenth of a millisecond.

import type {
  CalledIt,
  Canary,
  LogEntry,
  PublicFold,
  Sitting,
  Step,
} from '../../shared/log.ts';
import { copyRule } from '../../shared/rules.ts';
import type { Rule, Tier } from '../../shared/rules.ts';
import { andCount, popcount, testBit } from './bits.ts';
import { callPay, payForShare } from './scoring.ts';
import {
  startingTheories,
  theoryAt,
  theoryIndex,
  theorySet,
} from './theories.ts';
import type { Standing } from './theories.ts';

/** How many mushrooms a player may eat in one sitting. */
export const MAX_BITES = 3;

export type Fold = {
  tier: Tier;
  /** The theories still alive. The hidden rule is always among them. */
  standing: Standing;
  /** Tastings in the Log, old-timers included. */
  tastings: number;
  /** Distinct foragers who have eaten. */
  fed: number;
  /** Tastings that ended in death. */
  dead: number;
  /** One per entry, in seq order. */
  steps: Step[];
  /** Exactly one theory left: the evidence has found the rule. */
  cracked: boolean;
  /**
   * No theory left: the Log disagrees with itself (a corrupt row, or rows
   * judged by two different rules). cracked is then false and crackedAt and
   * survivor are null; a route should fail loudly rather than serve this.
   */
  contradicted: boolean;
  /** The entry that cracked it, and the tallies at that moment. */
  crackedAt: { seq: number; tastings: number; dead: number } | null;
  /** The last theory standing, once cracked. Publishing it is then safe. */
  survivor: Rule | null;
  /** Real players only; old-timers are not eligible. Earliest wins ties. */
  honours: { canary: Canary | null; calledIt: CalledIt | null };
  /** Every forager's sitting, by uid. Read it with sittingOf(). */
  sittings: ReadonlyMap<string, Sitting>;
  /**
   * How many player tastings in a row, up to now, have ruled nothing out
   * (reset by any entry that rules something out and by any old-timer
   * tasting). The server's stall-breaker reads this.
   */
  idle: number;
};

const inSeqOrder = (entries: readonly LogEntry[]): readonly LogEntry[] => {
  for (let i = 1; i < entries.length; i++) {
    const prev = entries[i - 1];
    const next = entries[i];
    if (prev !== undefined && next !== undefined && prev.seq > next.seq) {
      return [...entries].sort((a, b) => a.seq - b.seq);
    }
  }
  return entries;
};

const newSitting = (): Sitting => ({
  eaten: [],
  dead: false,
  called: false,
  banked: 0,
  callPay: 0,
});

/**
 * Fold a flush's whole Log: the seeds and every row after them. entries may
 * arrive in any order; they are applied by seq. barred lists the rules the
 * flush is publicly known not to hide (OpenedFlush.barred).
 */
export const foldLog = (
  tier: Tier,
  entries: readonly LogEntry[],
  barred: readonly Rule[] = []
): Fold => {
  const set = theorySet(tier);
  const start = startingTheories(tier, barred);
  const bits = start.bits.slice();
  let count = start.count;

  let tastings = 0;
  let dead = 0;
  let idle = 0;
  const sittings = new Map<string, Sitting>();
  const steps: Step[] = [];
  let crackedAt: Fold['crackedAt'] = null;
  let canary: Canary | null = null;
  let calledIt: CalledIt | null = null;

  for (const entry of inSeqOrder(entries)) {
    const standingBefore = count;
    const isPlayer = entry.who.oldTimer !== true;
    let sitting = sittings.get(entry.who.uid);
    if (sitting === undefined) {
      sitting = newSitting();
      sittings.set(entry.who.uid, sitting);
    }
    let pay = 0;
    let voided: boolean;

    if (entry.kind === 'eat') {
      voided =
        sitting.dead ||
        sitting.eaten.includes(entry.species) ||
        (isPlayer && sitting.eaten.length >= MAX_BITES);
      if (!voided) {
        tastings += 1;
        sitting.eaten.push(entry.species);
        const died = entry.fate === 'died';
        const killers = set.killers[entry.species];
        if (killers !== undefined) {
          if (!died && count > 0) {
            pay = payForShare(andCount(bits, killers) / count);
          }
          for (let w = 0; w < bits.length; w++) {
            const alive = bits[w] ?? 0;
            const kill = killers[w] ?? 0;
            bits[w] = died ? alive & kill : alive & ~kill;
          }
          count = popcount(bits);
        }
        const eliminated = standingBefore - count;
        if (died) {
          dead += 1;
          sitting.dead = true;
          sitting.banked = 0;
          if (isPlayer && eliminated > (canary?.eliminated ?? 0)) {
            canary = {
              who: { ...entry.who },
              seq: entry.seq,
              species: entry.species,
              eliminated,
            };
          }
        } else {
          sitting.banked += pay;
        }
        if (!isPlayer || eliminated > 0) idle = 0;
        else idle += 1;
      }
    } else {
      // A cracked flush has published its rule: nothing is left to call.
      voided = sitting.called || standingBefore <= 1;
      if (!voided) {
        sitting.called = true;
        if (entry.correct) {
          pay = callPay(standingBefore);
          sitting.callPay = pay;
          if (isPlayer && standingBefore > (calledIt?.standing ?? 0)) {
            calledIt = {
              who: { ...entry.who },
              seq: entry.seq,
              standing: standingBefore,
            };
          }
        } else if (entry.rule.tier === tier) {
          const index = theoryIndex(tier, entry.rule);
          if (index >= 0 && testBit(bits, index)) {
            const w = index >>> 5;
            bits[w] = (bits[w] ?? 0) & ~(1 << (index & 31));
            count -= 1;
            idle = 0;
          }
        }
      }
    }

    steps.push({
      seq: entry.seq,
      standingBefore,
      eliminated: standingBefore - count,
      pay,
      voided,
    });
    if (crackedAt === null && count === 1 && standingBefore > 1) {
      crackedAt = { seq: entry.seq, tastings, dead };
    }
  }

  const standing: Standing = { tier, bits, count };
  const contradicted = count === 0;
  let survivor: Rule | null = null;
  if (count === 1) {
    const index = bits.findIndex((word) => word !== 0);
    const word = bits[index] ?? 0;
    survivor = theoryAt(tier, index * 32 + (31 - Math.clz32(word))).rule;
  }

  return {
    tier,
    standing,
    tastings,
    fed: [...sittings.values()].filter((s) => s.eaten.length > 0).length,
    dead,
    steps,
    cracked: count === 1,
    contradicted,
    // A flush that passed through one theory on its way to none was never
    // really cracked: the entry that "cracked" it is as suspect as the rest.
    crackedAt: contradicted ? null : crackedAt,
    survivor,
    honours: { canary, calledIt },
    sittings,
    idle,
  };
};

/** One forager's sitting in this flush (an empty one if they have not come). */
export const sittingOf = (fold: Fold, uid: string): Sitting => {
  const sitting = fold.sittings.get(uid);
  return sitting === undefined
    ? newSitting()
    : { ...sitting, eaten: [...sitting.eaten] };
};

/**
 * The part of a fold a client may see, as plain data (JSON-safe). The standing
 * theories themselves stay behind; only their number goes out. survivor is
 * non-null only once the flush is cracked, when the rule is public anyway.
 */
export const publicFold = (fold: Fold): PublicFold => ({
  tier: fold.tier,
  standing: fold.standing.count,
  tastings: fold.tastings,
  fed: fold.fed,
  dead: fold.dead,
  steps: fold.steps.map((step) => ({ ...step })),
  cracked: fold.cracked,
  contradicted: fold.contradicted,
  crackedAt: fold.crackedAt === null ? null : { ...fold.crackedAt },
  survivor: fold.survivor === null ? null : copyRule(fold.survivor),
  honours: {
    canary:
      fold.honours.canary === null
        ? null
        : { ...fold.honours.canary, who: { ...fold.honours.canary.who } },
    calledIt:
      fold.honours.calledIt === null
        ? null
        : { ...fold.honours.calledIt, who: { ...fold.honours.calledIt.who } },
  },
});

/** Where a guess stands before it is spent as the player's one call. */
export type GuessStatus = 'not-a-theory' | 'ruled-out' | 'standing';

/**
 * 'not-a-theory': no flush of this form could hide it (wrong form, or outside
 * the kill-rate band); it can never be right and strikes nothing.
 * 'ruled-out': a theory, but the Log (or the flush's barred list) already
 * excludes it. 'standing': still possible.
 */
export const guessStatus = (fold: Fold, guess: Rule): GuessStatus => {
  if (guess.tier !== fold.tier) return 'not-a-theory';
  const index = theoryIndex(fold.tier, guess);
  if (index < 0) return 'not-a-theory';
  return testBit(fold.standing.bits, index) ? 'standing' : 'ruled-out';
};
