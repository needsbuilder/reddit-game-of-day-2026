// The theory sets: every rule a flush's hidden rule could be, per tier, and the
// bit arithmetic that says which of them are still standing. Server-only.
//
// A theory is a rule plus its kill set over all 1,440 species. A tier's set is
// built by enumerating every rule of that form, keeping those whose kill rate
// is inside the tier's band, and merging rules with identical kill sets (the
// two-valued ring trait makes "has a ring" and "is not bare" the same rule).
//
// Bands and counts (kill rate, inclusive; pinned by theories.test.ts):
//
//   tier 1 (one trait)          20 to 55%  ->  21 theories, all "X"
//   tier 2 (two traits, both)   16 to 40%  -> 266 theories: 254 "X and not Y",
//                                             12 "X and Y" built on the ring
//   tier 3 (two traits, either) 20 to 55%  -> 134 theories, all "X or Y"
//
// ("X" is a trait value asserted, "not Y" one denied. In sentences: "is slate
// and has no ring", "has a ring and has pores".)
//
// Candidate bands, with tier 2 split by sentence shape:
//
//   band          tier 2  X and Y  X and not Y  not X and not Y   tier 3
//   20 to 55%       261      0        174             87           134   (the spec band)
//   20 to 40%       174      0        174              0            40
//   16 to 40%       266     12        254              0            40   <- tier 2
//   12.5 to 40%     352     28        324              0            40
//   16 to 55%       353     12        254             87           134
//   12.5 to 55%     439     28        324             87           134
//   10 to 55%       458     47        324             87           134
//   20 to 50%       231      0        174             57           134
//   20 to 56%       261      0        174             87           143
//   20 to 60%       317      0        174            143           153
//
// Tier 1 and tier 3 keep the spec band: 21 and 134, every rule a plain
// assertion. (Tier 3 would gain the nine "stem or underside" rules at 55.6%
// with a 56% ceiling; they are left out to keep to the written band.)
//
// Tier 2. Two asserted values kill 5 to 16.7% of species, so the most
// intuitive rules ("has a ring and is striped", 12.5%) are below the spec's
// floor of 20%. The floor is 16%: that lets in the twelve "X and Y" rules
// built on the ring ("has a ring and has pores", 16.7%), and with them 80
// more "X and not Y" rules that kill between 16 and 20%. Going lower (12.5%)
// would buy 16 more "X and Y" sentences for 70 more of the other kind, at
// kill rates where a hidden rule spares seven mushrooms in eight.
//
// The ceiling is 40%, not the spec's 55%. Between 40 and 55% tier 2 holds
// only the 87 "not X and not Y" rules ("is not slate and has no slender
// stem": everything is deadly except two pardons), the least natural sentence
// in the game. With them in the set, seeds that give nothing away to a reader
// of this source (flush.ts) cannot always be found: 14 of 200 seed searches
// fell back at 20 to 55%, none at 20 to 40% or 16 to 40%.
//
// Balance at the chosen bands: tools/sim/balance.ts.

import { SPECIES_COUNT, TRAITS, traitIndices } from '../../shared/species.ts';
import { copyRule, traitSlot } from '../../shared/rules.ts';
import type { Literal, Rule, Tier } from '../../shared/rules.ts';
import { andCount, popcount, setBit, testBit, wordsFor } from './bits.ts';

/** Kill-rate band in percent of all species, inclusive at both ends. */
export type Band = { min: number; max: number };

export const KILL_BAND: Record<Tier, Band> = {
  1: { min: 20, max: 55 },
  2: { min: 16, max: 40 },
  3: { min: 20, max: 55 },
};

export type Theory = {
  /** Frozen: one object serves every flush, so nobody may write to it. */
  rule: Rule;
  /** Bitset over species ids: which species this rule kills. */
  kills: Uint32Array;
  killCount: number;
  /** The kill set as a string, for matching a guess to a theory. */
  key: string;
};

export type TheorySet = {
  tier: Tier;
  theories: readonly Theory[];
  /** Words in a bitset over this set's theories. */
  words: number;
  /** For each species id, the bitset of theories that kill it. */
  killers: readonly Uint32Array[];
  byKey: ReadonlyMap<string, number>;
};

const SPECIES_WORDS = wordsFor(SPECIES_COUNT);

// --- literals ---------------------------------------------------------------

// Every literal, asserted before denied, in TRAITS order.
const ALL_LITERALS: readonly Literal[] = TRAITS.flatMap((t) => {
  const size: number = t.values.length;
  const literals: Literal[] = [];
  for (let value = 0; value < size; value++) {
    literals.push({ trait: t.key, value, has: true });
    literals.push({ trait: t.key, value, has: false });
  }
  return literals;
});

