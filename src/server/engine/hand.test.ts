import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Rule } from '../../shared/rules.ts';
import {
  SPECIES_COUNT,
  speciesIdFromIndices,
  traitIndices,
} from '../../shared/species.ts';
import { testBit } from './bits.ts';
import { openFlush, parseOpenedFlush } from './flush.ts';
import type { FlushRef } from './flush.ts';
import { foldLog } from './fold.ts';
import {
  HAND_SIZE,
  PLATE_SIZE,
  dealHand,
  dealHandReport,
  isLegalHand,
  platePreview,
} from './hand.ts';
import { standingIndices, theoryAt } from './theories.ts';

const NOW = 1_800_000_000_000;
const salt = (name: string): string => name.padEnd(32, '.');
const ref: FlushRef = {
  salt: salt('hand-test'),
  launch: '2026-12-07',
  day: 4,
  flush: 1,
};
const opened = openFlush(ref, NOW);

test('a hand is the same every time it is dealt', () => {
  const a = dealHand(opened, { ...ref, uid: 't2_abc' });
  assert.equal(a.length, HAND_SIZE);
  for (let i = 0; i < 5; i++) {
    assert.deepEqual(dealHand(opened, { ...ref, uid: 't2_abc' }), a);
  }
  // From the stored record too, as a route will deal it.
  const stored = parseOpenedFlush(JSON.parse(JSON.stringify(opened)));
  assert.ok(stored !== null);
  assert.deepEqual(dealHand(stored, { ...ref, uid: 't2_abc' }), a);
});

test('different players, days, flushes and salts get different hands', () => {
  const base = dealHand(opened, { ...ref, uid: 't2_abc' }).join();
  assert.notEqual(dealHand(opened, { ...ref, uid: 't2_abd' }).join(), base);
  const other = (change: Partial<FlushRef>): string => {
    const key = { ...ref, ...change };
    return dealHand(openFlush(key, NOW), { ...key, uid: 't2_abc' }).join();
  };
  assert.notEqual(other({ day: 5 }), base);
  assert.notEqual(other({ flush: 2 }), base);
  assert.notEqual(other({ salt: salt('other') }), base);
});

test('hands across players cover the book, not a fixed few species', () => {
  const seen = new Set<number>();
  for (let u = 0; u < 400; u++) {
    for (const id of dealHand(opened, { ...ref, uid: `t2_${u}` })) seen.add(id);
  }
  assert.ok(seen.size > 600, `${seen.size} species seen`);
});

test('a dealt hand is legal under the hidden rule', () => {
  const seedSpecies = opened.seeds.map((s) => s.species);
  for (let u = 0; u < 200; u++) {
    assert.ok(
      isLegalHand(
        dealHand(opened, { ...ref, uid: `t2_${u}` }),
        opened.rule,
        seedSpecies
      )
    );
  }
});

test('a hand says nothing about the rule: it suits every theory still standing', () => {
  // If hands were dealt against the hidden rule alone, each would refute
  // every standing theory that gives it no deadly mushroom, or four or five.
  // Pooled, a few dozen hands would name the rule with nobody eating.
  for (let day = 1; day <= 7; day++) {
    for (let flush = 1; flush <= 3; flush++) {
      const key = { ...ref, day, flush };
      const flushOpened = openFlush(key, NOW);
      const standing = foldLog(
        flushOpened.tier,
        flushOpened.seeds,
        flushOpened.barred
      ).standing;
      const theories = standingIndices(standing).map((index) =>
        theoryAt(flushOpened.tier, index)
      );
      assert.ok(theories.length >= 3);
      for (let u = 0; u < 60; u++) {
        const deal = dealHandReport(flushOpened, { ...key, uid: `t2_${u}` });
        assert.equal(deal.lastResort, false);
        for (const theory of theories) {
          const deadly = deal.hand.filter((id) =>
            testBit(theory.kills, id)
          ).length;
          assert.ok(
            deadly >= 1 && deadly <= 3,
            `day ${day} flush ${flush} player ${u}: ${deadly} deadly`
          );
        }
      }
    }
  }
});

test('isLegalHand enforces each constraint', () => {
  // Deadly if ringed. cap, colour, marks, stem, ring, under.
  const rule: Rule = { tier: 1, a: { trait: 'ring', value: 0, has: true } };
  const seed = speciesIdFromIndices([0, 0, 0, 0, 0, 0]);
  const near = speciesIdFromIndices([0, 0, 0, 1, 1, 1]); // shares 3 with the seed, safe
  const deadly = speciesIdFromIndices([1, 1, 1, 1, 0, 1]);
  const deadly2 = speciesIdFromIndices([2, 2, 2, 2, 0, 2]);
  const deadly3 = speciesIdFromIndices([3, 3, 3, 0, 0, 0]);
  const safe = speciesIdFromIndices([4, 3, 2, 2, 1, 0]);
  const safe2 = speciesIdFromIndices([2, 1, 3, 0, 1, 2]);
  const safe3 = speciesIdFromIndices([3, 2, 1, 1, 1, 0]);

  const safe4 = speciesIdFromIndices([1, 0, 2, 2, 1, 2]);
  const deadly4 = speciesIdFromIndices([4, 1, 0, 2, 0, 1]);
  const twin = speciesIdFromIndices([4, 3, 2, 2, 1, 1]); // `safe` with other gills
  const legal = (hand: number[]): boolean => isLegalHand(hand, rule, [seed]);

  assert.equal(legal([near, deadly, deadly2, safe, safe2]), true);
  assert.equal(legal([near, deadly, deadly2, safe]), false, 'four mushrooms');
  assert.equal(legal([near, deadly, deadly, safe, safe2]), false, 'a repeat');
  assert.equal(
    legal([seed, near, deadly, safe, safe2]),
    false,
    'a seed species'
  );
  assert.equal(
    legal([near, safe, safe2, safe3, safe4]),
    false,
    'no deadly one'
  );
  assert.equal(
    legal([deadly, deadly2, deadly3, deadly4, safe]),
    false,
    'one safe'
  );
  assert.equal(
    legal([deadly, deadly2, deadly3, safe, safe2]),
    true,
    'two safe will do'
  );
  assert.equal(
    legal([deadly, deadly2, safe, safe2, safe3]),
    false,
    'nothing like a seed'
  );
  assert.equal(
    legal([near, deadly, deadly2, safe, twin]),
    false,
    'two a trait apart'
  );
});

test('the feed card shows three different-looking species, the same all day', () => {
  for (let day = 1; day <= 60; day++) {
    const plate = platePreview({ salt: ref.salt, day });
    assert.equal(plate.length, PLATE_SIZE);
    assert.deepEqual(platePreview({ salt: ref.salt, day }), plate);
    for (const id of plate) assert.ok(id >= 0 && id < SPECIES_COUNT);
    assert.equal(
      new Set(plate.map((id) => traitIndices(id)[0])).size,
      PLATE_SIZE
    );
    assert.equal(
      new Set(plate.map((id) => traitIndices(id)[1])).size,
      PLATE_SIZE
    );
  }
  assert.notDeepEqual(
    platePreview({ salt: ref.salt, day: 1 }),
    platePreview({ salt: ref.salt, day: 2 })
  );
});

test('the feed card checks its day and its salt like everything else', () => {
  for (const day of [0, 1.5, Number.NaN, -3]) {
    assert.throws(() => platePreview({ salt: ref.salt, day }), RangeError);
  }
  assert.throws(() => platePreview({ salt: '', day: 1 }), RangeError);
  assert.throws(
    () => dealHand(opened, { ...ref, salt: 'short', uid: 't2_abc' }),
    RangeError
  );
});
