// Requests that overlap. Each test runs one request up to a chosen store
// call, holds it there, lets another request run past it, and then lets the
// first one finish (testkit.ts, gated). Where "both at once" is the point,
// the two are simply started together: the in-memory store answers on a
// later microtask, so they interleave at every call.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ruleKills } from '../../shared/rules.ts';
import { dealHand } from '../engine/index.ts';
import { GameError } from './errors.ts';
import { DAY, KEYS, LOG, PAGES, SIT } from './keys.ts';
import { parsePageRecord, parseSittingRecord } from './records.ts';
import {
  HOUR,
  MINUTE,
  MONDAY,
  SALT,
  WEDNESDAY,
  createWorld,
  foldOf,
  gameOver,
  gated,
  grindTo,
  openedOf,
  pick,
  player,
  reqOf,
  rowsOf,
  sittingIn,
  standingRules,
} from './testkit.ts';
import type { World } from './testkit.ts';

// A mushroom of the viewer's hand that the standing theories disagree about:
// eating it rules at least one of them out.
const telling = (world: World, hand: readonly number[], flush: number) => {
  const rules = standingRules(foldOf(world, flush));
  const species = hand.find((id) => {
    const verdicts = rules.map((rule) => ruleKills(rule, id));
    return verdicts.includes(true) && verdicts.includes(false);
  });
  assert.ok(species !== undefined, 'the hand cannot tell the theories apart');
  return species;
};

test('two starts by one player: the lock turns one away, and one hand is seated', async () => {
  const world = createWorld(WEDNESDAY + 5 * MINUTE);
  await world.game.ensureToday(world.clock.now);
  const ann = player('ann');
  const gate = gated(world.store);
  const slow = gameOver(world, gate.store);

  // The slow start has dealt its hand and is about to store it.
  const held = gate.hold(
    (op, key) => op === 'hSetNX' && key === KEYS.sittings(1)
  );
  const first = slow.start(reqOf(world, ann));
  await held.arrived;
  const dealtFirst = dealHand(foldOf(world, 1), {
    salt: SALT,
    day: 1,
    flush: 1,
    uid: ann.uid,
  });

  // Meanwhile the Log moves on, so another deal would be from another Log...
  const bob = player('bob');
  const state = (await world.game.start(reqOf(world, bob))).state;
  const bite = pick(world, state, 'deadly');
  assert.ok(bite !== null);
  await world.game.eat(reqOf(world, bob), bite);
  // ...but the same player's second tap is turned away while the first
  // holds their lock (the client tries again in a moment).
  await assert.rejects(
    world.game.start(reqOf(world, ann)),
    (error) => error instanceof GameError && error.code === 'busy'
  );

  held.release();
  const late = (await first).state;
  assert.deepEqual(sittingIn(late).hand, dealtFirst);
  const record = parseSittingRecord(
    world.store.peekHash(KEYS.sittings(1))[SIT.sitting(ann.uid)]
  );
  assert.deepEqual(record?.hand, dealtFirst);
  // The second tap, tried again, finds the hand that was seated.
  const again = (await world.game.start(reqOf(world, ann))).state;
  assert.deepEqual(sittingIn(again).hand, dealtFirst);

  // Started together: one is seated, the other turned away, and they agree.
  const cat = player('cat');
  const results = await Promise.allSettled([
    world.game.start(reqOf(world, cat)),
    world.game.start(reqOf(world, cat)),
  ]);
  const won = results.flatMap((r) =>
    r.status === 'fulfilled' ? [r.value] : []
  );
  const [seated] = won;
  assert.equal(won.length, 1);
  assert.ok(seated !== undefined);
  const retry = (await world.game.start(reqOf(world, cat))).state;
  assert.deepEqual(sittingIn(retry).hand, sittingIn(seated.state).hand);
});

