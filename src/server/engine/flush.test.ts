import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LogEntry } from '../../shared/log.ts';
import { OLD_TIMERS } from '../../shared/oldtimers.ts';
import {
  describeRule,
  ruleKills,
  ruleLiterals,
  ruleTraits,
  traitSlot,
} from '../../shared/rules.ts';
import { SPECIES_COUNT, traitIndices } from '../../shared/species.ts';
import { flushTier } from './calendar.ts';
import {
  DRIP_UNTIL,
  FIRST_PLAYER_SEQ,
  MAX_SEEDS,
  MAX_SEED_DEATHS,
  OLD_TIMER_DRIP_MAX,
  foldFlush,
  nextOldTimerTasting,
  oldTimerDripDue,
  openFlush,
  parseOpenedFlush,
  publicFlush,
  seedSearchOf,
  showsPattern,
} from './flush.ts';
import type { FlushRef, OpenedFlush } from './flush.ts';
import { foldLog } from './fold.ts';
import { sharedTraits } from './kin.ts';
import {
  isTheory,
  sameKillSet,
  standingIndices,
  theoryAt,
  theorySet,
} from './theories.ts';
import { judgeTasting } from './verdict.ts';

const LAUNCH = '2026-12-07'; // a Monday: days 1-2 tier 1, 3-5 tier 2, 6-7 tier 3
const NOW = 1_800_000_000_000;
const salt = (name: string): string => name.padEnd(32, '.');
const ref: FlushRef = {
  salt: salt('flush-test'),
  launch: LAUNCH,
  day: 3,
  flush: 1,
};

// Append one tasting to a flush's rows the way a route would.
const taste = (
  opened: OpenedFlush,
  rows: LogEntry[],
  tasting: { who: LogEntry['who']; species: number }
): void => {
  rows.push(
    judgeTasting({
      rule: opened.rule,
      before: foldFlush(opened, rows),
      seq: MAX_SEEDS + rows.length + 1,
      who: tasting.who,
      species: tasting.species,
      ts: NOW,
    })
  );
};

test('the same ref always opens the same flush', () => {
  const a = openFlush(ref, NOW);
  const b = openFlush({ ...ref }, NOW);
  assert.deepEqual(a, b);
  assert.equal(a.tier, flushTier(LAUNCH, 3, 1));
  assert.equal(a.rule.tier, a.tier);
  assert.equal(a.openedAt, NOW);
});

test('openedAt dates the seeds and changes nothing else', () => {
  const early = openFlush(ref, NOW);
  const late = openFlush(ref, NOW + 86_400_000);
  assert.deepEqual(late.rule, early.rule);
  assert.deepEqual(late.barred, early.barred);
  assert.deepEqual(
    late.seeds.map((s) => ({ ...s, ts: 0 })),
    early.seeds.map((s) => ({ ...s, ts: 0 }))
  );
  const times = early.seeds.map((s) => s.ts);
  assert.deepEqual(
    [...times].sort((x, y) => x - y),
    times
  );
  assert.equal(new Set(times).size, times.length);
  // All of them before the flush opens, within a few hours.
  for (const ts of times) assert.ok(ts < NOW && ts > NOW - 3 * 3_600_000);
});

test('openedAt must be a time in epoch milliseconds', () => {
  // Forgotten, in seconds, or not whole: all would misdate the seeds.
  for (const bad of [0, 1_800_000_000, NOW + 0.5, Number.NaN, -NOW]) {
    assert.throws(() => openFlush(ref, bad), RangeError, String(bad));
  }
});

test('seeds are numbered from 1, eaten by old-timers, and judged by the rule', () => {
  const { rule, seeds } = openFlush(ref, NOW);
  assert.ok(seeds.length >= 3 && seeds.length <= MAX_SEEDS);
  assert.equal(FIRST_PLAYER_SEQ, MAX_SEEDS + 1);
  assert.deepEqual(
    seeds.map((s) => s.seq),
    seeds.map((_, i) => i + 1)
  );
  const uids = new Set(OLD_TIMERS.map((o) => o.uid));
  for (const seed of seeds) {
    assert.equal(seed.who.oldTimer, true);
    assert.ok(uids.has(seed.who.uid));
    assert.equal(seed.fate, ruleKills(rule, seed.species) ? 'died' : 'lived');
  }
});

