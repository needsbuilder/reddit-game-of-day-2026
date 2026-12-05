import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LogEntry, Who } from '../../shared/log.ts';
import { makeRng } from '../../shared/prng.ts';
import { ruleKills } from '../../shared/rules.ts';
import type { Rule, Tier } from '../../shared/rules.ts';
import { SPECIES_COUNT, speciesIdFromIndices } from '../../shared/species.ts';
import {
  MAX_BITES,
  foldLog,
  guessStatus,
  publicFold,
  sittingOf,
} from './fold.ts';
import { callPay, eatPay } from './scoring.ts';
import {
  everyTheory,
  isStanding,
  theoryAt,
  theoryIndex,
  theorySet,
} from './theories.ts';

const player = (n: number): Who => ({ uid: `t2_${n}`, name: `forager${n}` });
const ambrose: Who = {
  uid: 'oldtimer:ambrose',
  name: 'Ambrose',
  oldTimer: true,
};

const eat = (rule: Rule, seq: number, who: Who, species: number): LogEntry => ({
  seq,
  kind: 'eat',
  who,
  species,
  fate: ruleKills(rule, species) ? 'died' : 'lived',
  pay: 0,
  ts: seq,
});
const right = (seq: number, who: Who, standing = 1): LogEntry => ({
  seq,
  kind: 'call',
  who,
  correct: true,
  standing,
  ts: seq,
});
const wrong = (seq: number, who: Who, rule: Rule, standing = 1): LogEntry => ({
  seq,
  kind: 'call',
  who,
  correct: false,
  standing,
  rule,
  ts: seq,
});

const hasRing: Rule = { tier: 1, a: { trait: 'ring', value: 0, has: true } };
const hasPaleGills: Rule = {
  tier: 1,
  a: { trait: 'under', value: 0, has: true },
};
const hasFunnel: Rule = { tier: 1, a: { trait: 'cap', value: 3, has: true } };

// cap, colour, marks, stem, ring, under. All three are ringed with pale gills.
const s0 = speciesIdFromIndices([0, 0, 0, 0, 0, 0]);
const s1 = speciesIdFromIndices([1, 1, 0, 0, 0, 0]);
const s2 = speciesIdFromIndices([2, 2, 1, 1, 0, 0]);
const bare = speciesIdFromIndices([4, 3, 3, 2, 1, 2]);
const bare2 = speciesIdFromIndices([3, 1, 1, 1, 1, 1]);

test('an empty Log leaves every theory standing', () => {
  for (const tier of [1, 2, 3] as const) {
    const fold = foldLog(tier, []);
    assert.equal(fold.standing.count, theorySet(tier).theories.length);
    assert.deepEqual(
      [fold.tastings, fold.fed, fold.dead, fold.steps.length],
      [0, 0, 0, 0]
    );
    assert.equal(fold.cracked, false);
    assert.equal(fold.crackedAt, null);
    assert.equal(fold.survivor, null);
    assert.deepEqual(fold.honours, { canary: null, calledIt: null });
  }
});

test('a death keeps only the theories that kill that species', () => {
  const fold = foldLog(1, [eat(hasRing, 1, player(1), s0)]);
  // Six trait values, so six one-trait theories kill any one species.
  assert.equal(fold.standing.count, 6);
  assert.deepEqual(fold.steps, [
    { seq: 1, standingBefore: 21, eliminated: 15, pay: 0, voided: false },
  ]);
  assert.deepEqual([fold.tastings, fold.fed, fold.dead], [1, 1, 1]);
  assert.ok(isStanding(fold.standing, theoryIndex(1, hasRing)));
});

test('a survival removes the theories that would have killed it', () => {
  const fold = foldLog(1, [eat(hasRing, 1, player(1), bare)]);
  assert.equal(fold.standing.count, 15);
  assert.deepEqual(fold.steps, [
    {
      seq: 1,
      standingBefore: 21,
      eliminated: 6,
      pay: eatPay(bare, everyTheory(1)),
      voided: false,
    },
  ]);
  assert.deepEqual([fold.tastings, fold.fed, fold.dead], [1, 1, 0]);
});

