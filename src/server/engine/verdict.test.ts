import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LogEntry, Who } from '../../shared/log.ts';
import { parseLogEntry } from '../../shared/log.ts';
import { OLD_TIMERS } from '../../shared/oldtimers.ts';
import type { Rule } from '../../shared/rules.ts';
import { speciesIdFromIndices } from '../../shared/species.ts';
import { foldLog } from './fold.ts';
import { eatPay } from './scoring.ts';
import { theorySet } from './theories.ts';
import { judgeCall, judgeTasting } from './verdict.ts';

const who: Who = { uid: 't2_abc', name: 'mossy_dave' };
const hasRing: Rule = { tier: 1, a: { trait: 'ring', value: 0, has: true } };
const ringed = speciesIdFromIndices([0, 0, 0, 0, 0, 0]);
const bare = speciesIdFromIndices([4, 3, 3, 2, 1, 2]);

test('a tasting of a deadly species is a death that banks nothing', () => {
  const before = foldLog(1, []);
  const entry = judgeTasting({
    rule: hasRing,
    before,
    seq: 1,
    who,
    species: ringed,
    ts: 77,
  });
  assert.deepEqual(entry, {
    seq: 1,
    kind: 'eat',
    who,
    species: ringed,
    fate: 'died',
    pay: 0,
    ts: 77,
  });
});

test('a survivor banks what the species paid before the bite', () => {
  const before = foldLog(1, []);
  const entry = judgeTasting({
    rule: hasRing,
    before,
    seq: 1,
    who,
    species: bare,
    ts: 77,
  });
  assert.equal(entry.fate, 'lived');
  assert.equal(entry.pay, eatPay(bare, before.standing));
  assert.ok(entry.pay >= 2);
  // Now everyone knows it is safe: the same bite pays 1.
  const after = foldLog(1, [entry]);
  const again = judgeTasting({
    rule: hasRing,
    before: after,
    seq: 2,
    who,
    species: bare,
    ts: 78,
  });
  assert.equal(again.pay, 1);
});

test('a correct call pays by theories standing and does not carry the rule', () => {
  const first = judgeTasting({
    rule: hasRing,
    before: foldLog(1, []),
    seq: 1,
    who,
    species: ringed,
    ts: 1,
  });
  const before = foldLog(1, [first]);
  assert.equal(before.standing.count, 6);
  const { entry, pay } = judgeCall({
    rule: hasRing,
    before,
    seq: 2,
    who,
    guess: hasRing,
    ts: 2,
  });
  assert.deepEqual(entry, {
    seq: 2,
    kind: 'call',
    who,
    correct: true,
    standing: 6,
    ts: 2,
  });
  assert.equal('rule' in entry, false);
  assert.equal(pay, 5 + 3 * 3);
});

test('a guess phrased differently but killing the same species is correct', () => {
  const lacksBare: Rule = {
    tier: 1,
    a: { trait: 'ring', value: 1, has: false },
  };
  const { entry, pay } = judgeCall({
    rule: hasRing,
    before: foldLog(1, []),
    seq: 1,
    who,
    guess: lacksBare,
    ts: 0,
  });
  assert.equal(entry.correct, true);
  assert.equal(pay, 5 + 3 * 5); // 21 standing
});

test('a wrong call pays nothing and publishes the guess', () => {
  const guess: Rule = { tier: 1, a: { trait: 'cap', value: 0, has: true } };
  const before = foldLog(1, []);
  const { entry, pay } = judgeCall({
    rule: hasRing,
    before,
    seq: 1,
    who,
    guess,
    ts: 9,
  });
  assert.deepEqual(entry, {
    seq: 1,
    kind: 'call',
    who,
    correct: false,
    standing: 21,
    rule: guess,
    ts: 9,
  });
  assert.equal(pay, 0);
  assert.equal(foldLog(1, [entry]).standing.count, 20);
});