test('seed pay is what the fold says each bite was worth', () => {
  for (let day = 1; day <= 7; day++) {
    const opened = openFlush({ ...ref, day }, NOW);
    const fold = foldFlush(opened, []);
    assert.deepEqual(
      opened.seeds.map((s) => s.pay),
      fold.steps.map((s) => s.pay)
    );
    assert.ok(fold.steps.every((s) => !s.voided));
  }
});

test('a different salt hides different rules', () => {
  const sentences = new Set<string>();
  for (let i = 0; i < 20; i++) {
    sentences.add(
      describeRule(openFlush({ ...ref, salt: salt(`salt-${i}`) }, NOW).rule)
    );
  }
  // 20 draws from 266 rules: a handful of repeats at most.
  assert.ok(sentences.size >= 15, `${sentences.size} distinct rules`);
});

test('a flush reopens the same after the engine has forgotten it', () => {
  // Flush 5 is derived from flushes 1 to 4. Open enough other flushes to
  // empty the engine's memo, then ask again, later flush first.
  const day = { salt: salt('memo-test'), launch: LAUNCH, day: 11 };
  const third = openFlush({ ...day, flush: 3 }, NOW);
  const fifth = openFlush({ ...day, flush: 5 }, NOW);
  for (let i = 0; i < 1100; i++) {
    openFlush(
      { salt: salt(`filler-${i}`), launch: LAUNCH, day: 1, flush: 1 },
      NOW
    );
  }
  assert.deepEqual(openFlush({ ...day, flush: 5 }, NOW), fifth);
  assert.deepEqual(openFlush({ ...day, flush: 3 }, NOW), third);
});

test('nothing openFlush returns can change the flush', () => {
  const first = openFlush(ref, NOW);
  const sentence = describeRule(first.rule);
  const [seed] = first.seeds;
  assert.ok(seed !== undefined);
  seed.who.name = 'Someone else';
  seed.species = -1;
  first.barred.length = 0;
  // The rule is the theory set's own object: writing to it must fail rather
  // than quietly change the hidden rule for every later request.
  assert.throws(() => {
    first.rule.a.has = !first.rule.a.has;
  }, TypeError);

  const again = openFlush(ref, NOW);
  assert.equal(describeRule(again.rule), sentence);
  assert.notEqual(again.seeds[0]?.who.name, 'Someone else');
  assert.notEqual(again.seeds[0]?.species, -1);
  assert.ok(isTheory(again.tier, again.rule));
});

test('days, flush numbers and salts are checked', () => {
  assert.throws(() => openFlush({ ...ref, flush: 0 }, NOW), RangeError);
  assert.throws(() => openFlush({ ...ref, flush: 1.5 }, NOW), RangeError);
  assert.throws(() => openFlush({ ...ref, day: 0 }, NOW), RangeError);
  // A salt read as (await redis.get(key)) ?? '' must not open anything.
  assert.throws(() => openFlush({ ...ref, salt: '' }, NOW), RangeError);
  assert.throws(() => openFlush({ ...ref, salt: 'short' }, NOW), RangeError);
});

test('the seed search lands without falling back', () => {
  for (let day = 1; day <= 28; day++) {
    for (let flush = 1; flush <= 3; flush++) {
      const search = seedSearchOf({ ...ref, day, flush });
      assert.equal(search.fallback, false, `day ${day} flush ${flush}`);
      assert.ok(search.attempts >= 1);
    }
  }
});