test('what is left standing is exactly what agrees with every tasting', () => {
  const rng = makeRng('fold-agreement');
  for (const tier of [1, 2, 3] as const) {
    const set = theorySet(tier);
    const rule = theoryAt(tier, rng.int(set.theories.length)).rule;
    const log: LogEntry[] = [];
    for (let seq = 1; seq <= 4; seq++) {
      log.push(eat(rule, seq, player(seq), rng.int(SPECIES_COUNT)));
    }
    const fold = foldLog(tier, log);
    set.theories.forEach((theory, index) => {
      const agrees = log.every(
        (entry) =>
          entry.kind !== 'eat' ||
          ruleKills(theory.rule, entry.species) === (entry.fate === 'died')
      );
      assert.equal(isStanding(fold.standing, index), agrees);
    });
    assert.ok(isStanding(fold.standing, theoryIndex(tier, rule)));
    const eliminated = fold.steps.reduce(
      (sum, step) => sum + step.eliminated,
      0
    );
    assert.equal(eliminated, set.theories.length - fold.standing.count);
  }
});

test('a wrong call strikes out the theory it named, once, however phrased', () => {
  const log: LogEntry[] = [
    eat(hasRing, 1, player(1), s0),
    wrong(2, player(2), hasPaleGills),
    // The same wrong guess again, and one already ruled out by the tasting.
    wrong(3, player(3), hasPaleGills),
    wrong(4, player(4), hasFunnel),
  ];
  const fold = foldLog(1, log);
  assert.deepEqual(
    fold.steps.map((s) => [s.standingBefore, s.eliminated]),
    [
      [21, 15],
      [6, 1],
      [5, 0],
      [5, 0],
    ]
  );
  assert.equal(isStanding(fold.standing, theoryIndex(1, hasPaleGills)), false);
  // "lacks no-ring" is "has a ring": striking one strikes the other.
  const lacksBare: Rule = {
    tier: 1,
    a: { trait: 'ring', value: 1, has: false },
  };
  const struck = foldLog(1, [wrong(1, player(1), lacksBare)]);
  assert.equal(isStanding(struck.standing, theoryIndex(1, hasRing)), false);
  assert.equal(struck.standing.count, 20);
});

test('a wrong call that was never a theory, or is of another tier, removes nothing', () => {
  const lacksFunnel: Rule = {
    tier: 1,
    a: { trait: 'cap', value: 3, has: false },
  };
  assert.equal(
    foldLog(1, [wrong(1, player(1), lacksFunnel)]).standing.count,
    21
  );
  assert.equal(foldLog(2, [wrong(1, player(1), hasRing)]).standing.count, 174);
});

test('a correct call removes nothing', () => {
  const fold = foldLog(1, [
    eat(hasRing, 1, player(1), s0),
    right(2, player(2)),
  ]);
  assert.equal(fold.standing.count, 6);
  assert.deepEqual(fold.steps[1], {
    seq: 2,
    standingBefore: 6,
    eliminated: 0,
    pay: callPay(6),
    voided: false,
  });
  assert.equal(fold.cracked, false);
});

test('entries are applied in seq order whatever order they arrive in', () => {
  const log = [
    eat(hasRing, 1, player(1), s0),
    eat(hasRing, 2, player(2), s1),
    wrong(3, player(3), hasPaleGills),
    eat(hasRing, 4, player(4), bare),
  ];
  const inOrder = foldLog(1, log);
  const reversed = foldLog(1, [...log].reverse());
  assert.deepEqual(reversed, inOrder);
  assert.deepEqual(
    reversed.steps.map((s) => s.seq),
    [1, 2, 3, 4]
  );
});

test('fed counts foragers, tastings counts bites, dead counts deaths', () => {
  const fold = foldLog(1, [
    eat(hasRing, 1, ambrose, bare),
    eat(hasRing, 2, ambrose, s0),
    eat(hasRing, 3, player(1), bare2),
    eat(hasRing, 4, player(1), s1),
    right(5, player(2)),
  ]);
  assert.deepEqual([fold.tastings, fold.fed, fold.dead], [4, 2, 2]);
});