test('entries the engine writes survive the strict Log parser', () => {
  const before = foldLog(1, []);
  const guess: Rule = { tier: 1, a: { trait: 'cap', value: 0, has: true } };
  const entries = [
    judgeTasting({ rule: hasRing, before, seq: 1, who, species: bare, ts: 1 }),
    judgeCall({ rule: hasRing, before, seq: 2, who, guess, ts: 2 }).entry,
    judgeCall({ rule: hasRing, before, seq: 3, who, guess: hasRing, ts: 3 })
      .entry,
  ];
  for (const entry of entries) {
    assert.deepEqual(parseLogEntry(JSON.parse(JSON.stringify(entry))), entry);
  }
});

test('a cracked flush takes no calls', () => {
  // Strike every theory but "has a ring" with wrong calls.
  const log: LogEntry[] = theorySet(1)
    .theories.filter(
      (theory) => theory.rule.a.trait !== 'ring' || theory.rule.a.value !== 0
    )
    .map((theory, i) => ({
      seq: i + 1,
      kind: 'call',
      who: { uid: `t2_${i}`, name: `caller${i}` },
      correct: false,
      standing: 21 - i,
      rule: theory.rule,
      ts: i,
    }));
  const before = foldLog(1, log);
  assert.equal(before.cracked, true);
  assert.deepEqual(before.survivor, hasRing);
  assert.throws(
    () =>
      judgeCall({ rule: hasRing, before, seq: 21, who, guess: hasRing, ts: 0 }),
    /cracked/
  );
  // A sitting already begun may still finish its bites; they pay 1.
  const bite = judgeTasting({
    rule: hasRing,
    before,
    seq: 21,
    who,
    species: bare,
    ts: 0,
  });
  assert.deepEqual([bite.fate, bite.pay], ['lived', 1]);
});

test('nothing is judged against a Log that contradicts itself', () => {
  const before = foldLog(1, [
    { seq: 1, kind: 'eat', who, species: ringed, fate: 'died', pay: 0, ts: 0 },
    {
      seq: 2,
      kind: 'eat',
      who: { uid: 't2_other', name: 'other' },
      species: ringed,
      fate: 'lived',
      pay: 1,
      ts: 0,
    },
  ]);
  assert.equal(before.contradicted, true);
  const args = { rule: hasRing, before, seq: 3, who, ts: 0 };
  assert.throws(() => judgeTasting({ ...args, species: bare }), /contradicts/);
  assert.throws(() => judgeCall({ ...args, guess: hasRing }), /contradicts/);
});

test('an entry carries a clean who, whatever the caller handed in', () => {
  const before = foldLog(1, []);
  const [ambrose] = OLD_TIMERS;
  assert.ok(ambrose !== undefined);
  // An OldTimer is structurally a Who, bio and all, but is not marked as one.
  const asGiven = judgeTasting({
    rule: hasRing,
    before,
    seq: 1,
    who: ambrose,
    species: bare,
    ts: 1,
  });
  assert.deepEqual(asGiven.who, { uid: ambrose.uid, name: ambrose.name });
  const wide = { uid: 't2_abc', name: 'mossy_dave', avatar: 'https://x/y.png' };
  const eaten = judgeTasting({
    rule: hasRing,
    before,
    seq: 2,
    who: wide,
    species: bare,
    ts: 2,
  });
  const called = judgeCall({
    rule: hasRing,
    before,
    seq: 3,
    who: { ...wide, oldTimer: true },
    guess: hasRing,
    ts: 3,
  }).entry;
  assert.deepEqual(eaten.who, { uid: 't2_abc', name: 'mossy_dave' });
  assert.notEqual(eaten.who, wide);
  assert.deepEqual(called.who, {
    uid: 't2_abc',
    name: 'mossy_dave',
    oldTimer: true,
  });
  for (const entry of [asGiven, eaten, called]) {
    assert.deepEqual(parseLogEntry(JSON.parse(JSON.stringify(entry))), entry);
  }
});

test("a wrong call's entry holds a copy of the guess", () => {
  const guess: Rule = { tier: 1, a: { trait: 'cap', value: 0, has: true } };
  const { entry } = judgeCall({
    rule: hasRing,
    before: foldLog(1, []),
    seq: 1,
    who,
    guess,
    ts: 0,
  });
  assert.ok(!entry.correct);
  assert.deepEqual(entry.rule, guess);
  assert.notEqual(entry.rule, guess);
  assert.notEqual(entry.rule.a, guess.a);
});