const literalId = (literal: Literal): string =>
  `${literal.trait}:${literal.value}:${literal.has ? 1 : 0}`;

const LITERAL_KILLS: ReadonlyMap<string, Uint32Array> = new Map(
  ALL_LITERALS.map((literal) => {
    const kills = new Uint32Array(SPECIES_WORDS);
    const slot = traitSlot(literal.trait);
    for (let id = 0; id < SPECIES_COUNT; id++) {
      if ((traitIndices(id)[slot] === literal.value) === literal.has) {
        setBit(kills, id);
      }
    }
    return [literalId(literal), kills];
  })
);

const literalKills = (literal: Literal): Uint32Array => {
  const kills = LITERAL_KILLS.get(literalId(literal));
  if (kills === undefined) {
    throw new RangeError(`not a literal: ${literalId(literal)}`);
  }
  return kills;
};

// --- kill sets ----------------------------------------------------------------

/** The kill set of any well-formed rule, in a theory set or not. */
export const killSet = (rule: Rule): Uint32Array => {
  const a = literalKills(rule.a);
  if (rule.tier === 1) return a.slice();
  const b = literalKills(rule.b);
  const out = new Uint32Array(SPECIES_WORDS);
  for (let w = 0; w < SPECIES_WORDS; w++) {
    const x = a[w] ?? 0;
    const y = b[w] ?? 0;
    out[w] = rule.tier === 2 ? x & y : x | y;
  }
  return out;
};

const keyOf = (kills: Uint32Array): string => {
  let key = '';
  for (const word of kills) key += word.toString(36) + '.';
  return key;
};

/** Two rules are the same rule when they kill the same species. */
export const sameKillSet = (a: Rule, b: Rule): boolean =>
  keyOf(killSet(a)) === keyOf(killSet(b));

// --- enumeration --------------------------------------------------------------

const negations = (rule: Rule): number =>
  (rule.a.has ? 0 : 1) + (rule.tier === 1 || rule.b.has ? 0 : 1);

// Every rule of a tier, each pair once, an asserted literal spoken first.
const everyRule = (tier: Tier): Rule[] => {
  if (tier === 1) return ALL_LITERALS.map((a): Rule => ({ tier, a }));
  const rules: Rule[] = [];
  for (let i = 0; i < ALL_LITERALS.length; i++) {
    for (let j = i + 1; j < ALL_LITERALS.length; j++) {
      const x = ALL_LITERALS[i];
      const y = ALL_LITERALS[j];
      if (x === undefined || y === undefined || x.trait === y.trait) continue;
      rules.push(!x.has && y.has ? { tier, a: y, b: x } : { tier, a: x, b: y });
    }
  }
  return rules;
};

/**
 * Enumerate a tier's theories for a given band: kill rate inside the band,
 * one representative per kill set. The representative is the most naturally
 * phrased rule: fewest denials, then first in TRAITS order.
 */
export const enumerateTheories = (tier: Tier, band: Band): Theory[] => {
  const best = new Map<string, Theory>();
  for (const rule of everyRule(tier)) {
    const kills = killSet(rule);
    const killCount = popcount(kills);
    // Integer comparison: 20% of 1,440 is exactly 288 and must be included.
    if (killCount * 100 < band.min * SPECIES_COUNT) continue;
    if (killCount * 100 > band.max * SPECIES_COUNT) continue;
    const key = keyOf(kills);
    const held = best.get(key);
    if (held === undefined || negations(rule) < negations(held.rule)) {
      // Map.set on an existing key keeps its original position, so the order
      // of the set does not depend on which phrasing won.
      best.set(key, { rule, kills, killCount, key });
    }
  }
  return [...best.values()];
};

const SETS = new Map<Tier, TheorySet>();

// The set's rule objects are handed out by openFlush and the fold. A stray
// write in a route would otherwise change the hidden rule for the life of the
// process, so they are frozen all the way down: a write throws.
const frozen = (rule: Rule): Rule => {
  const copy = copyRule(rule);
  Object.freeze(copy.a);
  if (copy.tier !== 1) Object.freeze(copy.b);
  return Object.freeze(copy);
};