test('two eats of the same mushroom: the lock turns one away', async () => {
  const world = createWorld(WEDNESDAY + 5 * MINUTE);
  await world.game.ensureToday(world.clock.now);
  const ann = player('ann');
  const state = (await world.game.start(reqOf(world, ann))).state;
  const species = pick(world, state, 'safe');
  assert.ok(species !== null);

  const results = await Promise.allSettled([
    world.game.eat(reqOf(world, ann), species),
    world.game.eat(reqOf(world, ann), species),
  ]);
  const won = results.filter((r) => r.status === 'fulfilled');
  const lost = results.filter((r) => r.status === 'rejected');
  assert.equal(won.length, 1);
  assert.equal(lost.length, 1);
  const reason: unknown = lost[0]?.reason;
  assert.ok(reason instanceof GameError && reason.code === 'busy');
  assert.equal(rowsOf(world, 1).length, 1);

  // Once the first is done the second is simply told why not.
  const again = await world.game.eat(reqOf(world, ann), species);
  assert.equal(again.eat.verdict, 'already-eaten');
  assert.equal(rowsOf(world, 1).length, 1);
});

test('two eats of the same mushroom past the lock: one row, the other refused at its commit', async () => {
  const world = createWorld(WEDNESDAY + 5 * MINUTE);
  await world.game.ensureToday(world.clock.now);
  const ann = player('ann');
  const state = (await world.game.start(reqOf(world, ann))).state;
  const species = pick(world, state, 'safe');
  assert.ok(species !== null);
  const gate = gated(world.store);
  const slow = gameOver(world, gate.store);

  // The slow eat has passed every check, planned its row on the Log as it
  // stood, and is about to commit it.
  const held = gate.hold(
    (op, key) => op === 'atomic' && key === KEYS.log(1, 1)
  );
  const first = slow.eat(reqOf(world, ann), species);
  await held.arrived;

  // Its lock runs out. That takes longer than a request is allowed to run,
  // so it cannot happen on Reddit; the fold is the referee all the same. The
  // player's retry goes through: same mushroom, a later seq.
  world.clock.now += 31_000;
  const second = await world.game.eat(reqOf(world, ann), species);
  assert.equal(second.eat.verdict, 'ok');

  held.release();
  const late = await first;
  // Its commit finds the Log changed, plans again on the new Log, and is
  // refused there: the mushroom is eaten.
  assert.equal(late.eat.verdict, 'already-eaten');

  // One row, one bite, nothing voided.
  const rows = rowsOf(world, 1);
  assert.equal(rows.length, 1);
  const fold = foldOf(world, 1);
  assert.ok(fold.steps.every((step) => !step.voided));
  const now = (await world.game.patch(reqOf(world, ann))).state;
  const sitting = sittingIn(now);
  assert.equal(sitting.bites.length, 1);
  assert.equal(sitting.bitesLeft, 2);
  assert.equal(sitting.banked, sitting.bites[0]?.pay);
  assert.equal(now.flush.log.length, 1);
  assert.deepEqual(now.board, [
    { uid: ann.uid, name: 'ann', points: sitting.banked },
  ]);
  assert.equal(now.streak?.points, sitting.banked);
});

