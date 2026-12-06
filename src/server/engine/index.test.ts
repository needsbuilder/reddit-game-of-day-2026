// The engine as the server will use it: only what index.ts exports, in the
// order the recipe at the top of index.ts gives.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseLogEntry } from '../../shared/log.ts';
import type { EatEntry, LogEntry } from '../../shared/log.ts';
import { parseRule, ruleKills } from '../../shared/rules.ts';
import type { Rule } from '../../shared/rules.ts';
import {
  DRIP_UNTIL,
  FIRST_PLAYER_SEQ,
  GUEST_UID,
  HAND_SIZE,
  MAX_BITES,
  MAX_SEEDS,
  MIN_SALT_LENGTH,
  OLD_TIMER_DRIP_MAX,
  STALL_AFTER,
  bitesLeft,
  callPay,
  checkCall,
  checkTasting,
  dayPoints,
  dealHand,
  eatPay,
  foldFlush,
  guessStatus,
  judgeCall,
  judgeTasting,
  nextOldTimerTasting,
  oldTimerDripDue,
  openFlush,
  parseHand,
  parseOpenedFlush,
  publicFlush,
  publicFold,
  sittingOf,
  theoryCount,
  theoryRules,
} from './index.ts';
import type { Fold, OpenedFlush } from './index.ts';

const NOW = 1_800_000_000_000;
// A Thursday (tier 2) whose flush stays open through the whole story below.
const key = { salt: 'c'.repeat(64), day: 4, flush: 1 };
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
const readHand = (text: string | undefined): number[] => {
  const hand = parseHand(JSON.parse(text ?? 'null'));
  assert.ok(hand !== null);
  return hand;
};

