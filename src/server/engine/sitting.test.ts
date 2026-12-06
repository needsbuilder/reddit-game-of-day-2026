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
  lost: 0,
  ...over,
});

// A forager who has eaten one mushroom: they may call.
const fed = sitting({ eaten: [1] });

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
  // A call ends the sitting, right or wrong.
  assert.equal(
    checkTasting(sitting({ eaten: [10], called: true }), hand, 20),
    'called'
  );
  // The reasons a player would want first: not theirs, then dead.
  assert.equal(
    checkTasting(sitting({ dead: true, called: true }), hand, 11),
    'not-in-hand'
  );
  assert.equal(
    checkTasting(sitting({ dead: true, called: true }), hand, 10),
    'dead'
  );
});

test('checkCall: one call each, none once cracked', () => {
  const open = foldLog(1, []);
  assert.deepEqual(checkCall(open, fed, hasRing), { verdict: 'ok' });
  // Not before a bite: a call follows a tasting with a risk in it.
  assert.deepEqual(checkCall(open, sitting(), hasRing), {
    verdict: 'eat-first',
  });
  // The dead may call.
  assert.deepEqual(
    checkCall(open, sitting({ eaten: [1], dead: true }), hasRing),
    {
      verdict: 'ok',
    }
  );
  assert.deepEqual(
    checkCall(open, sitting({ eaten: [1], called: true }), hasRing),
    {
      verdict: 'already-called',
    }
  );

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
  assert.deepEqual(checkCall(cracked, fed, hasRing), {
    verdict: 'cracked',
  });
});

test('checkCall refuses a guess that cannot be right before it costs the call', () => {
  const open = foldLog(1, []);
  // No flush of this form could hide it.
  assert.deepEqual(checkCall(open, fed, lacksFunnel), {
    verdict: 'not-a-theory',
  });
  const tierTwo = theorySet(2).theories[0];
  assert.ok(tierTwo !== undefined);
  assert.deepEqual(checkCall(open, fed, tierTwo.rule), {
    verdict: 'not-a-theory',
  });

  // The Log already contradicts it, and the refusal says where.
  const hester: Who = {
    uid: 'oldtimer:hester',
    name: 'Hester',
    oldTimer: true,
  };
  const bare = speciesIdFromIndices([3, 3, 3, 2, 1, 2]); // a bare funnel cap
  const ringed = speciesIdFromIndices([0, 0, 0, 0, 0, 0]);
  const log = [
    eat(1, hester, bare),
    eat(2, { uid: 't2_a', name: 'a' }, ringed),
  ];
  const fold = foldLog(1, log);
  assert.deepEqual(checkCall(fold, fed, hasFunnel), {
    verdict: 'ruled-out',
    by: log[0],
  });
  const hasPores: Rule = {
    tier: 1,
    a: { trait: 'under', value: 2, has: true },
  };
  assert.deepEqual(checkCall(fold, fed, hasPores), {
    verdict: 'ruled-out',
    by: log[0],
  });
  const hasDome: Rule = { tier: 1, a: { trait: 'cap', value: 1, has: true } };
  assert.deepEqual(checkCall(fold, fed, hasDome), {
    verdict: 'ruled-out',
    by: log[1],
  });
  assert.deepEqual(checkCall(fold, fed, hasRing), { verdict: 'ok' });

  // Struck through by somebody's wrong call: that call is the reason.
  const hasBone: Rule = {
    tier: 1,
    a: { trait: 'colour', value: 0, has: true },
  };
  const struck: LogEntry = {
    seq: 3,
    kind: 'call',
    who: { uid: 't2_b', name: 'b' },
    correct: false,
    standing: 6,
    rule: hasBone,
    ts: 3,
  };
  assert.deepEqual(checkCall(foldLog(1, [...log, struck]), fed, hasBone), {
    verdict: 'ruled-out',
    by: struck,
  });
  // Barred from the start: ruled out, with no entry to point at.
  assert.deepEqual(checkCall(foldLog(1, [], [hasRing]), fed, hasRing), {
    verdict: 'ruled-out',
    by: null,
  });
  // The order of refusals: a spent call first, then the guess itself.
  assert.deepEqual(
    checkCall(fold, sitting({ eaten: [1], called: true }), hasFunnel).verdict,
    'already-called'
  );
});

test('what checkCall refuses, the fold voids, and what it allows, the fold counts', () => {
  const who: Who = { uid: 't2_a', name: 'a' };
  const bare = speciesIdFromIndices([3, 3, 3, 2, 1, 2]);
  const ringless = speciesIdFromIndices([3, 1, 1, 1, 1, 1]);
  // The caller has eaten: a call needs a bite first.
  const base = [
    eat(1, { uid: 't2_z', name: 'z' }, bare),
    eat(2, who, ringless),
  ];
  const guesses = [
    hasRing,
    hasFunnel,
    lacksFunnel,
    theorySet(2).theories[0]?.rule,
  ];
  for (const guess of guesses) {
    assert.ok(guess !== undefined);
    const before = foldLog(1, base);
    const allowed =
      checkCall(before, sittingOf(before, who.uid), guess).verdict === 'ok';
    const row: LogEntry = {
      seq: 3,
      kind: 'call',
      who,
      correct: false,
      standing: before.standing.count,
      rule: guess,
      ts: 3,
    };
    const after = foldLog(1, [...base, row]);
    assert.equal(after.steps[2]?.voided, !allowed);
    assert.equal(sittingOf(after, who.uid).called, allowed);
  }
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