test("two players' bites that would both crack: exactly one cracks it, once", async () => {
  const world = createWorld(MONDAY + 5 * MINUTE);
  await world.game.ensureToday(world.clock.now);
  await grindTo(world, 1, 2);
  assert.equal(foldOf(world, 1).standing.count, 2);

  const ann = player('ann');
  const bob = player('bob');
  const annState = (await world.game.start(reqOf(world, ann))).state;
  const bobState = (await world.game.start(reqOf(world, bob))).state;
  const annBite = telling(world, sittingIn(annState).hand, 1);
  const bobBite = telling(world, sittingIn(bobState).hand, 1);

  const gate = gated(world.store);
  const slow = gameOver(world, gate.store);
  // Ann's bite is judged against two standing theories and is about to be
  // committed when Bob's whole request goes by.
  const held = gate.hold(
    (op, key) => op === 'atomic' && key === KEYS.log(1, 1)
  );
  const first = slow.eat(reqOf(world, ann), annBite);
  await held.arrived;

  const second = await world.game.eat(reqOf(world, bob), bobBite);
  assert.ok(second.eat.verdict === 'ok' && second.eat.cracked);
  assert.equal(second.state.flush.flush, 2);
  const page = world.store.peekHash(KEYS.pages(1))[PAGES.flush(1)];
  assert.ok(page !== undefined);

  world.clock.now += 1000;
  held.release();
  const late = await first;
  // Her commit finds Bob's row there: planned again, her bite lands after
  // the crack, with the later seq. She ate it, and did not crack it.
  assert.ok(late.eat.verdict === 'ok' && !late.eat.cracked);
  assert.equal(late.state.flush.flush, 2);
  assert.equal(sittingIn(late.state).crackedBy, 'other');
  assert.equal(sittingIn(second.state).crackedBy, 'you');

  const meta = world.store.peekHash(KEYS.day(1));
  const pages = world.store.peekHash(KEYS.pages(1));
  assert.equal(pages[PAGES.flush(1)], page);
  assert.ok(meta[DAY.open(2)] !== undefined);
  assert.equal(meta[DAY.open(3)], undefined);
  assert.equal(pages[PAGES.flush(2)], undefined);
  assert.equal(world.store.peekZset(KEYS.guide).length, 1);

  // Both bites stand in the Log, Bob's first, and both players keep what
  // they ate. The fold, the stored page and both players agree on who
  // cracked it.
  const fold = foldOf(world, 1);
  assert.ok(fold.cracked);
  assert.deepEqual(
    fold.steps.slice(-2).map((step) => step.voided),
    [false, false]
  );
  const [bobRow, annRow] = fold.entries.slice(-2);
  assert.equal(bobRow?.who.uid, bob.uid);
  assert.equal(annRow?.who.uid, ann.uid);
  assert.equal(fold.crackedAt?.seq, bobRow?.seq);
  const stored = parsePageRecord(page);
  assert.ok(stored !== null);
  const cracker = fold.entries.find((e) => e.seq === fold.crackedAt?.seq);
  assert.equal(cracker?.who.uid, bob.uid);
  assert.ok(stored.tastings === fold.crackedAt?.tastings);
  for (const who of [ann, bob]) {
    const state = (await world.game.patch(reqOf(world, who))).state;
    assert.equal(sittingIn(state).bites.length, 1);
    assert.equal(sittingIn(state).flushCracked, true);
    assert.equal(state.pages.length, 1);
    assert.equal(state.flush.openedAt, second.state.flush.openedAt);
  }
});

test('two bites that crack, started together', async () => {
  const world = createWorld(MONDAY + 5 * MINUTE);
  await world.game.ensureToday(world.clock.now);
  await grindTo(world, 1, 2);
  const ann = player('ann');
  const bob = player('bob');
  const annState = (await world.game.start(reqOf(world, ann))).state;
  const bobState = (await world.game.start(reqOf(world, bob))).state;

  const [a, b] = await Promise.all([
    world.game.eat(
      reqOf(world, ann),
      telling(world, sittingIn(annState).hand, 1)
    ),
    world.game.eat(
      reqOf(world, bob),
      telling(world, sittingIn(bobState).hand, 1)
    ),
  ]);
  assert.equal(a.eat.verdict, 'ok');
  assert.equal(b.eat.verdict, 'ok');
  // Exactly one of them cracked it, and each is told the same story.
  const crackers = [a, b].filter(
    (out) => out.eat.verdict === 'ok' && out.eat.cracked
  );
  assert.equal(crackers.length, 1);
  assert.deepEqual([a, b].map((out) => sittingIn(out.state).crackedBy).sort(), [
    'other',
    'you',
  ]);
  assert.equal(a.state.flush.flush, 2);
  assert.equal(b.state.flush.flush, 2);
  assert.deepEqual(a.state.pages, b.state.pages);
  assert.equal(a.state.flush.openedAt, b.state.flush.openedAt);
  const meta = world.store.peekHash(KEYS.day(1));
  assert.equal(meta[DAY.open(3)], undefined);
  assert.equal(world.store.peekZset(KEYS.guide).length, 1);
});

