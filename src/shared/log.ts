// The Log: the append-only record of who ate what and who called what. It is
// the only source of truth for a flush; everything else is folded from it.
// Client-safe: a Log entry never carries the hidden rule. The one rule that can
// appear is a wrong guess, which is published struck through.

import { SPECIES_COUNT, TRAITS, traitIndices } from './species.ts';
import type { TraitKey } from './species.ts';
import {
  hasExactlyKeys,
  isRecord,
  parseRule,
  traitValueLabel,
} from './rules.ts';
import type { Rule, Tier } from './rules.ts';

/**
 * Who did it. Old-timers are the six fictional foragers who seed each flush.
 * Deliberately only an id and a name: avatars belong in their own hash keyed
 * by uid, which is also easier to purge when an account is deleted.
 */
export type Who = { uid: string; name: string; oldTimer?: true };

export type Fate = 'lived' | 'died';

/**
 * One tasting. pay is what the writer banked for it: 1..5 for a survivor, 0
 * for the dead. It records what the tag showed at the time; the score that
 * counts is the one the fold recomputes in seq order (Step.pay).
 */
export type EatEntry = {
  seq: number;
  kind: 'eat';
  who: Who;
  species: number;
  fate: Fate;
  pay: number;
  ts: number;
};

/**
 * One Call it. standing is how many theories the writer saw alive when it was
 * made (always 2 or more: a cracked flush takes no calls); for display and
 * honours use the fold's Step.standingBefore, which is the count in seq order.
 * A wrong call carries its rule (shown struck through, and ruled out for
 * everyone); it also costs the caller half their banked points, which the
 * fold works out. A correct call never carries the rule.
 */
export type CallEntry =
  | {
      seq: number;
      kind: 'call';
      who: Who;
      correct: true;
      standing: number;
      ts: number;
    }
  | {
      seq: number;
      kind: 'call';
      who: Who;
      correct: false;
      standing: number;
      rule: Rule;
      ts: number;
    };

export type LogEntry = EatEntry | CallEntry;

// --- what the fold tells everyone ------------------------------------------------
// The shapes of the public state a route sends to the client. They are built
// on the server (src/server/engine); nothing here knows the hidden rule.

/** What one Log entry did, in Log order. */
export type Step = {
  seq: number;
  /** Theories alive just before this entry. */
  standingBefore: number;
  /** Theories this entry ruled out. */
  eliminated: number;
  /** Points it earned: a surviving bite's dots, a correct call's pay, else 0. */
  pay: number;
  /**
   * The entry broke the rules of the table (a bite by the dead or after a
   * call, a second helping of the same mushroom, a fourth bite, a second
   * call, a call on a cracked flush, a wrong call naming something the Log
   * had already ruled out). It counts for nothing and should not be shown.
   */
  voided: boolean;
};

/** The Canary: the dead forager whose tasting ruled out the most theories. */
export type Canary = {
  who: Who;
  seq: number;
  species: number;
  eliminated: number;
};

/** Called it: the correct call made with the most theories still standing. */
export type CalledIt = { who: Who; seq: number; standing: number };

/** A flush's Log, folded, with nothing a client may not see. */
export type PublicFold = {
  tier: Tier;
  /** Theories still standing. */
  standing: number;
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
  /** The Log disagrees with itself; nothing else here can be trusted. */
  contradicted: boolean;
  /** The entry that cracked it, and the tallies at that moment. */
  crackedAt: { seq: number; tastings: number; dead: number } | null;
  /** The last theory standing, once cracked: the rule, now public. */
  survivor: Rule | null;
  /** Real players only; old-timers are not eligible. Earliest wins ties. */
  honours: { canary: Canary | null; calledIt: CalledIt | null };
};

/** How many mushrooms a player may eat in one sitting. */
export const MAX_BITES = 3;

/**
 * One forager's sitting in one flush, as the Log records it. A player sits
 * once a day: up to MAX_BITES bites from one hand of five, and at most one
 * call. The bites stop at the third, at death and at the call; a dead player
 * may still make the call.
 */
export type Sitting = {
  /** Species eaten, in order. */
  eaten: number[];
  dead: boolean;
  /** Has used the one Call it. Nothing is eaten after it. */
  called: boolean;
  /**
   * Points from surviving bites as they stand now: back to 0 on death, and
   * halved (rounded down) by a wrong call.
   */
  banked: number;
  /** Points from a correct call (0 if none); death does not touch these. */
  callPay: number;
  /** What a wrong call took out of the bank (0 if none, or nothing to take). */
  lost: number;
};

/** The sitting's score for the day: what is banked plus what the call paid. */
export const dayPoints = (sitting: Sitting): number =>
  sitting.banked + sitting.callPay;

/** How many more mushrooms this sitting may eat. */
export const bitesLeft = (sitting: Sitting): number =>
  sitting.dead || sitting.called
    ? 0
    : Math.max(0, MAX_BITES - sitting.eaten.length);

