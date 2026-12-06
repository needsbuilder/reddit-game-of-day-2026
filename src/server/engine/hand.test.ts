import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LogEntry } from '../../shared/log.ts';
import { ruleKills } from '../../shared/rules.ts';
import type { Rule } from '../../shared/rules.ts';
import {
  SPECIES_COUNT,
  speciesIdFromIndices,
  traitIndices,
} from '../../shared/species.ts';
import {
  DRIP_UNTIL,
  MAX_SEEDS,
  foldFlush,
  openFlush,
  parseOpenedFlush,
} from './flush.ts';
import type { FlushRef, OpenedFlush } from './flush.ts';
import { foldLog } from './fold.ts';
import type { Fold } from './fold.ts';
import {
  FINISH_UNDER,
  HAND_SIZE,
  PLATE_SIZE,
  RELAXATIONS,
  dealHand,
  dealHandReport,
  handFacts,
  parseHand,
  platePreview,
} from './hand.ts';
import { eatPay } from './scoring.ts';
import { standingIndices, theoryAt } from './theories.ts';
import { judgeTasting } from './verdict.ts';

const NOW = 1_800_000_000_000;
const salt = (name: string): string => name.padEnd(32, '.');
const ref: FlushRef = {
  salt: salt('hand-test'),
  launch: '2026-12-07',
  day: 4,
  flush: 1,
};
const opened = openFlush(ref, NOW);
const opening = foldFlush(opened, []);

// Every promise of hand.ts, for a hand dealt from this fold.
const assertKept = (
  fold: Fold,
  hand: readonly number[],
  where: string
): void => {
  const facts = handFacts(fold, hand);
  assert.equal(facts.five, true, where);
  assert.equal(facts.stale, 0, `a species from the Log: ${where}`);
  assert.equal(facts.unsuited, 0, `a theory it does not suit: ${where}`);
  if (fold.standing.count > 1) {
    assert.ok(facts.rich >= 2, `${facts.rich} of 3 dots or more: ${where}`);
  }
  assert.equal(facts.unfinishable, 0, `cannot finish the job: ${where}`);
  assert.equal(facts.alike, 0, `two look alike: ${where}`);
  assert.equal(facts.kin, true, `nothing like the Log: ${where}`);
};

// Can some three bites from this hand, in some order, leave `truth` the only
// theory standing if `truth` is the rule? Tried the slow way: every order,
// stopping at death.
const canFinish = (
  standing: readonly Rule[],
  truth: Rule,
  hand: readonly number[]
): boolean => {
  const after = (order: readonly number[]): number => {
    let left = [...standing];
    for (const id of order) {
      const died = ruleKills(truth, id);
      left = left.filter((theory) => ruleKills(theory, id) === died);
      if (died) break;
    }
    return left.length;
  };
  for (const a of hand) {
    for (const b of hand) {
      for (const c of hand) {
        if (a === b || a === c || b === c) continue;
        if (after([a, b, c]) === 1) return true;
      }
    }
  }
  return false;
};

// One player sits down, is dealt a hand from the Log of the moment, and eats
// the mushroom that pays most.
const sitAndEat = (
  flush: OpenedFlush,
  key: FlushRef,
  rows: LogEntry[],
  uid: string
): void => {
  const fold = foldFlush(flush, rows);
  const hand = dealHand(fold, { ...key, uid });
  const best = [...hand].sort(
    (a, b) => eatPay(b, fold.standing) - eatPay(a, fold.standing)
  )[0];
  assert.ok(best !== undefined);
  rows.push(
    judgeTasting({
      rule: flush.rule,
      before: fold,
      seq: MAX_SEEDS + rows.length + 1,
      who: { uid, name: uid },
      species: best,
      ts: NOW,
    })
  );
};

test('the same Log deals the same hand, every time', () => {
  const a = dealHand(opening, { ...ref, uid: 't2_abc' });
  assert.equal(a.length, HAND_SIZE);
  for (let i = 0; i < 5; i++) {
    assert.deepEqual(dealHand(opening, { ...ref, uid: 't2_abc' }), a);
    // A fresh fold of the same Log, as a second request would make.
    assert.deepEqual(
      dealHand(foldFlush(opened, []), { ...ref, uid: 't2_abc' }),
      a
    );
  }
  // From the stored record too, as a route will deal it.
  const stored = parseOpenedFlush(JSON.parse(JSON.stringify(opened)));
  assert.ok(stored !== null);
  assert.deepEqual(
    dealHand(foldFlush(stored, []), { ...ref, uid: 't2_abc' }),
    a
  );
});