test('the cron and a request open the same flush: one record', async () => {
  // The day's first flush: nobody has been here today.
  const world = createWorld(WEDNESDAY + 9 * HOUR);
  const gate = gated(world.store);
  const cron = gameOver(world, gate.store);
  let held = gate.hold(
    (op, key, detail) =>
      op === 'hSetNX' && key === KEYS.day(1) && detail === DAY.open(1)
  );
  const tick = cron.ensureToday(world.clock.now);
  await held.arrived;
  const seen = (await world.game.patch(reqOf(world, player('ann')))).state;
  const record = world.store.peekHash(KEYS.day(1))[DAY.open(1)];
  held.release();
  const today = await tick;
  assert.equal(today.day, 1);
  assert.equal(world.store.peekHash(KEYS.day(1))[DAY.open(1)], record);
  // Dated from midnight, whoever got there first and whenever.
  assert.equal(seen.flush.openedAt, WEDNESDAY);
  assert.equal(world.reddit.posts.length, 1);

  // A later flush is dated by whoever opens it, so here the two records
  // differ and the loser must take the winner's.
  await grindTo(world, 1, 1);
  assert.ok(foldOf(world, 1).cracked);
  held = gate.hold(
    (op, key, detail) =>
      op === 'hSetNX' && key === KEYS.day(1) && detail === DAY.open(2)
  );
  const slowAt = world.clock.now;
  const slow = cron.ensureToday(slowAt);
  await held.arrived;
  world.clock.now += 5000;
  const fast = (await world.game.patch(reqOf(world, player('ann')))).state;
  assert.equal(fast.flush.flush, 2);
  assert.equal(fast.flush.openedAt, slowAt + 5000);
  held.release();
  await slow;
  assert.equal(openedOf(world, 2).openedAt, slowAt + 5000);
  const after = (await cron.patch(reqOf(world, player('bob')))).state;
  assert.equal(after.flush.openedAt, slowAt + 5000);
  assert.deepEqual(after.flush.seeds, fast.flush.seeds);
  assert.equal(world.store.peekHash(KEYS.day(1))[DAY.open(3)], undefined);
  assert.equal(world.store.peekZset(KEYS.guide).length, 1);
  assert.equal(world.reddit.posts.length, 1);
});

test('two requests apply the same old-timer tasting once', async () => {
  const world = createWorld(WEDNESDAY + 5 * MINUTE);
  await world.game.ensureToday(world.clock.now);
  assert.equal(rowsOf(world, 1).length, 0);

  // An hour in, the first tasting of the drip is due (20 to 40 minutes).
  world.clock.now = WEDNESDAY + HOUR;
  const gate = gated(world.store);
  const slow = gameOver(world, gate.store);
  const held = gate.hold(
    (op, key, detail) =>
      op === 'atomic' &&
      key === KEYS.log(1, 1) &&
      detail.split(',').includes(LOG.oldTimer(1))
  );
  const first = slow.patch(reqOf(world, null));
  await held.arrived;
  const fast = (await world.game.patch(reqOf(world, null))).state;
  assert.equal(fast.flush.log.length, 1);
  held.release();
  const late = (await first).state;

  // The slow request lost the race for tasting 1 and shows the winner's row.
  assert.deepEqual(late.flush.log, fast.flush.log);
  const rows = rowsOf(world, 1);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.who.oldTimer, true);
  const due = rows[0]?.ts ?? 0;
  assert.ok(due >= WEDNESDAY + 20 * MINUTE && due <= WEDNESDAY + 40 * MINUTE);

  // The rest of the day, caught up by five requests at once: every tasting
  // lands once, in order, and none of them cracks the flush.
  world.clock.now = WEDNESDAY + 23 * HOUR;
  const states = await Promise.all(
    [1, 2, 3, 4, 5].map(
      async () => (await world.game.patch(reqOf(world, null))).state
    )
  );
  const fields = Object.keys(world.store.peekHash(KEYS.log(1, 1))).filter(
    (field) => field !== LOG.counter
  );
  assert.equal(new Set(fields).size, fields.length);
  assert.ok(fields.every((field) => /^ot\d+$/.test(field)));
  const fold = foldOf(world, 1);
  assert.ok(fold.steps.every((step) => !step.voided));
  assert.ok(!fold.cracked);
  assert.ok(fold.standing.count >= 2);
  for (const state of states) {
    assert.equal(state.flush.flush, 1);
    assert.equal(state.flush.standing, fold.standing.count);
  }
  const times = rowsOf(world, 1).map((row) => row.ts);
  assert.deepEqual(
    times,
    [...times].sort((a, b) => a - b)
  );
  assert.ok(times.length >= 2, 'the drip went on through the day');
  // Their deaths were counted once each.
  const dead = [...fold.sittings.entries()].filter(
    ([uid, sitting]) => uid.startsWith('oldtimer:') && sitting.dead
  ).length;
  const counted = Object.values(world.store.peekHash(KEYS.oldTimerCounts))
    .map(Number)
    .reduce((sum, n) => sum + n, 0);
  assert.equal(counted, dead);
});