test('one theory left means cracked, and names the entry that did it', () => {
  // s0 dies: six left. s1 dies: plain, slender, ringed, pale gills left.
  // s2 dies: ringed, pale gills left. Then a ringed mushroom without pale
  // gills kills someone, and only "has a ring" is left.
  const ringedPores = speciesIdFromIndices([3, 3, 2, 2, 0, 2]);
  const log = [
    eat(hasRing, 1, ambrose, s0),
    eat(hasRing, 2, player(1), s1),
    eat(hasRing, 3, player(2), s2),
    eat(hasRing, 4, player(3), ringedPores),
    eat(hasRing, 5, player(4), bare),
  ];
  const before = foldLog(1, log.slice(0, 3));
  assert.equal(before.standing.count, 2);
  assert.equal(before.cracked, false);
  assert.equal(before.survivor, null);

  const fold = foldLog(1, log);
  assert.equal(fold.cracked, true);
  assert.equal(fold.standing.count, 1);
  assert.deepEqual(fold.crackedAt, { seq: 4, tastings: 4, dead: 4 });
  assert.deepEqual(fold.survivor, hasRing);
  // The straggler after the crack changes the tallies but not the record.
  assert.deepEqual([fold.tastings, fold.dead], [5, 4]);
});

test('a wrong call can crack a flush too', () => {
  const log = [
    eat(hasRing, 1, player(1), s0),
    eat(hasRing, 2, player(2), s1),
    eat(hasRing, 3, player(3), s2),
    wrong(4, player(4), hasPaleGills, 2),
  ];
  const fold = foldLog(1, log);
  assert.equal(fold.cracked, true);
  assert.deepEqual(fold.crackedAt, { seq: 4, tastings: 3, dead: 3 });
  assert.deepEqual(fold.survivor, hasRing);
});

test('The Canary is the dead player whose tasting ruled out the most', () => {
  const fold = foldLog(1, [
    eat(hasRing, 1, player(1), bare), // lives and rules out 6, but is no death
    eat(hasRing, 2, player(2), s0), // dies and rules out 9 of the 15 left
    eat(hasRing, 3, player(3), s1), // dies and rules out 2
  ]);
  assert.deepEqual(
    fold.steps.map((s) => s.eliminated),
    [6, 9, 2]
  );
  assert.deepEqual(fold.honours.canary, {
    who: player(2),
    seq: 2,
    species: s0,
    eliminated: 9,
  });
});

test('old-timers are not eligible, and the earliest death wins a tie', () => {
  // Ambrose rules out 15. Then two players rule out 2 each.
  const fold = foldLog(1, [
    eat(hasRing, 1, ambrose, s0),
    eat(hasRing, 2, player(1), s1),
    eat(hasRing, 3, player(2), s2),
  ]);
  assert.deepEqual(
    fold.steps.map((s) => s.eliminated),
    [15, 2, 2]
  );
  assert.deepEqual(fold.honours.canary, {
    who: player(1),
    seq: 2,
    species: s1,
    eliminated: 2,
  });
});

test('a death that ruled nothing out earns no Canary', () => {
  const fold = foldLog(1, [
    eat(hasRing, 1, ambrose, s0),
    eat(hasRing, 2, player(1), s0),
  ]);
  assert.equal(fold.steps[1]?.eliminated, 0);
  assert.equal(fold.honours.canary, null);
});

test('Called it goes to the correct call with the most theories standing', () => {
  const fold = foldLog(1, [
    right(1, ambrose, 21), // not eligible
    eat(hasRing, 2, player(1), s0),
    right(3, player(2), 6),
    right(4, player(3), 6), // same standing, later
    wrong(5, player(4), hasPaleGills, 6),
    right(6, player(5), 5),
  ]);
  assert.deepEqual(fold.honours.calledIt, {
    who: player(2),
    seq: 3,
    standing: 6,
  });
});

