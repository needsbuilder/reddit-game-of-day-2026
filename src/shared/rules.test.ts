import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  chipLabel,
  copyRule,
  describeLiteral,
  describeRule,
  parseRule,
  ruleKills,
  ruleLiterals,
  ruleTraits,
  tierAnnouncement,
  traitSize,
  traitSlot,
  traitValueLabel,
} from './rules.ts';
import type { Rule } from './rules.ts';
import {
  SPECIES_COUNT,
  TRAITS,
  speciesIdFromIndices,
  traitIndices,
} from './species.ts';

// cap, colour, marks, stem, ring, under
const ringedStripedFunnel = speciesIdFromIndices([3, 1, 2, 2, 0, 2]);
const bareStripedFunnel = speciesIdFromIndices([3, 1, 2, 2, 1, 2]);
const ringedPlainDome = speciesIdFromIndices([1, 0, 0, 0, 0, 0]);
const barePlainDome = speciesIdFromIndices([1, 0, 0, 0, 1, 0]);

const hasRing: Rule = { tier: 1, a: { trait: 'ring', value: 0, has: true } };
const ringNoStripes: Rule = {
  tier: 2,
  a: { trait: 'ring', value: 0, has: true },
  b: { trait: 'marks', value: 2, has: false },
};
const funnelOrSpots: Rule = {
  tier: 3,
  a: { trait: 'cap', value: 3, has: true },
  b: { trait: 'marks', value: 1, has: true },
};

test('traitSlot and traitSize agree with TRAITS', () => {
  TRAITS.forEach((t, slot) => {
    assert.equal(traitSlot(t.key), slot);
    assert.equal(traitSize(t.key), t.values.length);
  });
});

test('a tier 1 rule kills exactly the species its literal holds for', () => {
  assert.equal(ruleKills(hasRing, ringedStripedFunnel), true);
  assert.equal(ruleKills(hasRing, bareStripedFunnel), false);
  let kills = 0;
  for (let id = 0; id < SPECIES_COUNT; id++) {
    const ringed = traitIndices(id)[4] === 0;
    assert.equal(ruleKills(hasRing, id), ringed);
    if (ringed) kills += 1;
  }
  assert.equal(kills, SPECIES_COUNT / 2);
});

test('a tier 2 rule needs both literals', () => {
  assert.equal(ruleKills(ringNoStripes, ringedPlainDome), true);
  assert.equal(ruleKills(ringNoStripes, ringedStripedFunnel), false);
  assert.equal(ruleKills(ringNoStripes, barePlainDome), false);
  assert.equal(ruleKills(ringNoStripes, bareStripedFunnel), false);
});

test('a tier 3 rule needs either literal', () => {
  assert.equal(ruleKills(funnelOrSpots, ringedStripedFunnel), true);
  assert.equal(ruleKills(funnelOrSpots, ringedPlainDome), false);
  const spottedDome = speciesIdFromIndices([1, 0, 1, 0, 0, 0]);
  assert.equal(ruleKills(funnelOrSpots, spottedDome), true);
});

test('ruleLiterals and ruleTraits list what a rule turns on', () => {
  assert.deepEqual(ruleTraits(hasRing), ['ring']);
  assert.deepEqual(ruleTraits(ringNoStripes), ['ring', 'marks']);
  assert.equal(ruleLiterals(funnelOrSpots).length, 2);
});

test('parseRule accepts well-formed rules and returns a clean copy', () => {
  for (const rule of [hasRing, ringNoStripes, funnelOrSpots]) {
    const parsed = parseRule(JSON.parse(JSON.stringify(rule)));
    assert.deepEqual(parsed, rule);
    assert.notEqual(parsed, rule);
  }
});

test('parseRule rejects everything else', () => {
  const a = { trait: 'ring', value: 0, has: true };
  const b = { trait: 'marks', value: 2, has: false };
  const bad: unknown[] = [
    null,
    undefined,
    'Deadly if it has a ring',
    42,
    [],
    {},
    { tier: 0, a },
    { tier: 4, a, b },
    { tier: '1', a },
    { tier: 1 },
    { tier: 1, a, b }, // a second literal on a one-trait rule
    { tier: 2, a }, // a missing one on a two-trait rule
    { tier: 2, a, b: a }, // both on the same trait
    { tier: 2, a, b: { trait: 'ring', value: 1, has: false } },
    { tier: 3, a, b, c: b },
    { tier: 1, a, note: 'hello' },
    { tier: 1, a: { ...a, trait: 'smell' } },
    { tier: 1, a: { ...a, value: 2 } }, // ring has two values
    { tier: 1, a: { ...a, value: -1 } },
    { tier: 1, a: { ...a, value: 0.5 } },
    { tier: 1, a: { ...a, value: '0' } },
    { tier: 1, a: { ...a, has: 1 } },
    { tier: 1, a: { ...a, extra: true } },
    { tier: 1, a: { trait: 'ring', value: 0 } },
    { tier: 1, a: [a] },
  ];
  for (const x of bad) {
    assert.equal(parseRule(x), null, JSON.stringify(x));
  }
});

