import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LogEntry, Sitting, Who } from '../../shared/log.ts';
import { parseLogEntry } from '../../shared/log.ts';
import { ruleKills } from '../../shared/rules.ts';
import type { Rule } from '../../shared/rules.ts';
import { speciesIdFromIndices } from '../../shared/species.ts';
import { foldLog, sittingOf } from './fold.ts';
import {
  GUEST_UID,
  anonymiseForager,
  checkCall,
  checkTasting,
} from './sitting.ts';
import { theorySet } from './theories.ts';

const hasRing: Rule = { tier: 1, a: { trait: 'ring', value: 0, has: true } };
const hasFunnel: Rule = { tier: 1, a: { trait: 'cap', value: 3, has: true } };
const lacksFunnel: Rule = {
  tier: 1,
  a: { trait: 'cap', value: 3, has: false },
};

const sitting = (over: Partial<Sitting> = {}): Sitting => ({
  eaten: [],
  dead: false,
  called: false,
  banked: 0,
  callPay: 0,
  ...over,
});

const eat = (seq: number, who: Who, species: number): LogEntry => ({
  seq,
  kind: 'eat',
  who,
  species,
  fate: ruleKills(hasRing, species) ? 'died' : 'lived',
  pay: ruleKills(hasRing, species) ? 0 : 1,
  ts: seq,
});

test('checkTasting says why a bite is not allowed', () => {
  const hand = [10, 20, 30, 40, 50];
  assert.equal(checkTasting(sitting(), hand, 10), 'ok');
  assert.equal(checkTasting(sitting(), hand, 11), 'not-in-hand');
  assert.equal(checkTasting(sitting({ dead: true }), hand, 10), 'dead');
  assert.equal(
    checkTasting(sitting({ eaten: [10] }), hand, 10),
    'already-eaten'
  );
  assert.equal(checkTasting(sitting({ eaten: [10, 20] }), hand, 30), 'ok');
  assert.equal(
    checkTasting(sitting({ eaten: [10, 20, 30] }), hand, 40),
    'full'
  );
});

test('checkCall: one call each, none once cracked, and never on a non-theory', () => {
  const open = foldLog(1, []);
  assert.equal(checkCall(open, sitting(), hasRing), 'ok');
  // The dead may call.
  assert.equal(checkCall(open, sitting({ dead: true }), hasRing), 'ok');
  assert.equal(
    checkCall(open, sitting({ called: true }), hasRing),
    'already-called'
  );
  assert.equal(checkCall(open, sitting(), lacksFunnel), 'not-a-theory');
  const tierTwo = theorySet(2).theories[0];
  assert.ok(tierTwo !== undefined);
  assert.equal(checkCall(open, sitting(), tierTwo.rule), 'not-a-theory');
  // A theory the Log has ruled out is still the player's to waste.
  const ringed = speciesIdFromIndices([0, 0, 0, 0, 0, 0]);
  const afterDeath = foldLog(1, [eat(1, { uid: 't2_a', name: 'a' }, ringed)]);
  assert.equal(checkCall(afterDeath, sitting(), hasFunnel), 'ok');

  const cracked = foldLog(
    1,
    theorySet(1)
      .theories.filter(
        (theory) => theory.rule.a.trait !== 'ring' || theory.rule.a.value !== 0
      )
      .map((theory, i): LogEntry => ({
        seq: i + 1,
        kind: 'call',
        who: { uid: `t2_${i}`, name: `c${i}` },
        correct: false,
        standing: 21 - i,
        rule: theory.rule,
        ts: i,
      }))
  );
  assert.equal(checkCall(cracked, sitting(), hasRing), 'cracked');
});

test('what checkTasting allows, the fold does not void, and the other way round', () => {
  const who: Who = { uid: 't2_a', name: 'a' };
  const safe = [
    speciesIdFromIndices([4, 3, 3, 2, 1, 2]),
    speciesIdFromIndices([3, 1, 1, 1, 1, 1]),
    speciesIdFromIndices([0, 2, 2, 0, 1, 0]),
    speciesIdFromIndices([1, 0, 3, 1, 1, 2]),
  ];
  const log: LogEntry[] = [];
  for (const species of [safe[0], safe[0], safe[1], safe[2], safe[3]]) {
    assert.ok(species !== undefined);
    const before = sittingOf(foldLog(1, log), who.uid);
    const allowed = checkTasting(before, safe, species) === 'ok';
    log.push(eat(log.length + 1, who, species));
    const step = foldLog(1, log).steps[log.length - 1];
    assert.equal(step?.voided, !allowed);
  }
});

test('anonymising a forager changes no fold result but the name', () => {
  const a: Who = { uid: 't2_a', name: 'mossy_dave' };
  const b: Who = { uid: 't2_b', name: 'sporeprint' };
  const ringed = speciesIdFromIndices([0, 0, 0, 0, 0, 0]);
  const bare = speciesIdFromIndices([4, 3, 3, 2, 1, 2]);
  const bare2 = speciesIdFromIndices([3, 1, 1, 1, 1, 1]);
  const log: LogEntry[] = [
    eat(7, b, bare),
    eat(8, a, bare2),
    eat(9, a, ringed), // a dies, and takes The Canary
    eat(10, a, bare), // void: the dead do not eat
    {
      seq: 11,
      kind: 'call',
      who: a,
      correct: false,
      standing: 5,
      rule: hasFunnel,
      ts: 11,
    },
  ];
  const before = foldLog(1, log);
  assert.equal(before.honours.canary?.who.uid, a.uid);

  const rewritten = anonymiseForager(log, a.uid);
  assert.deepEqual(
    rewritten.map((entry) => entry.seq),
    [8, 9, 10, 11]
  );
  for (const entry of rewritten) {
    assert.deepEqual(entry.who, { uid: 'gone:8', name: '[deleted]' });
    assert.deepEqual(parseLogEntry(JSON.parse(JSON.stringify(entry))), entry);
  }
  const after = foldLog(1, [
    ...log.filter((entry) => entry.who.uid !== a.uid),
    ...rewritten,
  ]);
  assert.deepEqual(after.steps, before.steps);
  assert.deepEqual(
    [after.standing.count, after.tastings, after.fed, after.dead],
    [before.standing.count, before.tastings, before.fed, before.dead]
  );
  assert.equal(after.honours.canary?.who.name, '[deleted]');
  assert.equal(
    after.honours.canary?.eliminated,
    before.honours.canary?.eliminated
  );
  // Nothing of the forager is left, and the original rows are untouched.
  assert.equal(JSON.stringify(after.honours).includes('mossy_dave'), false);
  assert.equal(log[1]?.who.name, 'mossy_dave');
  assert.deepEqual(anonymiseForager(log, 't2_nobody'), []);
});

test('guests share one uid', () => {
  assert.equal(GUEST_UID, 'guest');
});
