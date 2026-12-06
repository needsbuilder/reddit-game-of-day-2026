// A page left open across 00:00 UTC: whatever it sends after midnight is
// about the new day, and nothing of yesterday's sitting lands on it.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { encodeGuest, parseGuest } from '../../shared/api.ts';
import { GameError } from './errors.ts';
import {
  DAY_MS,
  MINUTE,
  WEDNESDAY,
  createWorld,
  openedOf,
  pick,
  player,
  reqOf,
  rowsOf,
  sittingIn,
} from './testkit.ts';

const MIDNIGHT = WEDNESDAY + DAY_MS;

test("a player's page open across midnight: no sitting, then a new one; yesterday's hand is refused", async () => {
  const world = createWorld(MIDNIGHT - 2 * MINUTE);
  const { game } = world;
  const ann = player('ann');
  await game.ensureToday(world.clock.now);
  let state = (await game.start(reqOf(world, ann))).state;
  const yesterday = sittingIn(state);
  const safe = pick(world, state, 'safe');
  assert.ok(safe !== null);
  state = (await game.eat(reqOf(world, ann), safe)).state;
  assert.equal(state.today.day, 1);
  const uneaten = yesterday.hand.filter((id) => id !== safe);
  const dayOneRows = rowsOf(world, 1, 1).length;

  // Past midnight, the old page sends what it has: a poll, a bite, a call,
  // a share. None of it touches day 1, and none lands on day 2.
  world.clock.now = MIDNIGHT + 1000;
  const poll = (await game.patch(reqOf(world, ann))).state;
  assert.equal(poll.today.day, 2);
  assert.equal(poll.sitting, null);
  for (const species of uneaten) {
    const out = await game.eat(reqOf(world, ann), species);
    assert.equal(out.eat.verdict, 'no-sitting');
    assert.equal(out.state.sitting, null);
  }
  const call = await game.call(reqOf(world, ann), openedOf(world, 1, 1).rule);
  assert.equal(call.call.verdict, 'no-sitting');
  assert.equal(
    (await game.share(reqOf(world, ann))).share.verdict,
    'nothing-to-share'
  );
  assert.deepEqual(
    rowsOf(world, 1, 2).filter((r) => !r.who.oldTimer),
    []
  );
  assert.equal(rowsOf(world, 1, 1).length, dayOneRows);

  // She sits down again: a hand of today's, against today's flush.
  state = (await game.start(reqOf(world, ann))).state;
  const today = sittingIn(state);
  assert.equal(today.bites.length, 0);
  assert.equal(today.bitesLeft, 3);
  assert.equal(state.today.day, 2);
  // A mushroom of yesterday's hand that today's does not hold is refused.
  const stale = uneaten.find((id) => !today.hand.includes(id));
  assert.ok(stale !== undefined);
  const out = await game.eat(reqOf(world, ann), stale);
  assert.equal(out.eat.verdict, 'not-in-hand');
  assert.deepEqual(
    rowsOf(world, 1, 2).filter((r) => !r.who.oldTimer),
    []
  );
  // Yesterday's sitting is as she left it.
  assert.equal(rowsOf(world, 1, 1).length, dayOneRows);
});

test('a request that began before midnight is answered for the day it began in', async () => {
  const world = createWorld(MIDNIGHT - 2 * MINUTE);
  const { game } = world;
  const ann = player('ann');
  const state = (await game.start(reqOf(world, ann))).state;
  const safe = pick(world, state, 'safe');
  assert.ok(safe !== null);
  const req = reqOf(world, ann);
  // The clock passes midnight while it is on its way.
  world.clock.now = MIDNIGHT + 1000;
  const out = await game.eat(req, safe);
  assert.equal(out.eat.verdict, 'ok');
  assert.equal(out.state.today.day, 1);
  assert.equal(rowsOf(world, 1, 1).filter((r) => !r.who.oldTimer).length, 1);
  // The next one is day 2's, with no sitting.
  assert.equal((await game.patch(reqOf(world, ann))).state.sitting, null);
});

test("a guest's token from an earlier day is no sitting, and starting gives a fresh one", async () => {
  const world = createWorld(MIDNIGHT - 2 * MINUTE);
  const { game } = world;
  let state = (await game.start(reqOf(world, null))).state;
  let guest = state.guest;
  const hand = sittingIn(state).hand;
  const first = hand[0];
  assert.ok(first !== undefined);
  state = (await game.eat(reqOf(world, null, { guest }), first)).state;
  guest = state.guest;
  assert.equal(parseGuest(guest)?.day, 1);
  assert.equal(sittingIn(state).bites.length, 1);

  world.clock.now = MIDNIGHT + 1000;
  // Every read with yesterday's token: no sitting, no token, no error.
  const poll = (await game.patch(reqOf(world, null, { guest }))).state;
  assert.equal(poll.today.day, 2);
  assert.equal(poll.sitting, null);
  assert.equal(poll.guest, null);
  assert.ok(poll.practice !== null);
  for (const read of [
    () => game.lifelist(reqOf(world, null, { guest })),
    () => game.guide(reqOf(world, null, { guest }), 0),
    () => game.guideDay(reqOf(world, null, { guest }), 1),
  ]) {
    const out = await read();
    assert.equal(out.state.guest, null);
    assert.equal(out.state.sitting, null);
  }
  // A bite with it is refused, and the refusal hands back no token.
  const bite = hand[1];
  assert.ok(bite !== undefined);
  const ate = await game.eat(reqOf(world, null, { guest }), bite);
  assert.equal(ate.eat.verdict, 'no-sitting');
  assert.equal(ate.state.guest, null);

  // Starting with it gives today's practice sitting, from nothing.
  const fresh = (await game.start(reqOf(world, null, { guest }))).state;
  assert.equal(sittingIn(fresh).bites.length, 0);
  assert.equal(sittingIn(fresh).practiceRule, null);
  assert.equal(fresh.guest, encodeGuest({ day: 2, flush: 1, bites: [] }));
  // A token from a day that has not come yet is no sitting either.
  const ahead = encodeGuest({ day: 9, flush: 1, bites: [] });
  const odd = (await game.patch(reqOf(world, null, { guest: ahead }))).state;
  assert.equal(odd.sitting, null);
  assert.equal(odd.guest, null);
  // None of this was an error.
  assert.ok(!world.logs.some((line) => line.includes(GameError.name)));
});