test('every flush opens with two or more deaths on a value the rule condemns', () => {
  // Most tier 2 rules read "X and not Y". The pattern is built on X: a pair
  // of survivors sharing the pardon Y would look like any other survivors.
  let tierTwo = 0;
  for (let s = 0; s < 40; s++) {
    for (const day of [1, 3, 4, 6]) {
      for (let flush = 1; flush <= 2; flush++) {
        const { tier, rule, seeds } = openFlush(
          { ...ref, salt: salt(`pattern-${s}`), day, flush },
          NOW
        );
        if (tier === 2) tierTwo += 1;
        assert.equal(rule.a.has, true);
        const condemned = ruleLiterals(rule).filter((literal) => literal.has);
        const shown = condemned.some((literal) => {
          const slot = traitSlot(literal.trait);
          const sharing = seeds.filter(
            (seed) => traitIndices(seed.species)[slot] === literal.value
          );
          return (
            sharing.length >= 2 && sharing.every((seed) => seed.fate === 'died')
          );
        });
        assert.ok(shown, `${describeRule(rule)} (salt ${s} day ${day})`);
      }
    }
  }
  assert.ok(tierTwo >= 100);
});

test('the seeds leave at least two old-timers alive to go on tasting', () => {
  assert.equal(MAX_SEED_DEATHS, 4);
  let fewest = OLD_TIMERS.length;
  for (let s = 0; s < 30; s++) {
    for (let day = 1; day <= 7; day++) {
      for (let flush = 1; flush <= 2; flush++) {
        const opened = openFlush(
          { ...ref, salt: salt(`alive-${s}`), day, flush },
          NOW
        );
        const fold = foldFlush(opened, []);
        const alive = OLD_TIMERS.filter(
          (o) => fold.sittings.get(o.uid)?.dead !== true
        ).length;
        assert.ok(alive >= 2, `${alive} alive: salt ${s} day ${day}`);
        assert.equal(alive, OLD_TIMERS.length - fold.dead);
        fewest = Math.min(fewest, alive);
      }
    }
  }
  // The limit is a limit, not a habit: some flushes do open with only two.
  assert.equal(fewest, 2);
});

test('knowing how seeds are made rules out nothing the fold still counts', () => {
  for (let s = 0; s < 30; s++) {
    for (let day = 1; day <= 7; day++) {
      const { tier, seeds, barred } = openFlush(
        { ...ref, salt: salt(`infer-${s}`), day },
        NOW
      );
      const tastings = seeds.map((seed) => ({
        species: seed.species,
        died: seed.fate === 'died',
      }));
      const standing = foldLog(tier, seeds, barred).standing;
      for (const index of standingIndices(standing)) {
        assert.ok(showsPattern(theoryAt(tier, index).rule, tastings));
      }
    }
  }
});

test('barred lists exactly what the published pages already exclude', () => {
  let sharesTrait = 0;
  for (let s = 0; s < 40; s++) {
    const day = { salt: salt(`barred-${s}`), launch: LAUNCH };
    // Monday: tier 1, then tier 2, then tier 3 twice.
    const [one, two, three, four] = [1, 2, 3, 4].map((flush) =>
      openFlush({ ...day, day: 1, flush }, NOW)
    );
    assert.ok(one !== undefined && two !== undefined);
    assert.ok(three !== undefined && four !== undefined);
    assert.deepEqual([one.tier, two.tier, three.tier, four.tier], [1, 2, 3, 3]);
    // Nothing came before Monday's first flush, and a one-trait rule bars no
    // pair of traits: the tier 2 flush after it starts from all 266.
    assert.deepEqual(one.barred, []);
    assert.deepEqual(two.barred, []);
    if (ruleTraits(two.rule).includes(one.rule.a.trait)) sharesTrait += 1;

    // After a two-trait rule: every theory on the same pair of traits.
    const onPair = (opened: OpenedFlush): string[] =>
      theorySet(3)
        .theories.filter((theory) =>
          ruleTraits(opened.rule).every((trait) =>
            ruleTraits(theory.rule).includes(trait)
          )
        )
        .map((theory) => describeRule(theory.rule));
    assert.deepEqual(three.barred.map(describeRule), onPair(two));
    // And, from then on, the rules the day has already used at this tier.
    assert.deepEqual(
      four.barred.map(describeRule).sort(),
      [...new Set([...onPair(three), describeRule(three.rule)])].sort()
    );
    for (const opened of [three, four]) {
      assert.ok(!opened.barred.some((r) => sameKillSet(r, opened.rule)));
      assert.equal(
        foldFlush(opened, []).standing.count <= 134 - opened.barred.length,
        true
      );
    }

    // Tuesday opens on tier 1 again: Monday's first rule is barred, no more.
    const tuesday = openFlush({ ...day, day: 2, flush: 1 }, NOW);
    assert.deepEqual(tuesday.barred, [one.rule]);
    assert.ok(!sameKillSet(tuesday.rule, one.rule));
    // Wednesday opens on tier 2: a different form, nothing to bar.
    assert.deepEqual(openFlush({ ...day, day: 3, flush: 1 }, NOW).barred, []);
  }
  // The tier 2 rule is free to turn on the trait just cracked at tier 1.
  assert.ok(sharesTrait > 0);
});