test('different players, days, flushes and salts get different hands', () => {
  const base = dealHand(opening, { ...ref, uid: 't2_abc' }).join();
  assert.notEqual(dealHand(opening, { ...ref, uid: 't2_abd' }).join(), base);
  const other = (change: Partial<FlushRef>): string => {
    const key = { ...ref, ...change };
    return dealHand(foldFlush(openFlush(key, NOW), []), {
      ...key,
      uid: 't2_abc',
    }).join();
  };
  assert.notEqual(other({ day: 5 }), base);
  assert.notEqual(other({ flush: 2 }), base);
  assert.notEqual(other({ salt: salt('other') }), base);
});

test('hands across players cover the book, not a fixed few species', () => {
  const seen = new Set<number>();
  for (let u = 0; u < 400; u++) {
    for (const id of dealHand(opening, { ...ref, uid: `t2_${u}` }))
      seen.add(id);
  }
  assert.ok(seen.size > 600, `${seen.size} species seen`);
});

test('at the opening a hand keeps every promise, under every standing theory', () => {
  for (let day = 1; day <= 7; day++) {
    for (let flush = 1; flush <= 3; flush++) {
      const key = { ...ref, day, flush };
      const flushOpened = openFlush(key, NOW);
      const fold = foldFlush(flushOpened, []);
      const theories = standingIndices(fold.standing).map((index) =>
        theoryAt(flushOpened.tier, index)
      );
      assert.ok(theories.length >= 3);
      for (let u = 0; u < 60; u++) {
        const where = `day ${day} flush ${flush} player ${u}`;
        const deal = dealHandReport(fold, { ...key, uid: `t2_${u}` });
        assert.equal(deal.relaxed, 0, where);
        assertKept(fold, deal.hand, where);
        // Promise 2 again, the slow way: 1 to 3 deadly under each theory,
        // the hidden rule among them.
        for (const theory of theories) {
          const deadly = deal.hand.filter((id) =>
            ruleKills(theory.rule, id)
          ).length;
          assert.ok(deadly >= 1 && deadly <= 3, `${deadly} deadly: ${where}`);
        }
        const deadly = deal.hand.filter((id) =>
          ruleKills(flushOpened.rule, id)
        ).length;
        assert.ok(deadly >= 1 && deadly <= 3, where);
      }
    }
  }
});

test('a hand is dealt against the Log of the moment, down to the last two theories', () => {
  let few = 0;
  let hands = 0;
  const relaxed = RELAXATIONS.map(() => 0);
  for (let day = 1; day <= 14; day++) {
    const key = { ...ref, salt: salt('moment'), day };
    const flush = openFlush(key, NOW);
    const rows: LogEntry[] = [];
    for (let p = 0; p < 60; p++) {
      const fold = foldFlush(flush, rows);
      if (fold.cracked) break;
      if (fold.standing.count <= 4) few += 1;
      const eaten = fold.entries.flatMap((entry) =>
        entry.kind === 'eat' ? [entry.species] : []
      );
      for (let u = 0; u < 12; u++) {
        const where = `day ${day} after ${rows.length} rows, player ${u}`;
        const deal = dealHandReport(fold, { ...key, uid: `t2_${p}_${u}` });
        relaxed[deal.relaxed] = (relaxed[deal.relaxed] ?? 0) + 1;
        hands += 1;
        // Whatever was given up, these two never are.
        assert.ok(
          deal.hand.every((id) => !eaten.includes(id)),
          `repeats the Log: ${where}`
        );
        assert.ok(deal.relaxed < RELAXATIONS.length - 1, where);
        if (deal.relaxed === 0) assertKept(fold, deal.hand, where);
        // Never a dull plate while there is something left to find out.
        const dots = deal.hand.map((id) => eatPay(id, fold.standing));
        assert.ok(
          dots.some((pay) => pay >= 2),
          `a dull plate with ${fold.standing.count} standing: ${where}`
        );
      }
      sitAndEat(flush, key, rows, `t2_eater${p}`);
    }
    assert.equal(foldFlush(flush, rows).cracked, true, `day ${day}`);
  }
  assert.ok(few >= 14, `${few} deals with four or fewer theories standing`);
  // Giving way is rare: nearly every hand keeps every promise.
  assert.ok(
    (relaxed[0] ?? 0) >= 0.99 * hands,
    `${relaxed.join(' / ')} of ${hands}`
  );
});

