import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseLogEntry, traitStats } from './log.ts';
import type { LogEntry } from './log.ts';
import { speciesIdFromIndices } from './species.ts';

// cap, colour, marks, stem, ring, under
const ringedFunnel = speciesIdFromIndices([3, 1, 2, 2, 0, 2]);
const ringedDome = speciesIdFromIndices([1, 1, 0, 0, 0, 0]);
const bareFunnel = speciesIdFromIndices([3, 0, 1, 1, 1, 1]);

const eat: LogEntry = {
  seq: 1,
  kind: 'eat',
  who: { uid: 'oldtimer:ambrose', name: 'Ambrose', oldTimer: true },
  species: ringedFunnel,
  fate: 'died',
  pay: 0,
  ts: 1_800_000_000_000,
};
const eat2: LogEntry = {
  seq: 2,
  kind: 'eat',
  who: { uid: 't2_abc', name: 'mossy_dave' },
  species: ringedDome,
  fate: 'died',
  pay: 0,
  ts: 1_800_000_060_000,
};
const eat3: LogEntry = {
  seq: 3,
  kind: 'eat',
  who: { uid: 't2_def', name: 'sporeprint' },
  species: bareFunnel,
  fate: 'lived',
  pay: 4,
  ts: 1_800_000_120_000,
};
const rightCall: LogEntry = {
  seq: 4,
  kind: 'call',
  who: { uid: 't2_def', name: 'sporeprint' },
  correct: true,
  standing: 9,
  ts: 1_800_000_180_000,
};
const wrongCall: LogEntry = {
  seq: 5,
  kind: 'call',
  who: { uid: 't2_abc', name: 'mossy_dave' },
  correct: false,
  standing: 9,
  rule: { tier: 1, a: { trait: 'cap', value: 3, has: true } },
  ts: 1_800_000_240_000,
};
const log = [eat, eat2, eat3, rightCall, wrongCall];

test('traitStats counts tastings that share each of a species trait values', () => {
  const stats = traitStats(log, ringedFunnel);
  assert.deepEqual(
    stats.map((s) => [s.trait, s.label, s.eaten, s.dead]),
    [
      ['cap', 'funnel cap', 2, 1],
      ['colour', 'ochre', 2, 2],
      ['marks', 'striped', 1, 1],
      ['stem', 'crooked stem', 1, 1],
      ['ring', 'ringed', 2, 2],
      ['under', 'pores', 1, 1],
    ]
  );
});

test('traitStats of a species nobody resembles is all zeroes, and calls do not count', () => {
  const stranger = speciesIdFromIndices([0, 3, 3, 0, 1, 0]);
  const stats = traitStats([eat, eat2, rightCall, wrongCall], stranger);
  assert.equal(stats.length, 6);
  // eat and eat2 are both ringed; the stranger is bare and shares only a
  // slender stem and pale gills with the dome.
  assert.deepEqual(
    stats.map((s) => s.eaten),
    [0, 0, 0, 1, 0, 1]
  );
  assert.deepEqual(
    traitStats([], stranger).map((s) => s.eaten + s.dead),
    [0, 0, 0, 0, 0, 0]
  );
});

test('parseLogEntry round-trips every kind of entry through JSON', () => {
  for (const entry of log) {
    const parsed = parseLogEntry(JSON.parse(JSON.stringify(entry)));
    assert.deepEqual(parsed, entry);
    assert.notEqual(parsed, entry);
  }
});

test('parseLogEntry rejects malformed rows', () => {
  const who = { uid: 't2_abc', name: 'mossy_dave' };
  const goodEat = {
    seq: 1,
    kind: 'eat',
    who,
    species: 7,
    fate: 'lived',
    pay: 3,
    ts: 1_800_000_000_000,
  };
  const goodCall = {
    seq: 2,
    kind: 'call',
    who,
    correct: true,
    standing: 4,
    ts: 1_800_000_000_001,
  };
  const rule = { tier: 1, a: { trait: 'ring', value: 0, has: true } };
  assert.notEqual(parseLogEntry(goodEat), null);
  assert.notEqual(parseLogEntry(goodCall), null);
  assert.notEqual(parseLogEntry({ ...goodCall, correct: false, rule }), null);

  const bad: unknown[] = [
    null,
    'eat',
    [],
    {},
    { ...goodEat, seq: 0 },
    { ...goodEat, seq: 1.5 },
    { ...goodEat, kind: 'nibble' },
    { ...goodEat, species: 1440 },
    { ...goodEat, species: -1 },
    { ...goodEat, fate: 'unwell' },
    { ...goodEat, pay: -1 },
    { ...goodEat, pay: '3' },
    { ...goodEat, ts: 'now' },
    { ...goodEat, ts: Number.NaN },
    { ...goodEat, extra: 1 },
    { ...goodEat, rule }, // a tasting never carries a rule
    { ...goodEat, who: { uid: '', name: 'x' } },
    { ...goodEat, who: { uid: 't2_abc' } },
    { ...goodEat, who: { ...who, oldTimer: false } },
    { ...goodEat, who: { ...who, admin: true } },
    { ...goodCall, standing: 0 },
    // A cracked flush takes no calls, so nobody calls with one standing.
    { ...goodCall, standing: 1 },
    { ...goodCall, standing: 1e9 },
    // Numbers out of range.
    { ...goodEat, pay: 6 },
    { ...goodEat, pay: 1e9 },
    { ...goodEat, pay: 0 }, // a survivor banks at least 1
    { ...goodEat, fate: 'died', pay: 5 }, // the dead bank nothing
    { ...goodEat, ts: 1.5 },
    { ...goodEat, ts: -1 },
    { ...goodEat, ts: Number.MAX_VALUE },
    { ...goodEat, seq: Number.MAX_VALUE },
    // Names and ids that are blank or absurd.
    { ...goodEat, who: { uid: 't2_abc', name: '   ' } },
    { ...goodEat, who: { uid: ' ', name: 'x' } },
    { ...goodEat, who: { uid: 't2_abc', name: 'x'.repeat(65) } },
    { ...goodEat, who: { uid: 'u'.repeat(100_000), name: 'x' } },
    { ...goodCall, correct: 'yes' },
    { ...goodCall, rule }, // a correct call must not carry the rule
    { ...goodCall, correct: false }, // a wrong call must carry it
    { ...goodCall, correct: false, rule: { tier: 1 } },
    { ...goodCall, species: 7 },
  ];
  for (const x of bad) {
    assert.equal(parseLogEntry(x), null, JSON.stringify(x));
  }
});

test('parseLogEntry counts own keys only', () => {
  const who = { uid: 't2_abc', name: 'mossy_dave' };
  // `ts` and `name` are inherited, and an unknown own key makes up the count.
  const row: unknown = Object.assign(Object.create({ ts: 5 }), {
    seq: 1,
    kind: 'eat',
    who,
    species: 7,
    fate: 'lived',
    pay: 3,
    zzz: 1,
  });
  assert.equal(parseLogEntry(row), null);
  const inheritedName: unknown = {
    seq: 1,
    kind: 'eat',
    who: Object.assign(Object.create({ name: 'ghost' }), {
      uid: 't2_abc',
      zzz: 1,
    }),
    species: 7,
    fate: 'lived',
    pay: 3,
    ts: 5,
  };
  assert.equal(parseLogEntry(inheritedName), null);
});