/** The part of an opened flush that is public from the start. */
export type PublicFlush = { tier: Tier; seeds: EatEntry[]; openedAt: number };

// --- trait statistics --------------------------------------------------------

/** "ringed: 9 eaten, 9 dead" as data. */
export type TraitStat = {
  trait: TraitKey;
  value: number;
  label: string;
  eaten: number;
  dead: number;
};

/**
 * For each of this species' six trait values, how many tastings in the Log
 * were of a mushroom sharing that value, and how many of those died. Calls are
 * ignored. Returned in TRAITS order.
 */
export const traitStats = (
  entries: readonly LogEntry[],
  speciesId: number
): TraitStat[] => {
  const mine = traitIndices(speciesId);
  const stats = TRAITS.map((t, slot): TraitStat => {
    const value = mine[slot] ?? 0;
    return {
      trait: t.key,
      value,
      label: traitValueLabel(t.key, value),
      eaten: 0,
      dead: 0,
    };
  });
  for (const entry of entries) {
    if (entry.kind !== 'eat') continue;
    const theirs = traitIndices(entry.species);
    for (let slot = 0; slot < stats.length; slot++) {
      const stat = stats[slot];
      if (stat === undefined || theirs[slot] !== stat.value) continue;
      stat.eaten += 1;
      if (entry.fate === 'died') stat.dead += 1;
    }
  }
  return stats;
};

// --- validation ------------------------------------------------------------

/** The most a single bite can pay. */
export const MAX_PAY = 5;
/** Longest uid and name a Log row may carry (a Reddit username is 20). */
export const MAX_WHO_LENGTH = 64;
/**
 * Upper bound on a call's `standing`. No tier has anywhere near this many
 * theories (the engine's tests check that), so a larger number is junk.
 */
export const MAX_STANDING = 1024;

const isCount = (x: unknown): x is number =>
  typeof x === 'number' && Number.isSafeInteger(x) && x >= 0;

const isLabel = (x: unknown): x is string =>
  typeof x === 'string' && x.length <= MAX_WHO_LENGTH && x.trim().length > 0;

// Strict on purpose: an unknown key (an avatar, a bio) is a rejected row, so
// nothing rides along in the Log by accident. See the note on Who.
const parseWho = (x: unknown): Who | null => {
  if (!isRecord(x)) return null;
  const { uid, name } = x;
  if (!isLabel(uid) || !isLabel(name)) return null;
  if (hasExactlyKeys(x, ['uid', 'name'])) return { uid, name };
  if (
    hasExactlyKeys(x, ['uid', 'name', 'oldTimer']) &&
    x['oldTimer'] === true
  ) {
    return { uid, name, oldTimer: true };
  }
  return null;
};

/**
 * Strict validator for a Log row read back from Redis (after JSON.parse).
 * Returns a fresh, clean entry or null. Rejects unknown keys, numbers out of
 * range (pay is 1..5 for a survivor and 0 for the dead, standing is 2 or
 * more, ts is whole epoch milliseconds), a wrong call without its rule, and a
 * correct call that carries one.
 */
export const parseLogEntry = (x: unknown): LogEntry | null => {
  if (!isRecord(x)) return null;
  const { seq, kind, ts } = x;
  if (!isCount(seq) || seq < 1) return null;
  if (!isCount(ts)) return null;
  const who = parseWho(x['who']);
  if (who === null) return null;

  if (kind === 'eat') {
    if (
      !hasExactlyKeys(x, ['seq', 'kind', 'who', 'species', 'fate', 'pay', 'ts'])
    ) {
      return null;
    }
    const { species, fate, pay } = x;
    if (!isCount(species) || species >= SPECIES_COUNT) return null;
    if (fate !== 'lived' && fate !== 'died') return null;
    if (!isCount(pay) || pay > MAX_PAY) return null;
    if ((fate === 'died') !== (pay === 0)) return null;
    return { seq, kind, who, species, fate, pay, ts };
  }

  if (kind === 'call') {
    const { correct, standing } = x;
    if (!isCount(standing) || standing < 2) return null;
    if (standing > MAX_STANDING) return null;
    if (correct === true) {
      if (
        !hasExactlyKeys(x, ['seq', 'kind', 'who', 'correct', 'standing', 'ts'])
      ) {
        return null;
      }
      return { seq, kind, who, correct, standing, ts };
    }
    if (correct === false) {
      if (
        !hasExactlyKeys(x, [
          'seq',
          'kind',
          'who',
          'correct',
          'standing',
          'rule',
          'ts',
        ])
      ) {
        return null;
      }
      const rule = parseRule(x['rule']);
      if (rule === null) return null;
      return { seq, kind, who, correct, standing, rule, ts };
    }
  }
  return null;
};