test('Called it trusts the fold, not the number stored on the entry', () => {
  const fold = foldLog(1, [
    eat(hasRing, 1, player(1), s0),
    right(2, player(2), 99),
  ]);
  assert.deepEqual(fold.honours.calledIt, {
    who: player(2),
    seq: 2,
    standing: 6,
  });
});

// --- the fold as referee ----------------------------------------------------------

// A tier 1 Log struck down to one theory by twenty wrong calls.
const struckToOne = (): { rule: Rule; log: LogEntry[] } => {
  const [truth, ...others] = theorySet(1).theories;
  assert.ok(truth !== undefined);
  return {
    rule: truth.rule,
    log: others.map((theory, i) =>
      wrong(i + 1, player(100 + i), theory.rule, 21 - i)
    ),
  };
};

test('a call made after the crack is void: no pay, no Called it', () => {
  const { log } = struckToOne();
  const cracked = foldLog(1, log);
  assert.equal(cracked.cracked, true);
  assert.deepEqual(cracked.crackedAt, { seq: 20, tastings: 0, dead: 0 });
  assert.equal(cracked.honours.calledIt, null);

  const fold = foldLog(1, [...log, right(21, player(1), 1)]);
  assert.equal(fold.honours.calledIt, null);
  assert.deepEqual(fold.steps[20], {
    seq: 21,
    standingBefore: 1,
    eliminated: 0,
    pay: 0,
    voided: true,
  });
  assert.deepEqual(sittingOf(fold, player(1).uid), {
    eaten: [],
    dead: false,
    called: false,
    banked: 0,
    callPay: 0,
  });
  assert.deepEqual(fold.crackedAt, cracked.crackedAt);
});

test('a correct call before the crack still pays and is honoured', () => {
  const { log } = struckToOne();
  const fold = foldLog(1, [...log.slice(0, 19), right(20, player(1), 2)]);
  assert.equal(fold.cracked, false);
  assert.deepEqual(fold.honours.calledIt, {
    who: player(1),
    seq: 20,
    standing: 2,
  });
  assert.equal(sittingOf(fold, player(1).uid).callPay, callPay(2));
});

test('the dead do not eat, nobody eats one mushroom twice, and three is the limit', () => {
  const one = player(1);
  const died = foldLog(1, [
    eat(hasRing, 1, one, s0), // dies
    eat(hasRing, 2, one, s0), // the same row submitted twice
    eat(hasRing, 3, one, bare), // a bite from beyond the grave
  ]);
  assert.deepEqual([died.tastings, died.fed, died.dead], [1, 1, 1]);
  assert.deepEqual(
    died.steps.map((s) => [s.voided, s.eliminated, s.pay]),
    [
      [false, 15, 0],
      [true, 0, 0],
      [true, 0, 0],
    ]
  );
  assert.equal(died.standing.count, 6);

  const safe = [bare, bare2, speciesIdFromIndices([0, 2, 2, 0, 1, 0])];
  const fourth = speciesIdFromIndices([1, 0, 3, 1, 1, 2]);
  const full = foldLog(1, [
    ...safe.map((id, i) => eat(hasRing, i + 1, one, id)),
    eat(hasRing, 4, one, bare), // a second helping
    eat(hasRing, 5, one, fourth), // a fourth mushroom
  ]);
  assert.equal(MAX_BITES, 3);
  assert.equal(full.tastings, 3);
  assert.deepEqual(
    full.steps.map((s) => s.voided),
    [false, false, false, true, true]
  );
  assert.deepEqual(sittingOf(full, one.uid).eaten, safe);
});

test('old-timers have no three-bite limit, but their dead do not eat either', () => {
  const safe = [
    bare,
    bare2,
    speciesIdFromIndices([0, 2, 2, 0, 1, 0]),
    speciesIdFromIndices([1, 0, 3, 1, 1, 2]),
  ];
  const fold = foldLog(1, [
    ...safe.map((id, i) => eat(hasRing, i + 1, ambrose, id)),
    eat(hasRing, 5, ambrose, s0), // dies
    eat(hasRing, 6, ambrose, s1),
  ]);
  assert.deepEqual([fold.tastings, fold.fed, fold.dead], [5, 1, 1]);
  assert.equal(fold.steps[5]?.voided, true);
});