/** A tier's theory set, built once per process. */
export const theorySet = (tier: Tier): TheorySet => {
  const cached = SETS.get(tier);
  if (cached !== undefined) return cached;
  const theories = enumerateTheories(tier, KILL_BAND[tier]).map(
    (theory): Theory => ({ ...theory, rule: frozen(theory.rule) })
  );
  const words = wordsFor(theories.length);
  const killers: Uint32Array[] = [];
  for (let id = 0; id < SPECIES_COUNT; id++) {
    killers.push(new Uint32Array(words));
  }
  const byKey = new Map<string, number>();
  theories.forEach((theory, index) => {
    byKey.set(theory.key, index);
    for (let id = 0; id < SPECIES_COUNT; id++) {
      const row = killers[id];
      if (row !== undefined && testBit(theory.kills, id)) setBit(row, index);
    }
  });
  const set: TheorySet = { tier, theories, words, killers, byKey };
  SETS.set(tier, set);
  return set;
};

/** Index of the theory with this rule's kill set, or -1 if it is not a theory. */
export const theoryIndex = (tier: Tier, rule: Rule): number =>
  theorySet(tier).byKey.get(keyOf(killSet(rule))) ?? -1;

/** Could this rule be the hidden one? False for rules outside the tier's band. */
export const isTheory = (tier: Tier, rule: Rule): boolean =>
  rule.tier === tier && theoryIndex(tier, rule) >= 0;

/**
 * Every rule a flush of this tier could hide, as fresh copies. Public
 * knowledge (it follows from the published source), so a route may send it to
 * the client, for example to grey out chip pairs that can never be the rule.
 */
export const theoryRules = (tier: Tier): Rule[] =>
  theorySet(tier).theories.map((theory) => copyRule(theory.rule));

export const theoryAt = (tier: Tier, index: number): Theory => {
  const theory = theorySet(tier).theories[index];
  if (theory === undefined) {
    throw new RangeError(`no theory ${index} in tier ${tier}`);
  }
  return theory;
};

// --- standing theories ----------------------------------------------------------

/** The theories still alive: a bitset over a tier's theory indices. */
export type Standing = { tier: Tier; bits: Uint32Array; count: number };

/** Every theory of the tier: the state of a flush with an empty Log. */
export const everyTheory = (tier: Tier): Standing => {
  const set = theorySet(tier);
  const bits = new Uint32Array(set.words);
  for (let index = 0; index < set.theories.length; index++) setBit(bits, index);
  return { tier, bits, count: set.theories.length };
};

/**
 * Where a flush starts: every theory of the tier except the barred ones (the
 * rules everybody already knows this flush cannot hide; see flush.ts). Barred
 * rules are matched by kill set; one that is not a theory changes nothing.
 */
export const startingTheories = (
  tier: Tier,
  barred: readonly Rule[]
): Standing => {
  let standing = everyTheory(tier);
  for (const rule of barred) {
    if (rule.tier !== tier) continue;
    standing = withoutTheory(standing, theoryIndex(tier, rule));
  }
  return standing;
};

const killersOf = (tier: Tier, speciesId: number): Uint32Array => {
  const row = theorySet(tier).killers[speciesId];
  if (row === undefined) {
    throw new RangeError(`species id out of range: ${speciesId}`);
  }
  return row;
};

/** How many standing theories say this species is deadly. */
export const killVotes = (standing: Standing, speciesId: number): number =>
  andCount(standing.bits, killersOf(standing.tier, speciesId));

/** What is left standing after a tasting: the theories that predicted the fate. */
export const afterTasting = (
  standing: Standing,
  speciesId: number,
  died: boolean
): Standing => {
  const row = killersOf(standing.tier, speciesId);
  const bits = new Uint32Array(standing.bits.length);
  for (let w = 0; w < bits.length; w++) {
    const alive = standing.bits[w] ?? 0;
    const kill = row[w] ?? 0;
    bits[w] = died ? alive & kill : alive & ~kill;
  }
  return { tier: standing.tier, bits, count: popcount(bits) };
};

/** What is left standing after a theory is struck out (a wrong call). */
export const withoutTheory = (standing: Standing, index: number): Standing => {
  if (index < 0 || !testBit(standing.bits, index)) return standing;
  const bits = standing.bits.slice();
  const w = index >>> 5;
  bits[w] = (bits[w] ?? 0) & ~(1 << (index & 31));
  return { tier: standing.tier, bits, count: standing.count - 1 };
};

export const isStanding = (standing: Standing, index: number): boolean =>
  index >= 0 && testBit(standing.bits, index);

/** Indices of the standing theories, ascending. */
export const standingIndices = (standing: Standing): number[] => {
  const total = theorySet(standing.tier).theories.length;
  const indices: number[] = [];
  for (let index = 0; index < total; index++) {
    if (testBit(standing.bits, index)) indices.push(index);
  }
  return indices;
};
