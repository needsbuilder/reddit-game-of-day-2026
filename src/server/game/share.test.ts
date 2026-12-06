// A share reply that Reddit posts under the app's name instead of the
// player's: taken down at once, the share given back, and shares off for
// everyone for a while.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FAKE_APP_NAME } from '../reddit.fake.ts';
import type { ViewerId } from '../reddit.ts';
import { AS_APP_COOLDOWN_MS, KEYS, SIT } from './keys.ts';
import { parseStrayRecord } from './records.ts';
import { postedAsViewer } from './share.ts';
import {
  HOUR,
  MINUTE,
  WEDNESDAY,
  createWorld,
  pick,
  player,
  reqOf,
  sittingIn,
} from './testkit.ts';
import type { World } from './testkit.ts';

// A world with today's pinned comment up, and these players each one safe
// bite in.
const ready = async (...names: string[]): Promise<World> => {
  const world = createWorld(WEDNESDAY + 5 * MINUTE);
  await world.game.ensureToday(world.clock.now);
  for (const name of names) {
    const who = player(name);
    const state = (await world.game.start(reqOf(world, who))).state;
    const safe = pick(world, state, 'safe');
    assert.ok(safe !== null);
    await world.game.eat(reqOf(world, who), safe);
  }
  return world;
};

const replies = (world: World) =>
  world.reddit.comments.filter((comment) => comment.asUser);

const canShare = async (world: World, who: ViewerId): Promise<boolean> =>
  sittingIn((await world.game.patch(reqOf(world, who))).state).canShare;

test('names are compared as Reddit compares them', () => {
  assert.ok(postedAsViewer('Ann', 'ann'));
  assert.ok(postedAsViewer('u/ann', 'Ann'));
  assert.ok(!postedAsViewer(FAKE_APP_NAME, 'ann'));
  assert.ok(!postedAsViewer(null, 'ann'));
});

test('a reply under the app name is deleted at once and the share given back', async () => {
  const world = await ready('ann');
  const { game, reddit, store } = world;
  const ann = player('ann');
  assert.equal(await canShare(world, ann), true);

  reddit.setRepliesAsApp(true);
  const out = await game.share(reqOf(world, ann));
  assert.equal(out.share.verdict, 'not-as-you');
  // Nothing stays posted.
  assert.deepEqual(replies(world), []);
  assert.equal(reddit.deleted.length, 1);
  // Not spent, and not offered either.
  assert.equal(store.peekHash(KEYS.sittings(1))[SIT.share(ann.uid)], undefined);
  assert.equal(sittingIn(out.state).shared, false);
  assert.equal(sittingIn(out.state).canShare, false);
  assert.equal(
    await store.get(KEYS.asApp),
    String(world.clock.now + AS_APP_COOLDOWN_MS)
  );
  assert.equal(store.ttl(KEYS.asApp), AS_APP_COOLDOWN_MS / 1000);
  assert.ok(world.logs.some((line) => line.includes(`"${FAKE_APP_NAME}"`)));
});

test('the cooldown hides Share from everyone, refuses without trying, and runs out', async () => {
  const world = await ready('ann', 'bob');
  const { game, reddit } = world;
  const [ann, bob] = [player('ann'), player('bob')];

  reddit.setRepliesAsApp(true);
  assert.equal(
    (await game.share(reqOf(world, ann))).share.verdict,
    'not-as-you'
  );
  const made = reddit.comments.length + reddit.deleted.length;

  // Bob is not offered the button, and his tap does not reach Reddit.
  assert.equal(await canShare(world, bob), false);
  const tap = await game.share(reqOf(world, bob));
  assert.equal(tap.share.verdict, 'not-as-you');
  assert.equal(sittingIn(tap.state).canShare, false);
  assert.equal(reddit.comments.length + reddit.deleted.length, made);

  // A minute before the end it still stands; at the end it is gone.
  world.clock.now += AS_APP_COOLDOWN_MS - MINUTE;
  assert.equal(await canShare(world, bob), false);
  world.clock.now += MINUTE;
  assert.equal(await canShare(world, bob), true);
  assert.equal(await canShare(world, ann), true);

  // Reddit posts as the player now: both shares go up, once each.
  reddit.setRepliesAsApp(false);
  assert.equal((await game.share(reqOf(world, bob))).share.verdict, 'ok');
  assert.equal((await game.share(reqOf(world, ann))).share.verdict, 'ok');
  assert.deepEqual(
    replies(world).map((c) => c.author),
    ['bob', 'ann']
  );
  assert.equal(
    (await game.share(reqOf(world, ann))).share.verdict,
    'already-shared'
  );
});

