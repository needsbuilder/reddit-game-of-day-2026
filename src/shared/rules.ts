// The rule grammar: what a rule is, how to test one against a species, and how
// to say one out loud. Client-safe: nothing here knows which rule is hidden.

import { TRAITS, traitIndices } from './species.ts';
import type { TraitKey } from './species.ts';

/** 1 = one trait. 2 = two traits, both needed. 3 = two traits, either. */
export type Tier = 1 | 2 | 3;

/** "has a funnel cap" / "lacks a funnel cap". value indexes the trait's values. */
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

// What goes after "has" / "lacks" on a chip. Two values are absences rather
// than things ("plain", "bare"), so they are phrased the other way round below.
const CHIP: Record<TraitKey, readonly string[]> = {
  cap: [
    'a button cap',
    'a dome cap',
    'a flat cap',
    'a funnel cap',
    'a bell cap',
  ],
  colour: ['a bone cap', 'an ochre cap', 'a madder cap', 'a slate cap'],
  marks: ['no markings', 'spots', 'stripes', 'scales'],
  stem: ['a slender stem', 'a stout stem', 'a crooked stem'],
  ring: ['a ring', 'no ring'],
  under: ['pale gills', 'dark gills', 'pores'],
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

const labelAt = (
  table: Record<TraitKey, readonly string[]>,
  trait: TraitKey,
  value: number
): string => {
  const label = table[trait][value];
  if (label === undefined) {
    throw new RangeError(`no value ${value} for trait ${trait}`);
  }
  return label;
};

/** The noun on a Call it chip: "a funnel cap", "spots", "no ring". */
export const chipLabel = (trait: TraitKey, value: number): string =>
  labelAt(CHIP, trait, value);

/** The label of a trait value in statistics: "funnel cap", "ringed". */
export const traitValueLabel = (trait: TraitKey, value: number): string =>
  labelAt(STAT, trait, value);

// The values that mean "nothing there", and what their presence is called.
const ABSENCES: readonly { trait: TraitKey; value: number; thing: string }[] = [
  { trait: 'marks', value: 0, thing: 'markings' },
  { trait: 'ring', value: 1, thing: 'a ring' },
];

/** "has a ring", "lacks stripes", "has no markings", "has a ring" (for lacks bare). */
export const describeLiteral = (literal: Literal): string => {
  const absence = ABSENCES.find(
    (a) => a.trait === literal.trait && a.value === literal.value
  );
  if (absence !== undefined) {
    // "has plain" is "has no markings"; "lacks plain" is "has markings".
    return literal.has
      ? `has ${chipLabel(literal.trait, literal.value)}`
      : `has ${absence.thing}`;
  }
  const verb = literal.has ? 'has' : 'lacks';
  return `${verb} ${chipLabel(literal.trait, literal.value)}`;
};

/** The sentence shown to players: "Deadly if it has a ring and lacks stripes". */
export const describeRule = (rule: Rule): string => {
  if (rule.tier === 1) return `Deadly if it ${describeLiteral(rule.a)}`;
  const joiner = rule.tier === 2 ? 'and' : 'or';
  return `Deadly if it ${describeLiteral(rule.a)} ${joiner} ${describeLiteral(rule.b)}`;
};

/** The line on the plate that announces the day's form. */
export const tierAnnouncement = (tier: Tier): string => {
  if (tier === 1) return "Today's rule concerns one trait.";
  if (tier === 2) return "Today's rule concerns two traits, and needs both.";
  return "Today's rule concerns two traits, and either will do.";
};
