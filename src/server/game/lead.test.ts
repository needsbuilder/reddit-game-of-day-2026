// The lead's decisions after the reviews, each as a test: today's pages are
// kept apart and only the latest few are sent, a cracked flush the store
// will not let be closed is still served, the board's placeholder is never
// shown, and a call needs a bite first.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_PAGES_IN_STATE } from '../../shared/api.ts';
import type { Fold } from '../engine/index.ts';
import { watchedStore } from '../store.memory.ts';
import { GameError } from './errors.ts';
import { DAY, KEYS, PAGES, PLACEHOLDER } from './keys.ts';
import { parsePageRecord } from './records.ts';
import {
  MINUTE,
  MONDAY,
  createWorld,
  foldOf,
  grindTo,
  openedOf,
  pick,
  player,
  reqOf,
  sittingIn,
} from './testkit.ts';

test("today's pages live apart, and a state carries only the latest few", async () => {
  const world = createWorld(MONDAY + 5 * MINUTE);
  const { game, store } = world;
  await game.ensureToday(world.clock.now);
  const ann = player('ann');
  let state = (await game.start(reqOf(world, ann))).state;
  const bite = pick(world, state, 'safe');
  assert.ok(bite !== null);
  await game.eat(reqOf(world, ann), bite);

  // Five flushes cracked, one after another.
  const folds: Fold[] = [];
  for (let flush = 1; flush <= 5; flush++) {
    await grindTo(world, flush, 1);
    folds.push(foldOf(world, flush));
    state = (await game.patch(reqOf(world, ann))).state;
    assert.equal(state.flush.flush, flush + 1);
  }
  assert.equal(state.today.cracked, 5);
  assert.equal(state.pages.length, MAX_PAGES_IN_STATE);
  assert.deepEqual(
    state.pages.map((page) => page.flush),
    [3, 4, 5]
  );
  // The day's numbers still count every flush, from the latest page's
  // running totals.
  const open = foldOf(world, 6);
  const sum = (pick: (fold: Fold) => number): number =>
    folds.reduce((total, fold) => total + pick(fold), 0);
  assert.equal(
    state.today.tastings,
    sum((fold) => fold.crackedAt?.tastings ?? 0) + open.tastings
  );
  assert.equal(
    state.today.dead,
    sum((fold) => fold.crackedAt?.dead ?? 0) + open.dead
  );
  // The pages are in their own hash, not in the one every request reads.
  const meta = store.peekHash(KEYS.day(1));
  assert.ok(!Object.keys(meta).some((field) => field.startsWith('page')));
  const pages = store.peekHash(KEYS.pages(1));
  for (let flush = 1; flush <= 5; flush++) {
    assert.ok(parsePageRecord(pages[PAGES.flush(flush)]) !== null);
  }
  // Ann's sitting stays with flush 1, closed long ago.
  assert.equal(sittingIn(state).flush, 1);
  assert.equal(sittingIn(state).flushCracked, true);
  // The whole day is still there for the Field Guide.
  const guide = (await game.guideDay(reqOf(world, ann), 1)).guide;
  assert.deepEqual(
    guide.pages.map((page) => page.flush),
    [1, 2, 3, 4, 5]
  );
  // The board shows players, never the placeholder that made the key.
  assert.ok(
    store.peekZset(KEYS.board(1)).some((m) => m.member === PLACEHOLDER)
  );
  assert.deepEqual(
    state.board.map((row) => row.uid),
    [ann.uid]
  );
});

test('a cracked flush the store will not let be closed is still served', async () => {
  let refuse = false;
  const world = createWorld(MONDAY + 5 * MINUTE, (store) =>
    watchedStore(store, (op, key) => {
      if (refuse && op === 'hSetNX' && key === KEYS.pages(1)) {
        throw new Error('the store is having a moment');
      }
    })
  );
  const { game } = world;
  await game.ensureToday(world.clock.now);
  const ann = player('ann');
  const annState = (await game.start(reqOf(world, ann))).state;
  const bite = pick(world, annState, 'safe');
  assert.ok(bite !== null);
  await game.eat(reqOf(world, ann), bite);
  await grindTo(world, 1, 1);

  refuse = true;
  // A read: the cracked flush as it is, marked as closing.
  const read = (await game.patch(reqOf(world, player('bob')))).state;
  assert.equal(read.flush.flush, 1);
  assert.equal(read.flush.closing, true);
  assert.equal(read.flush.standing, 1);
  assert.equal(read.today.cracked, 1);
  assert.deepEqual(read.pages, []);
  assert.ok(
    world.logs.some((line) => /is cracked and not yet closed/.test(line))
  );
  // No hand is dealt against it: bob is told to try again in a moment.
  await assert.rejects(
    game.start(reqOf(world, player('bob'))),
    (error) => error instanceof Error && !(error instanceof GameError)
  );
  // Ann finishes her sitting on it, and may not call.
  const call = await game.call(reqOf(world, ann), openedOf(world, 1).rule);
  assert.equal(call.call.verdict, 'cracked');
  assert.equal(sittingIn(call.state).canCall, false);

  refuse = false;
  const later = (await game.patch(reqOf(world, player('bob')))).state;
  assert.equal(later.flush.flush, 2);
  assert.equal(later.flush.closing, false);
  assert.equal(later.pages.length, 1);
  const bob = (await game.start(reqOf(world, player('bob')))).state;
  assert.equal(sittingIn(bob).flush, 2);
});

test('a call needs a bite first, and the refusal costs nothing', async () => {
  const world = createWorld(MONDAY + 5 * MINUTE);
  const { game } = world;
  const ann = player('ann');
  let state = (await game.start(reqOf(world, ann))).state;
  assert.equal(sittingIn(state).canCall, false);
  const hidden = openedOf(world, 1).rule;
  const early = await game.call(reqOf(world, ann), hidden);
  assert.deepEqual(early.call, { verdict: 'eat-first' });
  assert.equal(sittingIn(early.state).called, false);
  assert.deepEqual(early.state.flush.log, []);
  // A death is a bite: the dead may call.
  const deadly = pick(world, state, 'deadly');
  assert.ok(deadly !== null);
  state = (await game.eat(reqOf(world, ann), deadly)).state;
  assert.equal(sittingIn(state).canCall, true);
  const posthumous = await game.call(reqOf(world, ann), hidden);
  assert.ok(posthumous.call.verdict === 'ok' && posthumous.call.correct);
  // The day's post has nothing to do with it.
  assert.equal(world.store.peekHash(KEYS.day(1))[DAY.post], undefined);
});
