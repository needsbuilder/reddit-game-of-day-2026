import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_STANDING } from '../../shared/log.ts';
import {
  describeRule,
  ruleKills,
  ruleLiterals,
  ruleTraits,
} from '../../shared/rules.ts';
import type { Rule, Tier } from '../../shared/rules.ts';
import { SPECIES_COUNT } from '../../shared/species.ts';
import { popcount, testBit } from './bits.ts';
import {
  KILL_BAND,
  afterTasting,
  enumerateTheories,
  everyTheory,
  isStanding,
  isTheory,
  killSet,
  killVotes,
  sameKillSet,
  standingIndices,
  startingTheories,
  theoryAt,
  theoryIndex,
  theoryRules,
  theorySet,
  withoutTheory,
} from './theories.ts';

const TIERS: readonly Tier[] = [1, 2, 3];

const negations = (rule: Rule): number =>
  (rule.a.has ? 0 : 1) + (rule.tier === 1 || rule.b.has ? 0 : 1);

test('the chosen bands give 21, 266 and 134 theories', () => {
  assert.deepEqual(KILL_BAND, {
    1: { min: 20, max: 55 },
    2: { min: 16, max: 40 },
    3: { min: 20, max: 55 },
  });
  assert.equal(theorySet(1).theories.length, 21);
  assert.equal(theorySet(2).theories.length, 266);
  assert.equal(theorySet(3).theories.length, 134);
});

test('the candidate bands documented in theories.ts count as documented', () => {
  // [min, max, tier 2, tier 3]
  const table: [number, number, number, number][] = [
    [20, 55, 261, 134],
    [20, 40, 174, 40],
    [16, 40, 266, 40],
    [12.5, 40, 352, 40],
    [16, 55, 353, 134],
    [12.5, 55, 439, 134],
    [10, 55, 458, 134],
    [20, 50, 231, 134],
    [20, 56, 261, 143],
    [20, 60, 317, 153],
  ];
  for (const [min, max, tier2, tier3] of table) {
    assert.equal(
      enumerateTheories(2, { min, max }).length,
      tier2,
      `tier 2 at ${min}-${max}`
    );
    assert.equal(
      enumerateTheories(3, { min, max }).length,
      tier3,
      `tier 3 at ${min}-${max}`
    );
  }
  assert.equal(enumerateTheories(1, { min: 20, max: 55 }).length, 21);
});

test('the sentence shapes are as documented', () => {
  const spec = enumerateTheories(2, { min: 20, max: 55 });
  assert.equal(spec.filter((t) => negations(t.rule) === 0).length, 0);
  assert.equal(spec.filter((t) => negations(t.rule) === 1).length, 174);
  assert.equal(spec.filter((t) => negations(t.rule) === 2).length, 87);
  assert.equal(
    enumerateTheories(2, { min: 16, max: 40 }).filter(
      (t) => negations(t.rule) === 0
    ).length,
    12
  );
  assert.ok(theorySet(1).theories.every((t) => negations(t.rule) === 0));
  assert.ok(theorySet(3).theories.every((t) => negations(t.rule) === 0));
  // Tier 2: 254 rules where one trait condemns and one pardons, and the 12
  // where both condemn, every one of those built on the ring.
  const tierTwo = theorySet(2).theories.map((t) => t.rule);
  assert.equal(tierTwo.filter((rule) => negations(rule) === 1).length, 254);
  const bothCondemn = tierTwo.filter((rule) => negations(rule) === 0);
  assert.equal(bothCondemn.length, 12);
  for (const rule of bothCondemn) {
    const traits = ruleTraits(rule);
    assert.ok(traits.includes('ring'));
    assert.ok(traits.includes('stem') || traits.includes('under'));
    assert.equal(popcount(killSet(rule)), SPECIES_COUNT / 6);
  }
  assert.ok(
    bothCondemn
      .map(describeRule)
      .includes('Deadly if it has a ring and has pores.')
  );
  // In a mixed pair the condemning literal is spoken first.
  assert.ok(tierTwo.every((rule) => rule.a.has));
});

test('every theory is of its tier, inside the band, and its kill set is right', () => {
  for (const tier of TIERS) {
    const band = KILL_BAND[tier];
    for (const theory of theorySet(tier).theories) {
      assert.equal(theory.rule.tier, tier);
      const rate = (100 * theory.killCount) / SPECIES_COUNT;
      assert.ok(
        rate >= band.min && rate <= band.max,
        describeRule(theory.rule)
      );
      let kills = 0;
      for (let id = 0; id < SPECIES_COUNT; id++) {
        const dies = ruleKills(theory.rule, id);
        assert.equal(testBit(theory.kills, id), dies);
        if (dies) kills += 1;
      }
      assert.equal(kills, theory.killCount);
    }
  }
});

test('no two theories of a tier kill the same species', () => {
  for (const tier of TIERS) {
    const set = theorySet(tier);
    assert.equal(
      new Set(set.theories.map((t) => t.key)).size,
      set.theories.length
    );
    assert.equal(set.byKey.size, set.theories.length);
  }
});

test('a duplicate kill set is represented by its most natural phrasing', () => {
  const sentences = theorySet(1).theories.map((t) => describeRule(t.rule));
  assert.ok(sentences.includes('Deadly if it has a ring.'));
  assert.ok(sentences.includes('Deadly if it has no ring.'));
  // "not ringed" and "not bare" are the same two rules and were merged: a
  // theory never denies a ring value.
  assert.ok(theorySet(1).theories.every((t) => t.rule.a.has));
  for (const tier of TIERS) {
    for (const theory of theorySet(tier).theories) {
      for (const literal of ruleLiterals(theory.rule)) {
        assert.ok(literal.trait !== 'ring' || literal.has);
      }
    }
  }
});

