// The rule grammar: what a rule is, how to test one against a species, and how
// to say one out loud. Client-safe: nothing here knows which rule is hidden.

import { TRAITS, traitIndices } from './species.ts';
import type { TraitKey } from './species.ts';

/** 1 = one trait. 2 = two traits, both needed. 3 = two traits, either. */
export type Tier = 1 | 2 | 3;

/**
 * One trait value, asserted (has: true) or denied (has: false): "has a funnel
 * cap" / "has no funnel cap". value indexes the trait's values.
 */
export type Literal = { trait: TraitKey; value: number; has: boolean };

/** a and b are always on different traits. */
export type Rule =
  { tier: 1; a: Literal } | { tier: 2 | 3; a: Literal; b: Literal };

const TRAIT_SLOT: Record<TraitKey, number> = {
  cap: 0,
  colour: 1,
  marks: 2,
  stem: 3,
  ring: 4,
  under: 5,
};

/** Position of a trait in TRAITS and in traitIndices(). */
export const traitSlot = (trait: TraitKey): number => TRAIT_SLOT[trait];

/** How many values a trait has. */
export const traitSize = (trait: TraitKey): number => {
  const def = TRAITS.find((t) => t.key === trait);
  if (def === undefined) throw new RangeError(`unknown trait: ${trait}`);
  return def.values.length;
};

export const isTraitKey = (x: unknown): x is TraitKey =>
  TRAITS.some((t) => t.key === x);

/** The literals of a rule, in the order they are spoken. */
export const ruleLiterals = (rule: Rule): Literal[] =>
  rule.tier === 1 ? [rule.a] : [rule.a, rule.b];

/** The one or two traits a rule turns on. */
export const ruleTraits = (rule: Rule): TraitKey[] =>
  ruleLiterals(rule).map((literal) => literal.trait);

const holds = (literal: Literal, indices: readonly number[]): boolean =>
  (indices[traitSlot(literal.trait)] === literal.value) === literal.has;

/** Does this rule make this species deadly? */
export const ruleKills = (rule: Rule, speciesId: number): boolean => {
  const indices = traitIndices(speciesId);
  if (rule.tier === 1) return holds(rule.a, indices);
  const a = holds(rule.a, indices);
  const b = holds(rule.b, indices);
  return rule.tier === 2 ? a && b : a || b;
};

// --- validation ------------------------------------------------------------

/** A plain object, as JSON.parse gives one. For the strict parsers. */
export const isRecord = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

/** Has these own keys and no others. For the strict parsers. */
export const hasExactlyKeys = (
  record: Record<string, unknown>,
  keys: readonly string[]
): boolean => {
  // Own keys only: `in` would also find a key inherited from a prototype.
  const own = Object.keys(record);
  return (
    own.length === keys.length &&
    keys.every((key) => Object.hasOwn(record, key))
  );
};

const parseLiteral = (x: unknown): Literal | null => {
  if (!isRecord(x) || !hasExactlyKeys(x, ['trait', 'value', 'has'])) {
    return null;
  }
  const { trait, value, has } = x;
  if (!isTraitKey(trait)) return null;
  if (typeof value !== 'number' || !Number.isInteger(value)) return null;
  if (value < 0 || value >= traitSize(trait)) return null;
  if (typeof has !== 'boolean') return null;
  // `+ 0` turns the -0 that JSON can carry into a plain 0.
  return { trait, value: value + 0, has };
};

/**
 * Strict validator for a rule arriving from outside (a Call it request, a Log
 * row read back from Redis). Returns a fresh, clean Rule or null. Rejects
 * unknown keys, out-of-range values, a second literal on tier 1, a missing one
 * on tiers 2 and 3, and two literals on the same trait.
 */
export const parseRule = (x: unknown): Rule | null => {
  if (!isRecord(x)) return null;
  const tier = x['tier'];
  if (tier === 1) {
    if (!hasExactlyKeys(x, ['tier', 'a'])) return null;
    const a = parseLiteral(x['a']);
    return a === null ? null : { tier: 1, a };
  }
  if (tier === 2 || tier === 3) {
    if (!hasExactlyKeys(x, ['tier', 'a', 'b'])) return null;
    const a = parseLiteral(x['a']);
    const b = parseLiteral(x['b']);
    if (a === null || b === null || a.trait === b.trait) return null;
    return { tier, a, b };
  }
  return null;
};

/** A fresh, unfrozen copy of a rule. */
export const copyRule = (rule: Rule): Rule =>
  rule.tier === 1
    ? { tier: 1, a: { ...rule.a } }
    : { tier: rule.tier, a: { ...rule.a }, b: { ...rule.b } };

// --- wording (drafts; a human edits copy later) -----------------------------