test('with four or fewer theories standing, the plate can finish the job whichever is the rule', () => {
  assert.equal(FINISH_UNDER, DRIP_UNTIL);
  let plates = 0;
  const sizes = new Set<number>();
  for (let day = 1; day <= 21; day++) {
    const key = { ...ref, salt: salt('finish'), day };
    const flush = openFlush(key, NOW);
    const rows: LogEntry[] = [];
    for (let p = 0; p < 60; p++) {
      const fold = foldFlush(flush, rows);
      if (fold.cracked) break;
      const standing = standingIndices(fold.standing).map(
        (index) => theoryAt(flush.tier, index).rule
      );
      if (standing.length <= FINISH_UNDER) {
        sizes.add(standing.length);
        for (let u = 0; u < 10; u++) {
          const where = `day ${day}, ${standing.length} standing, player ${u}`;
          const deal = dealHandReport(fold, { ...key, uid: `t2_${p}_${u}` });
          assert.equal(deal.relaxed, 0, where);
          assert.equal(handFacts(fold, deal.hand).unfinishable, 0, where);
          // Whichever theory is the rule, three bites in the right order
          // leave it alone. The hidden rule is one of them.
          for (const truth of standing) {
            assert.ok(canFinish(standing, truth, deal.hand), where);
          }
          plates += 1;
        }
      } else {
        // With more than that standing, nothing is promised or measured.
        const hand = dealHand(fold, { ...key, uid: `t2_${p}` });
        assert.equal(handFacts(fold, hand).unfinishable, 0);
      }
      sitAndEat(flush, key, rows, `t2_eater${p}`);
    }
  }
  assert.ok(plates >= 200, `${plates} plates`);
  assert.deepEqual([...sizes].sort(), [2, 3, 4]);
});

test('a dealer short of time gives way from the bottom of the list, never from the top', () => {
  const LAST = RELAXATIONS.length - 1;
  assert.equal(LAST, 6);
  // Two Logs: the opening, and one worked down to a few theories.
  const key = { ...ref, salt: salt('starved'), day: 6 };
  const flush = openFlush(key, NOW);
  const rows: LogEntry[] = [];
  while (foldFlush(flush, rows).standing.count > 4) {
    const trial = [...rows];
    sitAndEat(flush, key, trial, `t2_eater${rows.length}`);
    if (foldFlush(flush, trial).cracked) break;
    rows.push(...trial.slice(rows.length));
  }
  const seen = new Set<number>();
  for (const fold of [foldFlush(flush, []), foldFlush(flush, rows)]) {
    assert.equal(fold.cracked, false);
    const eaten = fold.entries.flatMap((entry) =>
      entry.kind === 'eat' ? [entry.species] : []
    );
    for (let u = 0; u < 300; u++) {
      const uid = `t2_${u}`;
      // With its usual patience the dealer gives nothing up.
      assert.equal(dealHandReport(fold, { ...key, uid }).relaxed, 0);
      // Starved: a draft or two per step and hardly a move to improve it.
      const deal = dealHandReport(
        fold,
        { ...key, uid },
        { restarts: 1 + (u % 2), moves: u % 5 }
      );
      seen.add(deal.relaxed);
      const where = `player ${u}, step ${deal.relaxed}`;
      assert.ok(deal.relaxed >= 0 && deal.relaxed <= LAST, where);
      // Promise 1 is never given up.
      assert.equal(new Set(deal.hand).size, HAND_SIZE, where);
      assert.ok(
        deal.hand.every((id) => !eaten.includes(id)),
        where
      );
      // And each step gives up only what it says it does.
      const facts = handFacts(fold, deal.hand);
      if (deal.relaxed < 6) assert.equal(facts.unsuited, 0, where);
      if (deal.relaxed < 5) assert.ok(facts.paying >= 1, where);
      if (deal.relaxed < 4) assert.ok(facts.rich >= 2, where);
      if (deal.relaxed < 3) assert.equal(facts.unfinishable, 0, where);
      if (deal.relaxed < 2) assert.equal(facts.alike, 0, where);
      if (deal.relaxed < 1) assert.equal(facts.kin, true, where);
    }
  }
  // The starved dealer did have to give way, all the way down at times.
  assert.ok(seen.has(LAST) && seen.size >= 4, [...seen].sort().join(' '));
});