test('one call each: a second call is void and strikes nothing', () => {
  const fold = foldLog(1, [
    wrong(1, player(1), hasPaleGills, 21),
    wrong(2, player(1), hasFunnel, 20),
    right(3, player(1), 20),
  ]);
  assert.equal(fold.standing.count, 20);
  assert.deepEqual(
    fold.steps.map((s) => s.voided),
    [false, true, true]
  );
  assert.equal(fold.honours.calledIt, null);
  assert.equal(isStanding(fold.standing, theoryIndex(1, hasFunnel)), true);
});

test('the fold banks what each bite was worth in seq order, and death empties the bank', () => {
  const one = player(1);
  const first = eatPay(bare, everyTheory(1));
  const afterFirst = foldLog(1, [eat(hasRing, 1, one, bare)]);
  const second = eatPay(bare2, afterFirst.standing);
  const two = foldLog(1, [
    eat(hasRing, 1, one, bare),
    eat(hasRing, 2, one, bare2),
  ]);
  assert.deepEqual(
    two.steps.map((s) => s.pay),
    [first, second]
  );
  assert.equal(sittingOf(two, one.uid).banked, first + second);

  const three = foldLog(1, [
    eat(hasRing, 1, one, bare),
    eat(hasRing, 2, one, bare2),
    right(3, one, 2),
    eat(hasRing, 4, one, s0),
  ]);
  const sitting = sittingOf(three, one.uid);
  assert.deepEqual(
    [sitting.dead, sitting.banked, sitting.called],
    [true, 0, true]
  );
  // What a call paid is kept apart; whether death takes it too is not for
  // the engine to say.
  assert.equal(sitting.callPay, callPay(three.steps[2]?.standingBefore ?? 0));
  // A stranger has an empty sitting, and the copy is the caller's to keep.
  const stranger = sittingOf(three, 'nobody');
  assert.deepEqual(stranger.eaten, []);
  sitting.eaten.push(-1);
  assert.equal(sittingOf(three, one.uid).eaten.includes(-1), false);
});

test('a Log that contradicts itself is flagged and claims nothing', () => {
  const { log } = struckToOne();
  const lived: LogEntry = {
    seq: 31,
    kind: 'eat',
    who: player(2),
    species: s0,
    fate: 'lived',
    pay: 1,
    ts: 31,
  };
  const died: LogEntry = { ...lived, seq: 30, who: player(1), fate: 'died' };
  const plain = foldLog(1, [died, lived]);
  assert.equal(plain.standing.count, 0);
  assert.deepEqual(
    [plain.contradicted, plain.cracked, plain.crackedAt, plain.survivor],
    [true, false, null, null]
  );
  // Passing through one theory on the way to none is not a crack either.
  const fold = foldLog(1, [...log, died, lived]);
  assert.deepEqual(
    [fold.contradicted, fold.cracked, fold.crackedAt, fold.survivor],
    [true, false, null, null]
  );
  assert.equal(publicFold(fold).contradicted, true);
  assert.equal(foldLog(1, log).contradicted, false);
});

test('barred rules are gone before the first entry', () => {
  const fold = foldLog(1, [], [hasRing, hasFunnel]);
  assert.equal(fold.standing.count, 19);
  assert.equal(isStanding(fold.standing, theoryIndex(1, hasRing)), false);
  assert.equal(guessStatus(fold, hasRing), 'ruled-out');
  // Any phrasing of a barred rule, a rule of another tier, a non-theory.
  const lacksBare: Rule = {
    tier: 1,
    a: { trait: 'ring', value: 1, has: false },
  };
  const lacksFunnel: Rule = {
    tier: 1,
    a: { trait: 'cap', value: 3, has: false },
  };
  const tierTwo = theoryAt(2, 0).rule;
  assert.equal(foldLog(1, [], [lacksBare]).standing.count, 20);
  assert.equal(foldLog(1, [], [lacksFunnel, tierTwo]).standing.count, 21);
  // Pay is worked out against what is really standing.
  const pay = foldLog(1, [eat(hasPaleGills, 1, player(1), bare)], [hasRing])
    .steps[0]?.pay;
  assert.equal(pay, eatPay(bare, foldLog(1, [], [hasRing]).standing));
});

