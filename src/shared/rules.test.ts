import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  callChips,
  chipLabel,
  copyRule,
  describeRule,
  parseRule,
  ruleJoiner,
  ruleKills,
  ruleLiterals,
  ruleTraits,
  tierAnnouncement,
  traitChips,
  traitSize,
  traitSlot,
  traitValueLabel,
} from './rules.ts';
import type { Literal, Rule } from './rules.ts';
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

test('describeRule reads as a sentence, one predicate per trait', () => {
  assert.equal(describeRule(hasRing), 'Deadly if it has a ring.');
  assert.equal(
    describeRule(ringNoStripes),
    'Deadly if it has a ring and is not striped.'
  );
  assert.equal(
    describeRule(funnelOrSpots),
    'Deadly if it has a funnel cap or is spotted.'
  );
  assert.equal(
    describeRule({
      tier: 2,
      a: { trait: 'colour', value: 3, has: true },
      b: { trait: 'ring', value: 0, has: false },
    }),
    'Deadly if it is slate and has no ring.'
  );
  assert.equal(ruleJoiner(2), 'and');
  assert.equal(ruleJoiner(3), 'or');
});

test('each trait has its own way of saying yes and no', () => {
  const said = (trait: Literal['trait'], value: number): [string, string] => [
    chipLabel({ trait, value, has: true }),
    chipLabel({ trait, value, has: false }),
  ];
  assert.deepEqual(said('cap', 3), ['has a funnel cap', 'has no funnel cap']);
  assert.deepEqual(said('colour', 3), ['is slate', 'is not slate']);
  assert.deepEqual(said('colour', 1), ['is ochre', 'is not ochre']);
  assert.deepEqual(said('marks', 1), ['is spotted', 'is not spotted']);
  assert.deepEqual(said('marks', 0), ['is plain', 'is not plain']);
  assert.deepEqual(said('stem', 2), [
    'has a crooked stem',
    'has no crooked stem',
  ]);
  assert.deepEqual(said('under', 2), ['has pores', 'has no pores']);
  assert.deepEqual(said('under', 1), ['has dark gills', 'has no dark gills']);
  // The ring has two values, so each chip can be reached two ways.
  assert.deepEqual(said('ring', 0), ['has a ring', 'has no ring']);
  assert.deepEqual(said('ring', 1), ['has no ring', 'has a ring']);
});

test('every literal of every trait has a chip label and a statistics label', () => {
  const phrases = new Set<string>();
  for (const t of TRAITS) {
    for (let value = 0; value < t.values.length; value++) {
      assert.ok(traitValueLabel(t.key, value).length > 0);
      for (const has of [true, false]) {
        const phrase = chipLabel({ trait: t.key, value, has });
        assert.match(phrase, /^(has|is) \S/);
        assert.doesNotMatch(phrase, /lacks|bare|ringed|no no|not not/);
        phrases.add(phrase);
      }
    }
  }
  // 42 literals; the ring's four say only "has a ring" and "has no ring".
  assert.equal(phrases.size, 40);
  assert.throws(
    () => chipLabel({ trait: 'ring', value: 2, has: true }),
    RangeError
  );
  assert.throws(() => traitValueLabel('ring', 2), RangeError);
});

test('the Call it builder gets one chip per thing that can be said', () => {
  const chips = callChips();
  assert.equal(chips.length, 40);
  assert.equal(new Set(chips.map((chip) => chip.label)).size, 40);
  for (const chip of chips) {
    assert.equal(chip.label, chipLabel(chip.literal));
    // Each chip is a literal parseRule accepts.
    assert.deepEqual(parseRule({ tier: 1, a: chip.literal }), {
      tier: 1,
      a: chip.literal,
    });
  }
  // In TRAITS order, each value's "yes" chip then its "no" chip.
  assert.deepEqual(
    chips.slice(0, 4).map((chip) => chip.label),
    [
      'has a button cap',
      'has no button cap',
      'has a dome cap',
      'has no dome cap',
    ]
  );
  assert.deepEqual(traitChips('ring'), [
    { literal: { trait: 'ring', value: 0, has: true }, label: 'has a ring' },
    { literal: { trait: 'ring', value: 1, has: true }, label: 'has no ring' },
  ]);
  assert.deepEqual(
    traitChips('colour').map((chip) => chip.label),
    [
      'is bone',
      'is not bone',
      'is ochre',
      'is not ochre',
      'is madder red',
      'is not madder red',
      'is slate',
      'is not slate',
    ]
  );
  // Fresh objects each time: a caller may keep or change them.
  assert.notEqual(callChips()[0]?.literal, callChips()[0]?.literal);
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