test('the dealer cannot see the rule: any standing theory in its place deals the same hands', () => {
  for (const day of [1, 4, 6]) {
    const key = { ...ref, day };
    const flush = openFlush(key, NOW);
    const rows: LogEntry[] = [];
    // A few bites in, but not so far that only the rule is left standing.
    for (let p = 0; p < 3; p++) {
      const trial = [...rows];
      sitAndEat(flush, key, trial, `t2_eater${p}`);
      if (foldFlush(flush, trial).standing.count < 3) break;
      rows.push(...trial.slice(rows.length));
    }
    const fold = foldFlush(flush, rows);
    const others = standingIndices(fold.standing)
      .map((index) => theoryAt(flush.tier, index).rule)
      .filter((rule) =>
        [...Array(SPECIES_COUNT).keys()].some(
          (id) => ruleKills(rule, id) !== ruleKills(flush.rule, id)
        )
      );
    assert.ok(others.length >= 1, `day ${day}`);
    for (const rule of others) {
      // The same public record, hiding a different rule. Every seed and row
      // has the fate this rule gives it too, or it would not be standing.
      const forged = foldFlush({ ...flush, rule }, rows);
      for (let u = 0; u < 20; u++) {
        const uid = `t2_${u}`;
        assert.deepEqual(
          dealHand(forged, { ...key, uid }),
          dealHand(fold, { ...key, uid })
        );
      }
    }
  }
});

test('handFacts measures each promise', () => {
  // Deadly if ringed. cap, colour, marks, stem, ring, under.
  const hasRing: Rule = { tier: 1, a: { trait: 'ring', value: 0, has: true } };
  const seed = speciesIdFromIndices([0, 0, 0, 0, 0, 0]);
  const lived = speciesIdFromIndices([4, 3, 3, 2, 1, 2]);
  const fold = foldLog(1, [
    {
      seq: 1,
      kind: 'eat',
      who: { uid: 'oldtimer:ambrose', name: 'Ambrose', oldTimer: true },
      species: seed,
      fate: 'died',
      pay: 0,
      ts: 1,
    },
    {
      seq: 2,
      kind: 'eat',
      who: { uid: 'oldtimer:hester', name: 'Hester', oldTimer: true },
      species: lived,
      fate: 'lived',
      pay: 3,
      ts: 2,
    },
  ]);
  // Standing: has a button cap, is bone, is plain, has a slender stem, has
  // a ring, has pale gills.
  assert.equal(fold.standing.count, 6);
  assert.ok(ruleKills(hasRing, seed));

  const near = speciesIdFromIndices([0, 0, 0, 1, 1, 1]); // three of the seed's values
  const a = speciesIdFromIndices([1, 1, 1, 0, 0, 1]); // slender, ringed
  const b = speciesIdFromIndices([2, 2, 2, 2, 0, 0]); // ringed, pale gills
  const c = speciesIdFromIndices([3, 1, 2, 1, 1, 2]); // none of the six
  const d = speciesIdFromIndices([2, 3, 1, 2, 1, 1]); // none of the six
  const good = [near, a, b, c, d];
  assert.deepEqual(handFacts(fold, good), {
    five: true,
    stale: 0,
    unsuited: 0,
    rich: 3,
    paying: 3,
    unfinishable: 0,
    alike: 0,
    kin: true,
  });

  assert.equal(handFacts(fold, [near, a, b, c]).five, false, 'four mushrooms');
  assert.equal(handFacts(fold, [near, a, a, c, d]).five, false, 'a repeat');
  assert.equal(handFacts(fold, [seed, a, b, c, d]).stale, 1, 'a seed species');
  assert.equal(handFacts(fold, [lived, seed, b, c, d]).stale, 2);
  // Nothing deadly under "has a button cap" or "is bone" (and more).
  assert.ok(handFacts(fold, [a, b, c, d, lived]).unsuited >= 2);
  // Nothing any standing theory condemns: unsuited to all six, and dull.
  const e = speciesIdFromIndices([4, 2, 3, 1, 1, 1]);
  const f = speciesIdFromIndices([1, 3, 2, 2, 1, 2]);
  const g = speciesIdFromIndices([3, 2, 1, 2, 1, 1]);
  assert.deepEqual(
    [
      handFacts(fold, [c, d, e, f, g]).unsuited,
      handFacts(fold, [c, d, e, f, g]).rich,
    ],
    [6, 0]
  );
  assert.equal(handFacts(fold, [c, d, e, f, g]).paying, 0);
  // Four ringed mushrooms: "has a ring" would leave one safe.
  const h = speciesIdFromIndices([4, 3, 3, 1, 0, 2]);
  const i = speciesIdFromIndices([3, 2, 1, 2, 0, 1]);
  assert.equal(handFacts(fold, [near, a, b, h, i]).unsuited, 1);
  // Two that differ only in their gills.
  const twin = speciesIdFromIndices([3, 1, 2, 1, 1, 1]);
  assert.equal(handFacts(fold, [near, a, b, c, twin]).alike, 1);
  // Nothing within three trait values of the seed or the survivor.
  const far = speciesIdFromIndices([1, 1, 1, 1, 0, 1]);
  const far2 = speciesIdFromIndices([2, 2, 2, 0, 0, 2]);
  const far3 = speciesIdFromIndices([3, 1, 2, 1, 1, 1]);
  const far4 = speciesIdFromIndices([2, 2, 1, 2, 1, 0]);
  const far5 = speciesIdFromIndices([1, 0, 2, 2, 1, 1]);
  assert.equal(handFacts(fold, [far, far2, far3, far4, far5]).kin, false);
  // An empty Log has nothing to be kin to, and that is no fault.
  assert.equal(handFacts(foldLog(1, []), good).kin, true);
});