test('theorySet is built once', () => {
  assert.equal(theorySet(2), theorySet(2));
});

test('a theory rule cannot be written to', () => {
  for (const tier of TIERS) {
    for (const theory of theorySet(tier).theories) {
      const { rule } = theory;
      assert.ok(Object.isFrozen(rule) && Object.isFrozen(rule.a));
      if (rule.tier !== 1) assert.ok(Object.isFrozen(rule.b));
    }
  }
  const rule = theoryAt(2, 0).rule;
  const sentence = describeRule(rule);
  assert.throws(() => {
    rule.a.has = !rule.a.has;
  }, TypeError);
  assert.throws(() => {
    rule.a = { trait: 'cap', value: 0, has: true };
  }, TypeError);
  assert.equal(describeRule(theoryAt(2, 0).rule), sentence);
});

test('theoryRules hands out copies of every theory', () => {
  for (const tier of TIERS) {
    const rules = theoryRules(tier);
    assert.deepEqual(
      rules,
      theorySet(tier).theories.map((theory) => theory.rule)
    );
    const [first] = rules;
    assert.ok(first !== undefined);
    first.a.has = !first.a.has; // a copy: this must not throw or leak
    assert.notDeepEqual(first, theoryAt(tier, 0).rule);
  }
});

test('no tier comes near the bound the Log parser puts on standing', () => {
  for (const tier of TIERS) {
    assert.ok(theorySet(tier).theories.length < MAX_STANDING / 2);
  }
});

test('a flush starts from its tier minus the barred rules', () => {
  const [first, second] = theorySet(3).theories;
  assert.ok(first !== undefined && second !== undefined);
  const start = startingTheories(3, [first.rule, second.rule, first.rule]);
  assert.equal(start.count, 132);
  assert.deepEqual(standingIndices(start).slice(0, 2), [2, 3]);
  assert.equal(startingTheories(3, []).count, 134);
  // The full set is untouched.
  assert.equal(everyTheory(3).count, 134);
});

test('killers is the transpose of the kill sets', () => {
  for (const tier of TIERS) {
    const set = theorySet(tier);
    for (let id = 0; id < SPECIES_COUNT; id += 37) {
      const row = set.killers[id];
      assert.ok(row !== undefined);
      set.theories.forEach((theory, index) => {
        assert.equal(testBit(row, index), ruleKills(theory.rule, id));
      });
    }
  }
});

test('a guess is matched to a theory by what it kills, not how it is phrased', () => {
  const hasRing: Rule = { tier: 1, a: { trait: 'ring', value: 0, has: true } };
  const lacksBare: Rule = {
    tier: 1,
    a: { trait: 'ring', value: 1, has: false },
  };
  assert.ok(sameKillSet(hasRing, lacksBare));
  assert.equal(theoryIndex(1, lacksBare), theoryIndex(1, hasRing));
  assert.ok(theoryIndex(1, hasRing) >= 0);

  const a: Rule = {
    tier: 2,
    a: { trait: 'ring', value: 0, has: true },
    b: { trait: 'marks', value: 2, has: false },
  };
  const swapped: Rule = {
    tier: 2,
    a: { trait: 'marks', value: 2, has: false },
    b: { trait: 'ring', value: 1, has: false },
  };
  assert.ok(isTheory(2, a));
  assert.equal(theoryIndex(2, swapped), theoryIndex(2, a));
});

test('rules outside the band are not theories', () => {
  // "has a ring and is striped" kills 12.5%: too few.
  const ringAndStripes: Rule = {
    tier: 2,
    a: { trait: 'ring', value: 0, has: true },
    b: { trait: 'marks', value: 2, has: true },
  };
  assert.equal(popcount(killSet(ringAndStripes)), 180);
  assert.equal(isTheory(2, ringAndStripes), false);
  // "has a ring and has pores" kills 16.7%: inside the band since it went
  // down to 16%.
  assert.equal(
    isTheory(2, {
      tier: 2,
      a: { trait: 'ring', value: 0, has: true },
      b: { trait: 'under', value: 2, has: true },
    }),
    true
  );
  // "has no funnel cap" kills 80%: too many.
  assert.equal(
    isTheory(1, { tier: 1, a: { trait: 'cap', value: 3, has: false } }),
    false
  );
  // A tier 1 rule is not a tier 2 theory even though it is a tier 1 theory.
  assert.equal(
    isTheory(2, { tier: 1, a: { trait: 'ring', value: 0, has: true } }),
    false
  );
});

test('a tasting leaves standing exactly the theories that predicted it', () => {
  for (const tier of TIERS) {
    const set = theorySet(tier);
    const all = everyTheory(tier);
    assert.equal(all.count, set.theories.length);
    for (const id of [0, 517, 1439]) {
      const votes = killVotes(all, id);
      const died = afterTasting(all, id, true);
      const lived = afterTasting(all, id, false);
      assert.equal(died.count, votes);
      assert.equal(lived.count, all.count - votes);
      set.theories.forEach((theory, index) => {
        assert.equal(isStanding(died, index), ruleKills(theory.rule, id));
        assert.equal(isStanding(lived, index), !ruleKills(theory.rule, id));
      });
      assert.equal(standingIndices(died).length, died.count);
      // The original is untouched.
      assert.equal(all.count, set.theories.length);
    }
  }
});

test('striking a theory removes it once', () => {
  const all = everyTheory(3);
  const once = withoutTheory(all, 5);
  assert.equal(once.count, all.count - 1);
  assert.equal(isStanding(once, 5), false);
  assert.equal(isStanding(all, 5), true);
  assert.equal(withoutTheory(once, 5), once);
  assert.equal(withoutTheory(once, -1), once);
});