test('guessStatus tells a hopeless guess from a dead one from a live one', () => {
  const fold = foldLog(1, [eat(hasRing, 1, player(1), s0)]);
  const lacksFunnel: Rule = {
    tier: 1,
    a: { trait: 'cap', value: 3, has: false },
  };
  assert.equal(guessStatus(fold, hasRing), 'standing');
  assert.equal(guessStatus(fold, hasFunnel), 'ruled-out');
  assert.equal(guessStatus(fold, lacksFunnel), 'not-a-theory');
  assert.equal(guessStatus(fold, theoryAt(2, 0).rule), 'not-a-theory');
});

test('idle counts player tastings in a row that ruled nothing out', () => {
  const again = speciesIdFromIndices([0, 0, 0, 0, 0, 0]);
  const base = [
    eat(hasRing, 1, player(1), s0),
    eat(hasRing, 2, player(2), again), // nothing new
    eat(hasRing, 3, player(3), again),
    right(4, player(4), 6), // a call is not a tasting
  ];
  assert.equal(foldLog(1, base).idle, 2);
  assert.equal(foldLog(1, [...base, eat(hasRing, 5, ambrose, again)]).idle, 0);
  assert.equal(
    foldLog(1, [...base, wrong(5, player(5), hasPaleGills, 6)]).idle,
    0
  );
  assert.equal(foldLog(1, [...base, eat(hasRing, 5, player(5), s1)]).idle, 0);
});

test('publicFold is plain data with no theory set in it', () => {
  const { log, rule } = struckToOne();
  const fold = foldLog(1, [eat(rule, 30, player(1), s0), ...log.slice(0, 5)]);
  const shown = publicFold(fold);
  assert.deepEqual(Object.keys(shown).sort(), [
    'contradicted',
    'cracked',
    'crackedAt',
    'dead',
    'fed',
    'honours',
    'standing',
    'steps',
    'survivor',
    'tastings',
    'tier',
  ]);
  assert.equal(shown.standing, fold.standing.count);
  assert.equal(shown.survivor, null);
  assert.deepEqual(JSON.parse(JSON.stringify(shown)), shown);

  const cracked = publicFold(foldLog(1, log));
  assert.deepEqual(cracked.survivor, rule);
  assert.notEqual(cracked.survivor, rule);
  assert.equal(Object.isFrozen(cracked.survivor), false);
});

test('folding a hundred entries against a few hundred theories is cheap', () => {
  const rng = makeRng('fold-speed');
  const logs: { tier: Tier; log: LogEntry[] }[] = [];
  for (const tier of [2, 3] as const) {
    const set = theorySet(tier);
    const rule = theoryAt(tier, rng.int(set.theories.length)).rule;
    const log: LogEntry[] = [];
    for (let seq = 1; seq <= 100; seq++) {
      log.push(
        seq % 10 === 0
          ? wrong(
              seq,
              player(seq),
              theoryAt(tier, rng.int(set.theories.length)).rule
            )
          : eat(rule, seq, player(seq), rng.int(SPECIES_COUNT))
      );
    }
    logs.push({ tier, log });
  }
  for (const { tier, log } of logs) foldLog(tier, log); // warm up
  const rounds = 200;
  const start = performance.now();
  for (let i = 0; i < rounds; i++) {
    for (const { tier, log } of logs) foldLog(tier, log);
  }
  const perFold = (performance.now() - start) / (rounds * logs.length);
  // Typically about 0.02 ms; the bound leaves room for a slow machine.
  assert.ok(perFold < 1, `one fold took ${perFold.toFixed(3)} ms`);
});