// What a rule says about each trait value: [it is so, it is not so]. Each
// trait has its own predicate, so a sentence never needs "lacks": a cap shape,
// a stem and an underside are things a mushroom has or has not; a colour and
// a marking are things it is or is not. The ring has two values, so "not
// ringed" and "bare" are the same words.
const SAID: Record<TraitKey, readonly (readonly [string, string])[]> = {
  cap: [
    ['has a button cap', 'has no button cap'],
    ['has a dome cap', 'has no dome cap'],
    ['has a flat cap', 'has no flat cap'],
    ['has a funnel cap', 'has no funnel cap'],
    ['has a bell cap', 'has no bell cap'],
  ],
  colour: [
    ['is bone', 'is not bone'],
    ['is ochre', 'is not ochre'],
    ['is madder red', 'is not madder red'],
    ['is slate', 'is not slate'],
  ],
  marks: [
    ['is plain', 'is not plain'],
    ['is spotted', 'is not spotted'],
    ['is striped', 'is not striped'],
    ['is scaly', 'is not scaly'],
  ],
  stem: [
    ['has a slender stem', 'has no slender stem'],
    ['has a stout stem', 'has no stout stem'],
    ['has a crooked stem', 'has no crooked stem'],
  ],
  ring: [
    ['has a ring', 'has no ring'],
    ['has no ring', 'has a ring'],
  ],
  under: [
    ['has pale gills', 'has no pale gills'],
    ['has dark gills', 'has no dark gills'],
    ['has pores', 'has no pores'],
  ],
};

// Short labels for trait statistics: "ringed: 9 eaten, 9 dead".
const STAT: Record<TraitKey, readonly string[]> = {
  cap: ['button cap', 'dome cap', 'flat cap', 'funnel cap', 'bell cap'],
  colour: ['bone', 'ochre', 'madder', 'slate'],
  marks: ['plain', 'spotted', 'striped', 'scaly'],
  stem: ['slender stem', 'stout stem', 'crooked stem'],
  ring: ['ringed', 'bare'],
  under: ['pale gills', 'dark gills', 'pores'],
};

/** The label of a trait value in statistics: "funnel cap", "ringed". */
export const traitValueLabel = (trait: TraitKey, value: number): string => {
  const label = STAT[trait][value];
  if (label === undefined) {
    throw new RangeError(`no value ${value} for trait ${trait}`);
  }
  return label;
};

/**
 * What a literal says, as it stands in a rule sentence and on a Call it chip:
 * "has a funnel cap", "has no funnel cap", "is slate", "is not slate", "has
 * a ring", "has no ring".
 */
export const chipLabel = (literal: Literal): string => {
  const said = SAID[literal.trait][literal.value];
  if (said === undefined) {
    throw new RangeError(
      `no value ${literal.value} for trait ${literal.trait}`
    );
  }
  return said[literal.has ? 0 : 1];
};

/** The word between the two halves of a two-trait rule. */
export const ruleJoiner = (tier: 2 | 3): 'and' | 'or' =>
  tier === 2 ? 'and' : 'or';

/** The sentence shown to players: "Deadly if it is slate and has no ring." */
export const describeRule = (rule: Rule): string => {
  if (rule.tier === 1) return `Deadly if it ${chipLabel(rule.a)}.`;
  return `Deadly if it ${chipLabel(rule.a)} ${ruleJoiner(rule.tier)} ${chipLabel(rule.b)}.`;
};

/** One chip of the Call it builder: a literal and the words on it. */
export type Chip = { literal: Literal; label: string };

/**
 * The chips for one trait: for each value the "yes" chip, then the "no" chip.
 * The ring gives two chips, not four ("has a ring", "has no ring"), both as
 * "yes" literals. Fresh objects on every call.
 */
export const traitChips = (trait: TraitKey): Chip[] => {
  const size = traitSize(trait);
  const yes: Chip[] = [];
  for (let value = 0; value < size; value++) {
    const literal: Literal = { trait, value, has: true };
    yes.push({ literal, label: chipLabel(literal) });
  }
  return yes.flatMap((chip): Chip[] => {
    const literal: Literal = { ...chip.literal, has: false };
    const label = chipLabel(literal);
    // A "no" that some other value's "yes" already says is left out.
    return yes.some((other) => other.label === label)
      ? [chip]
      : [chip, { literal, label }];
  });
};

/**
 * Every chip of the Call it builder, in TRAITS order: 40 of them. A rule is
 * built as { tier, a: chip.literal } or { tier, a, b } with two chips of
 * different traits; which pairs can be the rule at all is theoryRules(tier)
 * on the server.
 */
export const callChips = (): Chip[] => TRAITS.flatMap((t) => traitChips(t.key));

/** The line on the plate that announces the day's form. */
export const tierAnnouncement = (tier: Tier): string => {
  if (tier === 1) return "Today's rule concerns one trait.";
  if (tier === 2) return "Today's rule concerns two traits, and needs both.";
  return "Today's rule concerns two traits, and either will do.";
};