test('an opened flush survives Redis, and only a well-formed one does', () => {
  for (const day of [1, 3, 6, 7]) {
    for (let flush = 1; flush <= 3; flush++) {
      const opened = openFlush({ ...ref, day, flush }, NOW);
      const parsed = parseOpenedFlush(JSON.parse(JSON.stringify(opened)));
      assert.deepEqual(parsed, opened);
      assert.notEqual(parsed?.rule, opened.rule);
    }
  }
  const good = openFlush({ ...ref, day: 6, flush: 2 }, NOW);
  const other = openFlush({ ...ref, day: 3, flush: 1 }, NOW);
  const [seed] = good.seeds;
  assert.ok(seed !== undefined);
  const bad: unknown[] = [
    null,
    'opened',
    [],
    {},
    { ...good, extra: 1 },
    { tier: good.tier, rule: good.rule, seeds: good.seeds, barred: [] },
    { ...good, tier: 2 }, // not the rule's tier
    { ...good, tier: 4 },
    { ...good, rule: { tier: 3 } },
    { ...good, seeds: [] },
    { ...good, seeds: 'none' },
    { ...good, seeds: [...good.seeds, ...good.seeds] }, // too many
    { ...good, seeds: [{ ...seed, seq: 2 }] }, // not numbered from 1
    { ...good, seeds: [{ ...seed, who: { uid: 't2_a', name: 'a' } }] },
    {
      ...good,
      seeds: [
        {
          seq: 1,
          kind: 'call',
          who: seed.who,
          correct: true,
          standing: 9,
          ts: NOW,
        },
      ],
    },
    { ...good, barred: [other.rule] }, // a rule of another tier
    { ...good, barred: [{ tier: 3 }] },
    { ...good, barred: null },
    { ...good, openedAt: 0 },
    { ...good, openedAt: '1800000000000' },
  ];
  for (const x of bad) {
    assert.equal(parseOpenedFlush(x), null, JSON.stringify(x).slice(0, 120));
  }
});

test('publicFlush leaves the rule and the barred list behind', () => {
  const opened = openFlush(ref, NOW);
  const shown = publicFlush(opened);
  assert.deepEqual(Object.keys(shown).sort(), ['openedAt', 'seeds', 'tier']);
  assert.deepEqual(shown.seeds, opened.seeds);
  assert.notEqual(shown.seeds[0], opened.seeds[0]);
  assert.equal(JSON.stringify(shown).includes('"has"'), false);
});