test('a flush played through the public surface, Redis strings and all', () => {
  assert.equal(key.salt.length >= MIN_SALT_LENGTH, true);
  const record = store(openFlush(ref, NOW));
  const rowStore: string[] = [];
  const hands = new Map<string, string>();
  let counter = 0;
  const nextSeq = (): number => MAX_SEEDS + ++counter;

  const opened = readFlush(record);
  const fresh = (): Fold => foldFlush(opened, readRows(rowStore));
  // Starting a sitting: deal from the Log of the moment, store, never redeal.
  const sitDown = (uid: string): number[] => {
    if (!hands.has(uid))
      hands.set(uid, store(dealHand(fresh(), { ...key, uid })));
    return readHand(hands.get(uid));
  };
  const eat = (
    who: { uid: string; name: string },
    species: number
  ): EatEntry => {
    const fold = fresh();
    const row = judgeTasting({
      rule: opened.rule,
      before: fold,
      seq: nextSeq(),
      who,
      species,
      ts: NOW + counter,
    });
    rowStore.push(store(row));
    return row;
  };
  const call = (who: { uid: string; name: string }, guess: Rule): number => {
    const { entry, pay } = judgeCall({
      rule: opened.rule,
      before: fresh(),
      seq: nextSeq(),
      who,
      guess,
      ts: NOW + counter,
    });
    rowStore.push(store(entry));
    return pay;
  };
  const isWrong = (rule: Rule): boolean =>
    [...Array(1440).keys()].some(
      (id) => ruleKills(rule, id) !== ruleKills(opened.rule, id)
    );
  const standingWrongGuess = (): Rule => {
    const fold = fresh();
    const guess = theoryRules(opened.tier).find(
      (rule) => guessStatus(fold, rule) === 'standing' && isWrong(rule)
    );
    assert.ok(guess !== undefined);
    const parsed = parseRule(JSON.parse(store(guess)));
    assert.ok(parsed !== null);
    return parsed;
  };

  // The moment it opens no old-timer is due yet.
  assert.deepEqual(oldTimerDripDue(opened, key, [], NOW), []);

  const uid = 't2_alice';
  const who = { uid, name: 'alice' };
  const hand = sitDown(uid);
  assert.equal(hand.length, HAND_SIZE);

  // What a client is sent holds no rule.
  const shown = store({
    flush: publicFlush(opened),
    fold: publicFold(fresh()),
    hand,
    dots: hand.map((id) => eatPay(id, fresh().standing)),
    sitting: sittingOf(fresh(), uid),
  });
  assert.equal(shown.includes('"has"'), false);

  // Eat every safe mushroom allowed, each request reading the Log afresh.
  const safe = hand.filter((id) => !ruleKills(opened.rule, id));
  const deadly = hand.filter((id) => ruleKills(opened.rule, id));
  assert.ok(safe.length >= 2 && deadly.length >= 1);
  let expected = 0;
  for (const species of safe.slice(0, MAX_BITES)) {
    const fold = fresh();
    assert.equal(checkTasting(sittingOf(fold, uid), hand, species), 'ok');
    expected += eatPay(species, fold.standing);
    assert.equal(eat(who, species).fate, 'lived');
  }
  assert.equal(rowStore.length >= 2, true);
  assert.equal(readRows(rowStore)[0]?.seq, FIRST_PLAYER_SEQ);
  let fold = fresh();
  assert.equal(sittingOf(fold, uid).banked, expected);
  assert.equal(
    bitesLeft(sittingOf(fold, uid)),
    MAX_BITES - Math.min(MAX_BITES, safe.length)
  );
  // The Log has moved on; the stored hand has not.
  assert.deepEqual(sitDown(uid), hand);
  assert.notDeepEqual(dealHand(fold, { ...key, uid }), hand);

  // The same request arriving twice (a double tap) changes nothing.
  const [firstRow] = readRows(rowStore);
  assert.ok(firstRow !== undefined && firstRow.kind === 'eat');
  rowStore.push(store({ ...firstRow, seq: nextSeq() }));
  const again = fresh();
  assert.equal(again.steps[again.steps.length - 1]?.voided, true);
  assert.equal(again.tastings, fold.tastings);
  assert.equal(sittingOf(again, uid).banked, expected);
  assert.equal(
    checkTasting(sittingOf(again, uid), hand, firstRow.species),
    'already-eaten'
  );

  // Carol sits down to a hand of her own, dealt from the Log as it now
  // stands: nothing on it has been eaten, by the old-timers or by Alice.
  // She banks two bites, calls wrong, and pays half for it.
  const carol = { uid: 't2_carol', name: 'carol' };
  const carolHand = sitDown(carol.uid);
  for (const entry of fresh().entries) {
    assert.ok(entry.kind !== 'eat' || !carolHand.includes(entry.species));
  }
  const carolSafe = carolHand.filter((id) => !ruleKills(opened.rule, id));
  assert.ok(carolSafe.length >= 2);
  for (const species of carolSafe.slice(0, 2)) eat(carol, species);
  const carolBanked = sittingOf(fresh(), carol.uid).banked;
  assert.ok(carolBanked >= 2);
  call(carol, standingWrongGuess());
  const carolSitting = sittingOf(fresh(), carol.uid);
  assert.equal(carolSitting.banked, Math.floor(carolBanked / 2));
  assert.equal(carolSitting.lost, carolBanked - carolSitting.banked);
  assert.equal(dayPoints(carolSitting), Math.floor(carolBanked / 2));
  // And the call ended her sitting.
  const left = carolHand.find((id) => !carolSitting.eaten.includes(id));
  assert.ok(left !== undefined);
  assert.equal(checkTasting(carolSitting, carolHand, left), 'called');

  // Bob eats something deadly at his first bite, then calls from beyond.
  const bob = { uid: 't2_bob', name: 'bob' };
  const bobHand = sitDown(bob.uid);
  const poison = bobHand.find((id) => ruleKills(opened.rule, id));
  assert.ok(poison !== undefined);
  assert.equal(
    checkTasting(sittingOf(fresh(), bob.uid), bobHand, poison),
    'ok'
  );
  assert.equal(eat(bob, poison).fate, 'died');
  fold = fresh();
  assert.deepEqual(
    [sittingOf(fold, bob.uid).dead, sittingOf(fold, bob.uid).banked],
    [true, 0]
  );
  assert.equal(
    checkTasting(sittingOf(fold, bob.uid), bobHand, bobHand[0] ?? 0),
    'dead'
  );

  // A guess the Log already contradicts is refused, with the reason, and
  // costs him nothing.
  const dead = theoryRules(opened.tier).find(
    (rule) => guessStatus(fold, rule) === 'ruled-out'
  );
  assert.ok(dead !== undefined);
  const refusal = checkCall(fold, sittingOf(fold, bob.uid), dead);
  assert.ok(refusal.verdict === 'ruled-out' && refusal.by !== null);
  assert.ok(refusal.by.kind === 'eat');
  assert.notEqual(
    ruleKills(dead, refusal.by.species),
    refusal.by.fate === 'died'
  );
  assert.equal(store(refusal).includes(store(opened.rule)), false);
  assert.equal(sittingOf(fresh(), bob.uid).called, false);

  // A guess that is still standing is taken, and is wrong.
  const guess = standingWrongGuess();
  assert.deepEqual(checkCall(fold, sittingOf(fold, bob.uid), guess), {
    verdict: 'ok',
  });
  const before = fold.standing.count;
  assert.equal(call(bob, guess), 0);
  fold = fresh();
  assert.equal(fold.standing.count, before - 1);
  assert.equal(guessStatus(fold, guess), 'ruled-out');
  assert.deepEqual(checkCall(fold, sittingOf(fold, bob.uid), guess), {
    verdict: 'already-called',
  });
  // Dead already: nothing to lose.
  assert.equal(dayPoints(sittingOf(fold, bob.uid)), 0);

  // Alice calls it right: paid by what was standing, and honoured.
  fold = fresh();
  if (!fold.cracked) {
    const standing = fold.standing.count;
    const pay = call(who, opened.rule);
    fold = fresh();
    assert.equal(pay, callPay(standing));
    assert.equal(sittingOf(fold, uid).callPay, pay);
    assert.equal(dayPoints(sittingOf(fold, uid)), expected + pay);
    assert.equal(fold.honours.calledIt?.who.uid, uid);
    assert.equal(fold.cracked, false, 'a correct call reveals nothing');
    // Nothing in the public fold spells out a rule while the flush is open.
    assert.equal(store(publicFold(fold)).includes('"has"'), false);
    assert.equal(publicFold(fold).survivor, null);
  }
  assert.ok(sittingOf(fold, uid).called, 'the flush was still open for Alice');
});

