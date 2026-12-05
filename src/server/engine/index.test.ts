// The engine as the server will use it: only what index.ts exports, in the
// order the recipe at the top of index.ts gives.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseLogEntry } from '../../shared/log.ts';
import type { LogEntry } from '../../shared/log.ts';
import { parseRule, ruleKills } from '../../shared/rules.ts';
import {
  FIRST_PLAYER_SEQ,
  GUEST_UID,
  MAX_BITES,
  MAX_SEEDS,
  MIN_SALT_LENGTH,
  STALL_AFTER,
  callPay,
  checkCall,
  checkTasting,
  dealHand,
  eatPay,
  foldFlush,
  guessStatus,
  judgeCall,
  judgeTasting,
  openFlush,
  parseOpenedFlush,
  publicFlush,
  publicFold,
  sittingOf,
  theoryCount,
  theoryRules,
} from './index.ts';
import type { OpenedFlush } from './index.ts';

const NOW = 1_800_000_000_000;
const key = { salt: 'c'.repeat(64), day: 3, flush: 1 };
const ref = { ...key, launch: '2026-12-07' };

// What Redis would hold: strings in, strings out.
const store = (value: unknown): string => JSON.stringify(value);
const readFlush = (text: string): OpenedFlush => {
  const flush = parseOpenedFlush(JSON.parse(text));
  assert.ok(flush !== null);
  return flush;
};
const readRows = (texts: readonly string[]): LogEntry[] =>
  texts.map((text) => {
    const row = parseLogEntry(JSON.parse(text));
    assert.ok(row !== null);
    return row;
  });

test('a flush played through the public surface, Redis strings and all', () => {
  assert.equal(key.salt.length >= MIN_SALT_LENGTH, true);
  const record = store(openFlush(ref, NOW));
  const rowStore: string[] = [];
  let counter = 0;
  const nextSeq = (): number => MAX_SEEDS + ++counter;

  const opened = readFlush(record);
  const uid = 't2_alice';
  const who = { uid, name: 'alice' };
  const hand = dealHand(opened, { ...key, uid });

  // What a client is sent holds no rule.
  const shown = store({
    flush: publicFlush(opened),
    fold: publicFold(foldFlush(opened, [])),
    hand,
  });
  assert.equal(shown.includes('"has"'), false);

  // Eat every safe mushroom allowed, each request reading the Log afresh.
  const safe = hand.filter((id) => !ruleKills(opened.rule, id));
  const deadly = hand.filter((id) => ruleKills(opened.rule, id));
  assert.ok(safe.length >= 2 && deadly.length >= 1);
  let expected = 0;
  for (const species of safe.slice(0, MAX_BITES)) {
    const fold = foldFlush(opened, readRows(rowStore));
    assert.equal(checkTasting(sittingOf(fold, uid), hand, species), 'ok');
    expected += eatPay(species, fold.standing);
    const row = judgeTasting({
      rule: opened.rule,
      before: fold,
      seq: nextSeq(),
      who,
      species,
      ts: NOW + counter,
    });
    assert.equal(row.fate, 'lived');
    rowStore.push(store(row));
  }
  assert.equal(rowStore.length >= 2, true);
  assert.equal(readRows(rowStore)[0]?.seq, FIRST_PLAYER_SEQ);
  let fold = foldFlush(opened, readRows(rowStore));
  assert.equal(sittingOf(fold, uid).banked, expected);

  // The same request arriving twice (a double tap) changes nothing.
  const [firstRow] = readRows(rowStore);
  assert.ok(firstRow !== undefined && firstRow.kind === 'eat');
  rowStore.push(store({ ...firstRow, seq: nextSeq() }));
  const again = foldFlush(opened, readRows(rowStore));
  assert.equal(again.steps[again.steps.length - 1]?.voided, true);
  assert.equal(again.tastings, fold.tastings);
  assert.equal(sittingOf(again, uid).banked, expected);
  assert.equal(
    checkTasting(sittingOf(again, uid), hand, firstRow.species),
    'already-eaten'
  );

  // A second player dies, then calls from beyond: wrong, then not twice.
  const bob = { uid: 't2_bob', name: 'bob' };
  const [poison] = deadly;
  assert.ok(poison !== undefined);
  fold = foldFlush(opened, readRows(rowStore));
  rowStore.push(
    store(
      judgeTasting({
        rule: opened.rule,
        before: fold,
        seq: nextSeq(),
        who: bob,
        species: poison,
        ts: NOW,
      })
    )
  );
  fold = foldFlush(opened, readRows(rowStore));
  assert.deepEqual(
    [sittingOf(fold, bob.uid).dead, sittingOf(fold, bob.uid).banked],
    [true, 0]
  );
  assert.equal(
    checkTasting(sittingOf(fold, bob.uid), hand, hand[0] ?? 0),
    'dead'
  );

  const wrongGuess = theoryRules(opened.tier).find(
    (rule) =>
      guessStatus(fold, rule) === 'standing' &&
      [...Array(1440).keys()].some(
        (id) => ruleKills(rule, id) !== ruleKills(opened.rule, id)
      )
  );
  assert.ok(wrongGuess !== undefined);
  const guess = parseRule(JSON.parse(store(wrongGuess)));
  assert.ok(guess !== null);
  assert.equal(checkCall(fold, sittingOf(fold, bob.uid), guess), 'ok');
  const before = fold.standing.count;
  rowStore.push(
    store(
      judgeCall({
        rule: opened.rule,
        before: fold,
        seq: nextSeq(),
        who: bob,
        guess,
        ts: NOW,
      }).entry
    )
  );
  fold = foldFlush(opened, readRows(rowStore));
  assert.equal(fold.standing.count, before - 1);
  assert.equal(guessStatus(fold, guess), 'ruled-out');
  assert.equal(
    checkCall(fold, sittingOf(fold, bob.uid), guess),
    'already-called'
  );

  // Alice calls it right: paid by what was standing, and honoured.
  const { entry, pay } = judgeCall({
    rule: opened.rule,
    before: fold,
    seq: nextSeq(),
    who,
    guess: opened.rule,
    ts: NOW,
  });
  rowStore.push(store(entry));
  const standing = fold.standing.count;
  fold = foldFlush(opened, readRows(rowStore));
  assert.equal(pay, callPay(standing));
  assert.equal(sittingOf(fold, uid).callPay, pay);
  assert.equal(fold.honours.calledIt?.who.uid, uid);
  assert.equal(fold.cracked, false, 'a correct call reveals nothing');
  // Nothing in the public fold spells out a rule while the flush is open.
  assert.equal(store(publicFold(fold)).includes('"has"'), false);
  assert.equal(publicFold(fold).survivor, null);
});

test('guests share one plate per flush', () => {
  const opened = openFlush(ref, NOW);
  assert.deepEqual(
    dealHand(opened, { ...key, uid: GUEST_UID }),
    dealHand(opened, { ...key, uid: GUEST_UID })
  );
});

test('the public numbers', () => {
  assert.deepEqual(
    [1, 2, 3].map((tier) => theoryCount(tier === 1 ? 1 : tier === 2 ? 2 : 3)),
    [21, 174, 134]
  );
  assert.equal(theoryRules(2).length, 174);
  assert.equal(STALL_AFTER, 3);
  assert.equal(MAX_BITES, 3);
});