test('a cooldown key that lost its expiry, or says nonsense, holds nothing off', async () => {
  const world = await ready('ann');
  const ann = player('ann');
  await world.store.set(KEYS.asApp, String(world.clock.now + 400 * HOUR));
  assert.equal(await canShare(world, ann), true);
  await world.store.set(KEYS.asApp, 'soon');
  assert.equal(await canShare(world, ann), true);
  await world.store.set(KEYS.asApp, String(world.clock.now + HOUR));
  assert.equal(await canShare(world, ann), false);
});

test('a reply under the app name that will not delete is recorded and the tick deletes it', async () => {
  const world = await ready('ann');
  const { game, reddit, store } = world;
  const ann = player('ann');
  reddit.setRepliesAsApp(true);
  reddit.failNext('deleteComment', 2);
  const out = await game.share(reqOf(world, ann));
  assert.equal(out.share.verdict, 'not-as-you');
  // Still up, and on the list; said loudly.
  const stray = replies(world)[0];
  assert.ok(stray !== undefined);
  assert.deepEqual(Object.keys(store.peekHash(KEYS.strays)), [stray.id]);
  assert.equal(
    parseStrayRecord(store.peekHash(KEYS.strays)[stray.id], 0).tries,
    2
  );
  assert.ok(world.logs.some((line) => line.includes('STILL UP')));
  // The share is given back all the same.
  assert.equal(store.peekHash(KEYS.sittings(1))[SIT.share(ann.uid)], undefined);

  // A tick that cannot delete it counts the try and waits longer; a later
  // one deletes it.
  reddit.failNext('deleteComment');
  world.clock.now += 30 * MINUTE;
  await game.ensureToday(world.clock.now);
  assert.equal(
    parseStrayRecord(store.peekHash(KEYS.strays)[stray.id], 0).tries,
    3
  );
  world.clock.now += 2 * HOUR;
  await game.ensureToday(world.clock.now);
  assert.deepEqual(replies(world), []);
  assert.deepEqual(reddit.deleted, [stray.id]);
  assert.deepEqual(store.peekHash(KEYS.strays), {});
});

test('a stray that never deletes is never given up on', async () => {
  const world = await ready('ann');
  const { game, reddit, store } = world;
  reddit.setRepliesAsApp(true);
  reddit.failNext('deleteComment', 2 + 48);
  await game.share(reqOf(world, player('ann')));
  for (let tick = 1; tick <= 48; tick++) {
    world.clock.now += 30 * MINUTE;
    await game.ensureToday(world.clock.now);
    assert.equal(Object.keys(store.peekHash(KEYS.strays)).length, 1);
  }
  assert.ok(world.logs.some((line) => line.includes('HAS BEEN UP SINCE')));
});

test('a stray deleted by other means is dropped from the list', async () => {
  const world = await ready('ann');
  const { game, reddit, store } = world;
  reddit.setRepliesAsApp(true);
  reddit.failNext('deleteComment', 2);
  await game.share(reqOf(world, player('ann')));
  const stray = replies(world)[0];
  const pinned = reddit.comments.find((c) => c.sticky);
  assert.ok(stray !== undefined && pinned !== undefined);
  for (let delivery = 1; delivery <= 2; delivery++) {
    const done = await game.commentDeleted(world.clock.now, {
      commentId: stray.id,
      parentId: pinned.id,
      authorId: null,
    });
    assert.equal(done, delivery === 1 ? 'stray' : 'ignored');
  }
  assert.deepEqual(store.peekHash(KEYS.strays), {});
});

test('a share that throws on the way to Reddit is not mistaken for one under the app name', async () => {
  const world = await ready('ann');
  const { game, reddit } = world;
  reddit.acceptThenFail('replyAsUser');
  // The thread shows the player's reply: it is theirs, and recorded.
  assert.equal(
    (await game.share(reqOf(world, player('ann')))).share.verdict,
    'ok'
  );
  // No cooldown, nothing deleted.
  assert.equal(await world.store.get(KEYS.asApp), undefined);
  assert.deepEqual(reddit.deleted, []);
});