test('foldFlush folds the seeds, then the rows, from the barred start', () => {
  const opened = openFlush({ ...ref, day: 6, flush: 3 }, NOW);
  assert.ok(opened.barred.length > 0);
  const rows: LogEntry[] = [];
  taste(opened, rows, { who: { uid: 't2_a', name: 'a' }, species: 77 });
  assert.equal(rows[0]?.seq, FIRST_PLAYER_SEQ);
  assert.deepEqual(
    foldFlush(opened, rows),
    foldLog(opened.tier, [...opened.seeds, ...rows], opened.barred)
  );
  assert.equal(foldFlush(opened, []).tastings, opened.seeds.length);
});

// --- old-timers after the opening -------------------------------------------------

test('a later old-timer tasting is by a living old-timer and of something new', () => {
  let cracked = 0;
  for (let day = 1; day <= 14; day++) {
    const key = { ...ref, day };
    const opened = openFlush(key, NOW);
    const rows: LogEntry[] = [];
    for (let k = 1; k <= 40; k++) {
      const fold = foldFlush(opened, rows);
      const dead = OLD_TIMERS.filter(
        (o) => fold.sittings.get(o.uid)?.dead === true
      ).map((o) => o.uid);
      const tasting = nextOldTimerTasting(opened, key, k, rows, {
        mayCrack: true,
      });
      if (tasting === null) {
        assert.ok(fold.cracked || dead.length === OLD_TIMERS.length);
        if (fold.cracked) cracked += 1;
        break;
      }
      assert.deepEqual(
        nextOldTimerTasting(opened, key, k, rows, { mayCrack: true }),
        tasting
      );
      assert.equal(tasting.who.oldTimer, true);
      assert.equal(dead.includes(tasting.who.uid), false);
      assert.ok(tasting.species >= 0 && tasting.species < SPECIES_COUNT);
      assert.ok(
        [...opened.seeds, ...rows].every(
          (e) => e.kind !== 'eat' || e.species !== tasting.species
        )
      );
      taste(opened, rows, tasting);
      // Nothing an old-timer does is ever voided.
      assert.ok(foldFlush(opened, rows).steps.every((s) => !s.voided));
    }
  }
  assert.ok(cracked > 0, 'with mayCrack the old-timers can finish a flush');
});

test('with mayCrack false the old-timers never crack a flush, and stop at four theories', () => {
  assert.equal(DRIP_UNTIL, 4);
  let reached = 0;
  let flushes = 0;
  for (let day = 1; day <= 28; day++) {
    const key = { ...ref, salt: salt('no-crack'), day };
    const opened = openFlush(key, NOW);
    const rows: LogEntry[] = [];
    for (let k = 1; k <= 40; k++) {
      const before = foldFlush(opened, rows).standing.count;
      const tasting = nextOldTimerTasting(opened, key, k, rows, {
        mayCrack: false,
      });
      if (tasting === null) continue;
      assert.ok(before > DRIP_UNTIL, `ate with ${before} standing`);
      taste(opened, rows, tasting);
      const fold = foldFlush(opened, rows);
      assert.equal(fold.cracked, false, `day ${day} k ${k}`);
      assert.ok(fold.standing.count >= 2);
      // An old-timer never spends a tasting on a settled mushroom.
      assert.ok((fold.steps[fold.steps.length - 1]?.eliminated ?? 0) > 0);
    }
    const end = foldFlush(opened, rows);
    const alive = OLD_TIMERS.filter(
      (o) => end.sittings.get(o.uid)?.dead !== true
    ).length;
    // They stop for one of two reasons only.
    assert.ok(end.standing.count <= DRIP_UNTIL || alive === 0, `day ${day}`);
    flushes += 1;
    if (end.standing.count <= DRIP_UNTIL) reached += 1;
  }
  // Nearly always it is the first reason: the patch is left for one visitor.
  assert.ok(reached >= 0.9 * flushes, `${reached} of ${flushes}`);
});