test('a patch nobody visits: the old-timers drip until one visitor could finish it', () => {
  const HOUR = 3_600_000;
  const opened = readFlush(store(openFlush(ref, NOW)));
  const rowStore: string[] = [];
  const claimed = new Set<number>();
  // One request, a day later: everything that fell due is caught up at once.
  const now = NOW + 24 * HOUR;
  let rows = readRows(rowStore);
  for (const due of oldTimerDripDue(opened, key, rows, now)) {
    if (claimed.has(due.k)) continue; // hSetNX(dayMeta, `drip:${flush}:${k}`)
    claimed.add(due.k);
    const tasting = nextOldTimerTasting(opened, key, due.k, rows, {
      mayCrack: false,
    });
    if (tasting === null) break;
    rowStore.push(
      store(
        judgeTasting({
          rule: opened.rule,
          before: foldFlush(opened, rows),
          seq: MAX_SEEDS + rowStore.length + 1,
          who: tasting.who,
          species: tasting.species,
          ts: due.at,
        })
      )
    );
    rows = readRows(rowStore);
  }
  const fold = foldFlush(opened, rows);
  assert.ok(rows.length >= 1 && rows.length <= OLD_TIMER_DRIP_MAX);
  assert.equal(fold.cracked, false);
  assert.ok(fold.standing.count <= DRIP_UNTIL);
  assert.ok(rows.every((row) => row.ts > NOW && row.ts <= now));
  assert.deepEqual(oldTimerDripDue(opened, key, rows, now + HOUR), []);
  // The visitor's plate is worth sitting down to.
  const hand = dealHand(fold, { ...key, uid: 't2_visitor' });
  assert.ok(hand.filter((id) => eatPay(id, fold.standing) >= 3).length >= 2);
});

test('guests share one plate per flush, dealt from the opening', () => {
  const opened = openFlush(ref, NOW);
  const guestKey = { ...key, uid: GUEST_UID };
  const plate = dealHand(foldFlush(opened, []), guestKey);
  assert.deepEqual(dealHand(foldFlush(opened, []), guestKey), plate);
  assert.equal(GUEST_UID, 'guest');
});

test('the public numbers', () => {
  assert.deepEqual(
    [1, 2, 3].map((tier) => theoryCount(tier === 1 ? 1 : tier === 2 ? 2 : 3)),
    [21, 266, 134]
  );
  assert.equal(theoryRules(2).length, 266);
  assert.equal(STALL_AFTER, 3);
  assert.equal(MAX_BITES, 3);
  assert.equal(HAND_SIZE, 5);
});