test('a cracked flush still deals, and a contradicted one does not', () => {
  const key = { ...ref, day: 1 };
  const flush = openFlush(key, NOW);
  const rows: LogEntry[] = [];
  for (let p = 0; p < 40 && !foldFlush(flush, rows).cracked; p++) {
    sitAndEat(flush, key, rows, `t2_eater${p}`);
  }
  const cracked = foldFlush(flush, rows);
  assert.equal(cracked.cracked, true);
  // A sitting that began in the same breath as the crack: everything pays 1,
  // so the dots promise is void, and the others still hold.
  for (let u = 0; u < 20; u++) {
    const deal = dealHandReport(cracked, { ...key, uid: `t2_${u}` });
    assert.equal(deal.relaxed, 0);
    assertKept(cracked, deal.hand, `player ${u}`);
    const deadly = deal.hand.filter((id) => ruleKills(flush.rule, id)).length;
    assert.ok(deadly >= 1 && deadly <= 3);
  }

  const poison = flush.seeds.find((seed) => seed.fate === 'died');
  assert.ok(poison !== undefined);
  const contradicted = foldFlush(flush, [
    {
      seq: MAX_SEEDS + 1,
      kind: 'eat',
      who: { uid: 't2_liar', name: 'liar' },
      species: poison.species,
      fate: 'lived',
      pay: 1,
      ts: NOW,
    },
  ]);
  assert.equal(contradicted.contradicted, true);
  assert.throws(
    () => dealHand(contradicted, { ...key, uid: 't2_abc' }),
    /contradicts/
  );
});

test('a stored hand reads back only if it is five distinct species', () => {
  const hand = dealHand(opening, { ...ref, uid: 't2_abc' });
  const back = parseHand(JSON.parse(JSON.stringify(hand)));
  assert.deepEqual(back, hand);
  assert.notEqual(back, hand);
  const [first] = hand;
  assert.ok(first !== undefined);
  const bad: unknown[] = [
    null,
    'hand',
    {},
    [],
    hand.slice(0, 4),
    [...hand, 7],
    [first, ...hand.slice(0, 4)], // a repeat
    [...hand.slice(0, 4), SPECIES_COUNT],
    [...hand.slice(0, 4), -1],
    [...hand.slice(0, 4), 1.5],
    [...hand.slice(0, 4), '7'],
    [...hand.slice(0, 4), null],
  ];
  for (const x of bad) assert.equal(parseHand(x), null, JSON.stringify(x));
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
    () => dealHand(opening, { ...ref, salt: 'short', uid: 't2_abc' }),
    RangeError
  );
});