test('no old-timer eats in a cracked flush', () => {
  const key = { ...ref, day: 1 };
  const opened = openFlush(key, NOW);
  const rows: LogEntry[] = [];
  const others = theorySet(1).theories.filter(
    (theory) => !sameKillSet(theory.rule, opened.rule)
  );
  others.forEach((theory, i) => {
    rows.push({
      seq: MAX_SEEDS + i + 1,
      kind: 'call',
      who: { uid: `t2_${i}`, name: `c${i}` },
      correct: false,
      standing: 2,
      rule: theory.rule,
      ts: NOW,
    });
  });
  assert.equal(foldFlush(opened, rows).cracked, true);
  for (const mayCrack of [true, false]) {
    assert.equal(nextOldTimerTasting(opened, key, 1, rows, { mayCrack }), null);
  }
});

test('later old-timer tastings mostly resemble what is already in the Log', () => {
  let near = 0;
  let total = 0;
  for (let day = 1; day <= 30; day++) {
    const key = { ...ref, day };
    const opened = openFlush(key, NOW);
    for (let k = 1; k <= 5; k++) {
      const tasting = nextOldTimerTasting(opened, key, k, [], {
        mayCrack: true,
      });
      if (tasting === null) continue;
      total += 1;
      if (
        opened.seeds.some((s) => sharedTraits(s.species, tasting.species) >= 4)
      )
        near += 1;
    }
  }
  assert.ok(total > 100);
  assert.ok(near / total > 0.7, `${near} of ${total}`);
});

test('when every old-timer is dead there is no later tasting', () => {
  const key = { ...ref, day: 6 };
  const opened = openFlush(key, NOW);
  // A mushroom already known to be deadly: eating it again rules nothing
  // out, so the flush cannot crack on the way.
  const poison = opened.seeds.find((seed) => seed.fate === 'died');
  assert.ok(poison !== undefined);
  const rows: LogEntry[] = [];
  for (const oldTimer of OLD_TIMERS) {
    if (foldFlush(opened, rows).sittings.get(oldTimer.uid)?.dead === true) {
      continue;
    }
    assert.notEqual(
      nextOldTimerTasting(opened, key, 1, rows, { mayCrack: true }),
      null
    );
    taste(opened, rows, {
      who: { uid: oldTimer.uid, name: oldTimer.name, oldTimer: true },
      species: poison.species,
    });
  }
  const fold = foldFlush(opened, rows);
  assert.equal(fold.cracked, false);
  assert.ok(OLD_TIMERS.every((o) => fold.sittings.get(o.uid)?.dead === true));
  for (const mayCrack of [true, false]) {
    assert.equal(nextOldTimerTasting(opened, key, 1, rows, { mayCrack }), null);
  }
});

test('the drip falls due at fixed times: 20 to 40 minutes in, then every 40 to 90', () => {
  assert.equal(OLD_TIMER_DRIP_MAX, 12);
  const MINUTE = 60_000;
  const HOUR = 60 * MINUTE;
  let scheduled = 0;
  for (let day = 1; day <= 14; day++) {
    const key = { ...ref, day };
    const opened = openFlush(key, NOW);
    if (foldFlush(opened, []).standing.count <= DRIP_UNTIL) {
      // Nothing to drip towards (a tier 1 flush that opened on four or fewer).
      assert.deepEqual(oldTimerDripDue(opened, key, [], NOW + 48 * HOUR), []);
      continue;
    }
    scheduled += 1;
    assert.deepEqual(oldTimerDripDue(opened, key, [], NOW), []);
    assert.deepEqual(oldTimerDripDue(opened, key, [], NOW - HOUR), []);
    assert.deepEqual(oldTimerDripDue(opened, key, [], NOW + 19 * MINUTE), []);
    const all = oldTimerDripDue(opened, key, [], NOW + 48 * HOUR);
    assert.deepEqual(
      all.map((due) => due.k),
      Array.from({ length: OLD_TIMER_DRIP_MAX }, (_, i) => i + 1)
    );
    all.forEach((due, i) => {
      const gap = (due.at - (all[i - 1]?.at ?? NOW)) / MINUTE;
      assert.ok(Number.isInteger(gap));
      if (i === 0) assert.ok(gap >= 20 && gap <= 40, `first after ${gap}`);
      else assert.ok(gap >= 40 && gap <= 90, `then after ${gap}`);
      // Due from its own instant on, and not a millisecond before.
      assert.deepEqual(
        oldTimerDripDue(opened, key, [], due.at),
        all.slice(0, i + 1)
      );
      assert.deepEqual(
        oldTimerDripDue(opened, key, [], due.at - 1),
        all.slice(0, i)
      );
    });
    // openedAt moves the whole schedule and changes nothing else.
    const later = openFlush(key, NOW + HOUR);
    assert.deepEqual(
      oldTimerDripDue(later, key, [], NOW + 49 * HOUR),
      all.map((due) => ({ k: due.k, at: due.at + HOUR }))
    );
  }
  assert.ok(scheduled >= 10);
});

