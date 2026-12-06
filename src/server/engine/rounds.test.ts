// A busy day: 200 flushes in one day, past a full cycle of tier 3's 134
// rules, for several installations. Every flush must open playable: its
// seeds found by the search (no fallback), the standing theories inside
// SEED_BAND, never cracked before anyone eats. What is barred is worked out
// here again from the design (the day's rounds, see flush.ts) and must match.
//
// Before rounds existed, a day that had used 133 of tier 3's rules opened
// its 136th flush with one theory left: cracked at the opening, no page
// could be stored, and the day stopped dealing hands.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ruleKills, ruleTraits } from '../../shared/rules.ts';
import type { Rule } from '../../shared/rules.ts';
import { SPECIES_COUNT } from '../../shared/species.ts';
import { MIN_ROUND_POOL, seedSearchOf } from './flush.ts';
import { SEED_BAND, foldFlush, openFlush, theoryRules } from './index.ts';
import type { FlushRef, OpenedFlush } from './index.ts';

const NOW = 1_800_000_000_000;
const FLUSHES = 200;
const INSTALLS = [
  { salt: '5a17'.repeat(16), launch: '2026-12-07' }, // the server tests' salt, a Monday
  { salt: 'rounds-alpha-5f1c9d2e7ab34c06e8xx', launch: '2026-12-09' },
  { salt: 'rounds-beta-0b7e4a91c3d25f68aa1xx', launch: '2026-12-12' },
  { salt: 'rounds-gamma-9c2d6f03b1e847a5d4xx', launch: '2027-01-04' },
];

// Which species a rule condemns: two rules are the same if this is.
const SIGNATURES = new Map<string, string>();
const signature = (rule: Rule): string => {
  const key = JSON.stringify(rule);
  const known = SIGNATURES.get(key);
  if (known !== undefined) return known;
  let bits = '';
  for (let id = 0; id < SPECIES_COUNT; id++) {
    bits += ruleKills(rule, id) ? '1' : '0';
  }
  SIGNATURES.set(key, bits);
  return bits;
};

const THEORIES = {
  1: theoryRules(1),
  2: theoryRules(2),
  3: theoryRules(3),
} as const;

const samePair = (a: Rule, b: Rule): boolean => {
  const x = ruleTraits(a);
  const y = ruleTraits(b);
  return x.length === 2 && y.length === 2 && y.every((t) => x.includes(t));
};

const daysOf = (install: { salt: string; launch: string }): OpenedFlush[] => {
  const flushes: OpenedFlush[] = [];
  for (let flush = 1; flush <= FLUSHES; flush++) {
    flushes.push(openFlush({ ...install, day: 1, flush }, NOW));
  }
  return flushes;
};

test(`a day of ${FLUSHES} flushes opens every one playable`, () => {
  for (const install of INSTALLS) {
    for (const [i, opened] of daysOf(install).entries()) {
      const ref: FlushRef = { ...install, day: 1, flush: i + 1 };
      const where = `${install.salt.slice(0, 12)} flush ${ref.flush}`;
      assert.equal(seedSearchOf(ref).fallback, false, `${where}: no seeds`);
      const fold = foldFlush(opened, []);
      assert.equal(fold.cracked, false, `${where}: cracked at the opening`);
      const band = SEED_BAND[opened.tier];
      assert.ok(
        fold.standing.count >= band.min && fold.standing.count <= band.max,
        `${where}: ${fold.standing.count} standing`
      );
      const all = THEORIES[opened.tier].length;
      assert.ok(
        opened.barred.length <= all * (1 - MIN_ROUND_POOL),
        `${where}: ${opened.barred.length} barred`
      );
    }
  }
});

test('barred is what the rounds exclude, and no round repeats a rule', () => {
  let rounds = 0;
  for (const install of INSTALLS) {
    const flushes = daysOf(install);
    // The rules of the current round, by tier.
    let used = new Set<string>();
    let previous: Rule | null = null;
    for (const [i, opened] of flushes.entries()) {
      const all: readonly Rule[] = THEORIES[opened.tier];
      if (i > 0 && previous !== null) {
        const prior: Rule = previous;
        const fresh: Rule[] = all.filter((rule) => !samePair(rule, prior));
        let unused: Rule[] = fresh.filter((rule) => !used.has(signature(rule)));
        if (unused.length < all.length * MIN_ROUND_POOL) {
          rounds += 1;
          used = new Set<string>();
          unused = fresh;
        }
        const allowed = new Set<string>(unused.map(signature));
        const expected: string[] = all
          .filter((rule) => !allowed.has(signature(rule)))
          .map(signature)
          .sort();
        assert.deepEqual(
          opened.barred.map(signature).sort(),
          expected,
          `${install.salt.slice(0, 12)} flush ${i + 1}`
        );
        assert.ok(!used.has(signature(opened.rule)), 'a round repeats a rule');
      }
      // Tiers only rise within a day: a rule of a lower tier never comes back.
      if (i > 0 && flushes[i - 1]?.tier !== opened.tier) used = new Set();
      used.add(signature(opened.rule));
      previous = opened.rule;
    }
  }
  // Several rounds per day, so the test covers the turn of a round.
  assert.ok(rounds >= INSTALLS.length * 3, `only ${rounds} rounds`);
});