test('parseRule counts own keys only', () => {
  const a = { trait: 'cap', value: 1, has: true };
  // No own `a`, an unknown own key in its place.
  const inherited: unknown = Object.assign(Object.create({ a }), {
    tier: 1,
    zzz: 1,
  });
  assert.equal(parseRule(inherited), null);
  const literal: unknown = {
    tier: 1,
    a: Object.assign(Object.create({ has: true }), {
      trait: 'cap',
      value: 1,
      zzz: 1,
    }),
  };
  assert.equal(parseRule(literal), null);
});

test('parseRule turns the -0 that JSON can carry into 0', () => {
  const parsed = parseRule(
    JSON.parse('{"tier":1,"a":{"trait":"cap","value":-0,"has":true}}')
  );
  assert.ok(parsed !== null);
  assert.ok(Object.is(parsed.a.value, 0));
});

test('copyRule gives a fresh, writable copy', () => {
  for (const rule of [hasRing, ringNoStripes, funnelOrSpots]) {
    const frozen = Object.freeze({ ...rule, a: Object.freeze({ ...rule.a }) });
    const copy = copyRule(frozen);
    assert.deepEqual(copy, rule);
    assert.notEqual(copy.a, frozen.a);
    assert.equal(Object.isFrozen(copy), false);
    assert.equal(Object.isFrozen(copy.a), false);
  }
});

test('describeRule builds the sentence from chips', () => {
  assert.equal(describeRule(hasRing), 'Deadly if it has a ring');
  assert.equal(
    describeRule(ringNoStripes),
    'Deadly if it has a ring and lacks stripes'
  );
  assert.equal(
    describeRule(funnelOrSpots),
    'Deadly if it has a funnel cap or has spots'
  );
});

test('the absence values are never phrased as things to have', () => {
  assert.equal(
    describeLiteral({ trait: 'marks', value: 0, has: true }),
    'has no markings'
  );
  assert.equal(
    describeLiteral({ trait: 'marks', value: 0, has: false }),
    'has markings'
  );
  assert.equal(
    describeLiteral({ trait: 'ring', value: 1, has: true }),
    'has no ring'
  );
  assert.equal(
    describeLiteral({ trait: 'ring', value: 1, has: false }),
    'has a ring'
  );
  assert.equal(
    describeLiteral({ trait: 'ring', value: 0, has: false }),
    'lacks a ring'
  );
  assert.equal(
    describeLiteral({ trait: 'colour', value: 1, has: true }),
    'has an ochre cap'
  );
  assert.equal(
    describeLiteral({ trait: 'under', value: 2, has: false }),
    'lacks pores'
  );
});

test('every literal of every trait has a phrase and a statistics label', () => {
  const phrases = new Set<string>();
  for (const t of TRAITS) {
    for (let value = 0; value < t.values.length; value++) {
      assert.ok(chipLabel(t.key, value).length > 0);
      assert.ok(traitValueLabel(t.key, value).length > 0);
      for (const has of [true, false]) {
        const phrase = describeLiteral({ trait: t.key, value, has });
        assert.match(phrase, /^(has|lacks) \S/);
        assert.doesNotMatch(phrase, /plain|bare|lacks no/);
        phrases.add(phrase);
      }
    }
  }
  // 42 literals; "has a ring" is both "has ringed" and "lacks bare".
  assert.equal(phrases.size, 41);
  assert.throws(() => chipLabel('ring', 2), RangeError);
});

test('tierAnnouncement names the form of the day', () => {
  assert.equal(tierAnnouncement(1), "Today's rule concerns one trait.");
  assert.equal(
    tierAnnouncement(2),
    "Today's rule concerns two traits, and needs both."
  );
  assert.equal(
    tierAnnouncement(3),
    "Today's rule concerns two traits, and either will do."
  );
});