test('the drip as a route runs it: in order, dated when due, until four stand', () => {
  const HOUR = 3_600_000;
  let ended = 0;
  for (let day = 1; day <= 21; day++) {
    const key = { ...ref, salt: salt('drip-route'), day };
    const opened = openFlush(key, NOW);
    const rows: LogEntry[] = [];
    const claimed = new Set<number>();
    // A request every half hour for a day and a half, nobody playing.
    for (let now = NOW; now <= NOW + 36 * HOUR; now += HOUR / 2) {
      for (const due of oldTimerDripDue(opened, key, rows, now)) {
        assert.ok(due.at <= now);
        if (claimed.has(due.k)) continue; // hSetNX
        claimed.add(due.k);
        const tasting = nextOldTimerTasting(opened, key, due.k, rows, {
          mayCrack: false,
        });
        if (tasting === null) break;
        rows.push(
          judgeTasting({
            rule: opened.rule,
            before: foldFlush(opened, rows),
            seq: MAX_SEEDS + rows.length + 1,
            who: tasting.who,
            species: tasting.species,
            ts: due.at,
          })
        );
      }
    }
    const fold = foldFlush(opened, rows);
    assert.equal(fold.cracked, false);
    assert.ok(fold.steps.every((step) => !step.voided));
    // In the Log in the order they fell due, each dated at its due time.
    const times = rows.map((row) => row.ts);
    assert.deepEqual(
      [...times].sort((a, b) => a - b),
      times
    );
    assert.ok(rows.length <= OLD_TIMER_DRIP_MAX);
    for (const row of rows) assert.equal(row.who.oldTimer, true);
    // Once it is over nothing is due, however late it gets.
    const alive = OLD_TIMERS.filter(
      (o) => fold.sittings.get(o.uid)?.dead !== true
    ).length;
    if (fold.standing.count <= DRIP_UNTIL || alive === 0) {
      ended += 1;
      assert.deepEqual(oldTimerDripDue(opened, key, rows, NOW + 99 * HOUR), []);
    }
  }
  assert.ok(ended >= 20, `${ended} of 21 drips ran to their end`);
});

test('a drip tasting already in the Log is not offered again', () => {
  const key = { ...ref, day: 6 };
  const opened = openFlush(key, NOW);
  const late = NOW + 3 * 3_600_000;
  const [first, second] = oldTimerDripDue(opened, key, [], late);
  assert.ok(first !== undefined && second !== undefined);
  const rows: LogEntry[] = [];
  const tasting = nextOldTimerTasting(opened, key, first.k, rows, {
    mayCrack: false,
  });
  assert.ok(tasting !== null);
  rows.push(
    judgeTasting({
      rule: opened.rule,
      before: foldFlush(opened, rows),
      seq: MAX_SEEDS + 1,
      who: tasting.who,
      species: tasting.species,
      ts: first.at,
    })
  );
  const after = oldTimerDripDue(opened, key, rows, late);
  if (foldFlush(opened, rows).standing.count > DRIP_UNTIL) {
    assert.deepEqual(after[0], second);
    assert.equal(
      after.some((due) => due.k === first.k),
      false
    );
  } else {
    assert.deepEqual(after, []);
  }
});
